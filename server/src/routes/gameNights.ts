import { Router, type Request } from 'express';
import type { GameNight } from '@prisma/client';
import { GAME_NIGHT_MAX_HOURS, gameNightStartSchema, gameNightUpdateSchema, recapForDisplay, seriesDates, type GameNightDto, type GameNightPrepareDto, type RsvpStatus } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { currentGameNight, presentIds } from '../lib/gameNight';
import { setDisplayState } from './display';
import { planDto } from './storyTools';

/** Spielabend starten und beenden (DM): Anwesenheit, Rückblick auf der Tisch-Anzeige, erster offener Schritt im Ablauf */
export const gameNightsRouter = Router();
gameNightsRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story, dm: role === 'dm' };
}

async function toDto(n: GameNight): Promise<GameNightDto> {
  const users = await prisma.user.findMany({ where: { id: { in: presentIds(n) } }, select: { id: true, username: true }, orderBy: { username: 'asc' } });
  return { id: n.id, storyId: n.storyId, title: n.title, startedAt: n.startedAt.toISOString(), endedAt: n.endedAt?.toISOString() ?? null, present: users.map((u) => ({ userId: u.id, username: u.username })) };
}

/** nur Mitglieder der Geschichte können anwesend sein */
async function onlyMembers(storyId: string, ids: string[]) {
  const list = await prisma.storyMember.findMany({ where: { storyId, userId: { in: ids } }, select: { userId: true } });
  return JSON.stringify(list.map((m) => m.userId));
}

gameNightsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const { dm } = await access(req, storyId);
  const n = await currentGameNight(storyId);
  res.json({ night: n ? await toDto(n) : null, canManage: dm });
});

/** heutiger Termin (Serie oder festgelegte Abstimmung) mit den Antworten der Mitglieder */
async function todaysSession(storyId: string): Promise<{ title: string; answers: Map<string, RsvpStatus> }> {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const s of await prisma.gameSeries.findMany({ where: { storyId, active: true }, orderBy: { createdAt: 'asc' } })) {
    if (seriesDates(s.startDate, s.intervalWeeks, 1, now)[0] !== today || s.skipped.includes(today)) continue;
    const rsvps = await prisma.seriesRsvp.findMany({ where: { seriesId: s.id, date: today } });
    return { title: s.title, answers: new Map(rsvps.map((r) => [r.userId, r.status as RsvpStatus])) };
  }
  const polls = await prisma.sessionPoll.findMany({ where: { storyId, status: 'decided', decidedOptionId: { not: null } }, include: { options: { include: { votes: true } } } });
  for (const p of polls) {
    const opt = p.options.find((o) => o.id === p.decidedOptionId);
    if (!opt || Math.abs(opt.startsAt.getTime() - now.getTime()) > 12 * 3600_000) continue;
    return { title: p.title, answers: new Map(opt.votes.map((v) => [v.userId, v.answer as RsvpStatus])) };
  }
  return { title: '', answers: new Map() };
}

const lastRecap = (storyId: string) => prisma.boardPost.findFirst({ where: { storyId, category: 'sessions', deletedAt: null }, orderBy: { createdAt: 'desc' } });

/** Vorschlag für den Start-Dialog */
gameNightsRouter.get('/stories/:storyId/prepare', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const [members, characters, session, recap, plans] = await Promise.all([
    prisma.storyMember.findMany({ where: { storyId }, include: { user: { select: { username: true } } } }),
    prisma.character.findMany({ where: { storyId }, select: { name: true, userId: true }, orderBy: { name: 'asc' } }),
    todaysSession(storyId),
    lastRecap(storyId),
    prisma.sessionPlan.findMany({ where: { storyId }, orderBy: { updatedAt: 'desc' } }),
  ]);
  const out: GameNightPrepareDto = {
    title: session.title,
    members: members
      .map((m) => {
        const rsvp = session.answers.get(m.userId) ?? null;
        return { userId: m.userId, username: m.user.username, role: m.role === 'dm' ? ('dm' as const) : ('player' as const), characters: characters.filter((c) => c.userId === m.userId && c.name).map((c) => c.name), rsvp, present: rsvp !== 'no' && rsvp !== 'maybe' };
      })
      .sort((a, b) => (a.role === b.role ? a.username.localeCompare(b.username, 'de') : a.role === 'dm' ? 1 : -1)),
    recap: recap ? { id: recap.id, title: recap.title, date: recap.createdAt.toISOString(), text: recapForDisplay(recap.body).slice(0, 600) } : null,
    plans: plans.map((p) => {
      const { steps } = planDto(p);
      return { id: p.id, title: p.title, open: steps.filter((s) => !s.done).length, total: steps.length };
    }),
  };
  res.json(out);
});

gameNightsRouter.post('/stories/:storyId/start', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const input = validate(gameNightStartSchema, req.body);
  if (await currentGameNight(story.id)) throw conflict('game_night_running', 'A game night is already running');
  const plan = input.planId ? await prisma.sessionPlan.findFirst({ where: { id: input.planId, storyId: story.id } }) : null;
  if (input.planId && !plan) throw notFound();
  // vergessene Abende abschließen, damit sie nicht offen stehen bleiben
  for (const old of await prisma.gameNight.findMany({ where: { storyId: story.id, endedAt: null } })) {
    await prisma.gameNight.update({ where: { id: old.id }, data: { endedAt: new Date(old.startedAt.getTime() + GAME_NIGHT_MAX_HOURS * 3600_000) } });
  }
  const night = await prisma.gameNight.create({ data: { storyId: story.id, title: input.title, present: await onlyMembers(story.id, input.present), planId: plan?.id ?? null } });
  if (input.showRecap) {
    const recap = await lastRecap(story.id);
    if (recap) await setDisplayState(story, { kind: 'recap', id: recap.id });
  }
  // Ablauf auf den ersten offenen Schritt stellen (alle erledigt: Stand bleibt)
  let started = plan;
  if (plan) {
    const first = planDto(plan).steps.findIndex((s) => !s.done);
    started = await prisma.sessionPlan.update({ where: { id: plan.id }, data: { current: first >= 0 ? first : plan.current } });
    publishToStory(story.id, { type: 'plans', storyId: story.id }, 'dm');
  }
  publishToStory(story.id, { type: 'game_night', storyId: story.id });
  res.status(201).json({ night: await toDto(night), plan: started ? planDto(started) : null });
});

async function load(req: Request) {
  const n = await prisma.gameNight.findUnique({ where: { id: String(req.params.id) } });
  if (!n) throw notFound();
  await access(req, n.storyId, true);
  return n;
}

/** Anwesenheit ändern (jemand kommt später oder geht früher) */
gameNightsRouter.put('/:id', async (req, res) => {
  const n = await load(req);
  const { present } = validate(gameNightUpdateSchema, req.body);
  const updated = await prisma.gameNight.update({ where: { id: n.id }, data: { present: await onlyMembers(n.storyId, present) } });
  publishToStory(n.storyId, { type: 'game_night', storyId: n.storyId });
  res.json({ night: await toDto(updated) });
});

gameNightsRouter.post('/:id/end', async (req, res) => {
  const n = await load(req);
  const updated = n.endedAt ? n : await prisma.gameNight.update({ where: { id: n.id }, data: { endedAt: new Date() } });
  publishToStory(n.storyId, { type: 'game_night', storyId: n.storyId });
  res.json({ night: await toDto(updated) });
});
