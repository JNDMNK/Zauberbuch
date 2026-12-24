import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { TRASH_DAYS, trashRestoreSchema, type TrashItemDto, type TrashKind } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { dmStoryIds } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { logger } from '../lib/logger';
import { purgeTrash, restoreFromTrash } from '../lib/trash';
import { assertCharacterLimit } from './characters';

/** Papierkorb: Admin sieht alles, Dungeon Master die Karten ihrer Geschichten, jeder seine eigenen Charaktere */
export const trashRouter = Router();
trashRouter.use(requireAuth);

async function visible(req: Request): Promise<Prisma.TrashItemWhereInput> {
  const me = req.user!;
  if (me.role === 'admin') return {};
  return { OR: [{ kind: 'character', ownerId: me.id }, { kind: 'map', storyId: { in: await dmStoryIds(me) } }] };
}

async function load(req: Request) {
  const item = await prisma.trashItem.findFirst({ where: { id: String(req.params.id), ...(await visible(req)) } });
  if (!item) throw notFound('trash_not_found', 'Entry not found');
  return item;
}

trashRouter.get('/', async (req, res) => {
  await purgeTrash();
  const list = await prisma.trashItem.findMany({ where: await visible(req), orderBy: { deletedAt: 'desc' } });
  const [users, stories] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: list.flatMap((i) => (i.ownerId ? [i.ownerId] : [])) } }, select: { id: true } }),
    prisma.story.findMany({ where: { id: { in: list.flatMap((i) => (i.storyId ? [i.storyId] : [])) } }, select: { id: true } }),
  ]);
  const items: TrashItemDto[] = list.map((i) => ({
    id: i.id,
    kind: i.kind as TrashKind,
    name: i.name,
    storyName: i.kind === 'story' ? '' : i.storyName,
    ownerName: i.ownerName,
    deletedBy: i.deletedByName,
    deletedAt: i.deletedAt.toISOString(),
    purgeAt: new Date(i.deletedAt.getTime() + TRASH_DAYS * 86_400_000).toISOString(),
    needsOwner: i.kind === 'character' && !users.some((u) => u.id === i.ownerId),
    storyGone: i.kind === 'map' && !stories.some((s) => s.id === i.storyId),
  }));
  res.json({ items });
});

trashRouter.post('/:id/restore', async (req, res) => {
  const item = await load(req);
  const { ownerId } = validate(trashRestoreSchema, req.body ?? {});
  // einen neuen Besitzer gibt es nur, wenn der bisherige gelöscht wurde, und nur durch den Admin
  const ownerGone = item.kind === 'character' && !(await prisma.user.count({ where: { id: item.ownerId ?? '' } }));
  if (ownerId && (req.user!.role !== 'admin' || !ownerGone)) throw forbidden();
  if (item.kind === 'character') await assertCharacterLimit(ownerId ?? item.ownerId ?? '');
  const r = await restoreFromTrash(item.id, ownerId);
  logger.info(`Papierkorb: ${item.kind} „${item.name}“ wiederhergestellt durch ${req.user!.username}`);
  if (r.kind === 'character') {
    const c = await prisma.character.findUniqueOrThrow({ where: { id: r.entityId }, select: { userId: true, storyId: true } });
    publishToUsers([c.userId], { type: 'character', characterId: r.entityId });
    if (c.storyId) publishToStory(c.storyId, { type: 'party', storyId: c.storyId });
  } else if (r.storyId) publishToStory(r.storyId, r.kind === 'map' ? { type: 'maps', storyId: r.storyId } : { type: 'board', storyId: r.storyId });
  res.json({ kind: r.kind, entityId: r.entityId, storyId: r.storyId });
});

/** Endgültig löschen */
trashRouter.delete('/:id', async (req, res) => {
  const item = await load(req);
  await prisma.trashItem.delete({ where: { id: item.id } });
  logger.info(`Papierkorb: ${item.kind} „${item.name}“ endgültig gelöscht durch ${req.user!.username}`);
  res.status(204).end();
});
