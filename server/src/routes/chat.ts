import { Router } from 'express';
import type { ChatMessage, Prisma } from '@prisma/client';
import { avatarUrlFor, chatDiceSchema, chatReactionSchema, findMentions, chatEditSchema, chatGroupImageSchema, chatGroupInputSchema, chatMessageInputSchema, chatSpeakAsSchema, type ChatContactDto, type ChatGroupDto, type ChatMessageDto, type ChatStoryDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { roleFromMembership, visibleStoryWhere } from '../lib/stories';
import { publishToUsers } from '../lib/events';
import { sendPush } from '../lib/push';
import { notifyUsers } from '../lib/notifications';

/**
 * Chat je Geschichte: private Zweiergespräche zwischen Mitgliedern (Spieler ↔ DM, Spieler ↔ Spieler).
 * Nur die beiden Beteiligten sehen ein Gespräch – auch der DM liest Gespräche zwischen Spielern nicht mit.
 */
export const chatRouter = Router();
chatRouter.use(requireAuth);

const MAX_PAGE = 200;
/** Erste Seite bzw. „ältere laden“: so viele Nachrichten auf einmal (große Kampagnen) */
export const CHAT_PAGE = 60;

function dateParam(v: unknown): Date | null {
  const d = typeof v === 'string' ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Neueste Seite (oder die vor `before`), aufsteigend sortiert, mit hasMore */
async function messagePage(where: Prisma.ChatMessageWhereInput, before: Date | null) {
  const rows = await prisma.chatMessage.findMany({
    where: { ...where, ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: CHAT_PAGE + 1,
    include: withSender,
  });
  return { rows: rows.slice(0, CHAT_PAGE).reverse(), hasMore: rows.length > CHAT_PAGE };
}

type MessageWithSender = ChatMessage & {
  sender?: { username: string } | null;
  replyTo?: (Pick<ChatMessage, 'id' | 'body' | 'kind' | 'deleted' | 'characterName' | 'imageId'> & { sender: { username: string } | null }) | null;
  reactions?: { emoji: string; userId: string; user: { username: string } }[];
};
const withSender = {
  sender: { select: { username: true } },
  replyTo: { select: { id: true, body: true, kind: true, deleted: true, characterName: true, imageId: true, sender: { select: { username: true } } } },
  reactions: { select: { emoji: true, userId: true, user: { select: { username: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ChatMessageInclude;

/** Vorschau einer Nachricht (Liste der Gespräche, Push, Zitat) */
const preview = (m: Pick<ChatMessage, 'kind' | 'body' | 'deleted' | 'imageId'>) =>
  m.deleted ? '' : m.kind === 'dice' ? `🎲 ${m.body || ''}`.trim() : m.body ? m.body.slice(0, 120) : m.imageId ? '📷' : '';

function toDto(m: MessageWithSender, me = ''): ChatMessageDto {
  let dice: ChatMessageDto['dice'] = null;
  if (m.kind === 'dice' && m.dice) {
    const parsed = chatDiceSchema.safeParse(JSON.parse(m.dice));
    dice = parsed.success ? parsed.data : null;
  }
  return {
    id: m.id,
    senderId: m.senderId,
    senderName: m.sender?.username ?? '',
    recipientId: m.recipientId,
    groupId: m.groupId,
    characterId: m.characterId,
    characterName: m.characterName,
    kind: m.kind === 'dice' ? 'dice' : 'text',
    body: m.deleted ? '' : m.body,
    dice: m.deleted ? null : dice,
    imageUrl: !m.deleted && m.imageId ? `/api/chat/images/${m.imageId}` : null,
    replyTo: m.replyTo ? { id: m.replyTo.id, senderName: m.replyTo.sender?.username ?? '', characterName: m.replyTo.characterName, body: m.replyTo.deleted ? '' : m.replyTo.kind === 'dice' ? `🎲 ${m.replyTo.body}` : m.replyTo.body.slice(0, 160), hasImage: !m.replyTo.deleted && !!m.replyTo.imageId, deleted: m.replyTo.deleted } : null,
    reactions: m.deleted
      ? []
      : [...new Set((m.reactions ?? []).map((r) => r.emoji))].map((emoji) => {
          const rs = (m.reactions ?? []).filter((r) => r.emoji === emoji);
          return { emoji, users: rs.map((r) => r.user.username), mine: rs.some((r) => r.userId === me) };
        }),
    edited: m.edited,
    deleted: m.deleted,
    read: m.readAt !== null,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

/** Geschichte, die der Benutzer sieht (Mitglied bzw. Admin), samt Mitgliedern */
async function loadStory(user: Express.Request['user'], storyId: string) {
  const story = await prisma.story.findFirst({
    where: { id: storyId, ...visibleStoryWhere(user!) },
    include: { members: { include: { user: { select: { id: true, username: true, role: true, avatarUpdatedAt: true } } } } },
  });
  if (!story) throw notFound('story_not_found', 'Story not found');
  return story;
}

/** Gespräch zwischen mir und einem anderen Mitglied der Geschichte */
const between = (storyId: string, me: string, other: string) => ({
  storyId,
  OR: [
    { senderId: me, recipientId: other },
    { senderId: other, recipientId: me },
  ],
});

/** Ungelesene Gruppennachrichten je Mitgliedschaft (Nachrichten anderer seit dem letzten Lesen) */
async function groupUnread(userId: string, storyId?: string) {
  const memberships = await prisma.chatGroupMember.findMany({ where: { userId, ...(storyId ? { group: { storyId } } : {}) }, select: { groupId: true, lastReadAt: true, group: { select: { storyId: true } } } });
  return Promise.all(
    memberships.map(async (m) => ({
      groupId: m.groupId,
      storyId: m.group.storyId,
      count: await prisma.chatMessage.count({ where: { groupId: m.groupId, senderId: { not: userId }, deleted: false, createdAt: { gt: m.lastReadAt } } }),
    })),
  );
}

// Gleicher Beitrittszeitpunkt (alle beim Anlegen eingetragenen Mitglieder): Benutzer-ID entscheidet – sonst wäre die
// Reihenfolge (und damit der nachrückende Besitzer) zufällig
const groupInclude = { members: { orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }], include: { user: { select: { id: true, username: true, role: true } } } } } satisfies Prisma.ChatGroupInclude;

/**
 * Besitzer: der Ersteller; ist er nicht mehr dabei, der am längsten dabei befindliche Admin, sonst das am längsten
 * dabei befindliche Mitglied (Mitglieder nach Beitritt sortiert).
 */
function ownerId(g: { createdById: string | null; members: { userId: string; isAdmin: boolean }[] }) {
  if (g.createdById && g.members.some((m) => m.userId === g.createdById)) return g.createdById;
  return (g.members.find((m) => m.isAdmin) ?? g.members[0])?.userId ?? null;
}
/** Name, Bild und Mitglieder ändern: Besitzer und Gruppenadmins */
const canManageGroup = (g: { createdById: string | null; members: { userId: string; isAdmin: boolean }[] }, userId: string) =>
  ownerId(g) === userId || g.members.some((m) => m.userId === userId && m.isAdmin);

/** Gruppe laden – nur für Mitglieder (sonst 404, damit fremde Gruppen verborgen bleiben) */
async function loadGroup(user: Express.Request['user'], id: string) {
  const g = await prisma.chatGroup.findUnique({ where: { id }, include: { ...groupInclude, story: { include: { members: true } } } });
  if (!g || !g.members.some((m) => m.userId === user!.id)) throw notFound('chat_group_not_found', 'Group not found');
  // Wer die Geschichte nicht (mehr) sieht, sieht auch ihre Gruppen nicht
  await loadStory(user, g.storyId);
  return g;
}

/** Gültige weitere Mitglieder: Mitglieder der Geschichte außer mir */
function validMemberIds(story: { members: { userId: string }[] }, ids: string[], me: string) {
  const allowed = new Set(story.members.map((m) => m.userId));
  const unique = [...new Set(ids)].filter((id) => id !== me);
  if (unique.some((id) => !allowed.has(id))) throw badRequest('chat_group_member_invalid', 'Members must belong to the story');
  return unique;
}

/** Ungelesene Nachrichten (für das Symbol in der Kopfzeile) */
chatRouter.get('/unread', async (req, res) => {
  const me = req.user!.id;
  const rows = await prisma.chatMessage.groupBy({ by: ['storyId'], where: { recipientId: me, readAt: null, deleted: false }, _count: { _all: true } });
  const byStory: Record<string, number> = Object.fromEntries(rows.map((r) => [r.storyId, r._count._all]));
  for (const g of await groupUnread(me)) if (g.count) byStory[g.storyId] = (byStory[g.storyId] ?? 0) + g.count;
  res.json({ total: Object.values(byStory).reduce((n, c) => n + c, 0), byStory });
});

/** Gesprächspartner einer Geschichte mit letzter Nachricht und Ungelesenen, eigene Charaktere */
chatRouter.get('/stories/:storyId', async (req, res) => {
  const me = req.user!;
  const story = await loadStory(me, String(req.params.storyId));
  const others = story.members.filter((m) => m.userId !== me.id);
  const [unread, characters] = await Promise.all([
    prisma.chatMessage.groupBy({ by: ['senderId'], where: { storyId: story.id, recipientId: me.id, readAt: null, deleted: false }, _count: { _all: true } }),
    prisma.character.findMany({ where: { storyId: story.id, userId: me.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  const contacts: ChatContactDto[] = await Promise.all(
    others.map(async (m) => {
      const last = await prisma.chatMessage.findFirst({ where: between(story.id, me.id, m.userId), orderBy: { createdAt: 'desc' } });
      return {
        userId: m.userId,
        username: m.user.username,
        role: roleFromMembership(m.user, m.role),
        unread: unread.find((u) => u.senderId === m.userId)?._count._all ?? 0,
        last: last ? { body: preview(last), at: last.createdAt.toISOString(), mine: last.senderId === me.id } : null,
      };
    }),
  );
  // Zuletzt aktive Gespräche zuerst, dann DM vor Spielern, dann Name
  contacts.sort((a, b) => (b.last?.at ?? '').localeCompare(a.last?.at ?? '') || Number(b.role === 'dm') - Number(a.role === 'dm') || a.username.localeCompare(b.username));
  const roleOf = new Map(story.members.map((m) => [m.userId, m.role]));
  const [groups, gUnread] = await Promise.all([
    prisma.chatGroup.findMany({ where: { storyId: story.id, members: { some: { userId: me.id } } }, include: groupInclude }),
    groupUnread(me.id, story.id),
  ]);
  const groupDtos: ChatGroupDto[] = await Promise.all(
    groups.map(async (g) => {
      const last = await prisma.chatMessage.findFirst({ where: { groupId: g.id }, orderBy: { createdAt: 'desc' }, include: withSender });
      return {
        id: g.id,
        name: g.name,
        createdById: g.createdById,
        ownerId: ownerId(g),
        isOwner: ownerId(g) === me.id,
        canManage: canManageGroup(g, me.id),
        imageUrl: g.imageUpdatedAt ? `/api/chat/groups/${g.id}/image?v=${g.imageUpdatedAt.getTime()}` : null,
        // Besitzer zuerst, danach in Beitrittsreihenfolge
        members: [...g.members].sort((a, b) => Number(b.userId === ownerId(g)) - Number(a.userId === ownerId(g))).map((m) => ({ userId: m.userId, username: m.user.username, role: roleFromMembership(m.user, roleOf.get(m.userId)), isAdmin: m.isAdmin })),
        unread: gUnread.find((u) => u.groupId === g.id)?.count ?? 0,
        last: last ? { body: preview(last), at: last.createdAt.toISOString(), mine: last.senderId === me.id, sender: last.characterName || last.sender.username } : null,
      };
    }),
  );
  groupDtos.sort((a, b) => (b.last?.at ?? '').localeCompare(a.last?.at ?? '') || a.name.localeCompare(b.name));
  // Gespeicherte Wahl nur, wenn der Charakter noch mir gehört und in dieser Geschichte ist
  const saved = story.members.find((m) => m.userId === me.id)?.chatCharacterId ?? null;
  const speakAs = saved && characters.some((c) => c.id === saved) ? saved : null;
  // Bilder je Mitglied: Profilbild und ein Charakter mit Porträt (bevorzugt die eigene Wahl „Schreiben als“)
  const withPortrait = await prisma.character.findMany({ where: { storyId: story.id, data: { contains: '"portrait":"data:image/' } }, select: { id: true, userId: true }, orderBy: { name: 'asc' } });
  const people: ChatStoryDto['people'] = Object.fromEntries(
    story.members.map((m) => {
      const own = withPortrait.filter((c) => c.userId === m.userId);
      const characterId = own.find((c) => c.id === m.chatCharacterId)?.id ?? own[0]?.id ?? null;
      return [m.userId, { avatarUrl: avatarUrlFor(m.userId, m.user.avatarUpdatedAt), characterId }];
    }),
  );
  people[me.id] ??= { avatarUrl: avatarUrlFor(me.id, me.avatarUpdatedAt), characterId: null };
  const body: ChatStoryDto = { storyId: story.id, archived: story.archived, contacts, groups: groupDtos, myCharacters: characters.map((c) => ({ id: c.id, name: c.name || '—' })), speakAs, people };
  res.json(body);
});

/** „Schreiben als“ für diese Geschichte merken (nur eigene Charaktere der Geschichte, null = als Benutzer) */
chatRouter.put('/stories/:storyId/speak-as', async (req, res) => {
  const me = req.user!;
  const story = await loadStory(me, String(req.params.storyId));
  const { characterId } = validate(chatSpeakAsSchema, req.body);
  if (characterId && !(await prisma.character.findFirst({ where: { id: characterId, userId: me.id, storyId: story.id }, select: { id: true } }))) {
    throw badRequest('chat_character_invalid', 'Character not available');
  }
  // Nur Mitglieder haben einen Eintrag (wer eigene Charaktere in der Geschichte hat, ist Mitglied)
  await prisma.storyMember.updateMany({ where: { storyId: story.id, userId: me.id }, data: { chatCharacterId: characterId } });
  res.json({ speakAs: characterId });
});

/** Porträts der Charaktere einer Geschichte (einmal beim Öffnen; für Nachrichten „als Charakter“) */
chatRouter.get('/stories/:storyId/portraits', async (req, res) => {
  const story = await loadStory(req.user, String(req.params.storyId));
  const chars = await prisma.character.findMany({ where: { storyId: story.id }, select: { id: true, data: true } });
  const portraits: Record<string, string> = {};
  for (const c of chars) {
    try {
      const p = (JSON.parse(c.data) as { portrait?: unknown }).portrait;
      if (typeof p === 'string' && p.startsWith('data:image/')) portraits[c.id] = p;
    } catch {
      /* ungültige Daten überspringen */
    }
  }
  res.json({ portraits });
});

function partner(story: Awaited<ReturnType<typeof loadStory>>, userId: string) {
  const m = story.members.find((x) => x.userId === userId);
  if (!m) throw notFound('chat_partner_not_found', 'Not a member of this story');
  return m;
}

/** Verlauf mit einem Mitglied; ?since=ISO liefert nur seither geänderte/neue Nachrichten. Markiert Empfangenes als gelesen. */
chatRouter.get('/stories/:storyId/with/:userId', async (req, res) => {
  const me = req.user!;
  const story = await loadStory(me, String(req.params.storyId));
  const other = partner(story, String(req.params.userId)).userId;
  const since = dateParam(req.query.since);
  const before = dateParam(req.query.before);
  const serverTime = new Date();
  const page = since ? null : await messagePage(between(story.id, me.id, other), before);
  const messages = page ? page.rows : await prisma.chatMessage.findMany({ where: { ...between(story.id, me.id, other), updatedAt: { gt: since! } }, orderBy: { createdAt: 'asc' }, take: MAX_PAGE, include: withSender });
  const read = await prisma.chatMessage.updateMany({ where: { storyId: story.id, senderId: other, recipientId: me.id, readAt: null }, data: { readAt: serverTime } });
  // Lesebestätigung live an den Absender
  if (read.count > 0) publishToUsers([other], { type: 'chat', storyId: story.id });
  res.json({ messages: messages.map((x) => toDto(x, me.id)), serverTime: serverTime.toISOString(), hasMore: page?.hasMore ?? false });
});

chatRouter.post('/stories/:storyId/with/:userId', async (req, res) => {
  const me = req.user!;
  const story = await loadStory(me, String(req.params.storyId));
  if (story.archived) throw forbidden('story_archived', 'Story is archived');
  const other = partner(story, String(req.params.userId)).userId;
  if (other === me.id) throw badRequest('chat_self', 'Cannot chat with yourself');
  const m = await prisma.chatMessage.create({ data: { ...(await messageData(me.id, story.id, req.body, { other })), recipientId: other }, include: withSender });
  publishToUsers([me.id, other], { type: 'chat', storyId: story.id });
  void sendPush([other], { title: m.characterName ? `${m.characterName} (${me.username})` : me.username, body: pushBody(m), url: `/?chat=${story.id}`, tag: `chat-${story.id}-${me.id}` });
  res.status(201).json({ message: toDto(m, me.id) });
});

/**
 * Gemeinsame Felder einer neuen Nachricht; „als Charakter“ nur mit eigenen Charakteren der Geschichte. Antworten nur auf
 * Nachrichten desselben Gesprächs (Gruppe bzw. dieselben zwei Personen); ein Bild wird separat gespeichert.
 */
async function messageData(me: string, storyId: string, raw: unknown, conv: { groupId: string } | { other: string }) {
  const input = validate(chatMessageInputSchema, raw);
  const character = input.characterId ? await prisma.character.findFirst({ where: { id: input.characterId, userId: me, storyId }, select: { id: true, name: true } }) : null;
  if (input.characterId && !character) throw badRequest('chat_character_invalid', 'Character not available');
  let replyToId: string | null = null;
  if (input.replyToId) {
    const r = await prisma.chatMessage.findUnique({ where: { id: input.replyToId }, select: { storyId: true, groupId: true, senderId: true, recipientId: true } });
    const same =
      !!r &&
      r.storyId === storyId &&
      ('groupId' in conv ? r.groupId === conv.groupId : !r.groupId && [r.senderId, r.recipientId].sort().join() === [me, conv.other].sort().join());
    if (!same) throw badRequest('chat_reply_invalid', 'Reply target not in this conversation');
    replyToId = input.replyToId;
  }
  const image = input.image ? await prisma.chatImage.create({ data: { data: input.image } }) : null;
  return {
    storyId,
    senderId: me,
    characterId: character?.id ?? null,
    characterName: character?.name ?? '',
    kind: input.dice ? 'dice' : 'text',
    body: input.dice ? input.body.trim() || input.dice.expression : input.body.trim(),
    dice: input.dice ? JSON.stringify(input.dice) : '',
    replyToId,
    imageId: image?.id ?? null,
  };
}

/** Empfänger von Live-Signalen zu einer Nachricht: beide Gesprächspartner bzw. alle Gruppenmitglieder */
async function audience(m: Pick<ChatMessage, 'senderId' | 'recipientId' | 'groupId'>) {
  if (m.groupId) return (await prisma.chatGroupMember.findMany({ where: { groupId: m.groupId }, select: { userId: true } })).map((x) => x.userId);
  return [m.senderId, m.recipientId].filter((x): x is string => !!x);
}

/** Kurzer Text einer Nachricht für Push-Benachrichtigungen */
const pushBody = (m: { kind: string; body: string; imageId?: string | null }) => (m.kind === 'dice' ? `🎲 ${m.body}` : !m.body && m.imageId ? '📷' : m.body.length > 140 ? `${m.body.slice(0, 139)}…` : m.body);

async function ownMessage(userId: string, id: string) {
  const m = await prisma.chatMessage.findUnique({ where: { id }, include: { story: { select: { archived: true } } } });
  if (!m || m.senderId !== userId) throw notFound('chat_message_not_found', 'Message not found');
  if (m.groupId && !(await prisma.chatGroupMember.findUnique({ where: { groupId_userId: { groupId: m.groupId, userId } } }))) throw notFound('chat_message_not_found', 'Message not found');
  if (m.story.archived) throw forbidden('story_archived', 'Story is archived');
  return m;
}

/** Eigene Nachricht bearbeiten (nur Text, keine Würfe) */
chatRouter.put('/messages/:id', async (req, res) => {
  const m = await ownMessage(req.user!.id, String(req.params.id));
  if (m.deleted || m.kind !== 'text') throw badRequest('chat_not_editable', 'Message cannot be edited');
  const { body } = validate(chatEditSchema, req.body);
  const updated = await prisma.chatMessage.update({ where: { id: m.id }, data: { body, edited: true }, include: withSender });
  publishToUsers(await audience(m), { type: 'chat', storyId: m.storyId });
  res.json({ message: toDto(updated, req.user!.id) });
});

/** Eigene Nachricht löschen (bleibt als „gelöscht“ im Verlauf sichtbar) */
chatRouter.delete('/messages/:id', async (req, res) => {
  const m = await ownMessage(req.user!.id, String(req.params.id));
  const updated = await prisma.chatMessage.update({ where: { id: m.id }, data: { deleted: true, body: '', dice: '', imageId: null }, include: withSender });
  if (m.imageId) await prisma.chatImage.delete({ where: { id: m.imageId } }).catch(() => undefined);
  await prisma.chatReaction.deleteMany({ where: { messageId: m.id } });
  publishToUsers(await audience(m), { type: 'chat', storyId: m.storyId });
  res.json({ message: toDto(updated, req.user!.id) });
});

// ---------------------------------------------------------------- Gruppen

/** Gruppe anlegen: jedes Mitglied der Geschichte; der Ersteller ist automatisch dabei */
/** Nachricht lesen dürfen: Gesprächspartner bzw. Gruppenmitglied */
async function canSeeMessage(userId: string, m: Pick<ChatMessage, 'senderId' | 'recipientId' | 'groupId'>) {
  if (m.groupId) return !!(await prisma.chatGroupMember.findUnique({ where: { groupId_userId: { groupId: m.groupId, userId } } }));
  return m.senderId === userId || m.recipientId === userId;
}

/** Reaktion an/aus (eigene); die Nachricht gilt danach als geändert, damit alle sie neu laden */
chatRouter.post('/messages/:id/reactions', async (req, res) => {
  const me = req.user!;
  const m = await prisma.chatMessage.findUnique({ where: { id: String(req.params.id) }, include: { story: { select: { archived: true } } } });
  if (!m || m.deleted || !(await canSeeMessage(me.id, m))) throw notFound('chat_message_not_found', 'Message not found');
  if (m.story.archived) throw forbidden('story_archived', 'Story is archived');
  const { emoji } = validate(chatReactionSchema, req.body);
  const key = { messageId_userId_emoji: { messageId: m.id, userId: me.id, emoji } };
  if (await prisma.chatReaction.findUnique({ where: key })) await prisma.chatReaction.delete({ where: key });
  else await prisma.chatReaction.create({ data: { messageId: m.id, userId: me.id, emoji } });
  const updated = await prisma.chatMessage.update({ where: { id: m.id }, data: { updatedAt: new Date() }, include: withSender });
  publishToUsers(await audience(m), { type: 'chat', storyId: m.storyId });
  res.json({ message: toDto(updated, me.id) });
});

/** Bild einer Nachricht (nur für Gesprächspartner bzw. Gruppenmitglieder) */
chatRouter.get('/images/:id', async (req, res) => {
  const m = await prisma.chatMessage.findUnique({ where: { imageId: String(req.params.id) }, include: { image: true } });
  if (!m?.image || m.deleted || !(await canSeeMessage(req.user!.id, m))) throw notFound();
  const match = m.image.data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!match) throw notFound();
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(Buffer.from(match[2], 'base64'));
});

chatRouter.post('/stories/:storyId/groups', async (req, res) => {
  const me = req.user!;
  const story = await loadStory(me, String(req.params.storyId));
  if (story.archived) throw forbidden('story_archived', 'Story is archived');
  // Nur echte Mitglieder (ein Admin ohne Mitgliedschaft kann niemanden „hinzuholen“)
  if (!story.members.some((m) => m.userId === me.id)) throw forbidden('chat_group_not_member', 'Only story members can create groups');
  const input = validate(chatGroupInputSchema, req.body);
  const others = validMemberIds(story, input.memberIds, me.id);
  if (others.length === 0) throw badRequest('chat_group_empty', 'Add at least one other member');
  const g = await prisma.chatGroup.create({
    data: { storyId: story.id, name: input.name, createdById: me.id, members: { create: [me.id, ...others].map((userId) => ({ userId, isAdmin: userId !== me.id && (input.adminIds ?? []).includes(userId) })) } },
  });
  publishToUsers([me.id, ...others], { type: 'chat', storyId: story.id });
  res.status(201).json({ group: { id: g.id } });
});

/**
 * Name/Mitglieder ändern: Besitzer und Gruppenadmins. Admins können Besitzer und andere Admins nicht entfernen;
 * Admins ernennen (adminIds) kann nur der Besitzer.
 */
chatRouter.put('/groups/:id', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  if (g.story.archived) throw forbidden('story_archived', 'Story is archived');
  if (!canManageGroup(g, me.id)) throw forbidden('chat_group_forbidden', 'Only the group owner and admins can change it');
  const input = validate(chatGroupInputSchema, req.body);
  const owner = ownerId(g)!;
  const isOwner = owner === me.id;
  const others = validMemberIds(g.story, input.memberIds, me.id);
  const currentAdmins = g.members.filter((m) => m.isAdmin).map((m) => m.userId);
  // Geschützt: Besitzer und – wenn ein Admin ändert – die übrigen Admins
  const wanted = new Set([me.id, owner, ...others, ...(isOwner ? [] : currentAdmins)]);
  if (wanted.size < 2) throw badRequest('chat_group_empty', 'Add at least one other member');
  const admins = new Set((isOwner && input.adminIds ? input.adminIds : currentAdmins).filter((id) => wanted.has(id) && id !== owner));
  const before = g.members.map((m) => m.userId);
  await prisma.$transaction([
    prisma.chatGroup.update({ where: { id: g.id }, data: { name: input.name, createdById: owner } }),
    prisma.chatGroupMember.deleteMany({ where: { groupId: g.id, userId: { notIn: [...wanted] } } }),
    ...[...wanted].filter((id) => !before.includes(id)).map((userId) => prisma.chatGroupMember.create({ data: { groupId: g.id, userId, isAdmin: admins.has(userId) } })),
    ...[...wanted].filter((id) => before.includes(id)).map((userId) => prisma.chatGroupMember.update({ where: { groupId_userId: { groupId: g.id, userId } }, data: { isAdmin: admins.has(userId) } })),
  ]);
  publishToUsers(new Set([...before, ...wanted]), { type: 'chat', storyId: g.storyId });
  res.json({ group: { id: g.id } });
});

/** Gruppenbild setzen oder entfernen: Besitzer und Gruppenadmins */
chatRouter.put('/groups/:id/image', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  if (g.story.archived) throw forbidden('story_archived', 'Story is archived');
  if (!canManageGroup(g, me.id)) throw forbidden('chat_group_forbidden', 'Only the group owner and admins can change it');
  const { image } = validate(chatGroupImageSchema, req.body);
  const updated = image
    ? await prisma.chatGroup.update({ where: { id: g.id }, data: { imageUpdatedAt: new Date(), image: { upsert: { create: { data: image }, update: { data: image } } } } })
    : await prisma.chatGroup.update({ where: { id: g.id }, data: { imageUpdatedAt: null, image: { delete: (await prisma.chatGroupImage.count({ where: { groupId: g.id } })) > 0 } } });
  publishToUsers(g.members.map((m) => m.userId), { type: 'chat', storyId: g.storyId });
  res.json({ imageUrl: updated.imageUpdatedAt ? `/api/chat/groups/${g.id}/image?v=${updated.imageUpdatedAt.getTime()}` : null });
});

/** Gruppenbild abrufen: nur Mitglieder */
chatRouter.get('/groups/:id/image', async (req, res) => {
  const g = await loadGroup(req.user, String(req.params.id));
  const row = await prisma.chatGroupImage.findUnique({ where: { groupId: g.id } });
  const m = row?.data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!m) throw notFound('not_found', 'No image');
  res.setHeader('Content-Type', m[1]);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(Buffer.from(m[2], 'base64'));
});

/** Gruppe verlassen; die letzte Person löscht sie damit */
chatRouter.post('/groups/:id/leave', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  const rest = g.members.filter((m) => m.userId !== me.id);
  if (rest.length === 0) await prisma.chatGroup.delete({ where: { id: g.id } });
  else {
    await prisma.chatGroupMember.delete({ where: { groupId_userId: { groupId: g.id, userId: me.id } } });
    // Besitz geht an den am längsten dabei befindlichen Admin, sonst an das am längsten dabei befindliche Mitglied
    if (ownerId(g) === me.id) {
      const next = rest.find((m) => m.isAdmin) ?? rest[0];
      await prisma.chatGroup.update({ where: { id: g.id }, data: { createdById: next.userId } });
    }
  }
  publishToUsers(g.members.map((m) => m.userId), { type: 'chat', storyId: g.storyId });
  res.status(204).end();
});

/** Gruppe samt Verlauf löschen: nur wer sie verwaltet */
chatRouter.delete('/groups/:id', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  if (ownerId(g) !== me.id) throw forbidden('chat_group_forbidden', 'Only the group owner can delete it');
  await prisma.chatGroup.delete({ where: { id: g.id } });
  publishToUsers(g.members.map((m) => m.userId), { type: 'chat', storyId: g.storyId });
  res.status(204).end();
});

/** Verlauf einer Gruppe (?since=ISO wie bei Zweiergesprächen); markiert als gelesen */
chatRouter.get('/groups/:id/messages', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  const since = dateParam(req.query.since);
  const before = dateParam(req.query.before);
  const serverTime = new Date();
  const page = since ? null : await messagePage({ groupId: g.id }, before);
  const messages = page ? page.rows : await prisma.chatMessage.findMany({ where: { groupId: g.id, updatedAt: { gt: since! } }, orderBy: { createdAt: 'asc' }, take: MAX_PAGE, include: withSender });
  await prisma.chatGroupMember.update({ where: { groupId_userId: { groupId: g.id, userId: me.id } }, data: { lastReadAt: serverTime } });
  res.json({ messages: messages.map((x) => toDto(x, me.id)), serverTime: serverTime.toISOString(), hasMore: page?.hasMore ?? false });
});

chatRouter.post('/groups/:id/messages', async (req, res) => {
  const me = req.user!;
  const g = await loadGroup(me, String(req.params.id));
  if (g.story.archived) throw forbidden('story_archived', 'Story is archived');
  const m = await prisma.chatMessage.create({ data: { ...(await messageData(me.id, g.storyId, req.body, { groupId: g.id })), groupId: g.id }, include: withSender });
  // eigene Nachricht gilt als gelesen
  await prisma.chatGroupMember.update({ where: { groupId_userId: { groupId: g.id, userId: me.id } }, data: { lastReadAt: m.createdAt } });
  publishToUsers(g.members.map((x) => x.userId), { type: 'chat', storyId: g.storyId });
  // @Erwähnungen: Glocke (und Push) für die genannten Gruppenmitglieder
  const mentioned = findMentions(m.body, g.members.map((x) => x.user.username))
    .map((name) => g.members.find((x) => x.user.username === name)!.userId)
    .filter((id) => id !== me.id);
  if (mentioned.length) {
    const story = await prisma.story.findUniqueOrThrow({ where: { id: g.storyId }, select: { name: true } });
    await notifyUsers(mentioned, 'chat_mention', { author: m.characterName || me.username, group: g.name, story: story.name, text: m.body.slice(0, 120), link: `/?chat=${g.storyId}` });
  }
  void sendPush(
    g.members.map((x) => x.userId).filter((id) => id !== me.id),
    { title: g.name, body: `${m.characterName || me.username}: ${pushBody(m)}`, url: `/?chat=${g.storyId}`, tag: `chat-group-${g.id}` },
  );
  res.status(201).json({ message: toDto(m, me.id) });
});
