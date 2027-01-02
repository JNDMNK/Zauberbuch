import { Router, type Request } from 'express';
import type { CalendarEvent } from '@prisma/client';
import { z } from 'zod';
import { CALENDAR_PRESETS, addHours, calendarConfigSchema, calendarEventSchema, clampDate, gameDateSchema, type CalendarConfig, type CalendarDto, type CalendarEventDto, type GameDate } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { partyLongRest, partyRestPreview } from '../lib/partyRest';
import { calendarChanged, restEnds, type EndedEffect } from '../lib/effects';

/** Kampagnenkalender je Geschichte: Mitglieder lesen, DMs stellen Datum, Monate und Ereignisse ein */
export const calendarRouter = Router();
calendarRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

function parseConfig(raw: string): CalendarConfig {
  try {
    return calendarConfigSchema.parse(JSON.parse(raw));
  } catch {
    return CALENDAR_PRESETS.simple;
  }
}

export async function loadCalendar(storyId: string) {
  const row = await prisma.storyCalendar.findUnique({ where: { storyId } });
  const config = row ? parseConfig(row.config) : CALENDAR_PRESETS.simple;
  const now: GameDate = row ? clampDate(config, { year: row.year, month: row.month, day: row.day, hour: row.hour }) : { year: 1, month: 0, day: 1, hour: 8 };
  return { config, now };
}

/** Zentrale Stelle für jede Zeitänderung; liefert die dadurch abgelaufenen Effekte (by = Auslöser, bekommt keine Glocke) */
export async function saveCalendar(storyId: string, config: CalendarConfig, now: GameDate, by: string | null = null, passing = false): Promise<EndedEffect[]> {
  // „passing“: Zeit vergeht, auch wenn der Kalender noch nie eingestellt wurde
  const exists = passing || (await prisma.storyCalendar.count({ where: { storyId } })) > 0;
  const before = { ...(await loadCalendar(storyId)), exists };
  const data = { config: JSON.stringify(config), ...clampDate(config, now) };
  await prisma.storyCalendar.upsert({ where: { storyId }, create: { storyId, ...data }, update: data });
  publishToStory(storyId, { type: 'calendar', storyId });
  return calendarChanged(storyId, before, { config, now: clampDate(config, now) }, by);
}

const eventDto = (e: CalendarEvent): CalendarEventDto => ({ id: e.id, title: e.title, description: e.description, year: e.year, month: e.month, day: e.day, yearly: e.yearly, public: e.public, kind: e.kind as CalendarEventDto['kind'] });

async function dto(storyId: string, dm: boolean): Promise<CalendarDto> {
  const { config, now } = await loadCalendar(storyId);
  const events = await prisma.calendarEvent.findMany({ where: { storyId, ...(dm ? {} : { public: true }) }, orderBy: [{ year: 'asc' }, { month: 'asc' }, { day: 'asc' }] });
  // Fristen offener Quests als (nur lesbare) Ereignisse
  const quests = await prisma.quest.findMany({ where: { storyId, status: { in: ['open', 'active'] }, dueYear: { not: null }, ...(dm ? {} : { public: true, draft: false, offerCharacterId: null }) } });
  const deadlines: CalendarEventDto[] = quests.map((q) => ({ id: `quest:${q.id}`, questId: q.id, title: q.title, description: q.reward, year: q.dueYear!, month: q.dueMonth!, day: q.dueDay!, yearly: false, public: q.public, kind: 'deadline' }));
  return { config, now, events: [...events.map(eventDto), ...deadlines], canManage: dm };
}

calendarRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  res.json(await dto(storyId, await access(req, storyId)));
});

/** Monate, Wochentage, Jahreszusatz */
calendarRouter.put('/stories/:storyId/config', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const config = validate(calendarConfigSchema, req.body);
  const { now } = await loadCalendar(storyId);
  await saveCalendar(storyId, config, now);
  res.json(await dto(storyId, true));
});

/** Datum setzen */
calendarRouter.put('/stories/:storyId/date', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const date = validate(gameDateSchema, req.body);
  const { config } = await loadCalendar(storyId);
  const endedEffects = await saveCalendar(storyId, config, date, req.user!.id);
  res.json({ ...(await dto(storyId, true)), endedEffects });
});

/** Vorschau für die lange Rast der Gruppe */
calendarRouter.get('/stories/:storyId/rest', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  res.json(await partyRestPreview(storyId));
});

/**
 * Zeit vergehen lassen (Stunden, auch negativ zum Korrigieren), auf Wunsch als Rast der Gruppe. Lange Rast mit
 * characterIds: diese Charaktere rasten, ihre Bögen werden aufgefüllt; ohne enden nur die Effekte aller. charges:
 * selbst gewürfelte Ladungen magischer Gegenstände, die übrigen würfelt der Server.
 */
calendarRouter.post('/stories/:storyId/advance', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const { hours, rest, characterIds, charges } = validate(
    z.object({ hours: z.number().int().min(-24 * 3650).max(24 * 3650), rest: z.enum(['short', 'long']).optional(), characterIds: z.array(z.string()).max(200).optional(), charges: z.array(z.object({ characterId: z.string().max(64), itemId: z.string().max(64), total: z.number().int().min(0).max(999) })).max(500).optional() }).refine((x) => !x.characterIds || x.rest === 'long', { path: ['characterIds'] }),
    req.body,
  );
  // zuerst die Bögen: schlägt das fehl, ist auch keine Zeit vergangen
  if (characterIds) await partyLongRest(storyId, characterIds, req.user!, charges);
  const { config, now } = await loadCalendar(storyId);
  const endedEffects = await saveCalendar(storyId, config, addHours(config, now, hours), req.user!.id, true);
  // Rast der ganzen Gruppe: beendet auch Effekte, die nur bis zur Rast halten
  if (rest) endedEffects.push(...(await restEnds(characterIds ? { characterId: { in: characterIds } } : { storyId, character: { storyId } }, rest, req.user!.id)));
  res.json({ ...(await dto(storyId, true)), endedEffects });
});

calendarRouter.post('/stories/:storyId/events', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const input = validate(calendarEventSchema, req.body);
  await prisma.calendarEvent.create({ data: { storyId, ...input } });
  publishToStory(storyId, { type: 'calendar', storyId });
  res.status(201).json(await dto(storyId, true));
});

async function loadEvent(req: Request) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: String(req.params.id) } });
  if (!e) throw notFound();
  await access(req, e.storyId, true);
  return e;
}

calendarRouter.put('/events/:id', async (req, res) => {
  const e = await loadEvent(req);
  const input = validate(calendarEventSchema, req.body);
  await prisma.calendarEvent.update({ where: { id: e.id }, data: input });
  publishToStory(e.storyId, { type: 'calendar', storyId: e.storyId });
  res.json(await dto(e.storyId, true));
});

calendarRouter.delete('/events/:id', async (req, res) => {
  const e = await loadEvent(req);
  await prisma.calendarEvent.delete({ where: { id: e.id } });
  publishToStory(e.storyId, { type: 'calendar', storyId: e.storyId });
  res.json(await dto(e.storyId, true));
});
