import { Router, type Request } from 'express';
import type { StoryNpc } from '@prisma/client';
import { npcInputSchema, npcNoteSchema, npcUpdateSchema, type NpcAttitude, type NpcDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { notifyUsers } from '../lib/notifications';

/**
 * NPC-Verzeichnis (Infotafel → NPCs): Der DM pflegt NPCs und gibt sie frei (mit Bild); Spieler sehen freigegebene,
 * legen eigene private Einträge an und führen zu jedem NPC eine private Notiz.
 */
export const npcsRouter = Router();
npcsRouter.use(requireAuth);

async function access(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, name: true, archived: true, members: { select: { userId: true } } } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  return { story, dm: role === 'dm' };
}

const toDto = (n: StoryNpc, dm: boolean, myNote: string): NpcDto => ({
  id: n.id,
  name: n.name,
  role: n.role,
  location: n.location,
  attitude: n.attitude as NpcAttitude,
  description: n.description,
  imageUrl: n.imageUrl,
  revealed: n.ownerId ? false : n.revealed,
  own: n.ownerId !== null,
  dmNoteId: dm ? n.dmNoteId : null,
  myNote,
  revealedAt: n.revealedAt?.toISOString() ?? null,
  updatedAt: n.updatedAt.toISOString(),
});

/** Bild eines freigegebenen NPC für Mitglieder sichtbar machen */
export async function publishNpcImage(storyId: string, imageUrl: string | null) {
  const id = imageUrl && /\/api\/dm-notes\/images\/([a-z0-9]+)/.exec(imageUrl)?.[1];
  if (id) await prisma.dmNoteImage.updateMany({ where: { id, storyId }, data: { public: true } });
}

/** Spieler über einen neu freigegebenen NPC informieren */
export async function announceNpc(story: { id: string; name: string; members: { userId: string }[] }, by: { id: string; username: string }, npc: StoryNpc) {
  await publishNpcImage(story.id, npc.imageUrl);
  await notifyUsers(
    story.members.map((m) => m.userId).filter((id) => id !== by.id),
    'npc_revealed',
    { dm: by.username, npc: npc.name, story: story.name, link: `/board/${story.id}?tab=npcs` },
  );
}

async function loadNpc(req: Request) {
  const npc = await prisma.storyNpc.findUnique({ where: { id: String(req.params.id) } });
  if (!npc) throw notFound();
  const { story, dm } = await access(req, npc.storyId);
  const mine = npc.ownerId === req.user!.id;
  // Eigene Einträge sieht nur der Besitzer; DM-Einträge sehen DMs immer, Spieler nur freigegeben
  const visible = npc.ownerId ? mine : dm || npc.revealed;
  if (!visible) throw notFound();
  return { npc, story, dm, canEdit: npc.ownerId ? mine : dm };
}

const notify = (story: { id: string }, npc: StoryNpc, userId: string) =>
  npc.ownerId ? publishToUsers([userId], { type: 'npcs', storyId: story.id }) : publishToStory(story.id, { type: 'npcs', storyId: story.id });

npcsRouter.get('/stories/:storyId', async (req, res) => {
  const { story, dm } = await access(req, String(req.params.storyId));
  const npcs = await prisma.storyNpc.findMany({
    where: { storyId: story.id, OR: [{ ownerId: req.user!.id }, { ownerId: null, ...(dm ? {} : { revealed: true }) }] },
    include: { notes: { where: { userId: req.user!.id }, select: { body: true } } },
    orderBy: { name: 'asc' },
  });
  res.json({ npcs: npcs.map((n) => toDto(n, dm, n.notes[0]?.body ?? '')), canManage: dm, archived: story.archived });
});

npcsRouter.post('/stories/:storyId', async (req, res) => {
  const { story, dm } = await access(req, String(req.params.storyId));
  if (story.archived) throw conflict('story_archived', 'Story is archived');
  const input = validate(npcInputSchema, req.body);
  // Spieler: eigener privater Eintrag, ohne Bild-Upload (der ist DMs vorbehalten)
  const data = dm
    ? { ...input, ownerId: null, revealedAt: input.revealed ? new Date() : null }
    : { ...input, imageUrl: null, revealed: false, ownerId: req.user!.id };
  const npc = await prisma.storyNpc.create({ data: { ...data, storyId: story.id } });
  if (dm && npc.revealed) await announceNpc(story, req.user!, npc);
  notify(story, npc, req.user!.id);
  res.status(201).json({ npc: toDto(npc, dm, '') });
});

npcsRouter.put('/:id', async (req, res) => {
  const { npc, story, dm, canEdit } = await loadNpc(req);
  if (!canEdit) throw forbidden();
  if (story.archived) throw conflict('story_archived', 'Story is archived');
  const input = validate(npcUpdateSchema, req.body);
  if (npc.ownerId) {
    delete input.imageUrl;
    delete input.revealed;
  }
  const newlyRevealed = !npc.ownerId && input.revealed === true && !npc.revealed;
  const updated = await prisma.storyNpc.update({ where: { id: npc.id }, data: { ...input, ...(newlyRevealed ? { revealedAt: new Date() } : {}) } });
  if (newlyRevealed) await announceNpc(story, req.user!, updated);
  else if (updated.revealed) await publishNpcImage(story.id, updated.imageUrl);
  notify(story, updated, req.user!.id);
  const note = await prisma.npcNote.findUnique({ where: { npcId_userId: { npcId: npc.id, userId: req.user!.id } } });
  res.json({ npc: toDto(updated, dm, note?.body ?? '') });
});

npcsRouter.delete('/:id', async (req, res) => {
  const { npc, story, canEdit } = await loadNpc(req);
  if (!canEdit) throw forbidden();
  await prisma.storyNpc.delete({ where: { id: npc.id } });
  notify(story, npc, req.user!.id);
  res.status(204).end();
});

/** Private Notiz zum NPC (jedes Mitglied, das ihn sieht); leer = löschen */
npcsRouter.put('/:id/note', async (req, res) => {
  const { npc } = await loadNpc(req);
  const { body } = validate(npcNoteSchema, req.body);
  const key = { npcId_userId: { npcId: npc.id, userId: req.user!.id } };
  if (body.trim()) await prisma.npcNote.upsert({ where: key, create: { npcId: npc.id, userId: req.user!.id, body }, update: { body } });
  else await prisma.npcNote.deleteMany({ where: { npcId: npc.id, userId: req.user!.id } });
  res.json({ ok: true });
});

/** „Erwähnt in“: Beiträge (und für DMs DM-Notizen), die den NPC mit @[Name] erwähnen */
npcsRouter.get('/:id/mentions', async (req, res) => {
  const { npc, dm } = await loadNpc(req);
  const needle = `@[${npc.name}]`;
  const [posts, notes] = await Promise.all([
    prisma.boardPost.findMany({ where: { storyId: npc.storyId, deletedAt: null, body: { contains: needle } }, select: { id: true, title: true, body: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 30 }),
    dm ? prisma.dmNote.findMany({ where: { storyId: npc.storyId, body: { contains: needle } }, select: { id: true, title: true, updatedAt: true }, orderBy: { updatedAt: 'desc' }, take: 30 }) : Promise.resolve([]),
  ]);
  const snippet = (body: string) => body.replace(/[#*_>`[\]()!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  res.json({
    mentions: [
      ...posts.map((p) => ({ kind: 'post' as const, id: p.id, title: p.title || snippet(p.body), date: p.createdAt.toISOString() })),
      ...notes.map((n) => ({ kind: 'dmnote' as const, id: n.id, title: n.title, date: n.updatedAt.toISOString() })),
    ],
  });
});
