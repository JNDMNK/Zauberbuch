import { Router, type Request } from 'express';
import type { Quest } from '@prisma/client';
import { questInputSchema, questUpdateSchema, type QuestDto, type QuestStatus } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { notifyUsers } from '../lib/notifications';

/** Quest-Übersicht: DMs pflegen Aufträge, Spieler sehen freigegebene; Fristen erscheinen im Kampagnenkalender */
export const questsRouter = Router();
questsRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, name: true, archived: true, members: { select: { userId: true } } } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story, dm: role === 'dm' };
}

/** Namen der NSCs, die der Betrachter sieht (DM: alle DM-Einträge, Spieler: freigegebene) */
async function npcNames(storyId: string, dm: boolean) {
  const npcs = await prisma.storyNpc.findMany({ where: { storyId, ownerId: null, ...(dm ? {} : { revealed: true }) }, select: { id: true, name: true } });
  return new Map(npcs.map((n) => [n.id, n.name]));
}

const toDto = (q: Quest, names: Map<string, string>): QuestDto => ({
  id: q.id,
  title: q.title,
  description: q.description,
  giverNpcId: q.giverNpcId && names.has(q.giverNpcId) ? q.giverNpcId : null,
  giver: (q.giverNpcId && names.get(q.giverNpcId)) || q.giver,
  reward: q.reward,
  status: q.status as QuestStatus,
  due: q.dueYear !== null && q.dueMonth !== null && q.dueDay !== null ? { year: q.dueYear, month: q.dueMonth, day: q.dueDay } : null,
  public: q.public,
  createdAt: q.createdAt.toISOString(),
  updatedAt: q.updatedAt.toISOString(),
});

const ORDER: Record<string, number> = { active: 0, open: 1, done: 2, failed: 3 };

questsRouter.get('/stories/:storyId', async (req, res) => {
  const { story, dm } = await access(req, String(req.params.storyId));
  const [quests, names] = await Promise.all([prisma.quest.findMany({ where: { storyId: story.id, ...(dm ? {} : { public: true }) }, orderBy: { updatedAt: 'desc' } }), npcNames(story.id, dm)]);
  quests.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
  res.json({ quests: quests.map((q) => toDto(q, names)), canManage: dm, npcs: dm ? [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) : [] });
});

function dueData(due: { year: number; month: number; day: number } | null | undefined) {
  if (due === undefined) return {};
  return due ? { dueYear: due.year, dueMonth: due.month, dueDay: due.day } : { dueYear: null, dueMonth: null, dueDay: null };
}

async function checkNpc(storyId: string, npcId: string | null | undefined) {
  if (!npcId) return;
  if (!(await prisma.storyNpc.findFirst({ where: { id: npcId, storyId, ownerId: null } }))) throw badRequest('npc_not_found', 'NPC not found');
}

async function announce(story: { id: string; name: string; members: { userId: string }[] }, by: { id: string; username: string }, q: Quest) {
  await notifyUsers(
    story.members.map((m) => m.userId).filter((id) => id !== by.id),
    'quest_new',
    { dm: by.username, quest: q.title, story: story.name, link: `/board/${story.id}?tab=quests` },
  );
}

questsRouter.post('/stories/:storyId', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const { due, ...input } = validate(questInputSchema, req.body);
  await checkNpc(story.id, input.giverNpcId);
  const q = await prisma.quest.create({ data: { ...input, ...dueData(due), storyId: story.id } });
  if (q.public) await announce(story, req.user!, q);
  publishToStory(story.id, { type: 'quests', storyId: story.id });
  publishToStory(story.id, { type: 'calendar', storyId: story.id });
  res.status(201).json({ quest: toDto(q, await npcNames(story.id, true)) });
});

async function loadQuest(req: Request) {
  const q = await prisma.quest.findUnique({ where: { id: String(req.params.id) } });
  if (!q) throw notFound();
  const { story } = await access(req, q.storyId, true);
  return { q, story };
}

questsRouter.put('/:id', async (req, res) => {
  const { q, story } = await loadQuest(req);
  const { due, ...input } = validate(questUpdateSchema, req.body);
  await checkNpc(story.id, input.giverNpcId);
  const updated = await prisma.quest.update({ where: { id: q.id }, data: { ...input, ...dueData(due) } });
  if (!q.public && updated.public) await announce(story, req.user!, updated);
  publishToStory(story.id, { type: 'quests', storyId: story.id });
  publishToStory(story.id, { type: 'calendar', storyId: story.id });
  res.json({ quest: toDto(updated, await npcNames(story.id, true)) });
});

questsRouter.delete('/:id', async (req, res) => {
  const { q, story } = await loadQuest(req);
  await prisma.quest.delete({ where: { id: q.id } });
  publishToStory(story.id, { type: 'quests', storyId: story.id });
  publishToStory(story.id, { type: 'calendar', storyId: story.id });
  res.status(204).end();
});
