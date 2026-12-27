import { Router, type Request } from 'express';
import type { MagicItem, PartyItem, PartyLog, User } from '@prisma/client';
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
import { effectiveCatalog } from './catalog';
import { notifyUsers } from '../lib/notifications';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { maskedName, unknownItems } from '../lib/unknownItems';

/**
 * Gruppenkasse und gemeinsames Inventar je Geschichte (Infotafel → Gruppenkasse). Alle Mitglieder (und DMs) zahlen
 * ein und entnehmen; Ein-/Auszahlungen mit einem Charakter ändern dessen Bogen (Münzen bzw. Inventar).
 */
export const partyRouter = Router();
partyRouter.use(requireAuth);

const MAX_LOG = 200;
const emptyCoins = (): Coins => ({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
const pickCoins = (o: Coins) => Object.fromEntries(COIN_KEYS.map((k) => [k, o[k]])) as Coins;

export function parseSheet(raw: string): CharacterSheet {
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

export async function stash(storyId: string): Promise<Coins> {
  const s = await prisma.partyStash.findUnique({ where: { storyId } });
  return s ? pickCoins(s) : emptyCoins();
}

/** Charakter dieser Geschichte, den der Benutzer bearbeiten darf (Besitzer oder Mitbearbeiter) */
export async function editableCharacter(req: Request, storyId: string, characterId: string) {
  const c = await prisma.character.findUnique({ where: { id: characterId }, include: { editors: { select: { userId: true } } } });
  if (!c || c.storyId !== storyId) throw badRequest('party_character_invalid', 'Character is not part of this story');
  if (c.userId !== req.user!.id && !c.editors.some((e) => e.userId === req.user!.id)) throw forbidden('party_character_forbidden', 'Not your character');
  return c;
}

/** Bogen speichern und offene Bögen benachrichtigen (laden Münzen und Inventar neu) */
export async function saveSheet(c: { id: string; userId: string; editors: { userId: string }[] }, sheet: CharacterSheet) {
  await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
  publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
}

export async function log(storyId: string, userId: string, action: PartyLogDto['action'], data: PartyLogDto['data']) {
  await prisma.partyLog.create({ data: { storyId, userId, action, data: JSON.stringify(data) } });
  const old = await prisma.partyLog.findMany({ where: { storyId }, orderBy: { createdAt: 'desc' }, skip: MAX_LOG, select: { id: true } });
  if (old.length) await prisma.partyLog.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  publishToStory(storyId, { type: 'party', storyId });
}

const itemDto = (i: PartyItem, unknown: MagicItem | undefined): PartyItemDto => ({ id: i.id, name: i.name, qty: i.qty, weight: i.weight, note: i.note, ref: i.ref, letterId: i.letterId, isKey: !!i.keyId, unknown: unknown ? { itemId: unknown.id, name: unknown.name, nameEn: unknown.nameEn } : null, updatedAt: i.updatedAt.toISOString() });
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
  const unknown = (await storyRole(req.user!, storyId)) === 'dm' ? await unknownItems(storyId, items.map((i) => i.magicItemId)) : null;
  return {
    coins,
    items: items.map((i) => itemDto(i, i.magicItemId ? unknown?.get(i.magicItemId) : undefined)),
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
    const same = await prisma.partyItem.findFirst({ where: { storyId: story.id, name: item.name, ref: item.ref ?? null, letterId: item.letterId || null, magicItemId: item.magicItemId || null, keyId: item.keyId || null, note: '' } });
    if (same) await prisma.partyItem.update({ where: { id: same.id }, data: { qty: Math.min(100000, same.qty + qty) } });
    else await prisma.partyItem.create({ data: { storyId: story.id, name: item.name, qty, weight: item.weight, ref: item.ref, letterId: item.letterId || null, magicItemId: item.magicItemId || null, keyId: item.keyId || null } });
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

/** Charakter zum Besitzer machen; falsch, wenn er es schon ist oder es den Gegenstand nicht mehr gibt */
async function giveMagicItem(itemId: string, characterId: string): Promise<boolean> {
  const key = { itemId, characterId };
  if (!(await prisma.magicItem.count({ where: { id: itemId } })) || (await prisma.magicItemHolder.count({ where: key }))) return false;
  await prisma.magicItemHolder.create({ data: key });
  return true;
}

/** Gegenstand (ganz oder teilweise) in den Bogen eines eigenen Charakters nehmen */
partyRouter.post('/items/:id/take', async (req, res) => {
  const item = await loadItem(req);
  const { characterId, qty: wanted } = validate(partyTakeSchema, req.body);
  const qty = Math.min(wanted, item.qty);
  const c = await editableCharacter(req, item.storyId, characterId);
  const sheet = parseSheet(c.data);
  if (sheet.inventory.length >= 300) throw badRequest('party_inventory_full', 'Inventory is full');
  // magischer Gegenstand: das erste Stück wird Besitz (Reiter „Magische Gegenstände“), weitere kommen ins Inventar
  const rest = qty - (item.magicItemId && (await giveMagicItem(item.magicItemId, c.id)) ? 1 : 0);
  const link = (await unknownItems(item.storyId, [item.magicItemId])).size ? item.magicItemId : null;
  const same = sheet.inventory.find((i) => i.name === item.name && (i.ref ?? null) === (item.ref ?? null) && (i.letterId || null) === item.letterId && (i.magicItemId || null) === link && (i.keyId || null) === item.keyId);
  if (rest > 0 && same) same.qty = Math.min(100000, same.qty + rest);
  else if (rest > 0) sheet.inventory.push({ name: item.name.slice(0, 150), qty: rest, weight: item.weight, ref: item.ref, ...(item.letterId && { letterId: item.letterId }), ...(link && { magicItemId: link }), ...(item.keyId && { keyId: item.keyId }) });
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

/**
 * Beute verteilen (z. B. nach einem Kampf): Münzen in die Gruppenkasse, gleichmäßig aufgeteilt oder an einen
 * Charakter; Gegenstände in die Gruppenkasse oder direkt an Charaktere (magische Gegenstände als Besitz,
 * Ausrüstung ins Inventar). Empfänger werden benachrichtigt. Gibt eine Zusammenfassung für das Protokoll zurück.
 */
export async function distributeLoot(
  storyId: string,
  by: { id: string; username: string },
  loot: LootData,
  note: string,
  defaultSplit: string[],
): Promise<{ coinsTo: string; items: { name: string; qty: number; to: string }[] }> {
  const charIds = new Set<string>([...loot.items.map((i) => i.target), loot.coinsTarget].filter((t) => t !== 'party' && t !== 'split'));
  const splitIds = loot.coinsTarget === 'split' ? (loot.splitAmong.length ? loot.splitAmong : defaultSplit) : [];
  splitIds.forEach((id) => charIds.add(id));
  const chars = await prisma.character.findMany({ where: { id: { in: [...charIds] } }, include: { editors: { select: { userId: true } } } });
  if (chars.length !== charIds.size || chars.some((c) => c.storyId !== storyId)) throw badRequest('party_character_invalid', 'Character is not part of this story');
  if (loot.coinsTarget === 'split' && splitIds.length === 0 && COIN_KEYS.some((k) => loot.coins[k] > 0)) throw badRequest('loot_no_characters', 'No characters to split among');
  const sheets = new Map(chars.map((c) => [c.id, { c, sheet: parseSheet(c.data), gained: [] as string[] }]));
  const nameOf = (id: string) => {
    const e = sheets.get(id);
    return e ? e.sheet.identity.name || e.c.name || '—' : '';
  };
  const coinText = (c: Partial<Coins>) => COIN_KEYS.filter((k) => (c[k] ?? 0) > 0).map((k) => `${c[k]} ${k.toUpperCase()}`).join(', ');
  // ein Bogen fasst 300 Zeilen; mehr ließe sich nicht mehr laden
  for (const [id, e] of sheets) if (e.sheet.inventory.length + loot.items.filter((i) => i.target === id).length > 300) throw badRequest('party_inventory_full', 'Inventory is full');
  // Münzen
  const hasCoins = COIN_KEYS.some((k) => loot.coins[k] > 0);
  let partyCoins: Coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
  let coinsTo = 'party';
  if (hasCoins) {
    if (loot.coinsTarget === 'party') partyCoins = { ...loot.coins };
    else if (loot.coinsTarget === 'split') {
      const { each, rest } = splitCoins({ ...loot.coins }, splitIds.length);
      partyCoins = rest;
      for (const id of splitIds) {
        const e = sheets.get(id)!;
        for (const k of COIN_KEYS) e.sheet.coins[k] = Math.min(10_000_000, e.sheet.coins[k] + each[k]);
        if (COIN_KEYS.some((k) => each[k] > 0)) e.gained.push(coinText(each));
      }
      coinsTo = `split:${splitIds.map(nameOf).join(', ')}`;
    } else {
      const e = sheets.get(loot.coinsTarget)!;
      for (const k of COIN_KEYS) e.sheet.coins[k] = Math.min(10_000_000, e.sheet.coins[k] + loot.coins[k]);
      e.gained.push(coinText(loot.coins));
      coinsTo = nameOf(loot.coinsTarget);
    }
    if (COIN_KEYS.some((k) => partyCoins[k] > 0)) {
      const current = await stash(storyId);
      const next = { ...current };
      for (const k of COIN_KEYS) next[k] = Math.min(100_000_000, next[k] + partyCoins[k]);
      await prisma.partyStash.upsert({ where: { storyId }, create: { storyId, ...next }, update: next });
      await log(storyId, by.id, 'coins', { coins: nonZero(partyCoins), note });
    }
  }
  // Gegenstände
  const catalogIds = loot.items.map((i) => i.catalogId).filter((x): x is string => !!x);
  const catalog = catalogIds.length ? new Map((await effectiveCatalog(storyId)).map((c) => [c.id, c])) : new Map();
  const magicIds = loot.items.map((i) => i.magicItemId).filter((x): x is string => !!x);
  const magic = new Map((await prisma.magicItem.findMany({ where: { id: { in: magicIds } }, select: { id: true, name: true, weight: true } })).map((m) => [m.id, m]));
  const keyIds = loot.items.flatMap((i) => (i.keyId ? [i.keyId] : []));
  const keys = new Set(keyIds.length ? (await prisma.doorKey.findMany({ where: { id: { in: keyIds }, storyId }, select: { id: true } })).map((k) => k.id) : []);
  const summary: { name: string; qty: number; to: string }[] = [];
  const unknown = await unknownItems(storyId, magicIds);
  for (const entry of loot.items) {
    // unbekannte magische Gegenstände heißen überall, wo Spieler sie sehen, nur „verzierter Ring“
    const hidden = entry.magicItemId ? unknown.get(entry.magicItemId) : undefined;
    const item = hidden ? { ...entry, name: maskedName(hidden, entry.name) } : entry;
    const link = hidden?.id ?? null;
    const keyId = item.keyId && keys.has(item.keyId) ? item.keyId : null;
    const cat = item.catalogId ? catalog.get(item.catalogId) : undefined;
    const mag = item.magicItemId ? magic.get(item.magicItemId) : undefined;
    if (item.target === 'party') {
      const ref = cat ? cat.id : null;
      const itemNote = mag && !hidden ? `${note} · magisch` : note;
      const same = await prisma.partyItem.findFirst({ where: { storyId, name: item.name, ref, letterId: null, magicItemId: mag?.id ?? null, keyId, note: itemNote } });
      if (same) await prisma.partyItem.update({ where: { id: same.id }, data: { qty: Math.min(100000, same.qty + item.qty) } });
      else await prisma.partyItem.create({ data: { storyId, name: item.name, qty: item.qty, weight: cat?.weight ?? mag?.weight ?? 0, ref, magicItemId: mag?.id ?? null, keyId, note: itemNote } });
      await log(storyId, by.id, 'item_add', { item: item.name, qty: item.qty, note: itemNote });
      summary.push({ name: item.name, qty: item.qty, to: 'party' });
      continue;
    }
    const e = sheets.get(item.target)!;
    let rest = item.qty;
    if (mag) {
      // magischer Gegenstand: Besitz (erscheint unter „Magische Gegenstände“ im Bogen); besitzen kann man ihn nur
      // einmal, weitere Stücke (z. B. drei Heiltränke) kommen ins Inventar
      if (await giveMagicItem(mag.id, e.c.id)) rest--;
    }
    if (rest > 0) {
      const inv = e.sheet.inventory;
      const same = inv.find((x) => x.name === item.name && !x.letterId && (x.magicItemId || null) === link && (x.keyId || null) === keyId && (x.ref ?? null) === (cat?.id ?? null));
      if (same) same.qty = Math.min(100000, same.qty + rest);
      else inv.push({ name: item.name, qty: rest, weight: cat?.weight ?? mag?.weight ?? 0, ref: cat?.id ?? null, ...(link && { magicItemId: link }), ...(keyId && { keyId }) });
    }
    e.gained.push(`${item.qty > 1 ? `${item.qty}× ` : ''}${item.name}`);
    summary.push({ name: item.name, qty: item.qty, to: nameOf(item.target) });
  }
  // Bögen speichern und Empfänger benachrichtigen
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { name: true } });
  for (const { c, sheet, gained } of sheets.values()) {
    if (!gained.length) continue;
    await saveSheet(c, sheet);
    if (c.userId !== by.id) await notifyUsers([c.userId], 'loot_received', { dm: by.username, character: sheet.identity.name || c.name || '—', list: gained.join(', '), story: story?.name ?? '', link: `/characters/${c.id}` });
  }
  return { coinsTo, items: summary };
}

type LootData = { coins: Coins; coinsTarget: string; splitAmong: string[]; items: { name: string; qty: number; target: string; magicItemId: string | null; catalogId: string | null; keyId?: string | null }[] };
