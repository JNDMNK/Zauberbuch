import { Router, type Request } from 'express';
import type { PartyItem, PartyLog, User } from '@prisma/client';
import {
  COIN_KEYS,
  characterSheetSchema,
  partyCoinsSchema,
  partyItemSchema,
  partyItemUpdateSchema,
  partySplitSchema,
  partyTakeSchema,
  splitCoins,
  type CharacterSheet,
  type Coins,
  type PartyItemDto,
  type PartyLogDto,
  type PartyStateDto,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';

/**
 * Gruppenkasse und gemeinsames Inventar je Geschichte (Infotafel → Gruppenkasse). Alle Mitglieder (und DMs) zahlen
 * ein und entnehmen; Ein-/Auszahlungen mit einem Charakter ändern dessen Bogen (Münzen bzw. Inventar).
 */
export const partyRouter = Router();
partyRouter.use(requireAuth);

const MAX_LOG = 200;
const emptyCoins = (): Coins => ({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
const pickCoins = (o: Coins) => Object.fromEntries(COIN_KEYS.map((k) => [k, o[k]])) as Coins;

function parseSheet(raw: string): CharacterSheet {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
}

/** Mitglied/DM der Geschichte; Schreiben nur, wenn die Geschichte nicht archiviert ist */
async function access(req: Request, storyId: string, write = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (write && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story, role };
}

async function stash(storyId: string): Promise<Coins> {
  const s = await prisma.partyStash.findUnique({ where: { storyId } });
  return s ? pickCoins(s) : emptyCoins();
}

/** Charakter dieser Geschichte, den der Benutzer bearbeiten darf (Besitzer oder Mitbearbeiter) */
async function editableCharacter(req: Request, storyId: string, characterId: string) {
  const c = await prisma.character.findUnique({ where: { id: characterId }, include: { editors: { select: { userId: true } } } });
  if (!c || c.storyId !== storyId) throw badRequest('party_character_invalid', 'Character is not part of this story');
  if (c.userId !== req.user!.id && !c.editors.some((e) => e.userId === req.user!.id)) throw forbidden('party_character_forbidden', 'Not your character');
  return c;
}

/** Bogen speichern und offene Bögen benachrichtigen (laden Münzen und Inventar neu) */
async function saveSheet(c: { id: string; userId: string; editors: { userId: string }[] }, sheet: CharacterSheet) {
  await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
  publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
}

async function log(storyId: string, userId: string, action: PartyLogDto['action'], data: PartyLogDto['data']) {
  await prisma.partyLog.create({ data: { storyId, userId, action, data: JSON.stringify(data) } });
  const old = await prisma.partyLog.findMany({ where: { storyId }, orderBy: { createdAt: 'desc' }, skip: MAX_LOG, select: { id: true } });
  if (old.length) await prisma.partyLog.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  publishToStory(storyId, { type: 'party', storyId });
}

const itemDto = (i: PartyItem): PartyItemDto => ({ id: i.id, name: i.name, qty: i.qty, weight: i.weight, note: i.note, ref: i.ref, updatedAt: i.updatedAt.toISOString() });
const logDto = (l: PartyLog & { user: Pick<User, 'username'> | null }): PartyLogDto => {
  let data: PartyLogDto['data'] = {};
  try {
    data = JSON.parse(l.data);
  } catch {
    /* leer */
  }
  return { id: l.id, user: l.user?.username ?? null, action: l.action as PartyLogDto['action'], data, createdAt: l.createdAt.toISOString() };
};
const nonZero = (c: Partial<Coins>) => Object.fromEntries(Object.entries(c).filter(([, v]) => v)) as Partial<Coins>;

async function state(req: Request, storyId: string, archived: boolean): Promise<PartyStateDto> {
  const [coins, items, logs, chars] = await Promise.all([
    stash(storyId),
    prisma.partyItem.findMany({ where: { storyId }, orderBy: { name: 'asc' } }),
    prisma.partyLog.findMany({ where: { storyId }, orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { username: true } } } }),
    prisma.character.findMany({ where: { storyId }, include: { user: { select: { username: true } }, editors: { select: { userId: true } } }, orderBy: { name: 'asc' } }),
  ]);
  const me = req.user!.id;
  return {
    coins,
    items: items.map(itemDto),
    log: logs.map(logDto),
    myCharacters: chars
      .filter((c) => c.userId === me || c.editors.some((e) => e.userId === me))
      .map((c) => {
        const s = parseSheet(c.data);
        return { id: c.id, name: s.identity.name || c.name || '—', coins: pickCoins(s.coins), inventory: s.inventory.map((i) => ({ name: i.name, qty: i.qty })) };
      }),
    storyCharacters: chars.map((c) => ({ id: c.id, name: c.name || '—', owner: c.user.username })),
    canEdit: !archived,
  };
}

partyRouter.get('/stories/:storyId', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId));
  res.json(await state(req, story.id, story.archived));
});

