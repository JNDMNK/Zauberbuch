import { Router, type Request } from 'express';
import type { Journey } from '@prisma/client';
import {
  addHours,
  builtinFor,
  formatGameDate,
  journeyInputSchema,
  journeyUpdateSchema,
  kmPerDay,
  looksLikeRation,
  rollWeather,
  suggestEncounters,
  weatherEffect,
  type JourneyDay,
  type JourneyDto,
  type RoutePoint,
  type Terrain,
  type TravelPace,
  type TravelStateDto,
} from '@zauberbuch/shared';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { parseSheet, saveSheet } from './party';
import { loadCalendar, saveCalendar } from './calendar';
import { updateAmbience } from '../lib/ambience';
import { daysOf, routeOf } from '../lib/journeys';

/**
 * Reise-Modus je Geschichte (Infotafel → Welt → Reisen): DMs legen Reisen an und lassen Tage vergehen; Spieler sehen
 * öffentliche Reisen mit Fortschritt, Wetter und Rationen (die gewürfelten Begegnungen sieht nur der DM).
 */
export const travelRouter = Router();
travelRouter.use(requireAuth);

const MAX_DAYS = 365;

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story, isDm: role === 'dm' };
}

const toDto = (j: Journey & { map: { shown: boolean } | null }, isDm: boolean): JourneyDto => ({
  id: j.id,
  name: j.name,
  from: j.from,
  to: j.to,
  distance: j.distance,
  travelled: j.travelled,
  pace: j.pace as TravelPace,
  terrain: j.terrain as Terrain,
  difficult: j.difficult,
  encounterChance: j.encounterChance,
  rations: j.rations,
  showWeather: j.showWeather,
  public: j.public,
  active: j.active,
  mapId: isDm || j.map?.shown ? j.mapId : null,
  route: isDm ? routeOf(j) : [],
  routeAhead: j.routeAhead,
  days: daysOf(j).map((d) => (isDm ? d : { ...d, encounter: null, encounterRoll: 0 })),
  createdAt: j.createdAt.toISOString(),
});

async function state(storyId: string, isDm: boolean, archived: boolean): Promise<TravelStateDto> {
  const [journeys, chars, party] = await Promise.all([
    prisma.journey.findMany({ where: { storyId, ...(isDm ? {} : { public: true }) }, include: { map: { select: { shown: true } } }, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] }),
    prisma.character.findMany({ where: { storyId }, select: { name: true, data: true }, orderBy: { name: 'asc' } }),
    prisma.partyItem.findMany({ where: { storyId }, select: { name: true, qty: true } }),
  ]);
  return {
    journeys: journeys.map((j) => toDto(j, isDm)),
    isDm,
    canEdit: !archived,
    supplies: chars.map((c) => {
      const s = parseSheet(c.data);
      return { name: s.identity.name || c.name || '—', rations: s.inventory.filter((i) => looksLikeRation(i.name)).reduce((n, i) => n + i.qty, 0) };
    }),
    partyRations: party.filter((i) => looksLikeRation(i.name)).reduce((n, i) => n + i.qty, 0),
  };
}

/** der Weg steckt auch in den Karten, deshalb laden offene Karten und die Tisch-Anzeige mit neu */
const changed = (storyId: string) => {
  publishToStory(storyId, { type: 'travel', storyId });
  publishToStory(storyId, { type: 'maps', storyId });
};

/** Eingaben für die Datenbank; die Karte muss zur Geschichte gehören */
async function columns<T extends { mapId?: string | null; route?: RoutePoint[] }>(storyId: string, { route, ...rest }: T) {
  if (rest.mapId && !(await prisma.storyMap.count({ where: { id: rest.mapId, storyId } }))) throw notFound('map_not_found', 'Map not found');
  return { ...rest, ...(route && { route: JSON.stringify(route) }) };
}

travelRouter.get('/stories/:storyId', async (req, res) => {
  const { story, isDm } = await access(req, String(req.params.storyId));
  res.json(await state(story.id, isDm, story.archived));
});

travelRouter.post('/stories/:storyId', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const input = validate(journeyInputSchema, req.body);
  const data = await columns(story.id, input);
  // nur eine laufende Reise je Geschichte
  await prisma.journey.updateMany({ where: { storyId: story.id, active: true }, data: { active: false } });
  const j = await prisma.journey.create({ data: { storyId: story.id, ...data } });
  changed(story.id);
  res.status(201).json({ id: j.id, state: await state(story.id, true, false) });
});

async function journeyAccess(req: Request, id: string) {
  const j = await prisma.journey.findUnique({ where: { id } });
  if (!j) throw notFound('journey_not_found', 'Journey not found');
  await access(req, j.storyId, true);
  return j;
}

travelRouter.patch('/:id', async (req, res) => {
  const j = await journeyAccess(req, String(req.params.id));
  const input = validate(journeyUpdateSchema, req.body);
  const data = await columns(j.storyId, input);
  if (input.active) await prisma.journey.updateMany({ where: { storyId: j.storyId, active: true, id: { not: j.id } }, data: { active: false } });
  await prisma.journey.update({ where: { id: j.id }, data });
  changed(j.storyId);
  res.json(await state(j.storyId, true, false));
});

