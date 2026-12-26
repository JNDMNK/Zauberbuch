import { Router, type Request } from 'express';
import type { BoardComment, BoardPost, Prisma, Story, User } from '@prisma/client';
import {
  BOARD_EXPORT_FORMAT,
  BOARD_PAGE_SIZE,
  BOARD_RESTORE_DAYS,
  boardImportSchema,
  boardSearchText,
  commentInputSchema,
  pinSchema,
  reactionSchema,
  postInputSchema,
  postQuerySchema,
  type BoardCategory,
  type BoardCommentDto,
  type BoardExportFile,
  type BoardImportResult,
  type BoardPostDto,
  type BoardPostsPage,
  type BoardUnreadDto,
  type BoardUserRef,
  type DeletedBoardPostDto,
  type SessionRecapDto,
  type SessionRecapSessionDto,
  type StoryDto,
  type StoryRole,
  DEFAULT_LIFESTYLES,
  DEFAULT_LANGUAGES,
  DEFAULT_TOOLS,
  storyOptionLists,
} from '@zauberbuch/shared';
import { GAME_NIGHT_MAX_HOURS } from '@zauberbuch/shared';
import { presentIds } from '../lib/gameNight';
import { prisma } from '../lib/prisma';
import { wikiGodNames, wikiLanguageNames } from './wiki';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { z } from 'zod';
import { logger } from '../lib/logger';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { roleFromMembership, visibleStoryWhere } from '../lib/stories';
import { notifyUsers } from '../lib/notifications';
import { publishToStory } from '../lib/events';

/**
 * Infotafel pro Geschichte.
 * - Geschichten verwalten Admin und Dungeon Master; Benutzer sehen nur Geschichten, in denen sie Mitspieler sind.
 * - Beiträge/Kommentare darf jeder Mitspieler schreiben; ändern/löschen nur Ersteller, Dungeon Master oder Admin.
 * - Anheften: Dungeon Master und Admin.
 * - Gelöschte Beiträge landen im Papierkorb und können vom Admin 90 Tage lang wiederhergestellt werden.
 */
export const boardRouter = Router();
boardRouter.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;
const userRefSelect = { select: { id: true, username: true } } as const;

const ref = (u: Pick<User, 'id' | 'username'> | null | undefined): BoardUserRef | null => (u ? { id: u.id, username: u.username } : null);

/** DM-Rechte in der Geschichte der aktuellen Anfrage (gesetzt von loadStory) */
const storyDm = new WeakMap<Request, boolean>();
const canModify = (req: Request, authorId: string | null) => storyDm.get(req) === true || (authorId !== null && authorId === req.user!.id);

type CommentWithAuthor = BoardComment & { author: Pick<User, 'id' | 'username'> | null };
type PostWithRelations = BoardPost & {
  author: Pick<User, 'id' | 'username'> | null;
  editedBy: Pick<User, 'id' | 'username'> | null;
  comments: CommentWithAuthor[];
  reactions: { userId: string; value: number; user: Pick<User, 'id' | 'username'> }[];
};

const postInclude = {
  author: userRefSelect,
  editedBy: userRefSelect,
  comments: { orderBy: { createdAt: 'asc' }, include: { author: userRefSelect } },
  reactions: { orderBy: { createdAt: 'asc' }, select: { userId: true, value: true, user: userRefSelect } },
} satisfies Prisma.BoardPostInclude;

function toCommentDto(req: Request, c: CommentWithAuthor): BoardCommentDto {
  return {
    id: c.id,
    body: c.body,
    author: ref(c.author),
    createdAt: c.createdAt.toISOString(),
    editedAt: c.editedAt?.toISOString() ?? null,
    canEdit: canModify(req, c.authorId),
  };
}