/** Münzen ein- oder auszahlen; mit Charakter aus bzw. in dessen Bogen */
partyRouter.post('/stories/:storyId/coins', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const input = validate(partyCoinsSchema, req.body);
  const current = await stash(story.id);
  const next = { ...current };
  for (const k of COIN_KEYS) next[k] += input.delta[k];
  if (COIN_KEYS.some((k) => next[k] < 0)) throw badRequest('party_not_enough', 'Not enough coins in the party stash');
  let character: string | undefined;
  if (input.characterId) {
    const c = await editableCharacter(req, story.id, input.characterId);
    const sheet = parseSheet(c.data);
    for (const k of COIN_KEYS) sheet.coins[k] -= input.delta[k];
    if (COIN_KEYS.some((k) => sheet.coins[k] < 0)) throw badRequest('party_character_not_enough', 'The character does not have enough coins');
    await saveSheet(c, sheet);
    character = sheet.identity.name || c.name;
  }
  await prisma.partyStash.upsert({ where: { storyId: story.id }, create: { storyId: story.id, ...next }, update: next });
  await log(story.id, req.user!.id, 'coins', { coins: nonZero(input.delta), character, note: input.note || undefined });
  res.json(await state(req, story.id, false));
});

/** Münzen gleichmäßig auf Charaktere der Geschichte aufteilen (Rest bleibt in der Kasse) */
partyRouter.post('/stories/:storyId/split', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const { characterIds } = validate(partySplitSchema, req.body);
  const chars = await prisma.character.findMany({ where: { id: { in: [...new Set(characterIds)] }, storyId: story.id }, include: { editors: { select: { userId: true } } } });
  if (chars.length === 0) throw badRequest('party_character_invalid', 'No characters of this story');
  const { each, rest } = splitCoins(await stash(story.id), chars.length);
  if (COIN_KEYS.every((k) => each[k] === 0)) throw badRequest('party_nothing_to_split', 'Not enough coins to split');
  const names: string[] = [];
  for (const c of chars) {
    const sheet = parseSheet(c.data);
    for (const k of COIN_KEYS) sheet.coins[k] = Math.min(10_000_000, sheet.coins[k] + each[k]);
    await saveSheet(c, sheet);
    names.push(sheet.identity.name || c.name);
  }
  await prisma.partyStash.upsert({ where: { storyId: story.id }, create: { storyId: story.id, ...rest }, update: rest });
  await log(story.id, req.user!.id, 'split', { coins: nonZero(each), characters: names });
  res.json(await state(req, story.id, false));
});

/** Gegenstand einlagern: neu (Beute) oder aus dem Inventar eines Charakters */
partyRouter.post('/stories/:storyId/items', async (req, res) => {
  const { story } = await access(req, String(req.params.storyId), true);
  const input = validate(partyItemSchema, req.body);
  if ('characterId' in input) {
    const c = await editableCharacter(req, story.id, input.characterId);
    const sheet = parseSheet(c.data);
    const item = sheet.inventory[input.index];
    if (!item || !item.name.trim()) throw badRequest('party_item_invalid', 'Item not found in the inventory');
    const qty = Math.min(input.qty, Math.max(1, item.qty));
    if (item.qty <= qty) sheet.inventory.splice(input.index, 1);
    else item.qty -= qty;
    await saveSheet(c, sheet);
    // gleicher Gegenstand schon im Lager → Anzahl erhöhen
    const same = await prisma.partyItem.findFirst({ where: { storyId: story.id, name: item.name, ref: item.ref ?? null, note: '' } });
    if (same) await prisma.partyItem.update({ where: { id: same.id }, data: { qty: Math.min(100000, same.qty + qty) } });
    else await prisma.partyItem.create({ data: { storyId: story.id, name: item.name, qty, weight: item.weight, ref: item.ref } });
    await log(story.id, req.user!.id, 'item_deposit', { item: item.name, qty, character: sheet.identity.name || c.name });
  } else {
    await prisma.partyItem.create({ data: { storyId: story.id, name: input.name, qty: input.qty, weight: input.weight, note: input.note, ref: input.ref } });
    await log(story.id, req.user!.id, 'item_add', { item: input.name, qty: input.qty, note: input.note || undefined });
  }
  res.status(201).json(await state(req, story.id, false));
});

