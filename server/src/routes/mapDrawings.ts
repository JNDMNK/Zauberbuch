import { Router, type Request } from 'express';
import { z } from 'zod';
import { mapStrokeSchema, MAX_MAP_STROKES, type MapStrokeDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { displayStateOf, shownMapId } from '../lib/ambience';
import { conflict, forbidden, notFound } from '../lib/errors';
import { publishToDisplays, publishToStory, type LiveEvent } from '../lib/events';
import { strokeDto, strokesOf } from '../lib/mapStrokes';
import { storyRole } from '../lib/stories';
import { validate } from '../lib/validate';
import { requireAuth } from '../middleware/auth';

/**
 * Gemeinsam auf Karten zeichnen: Wer die Karte sieht, darf zeichnen, und alle sehen es sofort. Jeder entfernt seine
 * eigenen Striche, der DM wischt alles weg. Auf nicht freigegebenen Karten sehen es nur DMs (und die Tisch-Anzeige,
 * falls sie die Karte zeigt).
 */
export const mapDrawingsRouter = Router();
mapDrawingsRouter.use(requireAuth);

interface Target {
  id: string;
  storyId: string;
  shown: boolean;
  dm: boolean;
}

async function target(req: Request): Promise<Target> {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) }, select: { id: true, storyId: true, shown: true } });
  const role = m ? await storyRole(req.user!, m.storyId) : null;
  if (!m || !role || (role !== 'dm' && !m.shown)) throw notFound();
  return { ...m, dm: role === 'dm' };
}

async function tell(m: Target, what: Pick<Extract<LiveEvent, { type: 'map_draw' }>, 'live' | 'add' | 'remove'>) {
  const event = { type: 'map_draw' as const, storyId: m.storyId, mapId: m.id, ...what };
  if (m.shown) return publishToStory(m.storyId, event);
  publishToStory(m.storyId, event, 'dm');
  const story = await prisma.story.findUnique({ where: { id: m.storyId }, select: { displayState: true } });
  if (story && (await shownMapId(m.storyId, displayStateOf(story))) === m.id) publishToDisplays(m.storyId, event);
}

const strokeFrom = (req: Request): MapStrokeDto => ({ ...validate(mapStrokeSchema, req.body), userId: req.user!.id, by: req.user!.username });

mapDrawingsRouter.get('/:mapId', async (req, res) => {
  const m = await target(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ strokes: await strokesOf(m.id) });
});

/** Strich, der gerade entsteht (nichts wird gespeichert) */
mapDrawingsRouter.post('/:mapId/live', async (req, res) => {
  const m = await target(req);
  await tell(m, { live: strokeFrom(req) });
  res.status(204).end();
});

mapDrawingsRouter.post('/:mapId', async (req, res) => {
  const m = await target(req);
  const { id, color, thick, arrow, points, userId, by } = strokeFrom(req);
  if (await prisma.mapStroke.count({ where: { id } })) throw conflict('stroke_exists', 'Stroke already exists');
  if ((await prisma.mapStroke.count({ where: { mapId: m.id } })) >= MAX_MAP_STROKES) throw conflict('too_many_strokes', 'Too many strokes');
  const stroke = strokeDto(await prisma.mapStroke.create({ data: { id, mapId: m.id, userId, username: by, color, thick, arrow, points: JSON.stringify(points) } }));
  await tell(m, { add: stroke });
  res.status(201).json({ stroke });
});

/** einzelnen Strich entfernen (eigene; der DM jeden) */
mapDrawingsRouter.delete('/:mapId/strokes/:strokeId', async (req, res) => {
  const m = await target(req);
  const s = await prisma.mapStroke.findFirst({ where: { id: String(req.params.strokeId), mapId: m.id } });
  if (!s) throw notFound();
  if (!m.dm && s.userId !== req.user!.id) throw forbidden();
  await prisma.mapStroke.deleteMany({ where: { id: s.id } });
  await tell(m, { remove: [s.id] });
  res.status(204).end();
});

/** wegwischen: who=all alles (nur DM), who=mine die eigenen */
mapDrawingsRouter.delete('/:mapId', async (req, res) => {
  const m = await target(req);
  const { who } = validate(z.object({ who: z.enum(['all', 'mine']) }), req.query);
  if (who === 'all' && !m.dm) throw forbidden();
  const ids = (await prisma.mapStroke.findMany({ where: { mapId: m.id, ...(who === 'mine' && { userId: req.user!.id }) }, select: { id: true } })).map((s) => s.id);
  await prisma.mapStroke.deleteMany({ where: { id: { in: ids } } });
  if (ids.length) await tell(m, { remove: ids });
  res.status(204).end();
});
