import { Router, type Request } from 'express';
import type { StoryMap } from '@prisma/client';
import { mapCreateSchema, mapMarkerSchema, mapUpdateSchema, type MapMarker, type StoryMapDto } from '@zauberbuch/shared';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';

/**
 * Karten je Geschichte (Infotafel → Karten): DMs laden Karten hoch, setzen Markierungen und decken den Nebel des
 * Krieges auf; Spieler sehen freigegebene Karten mit sichtbaren Markierungen und dem aktuellen Nebel (live).
 */
export const mapsRouter = Router();
mapsRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

const markersOf = (m: StoryMap): MapMarker[] => {
  try {
    return z.array(mapMarkerSchema).parse(JSON.parse(m.markers));
  } catch {
    return [];
  }
};

const toDto = (m: StoryMap, dm: boolean): StoryMapDto => ({
  id: m.id,
  name: m.name,
  imageUrl: m.imageUrl,
  cols: m.cols,
  rows: m.rows,
  shown: m.shown,
  fogEnabled: m.fogEnabled,
  fog: m.fog,
  // Spieler: nur sichtbare Markierungen, ohne DM-Notiz
  markers: dm ? markersOf(m) : markersOf(m).filter((x) => x.visible).map((x) => ({ ...x, note: '' })),
  updatedAt: m.updatedAt.toISOString(),
});

/** Bild für Mitglieder freigeben, sobald die Karte gezeigt wird */
async function publishImage(m: Pick<StoryMap, 'storyId' | 'imageUrl'>) {
  const id = /\/api\/dm-notes\/images\/([a-z0-9]+)/.exec(m.imageUrl)?.[1];
  if (id) await prisma.dmNoteImage.updateMany({ where: { id, storyId: m.storyId }, data: { public: true } });
}

mapsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const maps = await prisma.storyMap.findMany({ where: { storyId, ...(dm ? {} : { shown: true }) }, orderBy: { createdAt: 'asc' } });
  res.json({ maps: maps.map((m) => toDto(m, dm)), canManage: dm });
});

mapsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const input = validate(mapCreateSchema, req.body);
  const m = await prisma.storyMap.create({ data: { storyId, ...input } });
  publishToStory(storyId, { type: 'maps', storyId });
  res.status(201).json({ map: toDto(m, true) });
});

async function loadMap(req: Request) {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  await access(req, m.storyId, true);
  return m;
}

mapsRouter.put('/:id', async (req, res) => {
  const m = await loadMap(req);
  const input = validate(mapUpdateSchema, req.body);
  const updated = await prisma.storyMap.update({
    where: { id: m.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.shown !== undefined ? { shown: input.shown } : {}),
      ...(input.fogEnabled !== undefined ? { fogEnabled: input.fogEnabled } : {}),
      ...(input.fog !== undefined ? { fog: input.fog } : {}),
      ...(input.markers !== undefined ? { markers: JSON.stringify(input.markers) } : {}),
    },
  });
  if (updated.shown) await publishImage(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: toDto(updated, true) });
});

/** Karte bei allen Mitgliedern groß öffnen (gibt sie dabei frei) */
mapsRouter.post('/:id/present', async (req, res) => {
  const m = await loadMap(req);
  const updated = m.shown ? m : await prisma.storyMap.update({ where: { id: m.id }, data: { shown: true } });
  await publishImage(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  publishToStory(m.storyId, { type: 'map_show', storyId: m.storyId, mapId: m.id, by: req.user!.id });
  res.json({ map: toDto(updated, true) });
});

mapsRouter.delete('/:id', async (req, res) => {
  const m = await loadMap(req);
  await prisma.storyMap.delete({ where: { id: m.id } });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(204).end();
});
