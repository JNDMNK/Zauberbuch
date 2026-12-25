import { Router, type Request } from 'express';
import type { Quest, QuestBoard, QuestResponse, StoryMap } from '@prisma/client';
import {
  questBoardInputSchema,
  questBoardUpdateSchema,
  questInputSchema,
  questOfferSchema,
  questRespondSchema,
  questRewardSchema,
  characterSheetSchema,
  questUpdateSchema,
  type LetterKind,
  type MapBoardViewDto,
  type QuestBoardDto,
  type QuestDto,
  type QuestStatus,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { notifyUsers } from '../lib/notifications';
import { distributeLoot } from './party';
import { lettersOnBoard, openMapBoard, readsBoard } from './maps';

/**
 * Quests: DMs pflegen Aufträge (auch als Entwurf) und bieten sie an – über ein schwarzes Brett (sichtbar, solange es
 * offen ist), als Auftrag an alle oder geheim an einen Charakter, optional mit Frist. Jeder Spieler nimmt für sich an
 * oder lehnt ab (mit Begründung für den DM). Fristen erscheinen im Kampagnenkalender.
 */
export const questsRouter = Router();
questsRouter.use(requireAuth);

type StoryInfo = { id: string; name: string; archived: boolean; members: { userId: string; role: string }[] };

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, name: true, archived: true, members: { select: { userId: true, role: true } } } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story: story as StoryInfo, dm: role === 'dm' };
}

/** Namen der NPCs, die der Betrachter sieht (DM: alle DM-Einträge, Spieler: freigegebene) */
async function npcNames(storyId: string, dm: boolean) {
  const npcs = await prisma.storyNpc.findMany({ where: { storyId, ownerId: null, ...(dm ? {} : { revealed: true }) }, select: { id: true, name: true } });
  return new Map(npcs.map((n) => [n.id, n.name]));
}

type GameDay = { year: number; month: number; day: number };
const untilOf = (q: Quest): GameDay | null => (q.offerUntilYear !== null && q.offerUntilMonth !== null && q.offerUntilDay !== null ? { year: q.offerUntilYear, month: q.offerUntilMonth, day: q.offerUntilDay } : null);
const after = (a: GameDay, b: GameDay) => a.year - b.year || a.month - b.month || a.day - b.day;

/** Heutiges Datum der Spielwelt (für Fristen); ohne Kalender verfallen Angebote nicht */
export async function gameToday(storyId: string): Promise<GameDay | null> {
  const c = await prisma.storyCalendar.findUnique({ where: { storyId }, select: { year: true, month: true, day: true } });
  return c ? { year: c.year, month: c.month, day: c.day } : null;
}

export type FullQuest = Quest & { board: QuestBoard | null; responses: QuestResponse[] };

/** Läuft für diese Quest gerade ein Angebot? */
function offerState(q: FullQuest, today: GameDay | null): QuestDto['offer'] {
  if (q.draft || q.status === 'done' || q.status === 'failed') return null;
  if (q.offered) {
    const until = untilOf(q);
    return { kind: 'direct', open: !(until && today && after(today, until) > 0), until };
  }
  if (q.board) return { kind: 'board', open: q.board.open, until: null };
  return null;
}

/** Kontext des Betrachters: eigene/mitbearbeitete Charaktere und Namen für Antworten */
export async function viewerContext(userId: string) {
  const [own, edit] = await Promise.all([
    prisma.character.findMany({ where: { userId }, select: { id: true } }),
    prisma.characterEditor.findMany({ where: { userId }, select: { characterId: true } }),
  ]);
  return new Set([...own.map((c) => c.id), ...edit.map((e) => e.characterId)]);
}

/** Sieht ein Spieler diese Quest? (DMs sehen alles) */
export function visibleFor(q: FullQuest, userId: string, myChars: Set<string>, today: GameDay | null) {
  if (q.draft) return false;
  if (q.offerCharacterId && !myChars.has(q.offerCharacterId)) return false;
  const mine = q.responses.find((r) => r.userId === userId);
  if (mine?.accepted) return true;
  const offer = offerState(q, today);
  if (offer?.open && !mine) return true;
  // Quests ohne Angebot: wie bisher über „für Spieler sichtbar“; angebotene erst, wenn jemand angenommen hat
  if (!q.offeredAt && !q.boardId) return q.public;
  return q.public && q.responses.some((r) => r.accepted);
}