function toPostDto(req: Request, p: PostWithRelations): BoardPostDto {
  return {
    id: p.id,
    storyId: p.storyId,
    title: p.title,
    body: p.body,
    category: p.category as BoardCategory,
    pinned: p.pinned,
    author: ref(p.author),
    createdAt: p.createdAt.toISOString(),
    editedAt: p.editedAt?.toISOString() ?? null,
    editedBy: ref(p.editedBy),
    comments: p.comments.map((c) => toCommentDto(req, c)),
    canEdit: canModify(req, p.authorId),
    likedBy: p.reactions.filter((r) => r.value > 0).map((r) => r.user.username),
    dislikedBy: p.reactions.filter((r) => r.value < 0).map((r) => r.user.username),
    myReaction: (Math.sign(p.reactions.find((r) => r.userId === req.user!.id)?.value ?? 0) as -1 | 0 | 1),
  };
}

/** Kurzer Textauszug für Benachrichtigungen (Markdown grob entfernt) */
function postSnippet(body: string, max = 80) {
  const plain = body
    .replace(/[#>*_`~\[\]()|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

/** Lädt eine Geschichte und prüft den Zugriff. Ohne Zugriff 404, damit fremde Geschichten verborgen bleiben. */
async function loadStory(req: Request, id: string) {
  const story = await prisma.story.findUnique({ where: { id }, include: { members: { select: { userId: true, role: true } } } });
  if (!story) throw notFound();
  const role = roleFromMembership(req.user!, story.members.find((m) => m.userId === req.user!.id)?.role);
  if (!role) throw notFound();
  storyDm.set(req, role === 'dm');
  return { ...story, role };
}

function assertWritable(story: Pick<Story, 'archived'>) {
  if (story.archived) throw conflict('story_archived', 'Story is archived');
}

/** Nicht gelöschter Beitrag mit Zugriffsprüfung über seine Geschichte */
async function loadPost(req: Request, id: string) {
  const post = await prisma.boardPost.findUnique({ where: { id } });
  if (!post || post.deletedAt) throw notFound();
  const story = await loadStory(req, post.storyId);
  return { post, story };
}

/** Geschichten, die der Benutzer sehen darf */
function storyWhere(req: Request, includeArchived: boolean): Prisma.StoryWhereInput {
  return { ...(includeArchived ? {} : { archived: false }), ...visibleStoryWhere(req.user!) };
}

/** Neue Beiträge und Kommentare anderer seit dem letzten Lesen, je Geschichte */
async function unreadCounts(userId: string, storyIds: string[]): Promise<Record<string, number>> {
  if (storyIds.length === 0) return {};
  const reads = await prisma.boardRead.findMany({ where: { userId, storyId: { in: storyIds } } });
  const lastRead = new Map(reads.map((r) => [r.storyId, r.lastReadAt]));
  const result: Record<string, number> = {};
  await Promise.all(
    storyIds.map(async (storyId) => {
      const since = lastRead.get(storyId);
      const createdAt = since ? { gt: since } : undefined;
      const notMine = { OR: [{ authorId: null }, { authorId: { not: userId } }] };
      const [posts, comments] = await Promise.all([
        prisma.boardPost.count({ where: { storyId, deletedAt: null, createdAt, ...notMine } }),
        prisma.boardComment.count({ where: { post: { storyId, deletedAt: null }, createdAt, ...notMine } }),
      ]);
      result[storyId] = posts + comments;
    }),
  );
  return result;
}

/** Endgültiges Entfernen abgelaufener Papierkorb-Einträge */
export async function purgeDeletedBoardPosts(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - BOARD_RESTORE_DAYS * DAY_MS);
  const { count } = await prisma.boardPost.deleteMany({ where: { deletedAt: { lt: cutoff } } });
  if (count > 0) logger.info(`Infotafel: ${count} gelöschte Beiträge nach ${BOARD_RESTORE_DAYS} Tagen endgültig entfernt.`);
  return count;
}

const storyInclude = {
  members: { include: { user: userRefSelect }, orderBy: { user: { username: 'asc' } } },
  _count: { select: { posts: { where: { deletedAt: null } } } },
} satisfies Prisma.StoryInclude;
type StoryWithMembers = Prisma.StoryGetPayload<{ include: typeof storyInclude }>;

/** Geschichten als DTO inkl. Rollen, eigener Rolle und Ungelesen-Zähler */
export async function buildStoryDtos(user: Pick<User, 'id' | 'role'>, stories: StoryWithMembers[]): Promise<StoryDto[]> {
  const unread = await unreadCounts(user.id, stories.filter((s) => !s.archived).map((s) => s.id));
  const languages = await wikiLanguageNames();
  const gods = await wikiGodNames();
  return stories.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    archived: s.archived,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    members: s.members.map((m) => ({ ...ref(m.user)!, role: (m.role === 'dm' ? 'dm' : 'player') as StoryRole })),
    myRole: roleFromMembership(user, s.members.find((m) => m.userId === user.id)?.role),
    ...storyOptionLists(s, { languages, gods }),
    postCount: s._count.posts,
    unread: unread[s.id] ?? 0,
  }));
}
export { storyInclude };

