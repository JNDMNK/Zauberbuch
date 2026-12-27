import { Router, type Request } from 'express';
import type { StoryClock } from '@prisma/client';
import { MAX_CLOCKS, clockInputSchema, clockTickSchema, clockVisibility, patchSchema, type ClockDto, type ClockFaceDto, type ClockTone, type ClockTv } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';

/** Fortschrittsuhren einer Geschichte (DM-Bereich → Uhren); Spieler sehen nur freigegebene und nie die Notiz */
export const clocksRouter = Router();
clocksRouter.use(requireAuth);

const faceDto = (c: StoryClock): ClockFaceDto => ({ id: c.id, name: c.name, segments: c.segments, filled: c.filled, tone: c.tone as ClockTone, tv: c.tv as ClockTv });
const toDto = (c: StoryClock, dm: boolean): ClockDto => ({ ...faceDto(c), visible: c.visible, note: dm ? c.note : null });
const ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

/** Uhren, die auf der Tisch-Anzeige stehen */
export const displayClocks = async (storyId: string) => (await prisma.storyClock.findMany({ where: { storyId, visible: true, tv: { not: 'off' } }, orderBy: [...ORDER] })).map(faceDto);

/** Neuer Inhalt auf der Tisch-Anzeige: große Uhren rücken an den Rand, sonst bliebe er dahinter verborgen */
export async function shrinkClocks(storyId: string) {
  const { count } = await prisma.storyClock.updateMany({ where: { storyId, tv: 'large' }, data: { tv: 'edge' } });
  if (count) publishToStory(storyId, { type: 'clocks', storyId });
}

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

/** verborgene Uhren verraten sich auch nicht durch ein Signal */
const changed = (storyId: string, seen: boolean) => publishToStory(storyId, { type: 'clocks', storyId }, seen ? undefined : 'dm');

clocksRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const list = await prisma.storyClock.findMany({ where: { storyId, ...(dm ? {} : { visible: true }) }, orderBy: [...ORDER] });
  res.json({ clocks: list.map((c) => toDto(c, dm)), canManage: dm });
});

clocksRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const input = validate(clockInputSchema, req.body);
  if ((await prisma.storyClock.count({ where: { storyId } })) >= MAX_CLOCKS) throw conflict('too_many_clocks', 'Too many clocks');
  const clock = await prisma.storyClock.create({ data: { ...input, ...clockVisibility(input, input), filled: Math.min(input.filled, input.segments), storyId } });
  changed(storyId, clock.visible);
  res.status(201).json({ clock: toDto(clock, true) });
});

async function load(req: Request) {
  const clock = await prisma.storyClock.findUnique({ where: { id: String(req.params.id) } });
  if (!clock) throw notFound();
  await access(req, clock.storyId, true);
  return clock;
}

clocksRouter.patch('/:id', async (req, res) => {
  const old = await load(req);
  const patch = validate(patchSchema(clockInputSchema), req.body);
  const segments = patch.segments ?? old.segments;
  const clock = await prisma.storyClock.update({
    where: { id: old.id },
    data: {
      ...patch,
      ...clockVisibility({ visible: old.visible, tv: old.tv as ClockTv }, patch),
      // Stand nur anfassen, wenn er gemeint ist oder nicht mehr hineinpasst
      ...(patch.filled !== undefined || old.filled > segments ? { filled: Math.min(patch.filled ?? old.filled, segments) } : {}),
    },
  });
  changed(old.storyId, old.visible || clock.visible);
  res.json({ clock: toDto(clock, true) });
});

clocksRouter.post('/:id/tick', async (req, res) => {
  const old = await load(req);
  const { delta } = validate(clockTickSchema, req.body);
  await prisma.$executeRaw`UPDATE "StoryClock" SET "filled" = max(0, min("segments", "filled" + ${delta})) WHERE "id" = ${old.id}`;
  const clock = await prisma.storyClock.findUnique({ where: { id: old.id } });
  if (!clock) throw notFound();
  changed(clock.storyId, clock.visible);
  res.json({ clock: toDto(clock, true) });
});

clocksRouter.delete('/:id', async (req, res) => {
  const clock = await load(req);
  await prisma.storyClock.delete({ where: { id: clock.id } });
  changed(clock.storyId, clock.visible);
  res.status(204).end();
});