async function namesFor(responses: QuestResponse[], extraCharIds: string[] = []) {
  const charIds = [...new Set([...responses.map((r) => r.characterId).filter((x): x is string => !!x), ...extraCharIds])];
  const userIds = [...new Set(responses.map((r) => r.userId))];
  const [chars, users] = await Promise.all([
    charIds.length ? prisma.character.findMany({ where: { id: { in: charIds } }, select: { id: true, name: true, data: true } }) : [],
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true } }) : [],
  ]);
  const charName = new Map(
    chars.map((c) => {
      try {
        return [c.id, (JSON.parse(c.data) as { identity?: { name?: string } }).identity?.name || c.name];
      } catch {
        return [c.id, c.name];
      }
    }),
  );
  return { charName, userName: new Map(users.map((u) => [u.id, u.username])) };
}

async function toDtos(quests: FullQuest[], dm: boolean, userId: string, storyId: string): Promise<QuestDto[]> {
  const [names, today] = await Promise.all([npcNames(storyId, dm), gameToday(storyId)]);
  const all = quests.flatMap((q) => q.responses);
  const { charName, userName } = await namesFor(all, quests.map((q) => q.offerCharacterId).filter((x): x is string => !!x));
  const label = (r: QuestResponse) => (r.characterId && charName.get(r.characterId)) || userName.get(r.userId) || '?';
  return quests.map((q) => {
    const mine = q.responses.find((r) => r.userId === userId);
    return {
      id: q.id,
      title: q.title,
      description: q.description,
      giverNpcId: q.giverNpcId && names.has(q.giverNpcId) ? q.giverNpcId : null,
      giver: (q.giverNpcId && names.get(q.giverNpcId)) || q.giver,
      reward: q.reward,
      status: q.status as QuestStatus,
      due: q.dueYear !== null && q.dueMonth !== null && q.dueDay !== null ? { year: q.dueYear, month: q.dueMonth, day: q.dueDay } : null,
      public: q.public,
      draft: q.draft,
      boardId: dm || q.board?.open ? q.boardId : null,
      offer: offerState(q, today),
      secretFor: q.offerCharacterId ? (charName.get(q.offerCharacterId) ?? '?') : null,
      myResponse: mine ? (mine.accepted ? 'accepted' : 'declined') : null,
      participants: q.responses.filter((r) => r.accepted).map(label),
      responses: dm ? q.responses.map((r) => ({ name: label(r), accepted: r.accepted, reason: r.reason, at: r.createdAt.toISOString() })) : [],
      participantCharacterIds: dm ? q.responses.filter((r) => r.accepted && r.characterId).map((r) => r.characterId!) : [],
      objectives: jsonArr<{ id: string; text: string; done: boolean }>(q.objectives),
      nextQuestId: dm ? q.nextQuestId : null,
      reputation: dm ? jsonArr<{ factionId: string; delta: number }>(q.reputation) : [],
      doneOn: q.doneYear !== null && q.doneMonth !== null && q.doneDay !== null ? { year: q.doneYear, month: q.doneMonth, day: q.doneDay } : null,
      createdAt: q.createdAt.toISOString(),
      updatedAt: q.updatedAt.toISOString(),
    };
  });
}

const ORDER: Record<string, number> = { active: 0, open: 1, done: 2, failed: 3 };
const jsonArr = <T,>(raw: string): T[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};
const include = { board: true, responses: { orderBy: { createdAt: 'asc' as const } } };

const boardDto = (b: QuestBoard): QuestBoardDto => ({ id: b.id, name: b.name, description: b.description, open: b.open });

