import { Router, type Request } from 'express';
import type { DoorKey } from '@prisma/client';
import { MAX_KEYS, doorKeyGiveSchema, doorKeyInputSchema, holdsKey, mapWallSchema, type DoorKeyDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { notifyUsers } from '../lib/notifications';
import { inTurn } from '../lib/inTurn';
import { parseSheet, saveSheet } from './party';

/** Schlüssel für Türen auf Karten: Der DM legt sie an und verteilt sie; alles hier ist nur für ihn */
export const keysRouter = Router();
keysRouter.use(requireAuth);

async function requireDm(req: Request, storyId: string, write = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { name: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound();
  if (role !== 'dm') throw forbidden();
  if (write && story.archived) throw conflict('story_archived', 'Story is archived');
  return story;
}
async function load(req: Request) {
  const k = await prisma.doorKey.findUnique({ where: { id: String(req.params.id) } });
  if (!k) throw notFound();
  return { key: k, story: await requireDm(req, k.storyId, true) };
}
const keyOfWall = (w: unknown) => {
  const v = mapWallSchema.safeParse(w);
  return v.success ? v.data.lock?.keyId : null;
};

async function toDtos(storyId: string, list: DoorKey[]): Promise<DoorKeyDto[]> {
  if (!list.length) return [];
  const [maps, chars, boxes, stash] = await Promise.all([
    prisma.storyMap.findMany({ where: { storyId, walls: { contains: '"keyId":"' } }, select: { id: true, name: true, walls: true }, orderBy: { createdAt: 'asc' } }),
    prisma.character.findMany({ where: { storyId, data: { contains: '"keyId":"' } }, select: { id: true, name: true, data: true }, orderBy: { name: 'asc' } }),
    prisma.mapContainer.findMany({ where: { map: { storyId }, items: { some: { keyId: { not: null } } } }, select: { name: true, map: { select: { name: true } }, items: { select: { keyId: true } } } }),
    prisma.partyItem.findMany({ where: { storyId, keyId: { not: null } }, select: { keyId: true } }),
  ]);
  const doors = maps.map((m) => ({ mapId: m.id, map: m.name, keys: (JSON.parse(m.walls) as unknown[]).map(keyOfWall) }));
  const sheets = chars.map((c) => ({ id: c.id, name: c.name || '—', sheet: parseSheet(c.data) }));
  return list.map((k) => ({
    id: k.id,
    name: k.name,
    doors: doors.map(({ keys, ...m }) => ({ ...m, count: keys.filter((x) => x === k.id).length })).filter((m) => m.count > 0),
    holders: sheets.filter((c) => holdsKey(c.sheet, k.id)).map(({ id, name }) => ({ id, name })),
    chests: boxes.filter((b) => b.items.some((i) => i.keyId === k.id)).map((b) => ({ map: b.map.name, name: b.name })),
    inStash: stash.some((i) => i.keyId === k.id),
  }));
}
const changed = (storyId: string) => publishToStory(storyId, { type: 'keys', storyId }, 'dm');

keysRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await requireDm(req, storyId);
  const [keys, characters] = await Promise.all([prisma.doorKey.findMany({ where: { storyId }, orderBy: { name: 'asc' } }), prisma.character.findMany({ where: { storyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } })]);
  res.json({ keys: await toDtos(storyId, keys), characters: characters.map((c) => ({ id: c.id, name: c.name || '—' })) });
});

keysRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await requireDm(req, storyId, true);
  const { name } = validate(doorKeyInputSchema, req.body);
  if ((await prisma.doorKey.count({ where: { storyId } })) >= MAX_KEYS) throw badRequest('keys_full', 'Too many keys');
  const key = await prisma.doorKey.create({ data: { storyId, name } });
  changed(storyId);
  res.status(201).json({ key: (await toDtos(storyId, [key]))[0] });
});

/** Umbenennen: schon verteilte Schlüssel behalten ihren Namen und passen weiter */
keysRouter.put('/:id', async (req, res) => {
  const { key } = await load(req);
  const row = await prisma.doorKey.update({ where: { id: key.id }, data: validate(doorKeyInputSchema, req.body) });
  changed(key.storyId);
  res.json({ key: (await toDtos(key.storyId, [row]))[0] });
});

/** Löschen: Türen und Gegenstände bleiben, der Schlüssel passt aber nirgends mehr */
keysRouter.delete('/:id', async (req, res) => {
  const { key } = await load(req);
  await inTurn(key.storyId, async () => {
    for (const m of await prisma.storyMap.findMany({ where: { storyId: key.storyId, walls: { contains: key.id } }, select: { id: true, walls: true } })) await prisma.storyMap.update({ where: { id: m.id }, data: { walls: m.walls.replaceAll(`"keyId":"${key.id}"`, '"keyId":null') } });
    await prisma.doorKey.delete({ where: { id: key.id } });
  });
  changed(key.storyId);
  publishToStory(key.storyId, { type: 'maps', storyId: key.storyId });
  res.status(204).end();
});

/** Ins Inventar geben; wer ihn schon hat, bekommt keinen zweiten */
keysRouter.post('/:id/give', async (req, res) => {
  const { key, story } = await load(req);
  const ids = [...new Set(validate(doorKeyGiveSchema, req.body).characterIds)];
  await inTurn(key.storyId, async () => {
    const chars = await prisma.character.findMany({ where: { id: { in: ids }, storyId: key.storyId }, include: { editors: { select: { userId: true } } } });
    if (chars.length !== ids.length) throw badRequest('party_character_invalid', 'Character is not part of this story');
    const todo = chars.map((c) => ({ c, sheet: parseSheet(c.data) })).filter(({ sheet }) => !holdsKey(sheet, key.id));
    if (todo.some(({ sheet }) => sheet.inventory.length >= 300)) throw badRequest('party_inventory_full', 'Inventory is full');
    for (const { c, sheet } of todo) {
      sheet.inventory.push({ name: key.name, qty: 1, weight: 0, ref: null, keyId: key.id });
      await saveSheet(c, sheet);
      const users = [c.userId, ...c.editors.map((e) => e.userId)].filter((u) => u !== req.user!.id);
      await notifyUsers(users, 'loot_received', { dm: req.user!.username, character: c.name || '—', list: key.name, story: story.name, link: `/characters/${c.id}` });
    }
  });
  changed(key.storyId);
  res.json({ key: (await toDtos(key.storyId, [key]))[0] });
});