// ---------------------------------------------------------------- Geschichten

/** Geschichten für Infotafel/Kampf (gemäß Rolle; Verwaltung siehe /api/stories) */
boardRouter.get('/stories', async (req, res) => {
  const includeArchived = req.query.archived === 'true';
  const stories = await prisma.story.findMany({ where: storyWhere(req, includeArchived), orderBy: [{ archived: 'asc' }, { name: 'asc' }], include: storyInclude });
  res.json({ stories: await buildStoryDtos(req.user!, stories) });
});

boardRouter.post('/stories/:id/read', async (req, res) => {
  const story = await loadStory(req, String(req.params.id));
  const now = new Date();
  await prisma.boardRead.upsert({
    where: { userId_storyId: { userId: req.user!.id, storyId: story.id } },
    create: { userId: req.user!.id, storyId: story.id, lastReadAt: now },
    update: { lastReadAt: now },
  });
  res.status(204).end();
});

boardRouter.get('/unread', async (req, res) => {
  const stories = await prisma.story.findMany({ where: storyWhere(req, false), select: { id: true } });
  const counts = await unreadCounts(req.user!.id, stories.map((s) => s.id));
  const body: BoardUnreadDto = { total: Object.values(counts).reduce((a, b) => a + b, 0), stories: counts };
  res.json(body);
});

// ---------------------------------------------------------------- Beiträge

boardRouter.get('/stories/:id/posts', async (req, res) => {
  const story = await loadStory(req, String(req.params.id));
  const query = validate(postQuerySchema, req.query);
  const q = query.q.toLocaleLowerCase('de');
  const where: Prisma.BoardPostWhereInput = {
    storyId: story.id,
    deletedAt: null,
    ...(query.category ? { category: query.category } : {}),
    ...(q ? { OR: [{ searchText: { contains: q } }, { comments: { some: { body: { contains: q } } } }] } : {}),
  };
  const [total, posts] = await Promise.all([
    prisma.boardPost.count({ where }),
    prisma.boardPost.findMany({
      where,
      include: postInclude,
      orderBy: [{ pinned: 'desc' }, { pinnedAt: 'desc' }, { createdAt: 'desc' }],
      skip: (query.page - 1) * BOARD_PAGE_SIZE,
      take: BOARD_PAGE_SIZE,
    }),
  ]);
  const body: BoardPostsPage = { posts: posts.map((p) => toPostDto(req, p)), total, page: query.page, pageSize: BOARD_PAGE_SIZE };
  res.json(body);
});

boardRouter.post('/stories/:id/posts', async (req, res) => {
  const story = await loadStory(req, String(req.params.id));
  assertWritable(story);
  const input = validate(postInputSchema, req.body);
  const post = await prisma.boardPost.create({
    data: { storyId: story.id, authorId: req.user!.id, title: input.title, body: input.body, category: input.category, searchText: boardSearchText(input.title, input.body) },
    include: postInclude,
  });
  // Alle anderen Mitspieler der Geschichte informieren (Glocke)
  const others = story.members.map((m) => m.userId).filter((id) => id !== req.user!.id);
  await notifyUsers(others, 'board_post', {
    author: req.user!.username,
    story: story.name,
    title: input.title || postSnippet(input.body),
    link: `/board/${story.id}`,
  });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.status(201).json({ post: toPostDto(req, post) });
});