questsRouter.get('/stories/:storyId', async (req, res) => {
  const { story, dm } = await access(req, String(req.params.storyId));
  const [all, boards, today, myChars] = await Promise.all([
    prisma.quest.findMany({ where: { storyId: story.id }, include, orderBy: { updatedAt: 'desc' } }),
    prisma.questBoard.findMany({ where: { storyId: story.id, ...(dm ? {} : { open: true }) }, orderBy: { createdAt: 'asc' } }),
    gameToday(story.id),
    viewerContext(req.user!.id),
  ]);
  const quests = dm ? all : all.filter((q) => visibleFor(q, req.user!.id, myChars, today));
  quests.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
  const names = dm ? await npcNames(story.id, true) : null;
  // Charaktere der Geschichte für geheime Aufträge (DM)
  const characters = dm ? await prisma.character.findMany({ where: { storyId: story.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  res.json({
    quests: await toDtos(quests, dm, req.user!.id, story.id),
    boards: boards.map(boardDto),
    canManage: dm,
    npcs: names ? [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) : [],
    characters,
    today,
  });
});

/** JSON-Felder (Teilziele, Ruf) für die Datenbank */
function jsonData(input: { objectives?: unknown[]; reputation?: unknown[] }) {
  const { objectives, reputation } = input;
  return { ...(objectives !== undefined ? { objectives: JSON.stringify(objectives) } : {}), ...(reputation !== undefined ? { reputation: JSON.stringify(reputation) } : {}) };
}
async function checkNext(storyId: string, nextId: string | null | undefined, selfId?: string) {
  if (!nextId) return;
  if (nextId === selfId || !(await prisma.quest.findFirst({ where: { id: nextId, storyId } }))) throw badRequest('quest_not_found', 'Follow-up quest not found');
}

function dueData(due: { year: number; month: number; day: number } | null | undefined) {
  if (due === undefined) return {};
  return due ? { dueYear: due.year, dueMonth: due.month, dueDay: due.day } : { dueYear: null, dueMonth: null, dueDay: null };
}

async function checkNpc(storyId: string, npcId: string | null | undefined) {
  if (!npcId) return;
  if (!(await prisma.storyNpc.findFirst({ where: { id: npcId, storyId, ownerId: null } }))) throw badRequest('npc_not_found', 'NPC not found');
}
async function checkBoard(storyId: string, boardId: string | null | undefined) {
  if (!boardId) return;
  if (!(await prisma.questBoard.findFirst({ where: { id: boardId, storyId } }))) throw badRequest('board_not_found', 'Board not found');
}

const players = (story: StoryInfo, by: string) => story.members.filter((m) => m.userId !== by).map((m) => m.userId);

/** Besitzer und Mitbearbeiter eines Charakters */
async function charUsers(characterId: string) {
  const c = await prisma.character.findUnique({ where: { id: characterId }, select: { userId: true, editors: { select: { userId: true } } } });
  return c ? [c.userId, ...c.editors.map((e) => e.userId)] : [];
}

async function announce(story: StoryInfo, by: { id: string; username: string }, q: Quest) {
  await notifyUsers(players(story, by.id), 'quest_new', { dm: by.username, quest: q.title, story: story.name, link: `/board/${story.id}?tab=quests` });
}

const changed = (storyId: string) => {
  publishToStory(storyId, { type: 'quests', storyId });
  publishToStory(storyId, { type: 'calendar', storyId });
};

async function respondDto(req: Request, storyId: string, id: string, dm: boolean) {
  const q = await prisma.quest.findUniqueOrThrow({ where: { id }, include });
  return (await toDtos([q], dm, req.user!.id, storyId))[0];
}

questsRouter.post('/stories/:storyId', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const { due, objectives, reputation, ...input } = validate(questInputSchema, req.body);
  await checkNpc(story.id, input.giverNpcId);
  await checkBoard(story.id, input.boardId);
  await checkNext(story.id, input.nextQuestId);
  const q = await prisma.quest.create({ data: { ...input, ...jsonData({ objectives, reputation }), ...dueData(due), storyId: story.id } });
  // „Neue Quest“ nur für sofort sichtbare Quests ohne Angebot
  if (q.public && !q.draft && !q.boardId) await announce(story, req.user!, q);
  changed(story.id);
  res.status(201).json({ quest: await respondDto(req, story.id, q.id, true) });
});

async function loadQuest(req: Request, manage = true) {
  const q = await prisma.quest.findUnique({ where: { id: String(req.params.id) }, include });
  if (!q) throw notFound();
  const ctx = await access(req, q.storyId, manage);
  return { q, ...ctx };
}

questsRouter.put('/:id', async (req, res) => {
  const { q, story } = await loadQuest(req);
  const { due, objectives, reputation, ...input } = validate(questUpdateSchema, req.body);
  await checkNpc(story.id, input.giverNpcId);
  await checkBoard(story.id, input.boardId);
  await checkNext(story.id, input.nextQuestId, q.id);
  const updated = await prisma.quest.update({ where: { id: q.id }, data: { ...input, ...jsonData({ objectives, reputation }), ...dueData(due) } });
  if (q.status !== 'done' && updated.status === 'done') await completed(story, req.user!, updated);
  const wasVisible = q.public && !q.draft && !q.boardId && !q.offeredAt;
  if (!wasVisible && updated.public && !updated.draft && !updated.boardId && !updated.offeredAt) await announce(story, req.user!, updated);
  changed(story.id);
  res.json({ quest: await respondDto(req, story.id, q.id, true) });
});

questsRouter.delete('/:id', async (req, res) => {
  const { q, story } = await loadQuest(req);
  await prisma.quest.delete({ where: { id: q.id } });
  changed(story.id);
  res.status(204).end();
});

// ---------------------------------------------------------------- Angebote

/** Angebot verschicken (an alle Spieler oder geheim an einen Charakter); Abgelehnte dürfen neu entscheiden */
async function offerQuest(story: StoryInfo, by: { id: string; username: string }, q: Quest & { responses: QuestResponse[] }, characterId: string | null, until: GameDay | null) {
  await prisma.questResponse.deleteMany({ where: { questId: q.id, accepted: false } });
  await prisma.quest.update({
    where: { id: q.id },
    data: { draft: false, offered: true, offeredAt: new Date(), offerCharacterId: characterId, offerUntilYear: until?.year ?? null, offerUntilMonth: until?.month ?? null, offerUntilDay: until?.day ?? null },
  });
  const accepted = new Set(q.responses.filter((r) => r.accepted).map((r) => r.userId));
  const recipients = (characterId ? await charUsers(characterId) : players(story, by.id)).filter((id) => !accepted.has(id) && id !== by.id);
  const giver = q.giverNpcId ? (await prisma.storyNpc.findUnique({ where: { id: q.giverNpcId }, select: { name: true } }))?.name : q.giver;
  await notifyUsers(recipients, characterId ? 'quest_offer_secret' : 'quest_offer', { dm: by.username, giver: giver || by.username, quest: q.title, story: story.name, link: `/board/${story.id}?tab=quests&quest=${q.id}` });
  publishToUsers(recipients, { type: 'quest_offer', storyId: story.id, questId: q.id });
}

/**
 * Quest abgeschlossen: Datum der Spielwelt merken (Chronik), Ruf bei Fraktionen ändern und die Folgequest freischalten –
 * am Brett (Entwurf aufheben) oder als Angebot an alle.
 */
async function completed(story: StoryInfo, by: { id: string; username: string }, q: Quest) {
  const today = await gameToday(story.id);
  await prisma.quest.update({ where: { id: q.id }, data: { doneYear: today?.year ?? null, doneMonth: today?.month ?? null, doneDay: today?.day ?? null, doneAt: new Date(), offered: false } });
  for (const r of jsonArr<{ factionId: string; delta: number }>(q.reputation)) {
    const f = await prisma.faction.findFirst({ where: { id: r.factionId, storyId: story.id } });
    if (f) await prisma.faction.update({ where: { id: f.id }, data: { reputation: Math.max(-3, Math.min(3, f.reputation + r.delta)) } });
  }
  if (q.nextQuestId) {
    const next = await prisma.quest.findFirst({ where: { id: q.nextQuestId, storyId: story.id }, include: { responses: true } });
    if (next && next.status !== 'done' && next.status !== 'failed') {
      if (next.boardId) await prisma.quest.update({ where: { id: next.id }, data: { draft: false } });
      else if (!next.offered) await offerQuest(story, by, next, null, null);
    }
  }
  publishToStory(story.id, { type: 'factions', storyId: story.id });
}

/** Anbieten: an alle Spieler oder geheim an einen Charakter der Geschichte; Abgelehnte dürfen neu entscheiden */
questsRouter.post('/:id/offer', async (req, res) => {
  const { q, story } = await loadQuest(req);
  const { characterId, until } = validate(questOfferSchema, req.body);
  if (characterId && !(await prisma.character.findFirst({ where: { id: characterId, storyId: story.id } }))) throw badRequest('character_not_found', 'Character not found');
  await offerQuest(story, req.user!, q, characterId, until);
  changed(story.id);
  res.json({ quest: await respondDto(req, story.id, q.id, true) });
});

/** Angebot zurückziehen (wer schon angenommen hat, behält die Quest) */
questsRouter.post('/:id/withdraw', async (req, res) => {
  const { q, story } = await loadQuest(req);
  await prisma.quest.update({ where: { id: q.id }, data: { offered: false } });
  changed(story.id);
  res.json({ quest: await respondDto(req, story.id, q.id, true) });
});

/** Geheimen Auftrag für alle aufdecken */
questsRouter.post('/:id/reveal', async (req, res) => {
  const { q, story } = await loadQuest(req);
  await prisma.quest.update({ where: { id: q.id }, data: { offerCharacterId: null, public: true } });
  changed(story.id);
  res.json({ quest: await respondDto(req, story.id, q.id, true) });
});

/** Spieler: annehmen oder ablehnen (nur bei laufendem Angebot, das er sieht) */
questsRouter.post('/:id/respond', async (req, res) => {
  const { q, story, dm } = await loadQuest(req, false);
  const { accept, reason } = validate(questRespondSchema, req.body);
  const myChars = await viewerContext(req.user!.id);
  const offer = offerState(q, await gameToday(story.id));
  if (q.draft || (q.offerCharacterId && !myChars.has(q.offerCharacterId))) throw notFound();
  // wer auf der Karte vor dem Brett steht, kann Zettel abnehmen, auch wenn der DM es nicht für alle geöffnet hat
  const atBoard = accept && offer?.kind === 'board' && (await readsBoard(story.id, q.boardId!, req.user!.id));
  if (!offer?.open && !atBoard) throw conflict('offer_closed', 'The offer is no longer available');
  // Charakter für Anzeige und EP: beim geheimen Auftrag dieser, sonst der eigene Charakter in der Geschichte
  const characterId =
    q.offerCharacterId ?? (await prisma.character.findFirst({ where: { storyId: story.id, OR: [{ userId: req.user!.id }, { editors: { some: { userId: req.user!.id } } }] }, orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id ?? null;
  await prisma.questResponse.upsert({
    where: { questId_userId: { questId: q.id, userId: req.user!.id } },
    create: { questId: q.id, userId: req.user!.id, characterId, accepted: accept, reason: accept ? '' : reason },
    update: { characterId, accepted: accept, reason: accept ? '' : reason, createdAt: new Date() },
  });
  if (accept && q.status === 'open') await prisma.quest.update({ where: { id: q.id }, data: { status: 'active' } });
  const { charName } = await namesFor([], characterId ? [characterId] : []);
  const who = (characterId && charName.get(characterId)) || req.user!.username;
  const dms = story.members.filter((m) => m.role === 'dm' && m.userId !== req.user!.id).map((m) => m.userId);
  await notifyUsers(dms, accept ? 'quest_accepted' : 'quest_declined', { name: who, quest: q.title, reason, story: story.name, link: `/board/${story.id}?tab=quests&quest=${q.id}` });
  changed(story.id);
  res.json({ quest: await respondDto(req, story.id, q.id, dm) });
});

// ---------------------------------------------------------------- Belohnung

/** Quest abschließen und belohnen: Beute (Gruppenkasse/aufgeteilt/an Charaktere) und EP; Teilnehmer werden benachrichtigt */
questsRouter.post('/:id/reward', async (req, res) => {
  const { q, story } = await loadQuest(req);
  const { loot, xp } = validate(questRewardSchema, req.body);
  if (xp.some((a) => a.xp > 0) && (await prisma.story.findUnique({ where: { id: story.id }, select: { advancement: true } }))?.advancement === 'milestone') throw badRequest('advancement_milestone', 'This story uses milestones');
  const participants = q.responses.filter((r) => r.accepted && r.characterId).map((r) => r.characterId!);
  if (loot) await distributeLoot(story.id, req.user!, loot, `Quest: ${q.title}`, participants);
  for (const a of xp) {
    if (a.xp <= 0) continue;
    const c = await prisma.character.findFirst({ where: { id: a.characterId, storyId: story.id }, include: { editors: { select: { userId: true } } } });
    if (!c) throw badRequest('party_character_invalid', 'Character is not part of this story');
    let sheet;
    try {
      sheet = characterSheetSchema.parse(JSON.parse(c.data));
    } catch {
      sheet = characterSheetSchema.parse({});
    }
    sheet.identity.xp = Math.min(10_000_000, sheet.identity.xp + a.xp);
    await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
    publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
    await notifyUsers([c.userId], 'quest_xp', { dm: req.user!.username, character: sheet.identity.name || c.name, xp: a.xp.toLocaleString('de-DE'), quest: q.title, story: story.name, link: `/characters/${c.id}` });
  }
  const done = await prisma.quest.update({ where: { id: q.id }, data: { status: 'done', offered: false } });
  if (q.status !== 'done') await completed(story, req.user!, done);
  changed(story.id);
  publishToStory(story.id, { type: 'party', storyId: story.id });
  res.json({ quest: await respondDto(req, story.id, q.id, true) });
});

// ---------------------------------------------------------------- Schwarze Bretter

questsRouter.post('/stories/:storyId/boards', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const input = validate(questBoardInputSchema, req.body);
  const b = await prisma.questBoard.create({ data: { ...input, storyId: story.id } });
  changed(story.id);
  res.status(201).json({ board: boardDto(b) });
});

async function loadBoard(req: Request) {
  const b = await prisma.questBoard.findUnique({ where: { id: String(req.params.boardId) } });
  if (!b) throw notFound();
  const { story } = await access(req, b.storyId, true);
  return { b, story };
}

/** Bearbeiten, öffnen („die Gruppe betritt das Wirtshaus“) oder schließen. Beim Öffnen kommen ignorierte Zettel wieder. */
questsRouter.put('/boards/:boardId', async (req, res) => {
  const { b, story } = await loadBoard(req);
  const input = validate(questBoardUpdateSchema, req.body);
  const opening = input.open === true && !b.open;
  if (opening) await prisma.questResponse.deleteMany({ where: { accepted: false, quest: { boardId: b.id } } });
  const updated = await prisma.questBoard.update({ where: { id: b.id }, data: input });
  if (updated.name !== b.name) publishToStory(story.id, { type: 'maps', storyId: story.id });
  if (opening) {
    const recipients = players(story, req.user!.id);
    await notifyUsers(recipients, 'quest_board', { dm: req.user!.username, board: b.name, story: story.name, link: `/board/${story.id}?tab=quests&questBoard=${b.id}` });
    publishToUsers(recipients, { type: 'quest_board', storyId: story.id, boardId: b.id });
  }
  changed(story.id);
  res.json({ board: boardDto(updated) });
});

questsRouter.delete('/boards/:boardId', async (req, res) => {
  const { b, story } = await loadBoard(req);
  await prisma.questBoard.delete({ where: { id: b.id } });
  changed(story.id);
  publishToStory(story.id, { type: 'maps', storyId: story.id });
  res.status(204).end();
});

/** Schwarzes Brett auf einer Karte lesen, nur für den, der fragt: Spieler brauchen eine eigene Figur in der Nähe, geöffnet sein muss es nicht */
questsRouter.get('/maps/:mapId/boards/:thingId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) } });
  if (!m) throw notFound();
  const { story, dm } = await access(req, m.storyId);
  const boardId = await openMapBoard(m, String(req.params.thingId), req.user!.id, dm);
  const b = await prisma.questBoard.findFirst({ where: { id: boardId, storyId: story.id } });
  if (!b) throw notFound();
  const myChars = await viewerContext(req.user!.id);
  const quests = (await prisma.quest.findMany({ where: { boardId: b.id, storyId: story.id, draft: false, status: { in: ['open', 'active'] } }, include, orderBy: { createdAt: 'asc' } })).filter((q) => !q.offerCharacterId || myChars.has(q.offerCharacterId));
  const out: MapBoardViewDto = { board: boardDto(b), quests: await toDtos(quests, false, req.user!.id, story.id), letters: await boardLetters(m, String(req.params.thingId)) };
  res.json(out);
});

async function boardLetters(m: StoryMap, thingId: string): Promise<MapBoardViewDto['letters']> {
  const at = lettersOnBoard(m, thingId);
  const byId = new Map((await prisma.letter.findMany({ where: { storyId: m.storyId, id: { in: at.map((l) => l.letterId) } } })).map((l) => [l.id, l]));
  return at.flatMap(({ id, letterId }) => {
    const l = byId.get(letterId);
    return l ? [{ id, title: l.title, kind: l.kind as LetterKind, sender: l.sender }] : [];
  });
}

/** Für die Tisch-Anzeige: Zettel eines Bretts (nur, was Spieler am offenen Brett sehen würden) */
export async function displayBoard(boardId: string, storyId: string) {
  const b = await prisma.questBoard.findFirst({ where: { id: boardId, storyId }, include: { quests: { where: { draft: false, offerCharacterId: null, status: { in: ['open', 'active'] } }, include: { responses: true }, orderBy: { createdAt: 'asc' } } } });
  if (!b) return null;
  const names = await npcNames(storyId, false);
  const { charName, userName } = await namesFor(b.quests.flatMap((q) => q.responses));
  return {
    id: b.id,
    name: b.name,
    description: b.description,
    open: b.open,
    quests: b.quests.map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      giver: (q.giverNpcId && names.get(q.giverNpcId)) || q.giver,
      reward: q.reward,
      participants: q.responses.filter((r) => r.accepted).map((r) => (r.characterId && charName.get(r.characterId)) || userName.get(r.userId) || '?'),
    })),
  };
}
