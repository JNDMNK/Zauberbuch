import { Router, type Request } from 'express';
import type { GameSeries } from '@prisma/client';
import { seriesDates, seriesInputSchema, seriesRsvpSchema, seriesSkipSchema, seriesUpdateSchema, type RsvpStatus, type SeriesDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { notifyUsers } from '../lib/notifications';
import { logger } from '../lib/logger';

/** Spielabend-Serien: feste Termine, Zu-/Absage je Termin, einzelne Termine absagen, Erinnerung am Vortag */
export const seriesRouter = Router();
seriesRouter.use(requireAuth);

const NEXT = 6;
const skippedOf = (s: GameSeries): string[] => {
  try {
    const v = JSON.parse(s.skipped);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

async function members(storyId: string) {
  const list = await prisma.storyMember.findMany({ where: { storyId }, select: { userId: true, user: { select: { username: true } } } });
  return list.map((m) => ({ userId: m.userId, username: m.user.username }));
}

async function toDto(s: GameSeries, userId: string, mem: { userId: string; username: string }[]): Promise<SeriesDto> {
  const dates = seriesDates(s.startDate, s.intervalWeeks, NEXT);
  const rsvps = await prisma.seriesRsvp.findMany({ where: { seriesId: s.id, date: { in: dates } }, include: { user: { select: { username: true } } } });
  const skipped = skippedOf(s);
  return {
    id: s.id,
    title: s.title,
    startDate: s.startDate,
    time: s.time,
    intervalWeeks: s.intervalWeeks,
    location: s.location,
    active: s.active,
    members: mem,
    next: dates.map((date) => {
      const r = rsvps.filter((x) => x.date === date);
      return { date, skipped: skipped.includes(date), rsvps: r.map((x) => ({ userId: x.userId, username: x.user.username, status: x.status as RsvpStatus, note: x.note })), mine: (r.find((x) => x.userId === userId)?.status as RsvpStatus) ?? null };
    }),
  };
}

seriesRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const list = await prisma.gameSeries.findMany({ where: { storyId, ...(dm ? {} : { active: true }) }, orderBy: { createdAt: 'asc' } });
  const mem = await members(storyId);
  res.json({ series: await Promise.all(list.map((s) => toDto(s, req.user!.id, mem))), canManage: dm });
});

seriesRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const s = await prisma.gameSeries.create({ data: { ...validate(seriesInputSchema, req.body), storyId } });
  publishToStory(storyId, { type: 'polls', storyId });
  res.status(201).json({ series: await toDto(s, req.user!.id, await members(storyId)) });
});

async function load(req: Request, manage: boolean) {
  const s = await prisma.gameSeries.findUnique({ where: { id: String(req.params.id) } });
  if (!s) throw notFound();
  await access(req, s.storyId, manage);
  return s;
}

seriesRouter.put('/:id', async (req, res) => {
  const s = await load(req, true);
  const updated = await prisma.gameSeries.update({ where: { id: s.id }, data: validate(seriesUpdateSchema, req.body) });
  publishToStory(s.storyId, { type: 'polls', storyId: s.storyId });
  res.json({ series: await toDto(updated, req.user!.id, await members(s.storyId)) });
});

seriesRouter.delete('/:id', async (req, res) => {
  const s = await load(req, true);
  await prisma.gameSeries.delete({ where: { id: s.id } });
  publishToStory(s.storyId, { type: 'polls', storyId: s.storyId });
  res.status(204).end();
});

/** Zu-/Absage eines Mitglieds für einen Termin */
seriesRouter.post('/:id/rsvp', async (req, res) => {
  const s = await load(req, false);
  const { date, status, note } = validate(seriesRsvpSchema, req.body);
  if (!seriesDates(s.startDate, s.intervalWeeks, NEXT).includes(date)) throw notFound();
  await prisma.seriesRsvp.upsert({ where: { seriesId_date_userId: { seriesId: s.id, date, userId: req.user!.id } }, create: { seriesId: s.id, date, userId: req.user!.id, status, note }, update: { status, note } });
  publishToStory(s.storyId, { type: 'polls', storyId: s.storyId });
  res.json({ series: await toDto(s, req.user!.id, await members(s.storyId)) });
});

/** einzelnen Termin absagen bzw. wieder ansetzen (DM); Mitglieder werden benachrichtigt */
seriesRouter.post('/:id/skip', async (req, res) => {
  const s = await load(req, true);
  const { date, skipped } = validate(seriesSkipSchema, req.body);
  const list = new Set(skippedOf(s));
  if (skipped) list.add(date);
  else list.delete(date);
  const updated = await prisma.gameSeries.update({ where: { id: s.id }, data: { skipped: JSON.stringify([...list].sort()) } });
  const story = await prisma.story.findUniqueOrThrow({ where: { id: s.storyId }, select: { name: true } });
  const mem = await members(s.storyId);
  await notifyUsers(mem.map((m) => m.userId).filter((u) => u !== req.user!.id), skipped ? 'series_cancelled' : 'series_restored', { story: story.name, title: s.title, when: formatWhen(date, s.time), link: `/board/${s.storyId}?tab=dates` });
  publishToStory(s.storyId, { type: 'polls', storyId: s.storyId });
  res.json({ series: await toDto(updated, req.user!.id, mem) });
});

const formatWhen = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit' })}, ${time} Uhr`;
};

/** Erinnerung am Vortag (ca. 24 h vorher) für den nächsten, nicht abgesagten Termin – mit Stand der Zusagen */
export async function sendSeriesReminders(now = new Date()) {
  const list = await prisma.gameSeries.findMany({ where: { active: true }, include: { story: { select: { name: true, archived: true } } } });
  let sent = 0;
  for (const s of list) {
    if (s.story.archived) continue;
    const [date] = seriesDates(s.startDate, s.intervalWeeks, 1, now);
    if (!date || s.remindedFor === date || skippedOf(s).includes(date)) continue;
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = s.time.split(':').map(Number);
    const start = new Date(y, m - 1, d, hh, mm);
    if (start <= now || start.getTime() - now.getTime() > 24 * 3600_000) continue;
    const rsvps = await prisma.seriesRsvp.findMany({ where: { seriesId: s.id, date } });
    const yes = rsvps.filter((r) => r.status === 'yes').length;
    const no = rsvps.filter((r) => r.status === 'no').length;
    const mem = await members(s.storyId);
    await notifyUsers(mem.map((x) => x.userId), 'series_reminder', { story: s.story.name, title: s.title, when: formatWhen(date, s.time), yes: String(yes), no: String(no), link: `/board/${s.storyId}?tab=dates` });
    await prisma.gameSeries.update({ where: { id: s.id }, data: { remindedFor: date } });
    sent++;
  }
  if (sent) logger.info(`${sent} Spielabend-Erinnerungen verschickt.`);
  return sent;
}