async function loadItem(req: Request) {
  const item = await prisma.partyItem.findUnique({ where: { id: String(req.params.id) } });
  if (!item) throw notFound();
  await access(req, item.storyId, true);
  return item;
}

partyRouter.patch('/items/:id', async (req, res) => {
  const item = await loadItem(req);
  const input = validate(partyItemUpdateSchema, req.body);
  await prisma.partyItem.update({ where: { id: item.id }, data: input });
  await log(item.storyId, req.user!.id, 'item_edit', { item: input.name ?? item.name, qty: input.qty });
  res.json(await state(req, item.storyId, false));
});

/** Gegenstand (ganz oder teilweise) in den Bogen eines eigenen Charakters nehmen */
partyRouter.post('/items/:id/take', async (req, res) => {
  const item = await loadItem(req);
  const { characterId, qty: wanted } = validate(partyTakeSchema, req.body);
  const qty = Math.min(wanted, item.qty);
  const c = await editableCharacter(req, item.storyId, characterId);
  const sheet = parseSheet(c.data);
  if (sheet.inventory.length >= 300) throw badRequest('party_inventory_full', 'Inventory is full');
  const same = sheet.inventory.find((i) => i.name === item.name && (i.ref ?? null) === (item.ref ?? null));
  if (same) same.qty = Math.min(100000, same.qty + qty);
  else sheet.inventory.push({ name: item.name.slice(0, 150), qty, weight: item.weight, ref: item.ref });
  await saveSheet(c, sheet);
  if (qty >= item.qty) await prisma.partyItem.delete({ where: { id: item.id } });
  else await prisma.partyItem.update({ where: { id: item.id }, data: { qty: item.qty - qty } });
  await log(item.storyId, req.user!.id, 'item_take', { item: item.name, qty, character: sheet.identity.name || c.name });
  res.json(await state(req, item.storyId, false));
});

partyRouter.delete('/items/:id', async (req, res) => {
  const item = await loadItem(req);
  await prisma.partyItem.delete({ where: { id: item.id } });
  await log(item.storyId, req.user!.id, 'item_delete', { item: item.name, qty: item.qty });
  res.json(await state(req, item.storyId, false));
});

/** Beute (z. B. aus einem Kampf) in die Gruppenkasse legen: Münzen und neue Gegenstände */
export async function addLoot(storyId: string, userId: string, loot: { coins: Record<(typeof COIN_KEYS)[number], number>; items: { name: string; qty: number }[] }, note: string) {
  const current = await stash(storyId);
  const next = { ...current };
  for (const k of COIN_KEYS) next[k] = Math.min(100_000_000, next[k] + (loot.coins[k] ?? 0));
  if (COIN_KEYS.some((k) => (loot.coins[k] ?? 0) > 0)) {
    await prisma.partyStash.upsert({ where: { storyId }, create: { storyId, ...next }, update: next });
    await log(storyId, userId, 'coins', { coins: nonZero(loot.coins), note });
  }
  for (const item of loot.items) {
    const same = await prisma.partyItem.findFirst({ where: { storyId, name: item.name, ref: null, note } });
    if (same) await prisma.partyItem.update({ where: { id: same.id }, data: { qty: Math.min(100000, same.qty + item.qty) } });
    else await prisma.partyItem.create({ data: { storyId, name: item.name, qty: item.qty, note } });
    await log(storyId, userId, 'item_add', { item: item.name, qty: item.qty, note });
  }
}