travelRouter.delete('/:id', async (req, res) => {
  const j = await journeyAccess(req, String(req.params.id));
  await prisma.journey.delete({ where: { id: j.id } });
  changed(j.storyId);
  res.json(await state(j.storyId, true, false));
});

/** Rationen für einen Tag: je Charakter eine aus dem eigenen Inventar, sonst aus dem gemeinsamen Inventar */
async function eat(storyId: string) {
  const chars = await prisma.character.findMany({ where: { storyId }, include: { editors: { select: { userId: true } } }, orderBy: { name: 'asc' } });
  const fed: string[] = [];
  const fromParty: string[] = [];
  const hungry: string[] = [];
  for (const c of chars) {
    const sheet = parseSheet(c.data);
    const name = sheet.identity.name || c.name || '—';
    const idx = sheet.inventory.findIndex((i) => looksLikeRation(i.name) && i.qty > 0);
    if (idx >= 0) {
      const item = sheet.inventory[idx];
      if (item.qty <= 1) sheet.inventory.splice(idx, 1);
      else item.qty -= 1;
      await saveSheet(c, sheet);
      fed.push(name);
      continue;
    }
    const stash = (await prisma.partyItem.findMany({ where: { storyId }, orderBy: { name: 'asc' } })).find((i) => looksLikeRation(i.name) && i.qty > 0);
    if (stash) {
      if (stash.qty <= 1) await prisma.partyItem.delete({ where: { id: stash.id } });
      else await prisma.partyItem.update({ where: { id: stash.id }, data: { qty: stash.qty - 1 } });
      fromParty.push(name);
    } else hungry.push(name);
  }
  if (fromParty.length) publishToStory(storyId, { type: 'party', storyId });
  return { fed, fromParty, hungry };
}

/** Einen Reisetag vergehen lassen (DM) */
travelRouter.post('/:id/day', async (req, res) => {
  const j = await journeyAccess(req, String(req.params.id));
  // encounterRoll: selbst gewürfelter W100
  const { note, encounterRoll: ownRoll } = validate(z.object({ note: z.string().trim().max(300).optional().default(''), encounterRoll: z.number().int().min(1).max(100).optional() }), req.body ?? {});
  if (!j.active) throw badRequest('journey_inactive', 'Journey is not active');
  const days = daysOf(j);
  if (days.length >= MAX_DAYS) throw badRequest('journey_too_long', 'Too many days');
  if (j.travelled >= j.distance) throw badRequest('journey_arrived', 'Already arrived');
  const pace = j.pace as TravelPace;
  const terrain = j.terrain as Terrain;
  const km = Math.min(j.distance - j.travelled, kmPerDay(pace, j.difficult));
  const weather = rollWeather(terrain);
  // Begegnung: W100 ≤ Chance → Vorschlag aus den eingebauten SRD-Monstern des Gebiets
  const encounterRoll = ownRoll ?? 1 + Math.floor(Math.random() * 100);
  let encounter: JourneyDay['encounter'] = null;
  if (encounterRoll <= j.encounterChance) {
    const chars = await prisma.character.findMany({ where: { storyId: j.storyId }, select: { data: true } });
    const levels = chars.map((c) => parseSheet(c.data).identity.level || 1);
    encounter = suggestEncounters(levels.length ? levels : [1, 1, 1, 1], 'moderate', builtinFor(terrain), 1)[0] ?? null;
  }
  const meals = j.rations ? await eat(j.storyId) : { fed: [], fromParty: [], hungry: [] };
  // Kalender einen Tag weiter (wenn eingerichtet)
  let date: string | null = null;
  if (await prisma.storyCalendar.count({ where: { storyId: j.storyId } })) {
    const { config, now } = await loadCalendar(j.storyId);
    const next = addHours(config, now, 24);
    await saveCalendar(j.storyId, config, next);
    date = formatGameDate(config, next);
  }
  if (j.showWeather) await updateAmbience(j.storyId, { weather: weatherEffect(weather) });
  const day: JourneyDay = { day: days.length + 1, date, km, pace, terrain, weather, encounter, encounterRoll, ...meals, note };
  const travelled = Math.round((j.travelled + km) * 10) / 10;
  await prisma.journey.update({ where: { id: j.id }, data: { travelled, days: JSON.stringify([...days, day]) } });
  changed(j.storyId);
  res.json({ day, state: await state(j.storyId, true, false) });
});

/** Letzten Reisetag zurücknehmen (nur Strecke und Eintrag; Rationen und Kalender bleiben) */
travelRouter.delete('/:id/day', async (req, res) => {
  const j = await journeyAccess(req, String(req.params.id));
  const days = daysOf(j);
  const last = days.pop();
  if (!last) throw badRequest('journey_no_days', 'No days to undo');
  await prisma.journey.update({ where: { id: j.id }, data: { travelled: Math.max(0, Math.round((j.travelled - last.km) * 10) / 10), days: JSON.stringify(days) } });
  changed(j.storyId);
  res.json(await state(j.storyId, true, false));
});