/** Protokoll-Einträge, an denen man einen wirklich gespielten Kampf erkennt */
const FOUGHT = new Set(['turn', 'damage', 'heal', 'down', 'xp', 'death_save']);

/** Sitzungsbericht: gespielte Abende und vergangene (entschiedene) Termine der Geschichte */
boardRouter.get('/stories/:id/recap/sessions', async (req, res) => {
  const story = await loadStory(req, String(req.params.id));
  const polls = await prisma.sessionPoll.findMany({ where: { storyId: story.id, status: 'decided', decidedOptionId: { not: null } }, include: { options: true } });
  const now = Date.now();
  const nights = await prisma.gameNight.findMany({ where: { storyId: story.id }, orderBy: { startedAt: 'desc' }, take: 30 });
  // gab es zum Termin einen Spielabend, zählt nur dieser (genauer Zeitraum und Anwesenheit)
  const played = (at: Date) => nights.some((n) => Math.abs(n.startedAt.getTime() - at.getTime()) < 12 * 3600_000);
  const sessions: SessionRecapSessionDto[] = polls
    .map((p) => ({ p, o: p.options.find((o) => o.id === p.decidedOptionId) }))
    .filter((x) => x.o && x.o.startsAt.getTime() <= now + 12 * 3600_000 && !played(x.o.startsAt))
    .map(({ p, o }) => ({ nightId: null, pollId: p.id as string | null, title: p.title, startsAt: o!.startsAt.toISOString() }) as SessionRecapSessionDto)
    .concat(nights.map((n) => ({ nightId: n.id, pollId: null, title: n.title, startsAt: n.startedAt.toISOString() })))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .slice(0, 30);
  res.json({ sessions });
});

