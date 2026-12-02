import { Router, type Request } from 'express';
import type { PollOption, PollVote, SessionPoll, User } from '@prisma/client';
import { boardSearchText, pollInputSchema, pollVoteSchema, type PollAnswer, type PollDto } from '@zauberbuch/shared';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { sendSeriesReminders } from './series';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { notifyUsers } from '../lib/notifications';

/**
 * Terminabstimmung je Geschichte (Infotafel → Termine). Die DMs der Geschichte schlagen Termine vor, alle
 * Mitglieder stimmen mit ja / vielleicht / nein ab, ein DM legt den Termin fest. Dann entsteht ein Beitrag auf der
 * Infotafel, alle werden benachrichtigt, und 24 Stunden vorher kommt eine Erinnerung.
 */
export const pollsRouter = Router();
pollsRouter.use(requireAuth);

type PollFull = SessionPoll & { createdBy: Pick<User, 'username'> | null; options: (PollOption & { votes: (PollVote & { user: Pick<User, 'id' | 'username'> })[] })[] };
const include = {
  createdBy: { select: { username: true } },
  options: { orderBy: { startsAt: 'asc' }, include: { votes: { include: { user: { select: { id: true, username: true } } } } } },
} as const;

const toDto = (p: PollFull): PollDto => ({
  id: p.id,
  storyId: p.storyId,
  title: p.title,
  note: p.note,
  status: p.status as PollDto['status'],
  decidedOptionId: p.decidedOptionId,
  createdBy: p.createdBy?.username ?? null,
  createdAt: p.createdAt.toISOString(),
  options: p.options.map((o) => ({ id: o.id, startsAt: o.startsAt.toISOString(), votes: o.votes.map((v) => ({ userId: v.user.id, username: v.user.username, answer: v.answer as PollAnswer })) })),
});

async function role(req: Request, storyId: string) {
  const r = await storyRole(req.user!, storyId);
  if (!r) throw notFound('story_not_found', 'Story not found');
  return r;
}

async function loadPoll(req: Request) {
  const poll = await prisma.sessionPoll.findUnique({ where: { id: String(req.params.id) }, include });
  if (!poll) throw notFound('poll_not_found', 'Poll not found');
  const r = await role(req, poll.storyId);
  return { poll, isDm: r === 'dm' };
}

const memberIds = async (storyId: string) => (await prisma.storyMember.findMany({ where: { storyId }, select: { userId: true } })).map((m) => m.userId);

/** Datum für Beitrag/Benachrichtigung in der Sprache dessen, der festlegt */
const formatDate = (d: Date, lang = 'de') => d.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: process.env.TZ || 'Europe/Berlin' });

pollsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const r = await role(req, storyId);
  const polls = await prisma.sessionPoll.findMany({ where: { storyId }, include, orderBy: { createdAt: 'desc' }, take: 50 });
  res.json({ polls: polls.map(toDto), canManage: r === 'dm' });
});

pollsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  if ((await role(req, storyId)) !== 'dm') throw forbidden();
  const input = validate(pollInputSchema, req.body);
  const times = [...new Set(input.options.map((o) => new Date(o).toISOString()))];
  const poll = await prisma.sessionPoll.create({
    data: { storyId, title: input.title, note: input.note, createdById: req.user!.id, options: { create: times.map((t) => ({ startsAt: new Date(t) })) } },
    include,
  });
  const story = await prisma.story.findUniqueOrThrow({ where: { id: storyId }, select: { name: true } });
  await notifyUsers((await memberIds(storyId)).filter((id) => id !== req.user!.id), 'session_poll', { author: req.user!.username, story: story.name, title: input.title, link: `/board/${storyId}?tab=dates` });
  publishToStory(storyId, { type: 'polls', storyId });
  res.status(201).json({ poll: toDto(poll) });
});

/** Eigene Stimmen setzen: { optionId: yes | maybe | no | null (zurücknehmen) } */
pollsRouter.put('/:id/votes', async (req, res) => {
  const { poll } = await loadPoll(req);
  if (poll.status !== 'open') throw conflict('poll_closed', 'Poll is closed');
  const { votes } = validate(pollVoteSchema, req.body);
  const valid = new Set(poll.options.map((o) => o.id));
  for (const [optionId, answer] of Object.entries(votes)) {
    if (!valid.has(optionId)) continue;
    const key = { optionId_userId: { optionId, userId: req.user!.id } };
    if (answer === null) await prisma.pollVote.deleteMany({ where: { optionId, userId: req.user!.id } });
    else await prisma.pollVote.upsert({ where: key, create: { optionId, userId: req.user!.id, answer }, update: { answer } });
  }
  publishToStory(poll.storyId, { type: 'polls', storyId: poll.storyId });
  res.json({ poll: toDto((await prisma.sessionPoll.findUniqueOrThrow({ where: { id: poll.id }, include }))) });
});

