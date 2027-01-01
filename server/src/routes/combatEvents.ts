import { randomUUID } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { Encounter, MonsterTemplate } from '@prisma/client';
import {
  MAX_COMBATANTS,
  MAX_COMBAT_EVENTS,
  combatEventInputSchema,
  combatEventSchema,
  compareEvents,
  eventKey,
  eventStateSchema,
  eventTitle,
  firedOf,
  type CombatEvent,
  type CombatEventDto,
  type CombatNotice,
  type EncounterTemplateGroup,
  type EventState,
  type FiredEvent,
  type InitiativeRoll,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, notFound } from '../lib/errors';
import { inTurn } from '../lib/inTurn';
import { withUndo } from '../lib/combatUndo';
import { logCombat } from '../lib/combatLog';
import { syncEncounterTokens } from '../lib/mapCombat';

/** Geplante Ereignisse im Kampf (nur DM): Spieler und Tisch-Anzeige erfahren davon nichts, nur die Monster sehen sie kommen */

type EventRow = Pick<Encounter, 'events' | 'eventState'>;
type Target = EventRow & { id: string; round: number; combatants: { id: string; name: string }[] };

const json = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
export const eventsOf = (e: Pick<Encounter, 'events'>): CombatEvent[] => z.array(combatEventSchema).catch([]).parse(json(e.events));
export const eventStateOf = (e: Pick<Encounter, 'eventState'>): EventState => eventStateSchema.catch({}).parse(json(e.eventState));

export function eventDtos(e: EventRow): CombatEventDto[] {
  const state = eventStateOf(e);
  return eventsOf(e)
    .sort(compareEvents)
    .map((ev) => {
      const f = firedOf(ev, state);
      return { ...ev, fired: f && { round: f.round, done: f.done, names: f.names, problem: f.problem } };
    });
}

/** was die Kampf-Routen beisteuern */
export interface EventTools {
  load: (req: Request, id: string, opts: { manage: true }) => Promise<Target>;
  send: (req: Request, res: Response, id: string, notices?: CombatNotice[]) => Promise<void>;
  group: (t: MonsterTemplate, opts: { count: number; hidden: boolean; allied: boolean }) => EncounterTemplateGroup;
  add: (e: Target, groups: EncounterTemplateGroup[]) => Promise<Arrivals>;
  logJoin: (encounterId: string, round: number, arrivals: Arrivals) => Promise<void>;
}
export interface Arrivals {
  ids: string[];
  joined: { name: string; hidden: boolean }[];
  rolls: InitiativeRoll[];
}

const save = (id: string, state: EventState) => prisma.encounter.update({ where: { id }, data: { eventState: JSON.stringify(state) } });

/** Monster des Ereignisses in den Kampf setzen; was nicht geht, steht als `problem` im Ergebnis */
async function arrive(tools: EventTools, e: Target, ev: CombatEvent): Promise<{ arrivals: Arrivals | null; problem: FiredEvent['problem'] }> {
  const templates = new Map((await prisma.monsterTemplate.findMany({ where: { id: { in: ev.monsters.map((m) => m.templateId) } } })).map((t) => [t.id, t]));
  const known = ev.monsters.filter((m) => templates.has(m.templateId));
  if (e.combatants.length + known.reduce((n, m) => n + m.count, 0) > MAX_COMBATANTS) return { arrivals: null, problem: 'full' };
  const problem = known.length < ev.monsters.length ? 'missing' : null;
  if (!known.length) return { arrivals: null, problem };
  // verborgene zuletzt, sonst verriete den Spielern eine Lücke in den Nummern, dass jemand fehlt
  const groups = [...known].sort((a, b) => Number(a.hidden) - Number(b.hidden)).map((m) => tools.group(templates.get(m.templateId)!, m));
  return { arrivals: await tools.add(e, groups), problem };
}

export interface Happened {
  title: string;
  arrivals: Arrivals | null;
  notice: CombatNotice;
}
/** Ereignis tritt beim Zugwechsel ein (läuft schon in `withUndo`): Monster kommen von selbst oder der DM wird erinnert */
export async function fireEvent(tools: EventTools, e: Target, ev: CombatEvent, round: number): Promise<Happened> {
  const { arrivals, problem } = ev.auto && ev.monsters.length ? await arrive(tools, e, ev) : { arrivals: null, problem: null };
  const names = arrivals?.joined.map((j) => j.name) ?? [];
  await save(e.id, { ...eventStateOf(e), [ev.id]: { key: eventKey(ev), round, done: false, ids: arrivals?.ids ?? [], names, problem } });
  return { title: eventTitle(ev), arrivals, notice: { type: 'event', name: eventTitle(ev), names } };
}