/** Sitzungsbericht: Teilnehmer, Kämpfe, EP, Quests, Beute und Würfe in einem Zeitraum (Spielabend, Termin oder Tag) */
boardRouter.get('/stories/:id/recap', async (req, res) => {
  const story = await loadStory(req, String(req.params.id));
  const isDm = story.role === 'dm';
  const q = validate(z.object({ nightId: z.string().max(64).optional(), pollId: z.string().max(64).optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional() }), req.query);
  let from: Date;
  let to: Date;
  const participants = new Set<string>();
  if (q.nightId) {
    const night = await prisma.gameNight.findFirst({ where: { id: q.nightId, storyId: story.id } });
    if (!night) throw notFound();
    from = night.startedAt;
    to = night.endedAt ?? new Date(Math.min(Date.now(), from.getTime() + GAME_NIGHT_MAX_HOURS * 3600_000));
    // abgehakte Anwesenheit: Spieler mit ihren Charakteren, DMs mit Benutzernamen
    const members = await prisma.storyMember.findMany({ where: { storyId: story.id, userId: { in: presentIds(night) } }, include: { user: { select: { username: true, characters: { where: { storyId: story.id }, select: { name: true } } } } } });
    for (const m of members) {
      const names = m.role === 'dm' ? [] : m.user.characters.map((c) => c.name).filter(Boolean);
      for (const n of names.length ? names : [m.user.username]) participants.add(n);
    }
  } else if (q.pollId) {
    const poll = await prisma.sessionPoll.findFirst({ where: { id: q.pollId, storyId: story.id }, include: { options: { include: { votes: { include: { user: { select: { username: true } } } } } } } });
    const opt = poll?.options.find((o) => o.id === poll.decidedOptionId);
    if (!poll || !opt) throw notFound();
    // Termin bis 2 h vorher und 14 h danach (lange Abende)
    from = new Date(opt.startsAt.getTime() - 2 * 3600_000);
    to = new Date(opt.startsAt.getTime() + 14 * 3600_000);
    for (const v of opt.votes) if (v.answer === 'yes') participants.add(v.user.username);
  } else {
    if (!q.from || !q.to) throw badRequest('range_required', 'nightId, pollId or from/to required');
    from = new Date(q.from);
    to = new Date(q.to);
    if (to.getTime() - from.getTime() > 3 * 86400_000 || to <= from) throw badRequest('range_invalid', 'Range too long');
  }
  // bei einem Spielabend zählt nur die Anwesenheitsliste
  const addParticipant = (name: string) => void (!q.nightId && participants.add(name));
  const range = { gte: from, lte: to };
  const logs = await prisma.combatLog.findMany({ where: { createdAt: range, encounter: { storyId: story.id }, ...(isDm ? {} : { hidden: false, secret: false }) }, select: { encounterId: true, round: true, kind: true, data: true }, orderBy: { createdAt: 'asc' } });
  // nur vorbereitete Kämpfe (noch nichts passiert) gehören nicht in den Bericht
  const encIds = [...new Set(logs.filter((l) => FOUGHT.has(l.kind)).map((l) => l.encounterId))];
  const encs = await prisma.encounter.findMany({ where: { id: { in: encIds } }, include: { combatants: { include: { character: { select: { name: true } } } } }, orderBy: { createdAt: 'asc' } });
  const encounters = encs.map((e) => {
    const own = logs.filter((l) => l.encounterId === e.id);
    const xp: { name: string; xp: number }[] = [];
    for (const l of own.filter((x) => x.kind === 'xp')) {
      try {
        for (const a of (JSON.parse(l.data) as { awards?: { name?: string; xp?: number }[] }).awards ?? []) if (a.name && a.xp) xp.push({ name: a.name, xp: a.xp });
      } catch {
        /* ignorieren */
      }
    }
    const heroes = new Set<string>();
    for (const c of e.combatants)
      if (c.kind === 'character') {
        addParticipant(c.character?.name || c.name);
        heroes.add(c.character?.name || c.name).add(c.name);
      }
    const down = new Set<string>();
    const died = new Set<string>();
    const notes: string[] = [];
    for (const l of own) {
      let d: { name?: string; text?: string; result?: string; character?: boolean } = {};
      try {
        d = JSON.parse(l.data);
      } catch {
        /* ignorieren */
      }
      if (l.kind === 'down' && d.name && (d.character || heroes.has(d.name))) down.add(d.name);
      if (l.kind === 'death_save' && d.name && d.result === 'dead') died.add(d.name);
      if (l.kind === 'death_save' && d.name && d.result === 'revived') died.delete(d.name);
      if (l.kind === 'note' && d.text?.trim()) notes.push(d.text.trim());
    }
    return {
      id: e.id,
      name: e.name,
      rounds: Math.max(e.round, ...own.map((l) => l.round)),
      defeated: e.combatants.filter((c) => c.kind === 'monster' && (isDm || !c.hidden) && c.hpMax > 0 && c.hpCurrent <= 0).map((c) => c.name),
      down: [...down],
      died: [...died],
      notes,
      xp,
    };
  });
  const partyLogs = await prisma.partyLog.findMany({ where: { storyId: story.id, createdAt: range, action: { in: ['coins', 'item_add', 'item_deposit'] } }, include: { user: { select: { username: true } } }, orderBy: { createdAt: 'asc' } });
  const loot: SessionRecapDto['loot'] = [];
  for (const l of partyLogs) {
    let d: { coins?: Record<string, number>; item?: string; qty?: number; character?: string; note?: string } = {};
    try {
      d = JSON.parse(l.data);
    } catch {
      /* leer */
    }
    if (l.action === 'coins') {
      const gained = Object.entries(d.coins ?? {}).filter(([, v]) => v > 0);
      if (gained.length) loot.push({ kind: 'coins', coins: Object.fromEntries(gained), text: d.note ?? '', by: l.user?.username ?? null });
    } else if (d.item) loot.push({ kind: 'item', text: `${d.qty && d.qty > 1 ? `${d.qty}× ` : ''}${d.item}${d.note ? ` (${d.note})` : ''}`, by: d.character || l.user?.username || null });
  }
  const rolls = await prisma.diceRoll.findMany({ where: { storyId: story.id, createdAt: range, ...(isDm ? {} : { visibility: 'public' }) }, select: { dice: true, user: { select: { username: true } } } });
  let crits = 0;
  let fumbles = 0;
  for (const r of rolls) {
    addParticipant(r.user.username);
    try {
      for (const die of JSON.parse(r.dice) as { sides: number; value: number; dropped?: boolean }[]) {
        if (die.sides !== 20 || die.dropped) continue;
        if (die.value === 20) crits++;
        else if (die.value === 1) fumbles++;
      }
    } catch {
      /* ignorieren */
    }
  }
  // der Beitrag ist für alle sichtbar: Entwürfe und geheime Aufträge bleiben auch beim DM draußen
  const quests = await prisma.quest.findMany({ where: { storyId: story.id, status: 'done', doneAt: range, public: true, draft: false, offerCharacterId: null }, select: { title: true, reward: true }, orderBy: { doneAt: 'asc' } });
  const recap: SessionRecapDto = { from: from.toISOString(), to: to.toISOString(), participants: [...participants].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de')), encounters, quests, loot, dice: { total: rolls.length, crits, fumbles } };
  res.json({ recap });
});

boardRouter.patch('/posts/:id', async (req, res) => {
  const { post, story } = await loadPost(req, String(req.params.id));
  assertWritable(story);
  if (!canModify(req, post.authorId)) throw forbidden();
  const input = validate(postInputSchema, req.body);
  const updated = await prisma.boardPost.update({
    where: { id: post.id },
    data: {
      title: input.title,
      body: input.body,
      category: input.category,
      searchText: boardSearchText(input.title, input.body),
      editedAt: new Date(),
      editedById: req.user!.id,
    },
    include: postInclude,
  });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.json({ post: toPostDto(req, updated) });
});

boardRouter.post('/posts/:id/pin', async (req, res) => {
  const { post, story } = await loadPost(req, String(req.params.id));
  if (story.role !== 'dm') throw forbidden();
  const { pinned } = validate(pinSchema, req.body);
  const updated = await prisma.boardPost.update({
    where: { id: post.id },
    data: { pinned, pinnedAt: pinned ? new Date() : null },
    include: postInclude,
  });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.json({ post: toPostDto(req, updated) });
});

/** Gefällt mir / Gefällt mir nicht – je Benutzer eine Reaktion; 0 nimmt sie zurück */
boardRouter.put('/posts/:id/reaction', async (req, res) => {
  const { post, story } = await loadPost(req, String(req.params.id));
  assertWritable(story);
  const { value } = validate(reactionSchema, req.body);
  const key = { postId_userId: { postId: post.id, userId: req.user!.id } };
  if (value === 0) await prisma.boardReaction.deleteMany({ where: { postId: post.id, userId: req.user!.id } });
  else await prisma.boardReaction.upsert({ where: key, create: { postId: post.id, userId: req.user!.id, value }, update: { value } });
  const updated = await prisma.boardPost.findUniqueOrThrow({ where: { id: post.id }, include: postInclude });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.json({ post: toPostDto(req, updated) });
});

/** In den Papierkorb verschieben */
boardRouter.delete('/posts/:id', async (req, res) => {
  const { post } = await loadPost(req, String(req.params.id));
  if (!canModify(req, post.authorId)) throw forbidden();
  await prisma.boardPost.update({ where: { id: post.id }, data: { deletedAt: new Date(), deletedById: req.user!.id } });
  publishToStory(post.storyId, { type: 'board', storyId: post.storyId });
  res.status(204).end();
});

// ---------------------------------------------------------------- Papierkorb (Admin)

boardRouter.get('/deleted', requireAdmin, async (req, res) => {
  storyDm.set(req, true);
  await purgeDeletedBoardPosts();
  const storyId = typeof req.query.storyId === 'string' && req.query.storyId ? req.query.storyId : undefined;
  const posts = await prisma.boardPost.findMany({
    where: { deletedAt: { not: null }, ...(storyId ? { storyId } : {}) },
    include: { ...postInclude, deletedBy: userRefSelect, story: { select: { name: true } } },
    orderBy: { deletedAt: 'desc' },
    take: 500,
  });
  const body: DeletedBoardPostDto[] = posts.map((p) => ({
    ...toPostDto(req, p),
    storyName: p.story.name,
    deletedAt: p.deletedAt!.toISOString(),
    deletedBy: ref(p.deletedBy),
    purgeAt: new Date(p.deletedAt!.getTime() + BOARD_RESTORE_DAYS * DAY_MS).toISOString(),
  }));
  res.json({ posts: body });
});

boardRouter.post('/posts/:id/restore', requireAdmin, async (req, res) => {
  const post = await prisma.boardPost.findUnique({ where: { id: String(req.params.id) } });
  if (!post || !post.deletedAt) throw notFound();
  const updated = await prisma.boardPost.update({ where: { id: post.id }, data: { deletedAt: null, deletedById: null }, include: postInclude });
  storyDm.set(req, true);
  publishToStory(post.storyId, { type: 'board', storyId: post.storyId });
  res.json({ post: toPostDto(req, updated) });
});

/** Sofort endgültig löschen (aus dem Papierkorb) */
boardRouter.delete('/posts/:id/permanent', requireAdmin, async (req, res) => {
  const post = await prisma.boardPost.findUnique({ where: { id: String(req.params.id) } });
  if (!post || !post.deletedAt) throw notFound();
  await prisma.boardPost.delete({ where: { id: post.id } });
  res.status(204).end();
});

// ---------------------------------------------------------------- Kommentare

boardRouter.post('/posts/:id/comments', async (req, res) => {
  const { post, story } = await loadPost(req, String(req.params.id));
  assertWritable(story);
  const { body } = validate(commentInputSchema, req.body);
  const comment = await prisma.boardComment.create({ data: { postId: post.id, authorId: req.user!.id, body }, include: { author: userRefSelect } });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.status(201).json({ comment: toCommentDto(req, comment) });
});

async function loadComment(req: Request, id: string) {
  const comment = await prisma.boardComment.findUnique({ where: { id } });
  if (!comment) throw notFound();
  const { story } = await loadPost(req, comment.postId);
  if (!canModify(req, comment.authorId)) throw forbidden();
  return { comment, story };
}

boardRouter.patch('/comments/:id', async (req, res) => {
  const { comment, story } = await loadComment(req, String(req.params.id));
  assertWritable(story);
  const { body } = validate(commentInputSchema, req.body);
  const updated = await prisma.boardComment.update({ where: { id: comment.id }, data: { body, editedAt: new Date() }, include: { author: userRefSelect } });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.json({ comment: toCommentDto(req, updated) });
});

boardRouter.delete('/comments/:id', async (req, res) => {
  const { comment, story } = await loadComment(req, String(req.params.id));
  await prisma.boardComment.delete({ where: { id: comment.id } });
  publishToStory(story.id, { type: 'board', storyId: story.id });
  res.status(204).end();
});

// ---------------------------------------------------------------- Export / Import (Admin)

boardRouter.get('/export', requireAdmin, async (_req, res) => {
  const stories = await prisma.story.findMany({
    orderBy: { name: 'asc' },
    include: {
      members: { include: { user: { select: { username: true } } } },
      posts: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { username: true } }, comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { username: true } } } } },
      },
    },
  });
  const wikiLangs = await wikiLanguageNames();
  const wikiGods = await wikiGodNames();
  const file: BoardExportFile = {
    format: BOARD_EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    stories: stories.map((s) => ({
      name: s.name,
      description: s.description,
      archived: s.archived,
      members: s.members.filter((m) => m.role !== 'dm').map((m) => m.user.username),
      dms: s.members.filter((m) => m.role === 'dm').map((m) => m.user.username),
      ...storyOptionLists(s, { languages: wikiLangs, gods: wikiGods }),
      posts: s.posts.map((p) => ({
        title: p.title,
        body: p.body,
        category: p.category as BoardCategory,
        pinned: p.pinned,
        author: p.author?.username ?? null,
        createdAt: p.createdAt.toISOString(),
        editedAt: p.editedAt?.toISOString() ?? null,
        comments: p.comments.map((c) => ({ author: c.author?.username ?? null, body: c.body, createdAt: c.createdAt.toISOString(), editedAt: c.editedAt?.toISOString() ?? null })),
      })),
    })),
  };
  res.setHeader('Content-Disposition', `attachment; filename="zauberbuch-infotafel-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(file);
});

/**
 * Import: Geschichten mit gleichem Namen werden zusammengeführt (Mitspieler ergänzt), sonst neu angelegt.
 * Beiträge, die es bereits gibt (gleicher Ersteller, Zeitpunkt und Titel), werden übersprungen.
 * Ersteller werden über den Benutzernamen zugeordnet; unbekannte Namen werden zu „gelöschter Benutzer“.
 */
boardRouter.post('/import', requireAdmin, async (req, res) => {
  const input = validate(boardImportSchema, req.body);
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  const byName = new Map(users.map((u) => [u.username.toLowerCase(), u.id]));
  const unknown = new Set<string>();
  const userId = (name: string | null) => {
    if (!name) return null;
    const id = byName.get(name.toLowerCase());
    if (!id) unknown.add(name);
    return id ?? null;
  };
  const importLangs = (await wikiLanguageNames()).length ? await wikiLanguageNames() : DEFAULT_LANGUAGES;
  const result: BoardImportResult = { storiesCreated: 0, storiesMerged: 0, postsCreated: 0, postsSkipped: 0, commentsCreated: 0, unknownUsers: [] };

  await prisma.$transaction(
    async (tx) => {
      for (const s of input.stories) {
        let story = await tx.story.findFirst({ where: { name: s.name } });
        if (story) result.storiesMerged++;
        else {
          story = await tx.story.create({ data: { name: s.name, description: s.description, archived: s.archived, lifestyles: JSON.stringify(s.lifestyles ?? DEFAULT_LIFESTYLES), languages: JSON.stringify(s.languages ?? importLangs), tools: JSON.stringify(s.tools ?? DEFAULT_TOOLS), gods: s.gods ? JSON.stringify(s.gods) : '', advancement: s.advancement ?? 'xp' } });
          result.storiesCreated++;
        }
        for (const [names, role] of [[s.members, 'player'], [s.dms, 'dm']] as const) {
          for (const m of names) {
            const id = userId(m);
            if (id) await tx.storyMember.upsert({ where: { storyId_userId: { storyId: story.id, userId: id } }, create: { storyId: story.id, userId: id, role }, update: { role } });
          }
        }
        for (const p of s.posts) {
          const authorId = userId(p.author);
          const exists = await tx.boardPost.findFirst({ where: { storyId: story.id, authorId, createdAt: p.createdAt, title: p.title } });
          if (exists) {
            result.postsSkipped++;
            continue;
          }
          await tx.boardPost.create({
            data: {
              storyId: story.id,
              authorId,
              title: p.title,
              body: p.body,
              category: p.category,
              pinned: p.pinned,
              pinnedAt: p.pinned ? p.createdAt : null,
              searchText: boardSearchText(p.title, p.body),
              createdAt: p.createdAt,
              editedAt: p.editedAt,
              comments: { create: p.comments.map((c) => ({ authorId: userId(c.author), body: c.body, createdAt: c.createdAt, editedAt: c.editedAt })) },
            },
          });
          result.postsCreated++;
          result.commentsCreated += p.comments.length;
        }
      }
    },
    { timeout: 120_000 },
  );
  result.unknownUsers = [...unknown].sort();
  res.json(result);
});