/** Termin festlegen: Beitrag auf der Infotafel, Benachrichtigung an alle Mitglieder */
pollsRouter.post('/:id/decide', async (req, res) => {
  const { poll, isDm } = await loadPoll(req);
  if (!isDm) throw forbidden();
  const { optionId } = validate(z.object({ optionId: z.string().min(1).max(64) }), req.body);
  const option = poll.options.find((o) => o.id === optionId);
  if (!option) throw badRequest('poll_option_invalid', 'Option not found');
  await prisma.sessionPoll.update({ where: { id: poll.id }, data: { status: 'decided', decidedOptionId: option.id, remindedAt: null } });
  const story = await prisma.story.findUniqueOrThrow({ where: { id: poll.storyId }, select: { name: true } });
  const en = req.user!.language === 'en';
  const when = formatDate(option.startsAt, req.user!.language);
  const yes = option.votes.filter((v) => v.answer === 'yes').map((v) => v.user.username);
  const maybe = option.votes.filter((v) => v.answer === 'maybe').map((v) => v.user.username);
  const body = [`**${when}**`, poll.note, yes.length ? `${en ? 'Attending' : 'Zugesagt'}: ${yes.join(', ')}` : '', maybe.length ? `${en ? 'Maybe' : 'Vielleicht'}: ${maybe.join(', ')}` : ''].filter(Boolean).join('\n\n');
  const title = `${en ? 'Session' : 'Termin'}: ${poll.title}`;
  await prisma.boardPost.create({ data: { storyId: poll.storyId, authorId: req.user!.id, title, body, category: 'dates', searchText: boardSearchText(title, body) } });
  await notifyUsers((await memberIds(poll.storyId)).filter((id) => id !== req.user!.id), 'session_scheduled', { author: req.user!.username, story: story.name, title: poll.title, when, link: `/board/${poll.storyId}?tab=dates` });
  publishToStory(poll.storyId, { type: 'polls', storyId: poll.storyId });
  publishToStory(poll.storyId, { type: 'board', storyId: poll.storyId });
  res.json({ poll: toDto(await prisma.sessionPoll.findUniqueOrThrow({ where: { id: poll.id }, include })) });
});

/** Wieder öffnen (Festlegung zurücknehmen) bzw. absagen */
pollsRouter.post('/:id/status', async (req, res) => {
  const { poll, isDm } = await loadPoll(req);
  if (!isDm) throw forbidden();
  const { status } = validate(z.object({ status: z.enum(['open', 'cancelled']) }), req.body);
  await prisma.sessionPoll.update({ where: { id: poll.id }, data: { status, decidedOptionId: null, remindedAt: null } });
  publishToStory(poll.storyId, { type: 'polls', storyId: poll.storyId });
  res.json({ poll: toDto(await prisma.sessionPoll.findUniqueOrThrow({ where: { id: poll.id }, include })) });
});

pollsRouter.delete('/:id', async (req, res) => {
  const { poll, isDm } = await loadPoll(req);
  if (!isDm) throw forbidden();
  await prisma.sessionPoll.delete({ where: { id: poll.id } });
  publishToStory(poll.storyId, { type: 'polls', storyId: poll.storyId });
  res.status(204).end();
});

/** Erinnerung 24 Stunden vor festgelegten Terminen (einmal je Termin) */
export async function sendPollReminders(now = new Date()) {
  const soon = new Date(now.getTime() + 24 * 3600_000);
  const due = await prisma.sessionPoll.findMany({ where: { status: 'decided', remindedAt: null, decidedOptionId: { not: null } }, include: { options: true, story: { select: { name: true } } } });
  let sent = 0;
  for (const p of due) {
    const option = p.options.find((o) => o.id === p.decidedOptionId);
    if (!option || option.startsAt <= now || option.startsAt > soon) continue;
    await notifyUsers(await memberIds(p.storyId), 'session_reminder', { story: p.story.name, title: p.title, when: formatDate(option.startsAt), link: `/board/${p.storyId}?tab=dates` });
    await prisma.sessionPoll.update({ where: { id: p.id }, data: { remindedAt: now } });
    sent++;
  }
  if (sent) logger.info(`${sent} Terminerinnerungen verschickt.`);
  return sent;
}

export function startPollReminders() {
  setInterval(() => void sendSeriesReminders().catch((err) => logger.error(`Spielabend-Erinnerung fehlgeschlagen: ${(err as Error).message}`)), 10 * 60 * 1000).unref();
  setInterval(() => void sendPollReminders().catch((err) => logger.error(`Terminerinnerung fehlgeschlagen: ${(err as Error).message}`)), 10 * 60 * 1000).unref();
}