export function eventRoutes(router: Router, tools: EventTools) {
  const change = async (req: Request, res: Response, fn: (events: CombatEvent[]) => CombatEvent[]) => {
    const { id } = await tools.load(req, String(req.params.id), { manage: true });
    await inTurn(`events:${id}`, async () => {
      const e = await prisma.encounter.findUniqueOrThrow({ where: { id }, select: { events: true } });
      await prisma.encounter.update({ where: { id }, data: { events: JSON.stringify(fn(eventsOf(e))) } });
    });
    await tools.send(req, res, id);
  };
  const known = (events: CombatEvent[], id: unknown) => {
    const ev = events.find((x) => x.id === id);
    if (!ev) throw notFound();
    return ev;
  };

  router.post('/encounters/:id/events', async (req, res) => {
    const input = validate(combatEventInputSchema, req.body);
    await change(req, res, (events) => {
      if (events.length >= MAX_COMBAT_EVENTS) throw badRequest('too_many_events', `At most ${MAX_COMBAT_EVENTS} events`);
      return [...events, { id: randomUUID(), ...input }];
    });
  });
  router.put('/encounters/:id/events/:eventId', async (req, res) => {
    const input = validate(combatEventInputSchema, req.body);
    await change(req, res, (events) => {
      const ev = known(events, req.params.eventId);
      return events.map((x) => (x === ev ? { id: ev.id, ...input } : x));
    });
  });
  router.delete('/encounters/:id/events/:eventId', async (req, res) => {
    await change(req, res, (events) => {
      const ev = known(events, req.params.eventId);
      return events.filter((x) => x !== ev);
    });
  });

  /** eingetretenes Ereignis abhaken */
  router.post('/encounters/:id/events/:eventId/done', async (req, res) => {
    const { id, ...row } = await tools.load(req, String(req.params.id), { manage: true });
    const ev = known(eventsOf(row), req.params.eventId);
    await withUndo(id, 'event', eventTitle(ev), async () => {
      const state = eventStateOf(await prisma.encounter.findUniqueOrThrow({ where: { id } }));
      const f = firedOf(ev, state);
      if (f && !f.done) await save(id, { ...state, [ev.id]: { ...f, done: true } });
    });
    await tools.send(req, res, id);
  });

  /** an Verstärkung erinnert: jetzt dazuholen (auch vorzeitig aus der Liste) */
  router.post('/encounters/:id/events/:eventId/arrive', async (req, res) => {
    const { id, ...row } = await tools.load(req, String(req.params.id), { manage: true });
    const ev = known(eventsOf(row), req.params.eventId);
    const rolls = await withUndo(id, 'add', ev.monsters.map((m) => m.name).join(', '), async () => {
      const e = await prisma.encounter.findUniqueOrThrow({ where: { id }, include: { combatants: { select: { id: true, name: true } } } });
      const state = eventStateOf(e), f = firedOf(ev, state);
      // zweiter Klick oder zweites Gerät: für dieses Mal sind sie schon da
      if (f && (f.done || f.ids.length)) return null;
      const { arrivals, problem } = await arrive(tools, e, ev);
      if (problem === 'full') throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
      if (!arrivals) throw badRequest('foes_missing', 'The stat blocks of these monsters no longer exist');
      await save(id, { ...state, [ev.id]: { key: eventKey(ev), round: Math.max(e.round, f?.round ?? 0, ev.repeat ? 0 : ev.round), done: true, ids: arrivals.ids, names: arrivals.joined.map((j) => j.name), problem } });
      await tools.logJoin(id, e.round, arrivals);
      return arrivals.rolls;
    });
    if (rolls) await syncEncounterTokens(id);
    await tools.send(req, res, id, rolls ? [{ type: 'initiative', rolls }] : []);
  });
}

/** Protokoll nach dem Zugwechsel: das Ereignis nur für den DM, das Eintreffen wie jeder Beitritt */
export async function logHappened(tools: EventTools, encounterId: string, round: number, list: Happened[]) {
  for (const h of list) {
    await logCombat(encounterId, 'event', { name: h.title }, { round, secret: true });
    if (h.arrivals) await tools.logJoin(encounterId, round, h.arrivals);
  }
}
