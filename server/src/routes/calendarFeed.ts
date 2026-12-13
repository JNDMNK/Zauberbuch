import { Router, type Request } from 'express';
import { randomBytes } from 'node:crypto';
import { buildIcs, seriesDates, type CalendarFeedDto, type IcsEvent } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';

/**
 * Kalender-Abo je Geschichte (iCal): Jeder Benutzer legt sich einen geheimen Link an, den Kalender-Apps
 * (Google, Apple, Outlook, Thunderbird) abonnieren. Der Link funktioniert ohne Anmeldung, nur solange der Benutzer
 * Mitglied der Geschichte ist, und lässt sich jederzeit neu erzeugen (alter Link ungültig) oder löschen.
 */
export const calendarFeedRouter = Router();

const SESSION_MINUTES = 240;
const pathOf = (token: string) => `/api/calendar-feed/${token}.ics`;

async function member(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true } });
  if (!story || !(await storyRole(req.user!, storyId))) throw notFound('story_not_found', 'Story not found');
  return story;
}

calendarFeedRouter.get('/stories/:storyId', requireAuth, async (req, res) => {
  const story = await member(req, String(req.params.storyId));
  const feed = await prisma.calendarFeed.findUnique({ where: { userId_storyId: { userId: req.user!.id, storyId: story.id } } });
  res.json({ path: feed ? pathOf(feed.token) : null } satisfies CalendarFeedDto);
});

/** anlegen bzw. neu erzeugen (der alte Link wird ungültig) */
calendarFeedRouter.post('/stories/:storyId', requireAuth, async (req, res) => {
  const story = await member(req, String(req.params.storyId));
  const token = randomBytes(24).toString('base64url');
  await prisma.calendarFeed.upsert({ where: { userId_storyId: { userId: req.user!.id, storyId: story.id } }, create: { userId: req.user!.id, storyId: story.id, token }, update: { token } });
  res.json({ path: pathOf(token) } satisfies CalendarFeedDto);
});

calendarFeedRouter.delete('/stories/:storyId', requireAuth, async (req, res) => {
  const story = await member(req, String(req.params.storyId));
  await prisma.calendarFeed.deleteMany({ where: { userId: req.user!.id, storyId: story.id } });
  res.json({ path: null } satisfies CalendarFeedDto);
});

/** Termine einer Geschichte als iCal-Ereignisse (8 Wochen zurück, ein halbes Jahr voraus) */
export async function storyIcsEvents(storyId: string, now = new Date()): Promise<IcsEvent[]> {
  const events: IcsEvent[] = [];
  const from = new Date(now.getTime() - 56 * 86_400_000);
  const until = new Date(now.getTime() + 183 * 86_400_000);
  const series = await prisma.gameSeries.findMany({ where: { storyId, active: true } });
  for (const s of series) {
    let skipped: string[] = [];
    try {
      const v = JSON.parse(s.skipped);
      skipped = Array.isArray(v) ? v : [];
    } catch {
      /* leer */
    }
    const count = Math.ceil((until.getTime() - from.getTime()) / (s.intervalWeeks * 7 * 86_400_000)) + 1;
    for (const date of seriesDates(s.startDate, s.intervalWeeks, Math.min(200, count), from)) {
      events.push({ uid: `series-${s.id}-${date}@zauberbuch`, title: s.title, location: s.location, localDate: date, localTime: s.time, durationMinutes: SESSION_MINUTES, cancelled: skipped.includes(date) });
    }
  }
  const polls = await prisma.sessionPoll.findMany({ where: { storyId, status: 'decided', decidedOptionId: { not: null } }, include: { options: true } });
  for (const p of polls) {
    const opt = p.options.find((o) => o.id === p.decidedOptionId);
    if (!opt || opt.startsAt < from || opt.startsAt > until) continue;
    events.push({ uid: `poll-${p.id}@zauberbuch`, title: p.title, description: p.note, start: opt.startsAt, durationMinutes: SESSION_MINUTES });
  }
  return events;
}

/** öffentlich (Kalender-Apps): /api/calendar-feed/<token>.ics */
calendarFeedRouter.get('/:file', async (req, res) => {
  const m = /^([A-Za-z0-9_-]{20,64})\.ics$/.exec(String(req.params.file));
  if (!m) throw notFound();
  const feed = await prisma.calendarFeed.findUnique({ where: { token: m[1] }, include: { story: { select: { name: true } } } });
  // nur solange der Benutzer Mitglied ist (oder Admin)
  const user = feed ? await prisma.user.findUnique({ where: { id: feed.userId }, select: { id: true, role: true } }) : null;
  if (!feed || !user || !(await storyRole(user, feed.storyId))) throw notFound();
  const ics = buildIcs(feed.story.name, await storyIcsEvents(feed.storyId));
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="zauberbuch.ics"');
  res.setHeader('Cache-Control', 'private, max-age=900');
  res.send(ics);
});
