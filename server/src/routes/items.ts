import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import {
  characterSheetSchema,
  itemConsumeSchema,
  isEditorRole,
  itemHoldersSchema,
  itemRevealSchema,
  itemTransferSchema,
  magicItemSchema,
  type CharacterItemsDto,
  type ChargeReset,
  type ItemCharacterRef,
  type ItemStoryDto,
  type MagicItemDto,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { notifyUsers } from '../lib/notifications';
import { requireAuth } from '../middleware/auth';
import { publishToUsers } from '../lib/events';
import { dmStoryIds, storyRole } from '../lib/stories';
import { validSourceId } from './sources';
import { moveCharges } from '../lib/itemCharges';
import { maskedName, namesChanged, setRevealed, unknownItems } from '../lib/unknownItems';

/**
 * Magische Gegenstände (Verwaltung → Magische Gegenstände und Reiter im Charakterbogen).
 * Eine allgemeine Datenbank für alle Geschichten: anlegen/bearbeiten dürfen Admin, Moderator und alle Dungeon Master.
 * Besitzer werden je Geschichte vergeben – nur in Geschichten, die man leitet (Admin/Moderator: alle).
 * Weitergeben/Zurückgeben: Besitzer und Mitbearbeiter des Bogens, innerhalb der Geschichte des Bogens.
 */
export const itemsRouter = Router();
itemsRouter.use(requireAuth);

const characterRefSelect = { id: true, name: true, storyId: true, user: { select: { username: true } } } as const;
const itemInclude = {
  holders: { include: { character: { select: characterRefSelect } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.MagicItemInclude;
type ItemWithHolders = Prisma.MagicItemGetPayload<{ include: typeof itemInclude }>;

const toRef = (c: { id: string; name: string; storyId: string | null; user: { username: string } }): ItemCharacterRef => ({ id: c.id, name: c.name || '—', owner: c.user.username, storyId: c.storyId });

/**
 * visible: Geschichten, deren Besitzer der Betrachter sehen darf (null = alle). unknown: den Spielern der betrachteten
 * Geschichte unbekannt; mit masked bekommt der Betrachter nur, was sie sehen.
 */
function toDto(i: ItemWithHolders, visible: Set<string> | null, unknown: boolean, masked = false): MagicItemDto {
  const shown = i.holders.filter((h) => visible === null || (h.character.storyId !== null && visible.has(h.character.storyId)));
  const hide = unknown && masked;
  return {
    id: i.id,
    name: hide ? i.unknownName : i.name,
    description: hide ? i.unknownDescription : i.description,
    nameEn: hide ? i.unknownNameEn : i.nameEn,
    descriptionEn: hide ? i.unknownDescriptionEn : i.descriptionEn,
    weight: i.weight,
    value: hide ? '' : i.value,
    attunement: !hide && i.attunement,
    charges: hide ? 0 : i.charges,
    chargesRegain: hide ? '' : i.chargesRegain,
    chargesReset: hide ? 'long' : (i.chargesReset as ChargeReset),
    healDice: hide ? '' : i.healDice,
    sourceId: hide ? null : i.sourceId,
    unknown,
    unknownName: masked ? '' : i.unknownName,
    unknownNameEn: masked ? '' : i.unknownNameEn,
    unknownDescription: masked ? '' : i.unknownDescription,
    unknownDescriptionEn: masked ? '' : i.unknownDescriptionEn,
    holders: shown.map((h) => toRef(h.character)),
    otherHolders: i.holders.length - shown.length,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

/** Gegenstand für die Verwaltung, mit dem Wissensstand der gewählten Geschichte */
async function adminDto(id: string, visible: Set<string> | null, storyId: string | null) {
  const [item, unknown] = await Promise.all([prisma.magicItem.findUniqueOrThrow({ where: { id }, include: itemInclude }), storyId ? unknownItems(storyId, [id]) : null]);
  return toDto(item, visible, !!unknown?.has(id));
}
const itemData = async (input: ReturnType<typeof magicItemSchema.parse>) => ({
  name: input.name,
  description: input.description,
  nameEn: input.nameEn,
  descriptionEn: input.descriptionEn,
  weight: input.weight,
  value: input.value,
  attunement: input.attunement,
  charges: input.charges,
  chargesRegain: input.charges ? input.chargesRegain : '',
  chargesReset: input.chargesReset,
  healDice: input.healDice,
  sourceId: await validSourceId(input.sourceId),
  // ohne deutschen Namen gilt der Gegenstand als bekannt
  unknownName: input.unknownName,
  unknownNameEn: input.unknownName && input.unknownNameEn,
  unknownDescription: input.unknownName && input.unknownDescription,
  unknownDescriptionEn: input.unknownName && input.unknownDescriptionEn,
});

/** Geschichten, in denen der Benutzer Besitzer vergeben darf (null = alle, für Admin/Moderator) */
async function manageableStories(req: Request): Promise<Set<string> | null> {
  if (isEditorRole(req.user!.role)) return null;
  return new Set(await dmStoryIds(req.user!));
}

/** Datenbank bearbeiten: Admin, Moderator und wer in irgendeiner Geschichte DM ist */
async function requireManager(req: Request) {
  const stories = await manageableStories(req);
  if (stories !== null && stories.size === 0) throw forbidden();
  return stories;
}

async function requireStoryManage(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId } });
  if (!story) throw notFound();
  const stories = await manageableStories(req);
  if (stories !== null && !stories.has(storyId)) throw forbidden();
  return story;
}

/** Nur Charakterbögen, die der Geschichte zugeordnet sind, können Gegenstände erhalten */
async function validHolders(storyId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const chars = await prisma.character.findMany({ where: { id: { in: unique }, storyId }, select: { id: true } });
  if (chars.length !== unique.length) throw badRequest('invalid_holder', 'Characters must belong to the story');
  return unique;
}

/** Besitzer innerhalb einer Geschichte setzen; liefert die neu hinzugekommenen Bögen */
async function setStoryHolders(itemId: string, storyId: string, holderIds: string[]) {
  const holders = await validHolders(storyId, holderIds);
  const current = await prisma.magicItemHolder.findMany({ where: { itemId, character: { storyId } }, select: { characterId: true } });
  const before = new Set(current.map((h) => h.characterId));
  await prisma.$transaction(async (tx) => {
    await tx.magicItemHolder.deleteMany({ where: { itemId, character: { storyId }, characterId: { notIn: holders } } });
    // wer den Gegenstand später wieder bekommt, bekommt ihn mit vollen Ladungen
    for (const id of before) if (!holders.includes(id)) await moveCharges(tx, itemId, id, null);
    for (const characterId of holders.filter((id) => !before.has(id))) await tx.magicItemHolder.create({ data: { itemId, characterId } });
  });
  return holders.filter((id) => !before.has(id));
}

/** Besitzer neu hinzugekommener Bögen benachrichtigen */
async function notifyReceived(itemId: string, characterIds: string[], from: string, exceptUserId: string) {
  if (characterIds.length === 0) return;
  const item = await prisma.magicItem.findUniqueOrThrow({ where: { id: itemId } });
  const chars = await prisma.character.findMany({
    where: { id: { in: characterIds } },
    select: { id: true, name: true, userId: true, storyId: true, editors: { select: { userId: true } }, story: { select: { name: true } } },
  });
  for (const c of chars) {
    const hidden = (await unknownItems(c.storyId, [itemId])).has(itemId);
    const users = [c.userId, ...c.editors.map((e) => e.userId)].filter((u) => u !== exceptUserId);
    await notifyUsers(users, 'item_received', { from, item: hidden ? maskedName(item) : item.name, character: c.name || '—', story: c.story?.name ?? '', link: `/characters/${c.id}?tab=items` });
  }
}

// ---------------------------------------------------------------- Verwaltung

/** Geschichten, in denen der Benutzer Besitzer vergeben darf (auch für den Zugang zur Verwaltung) */
itemsRouter.get('/stories', async (req, res) => {
  const stories = await manageableStories(req);
  const where: Prisma.StoryWhereInput = stories === null ? {} : { id: { in: [...stories] } };
  const list = await prisma.story.findMany({ where, orderBy: [{ archived: 'asc' }, { name: 'asc' }], select: { id: true, name: true, archived: true } });
  const held = await prisma.magicItemHolder.findMany({ where: { character: { storyId: { in: list.map((s) => s.id) } } }, select: { itemId: true, character: { select: { storyId: true } } } });
  const count = new Map<string, Set<string>>();
  for (const h of held) {
    const sid = h.character.storyId!;
    if (!count.has(sid)) count.set(sid, new Set());
    count.get(sid)!.add(h.itemId);
  }
  const body: ItemStoryDto[] = list.map((s) => ({ ...s, itemCount: count.get(s.id)?.size ?? 0 }));
  res.json({ stories: body });
});

/** Alle Gegenstände; mit ?storyId zusätzlich die Charakterbögen dieser Geschichte (für die Besitzer-Vergabe) */
itemsRouter.get('/', async (req, res) => {
  const visible = await requireManager(req);
  const storyId = typeof req.query.storyId === 'string' && req.query.storyId ? req.query.storyId : null;
  if (storyId) await requireStoryManage(req, storyId);
  const [items, characters] = await Promise.all([
    prisma.magicItem.findMany({ include: itemInclude, orderBy: { name: 'asc' } }),
    storyId ? prisma.character.findMany({ where: { storyId }, select: characterRefSelect, orderBy: [{ user: { username: 'asc' } }, { name: 'asc' }] }) : Promise.resolve([]),
  ]);
  const unknown = storyId ? await unknownItems(storyId, items.map((i) => i.id)) : null;
  res.json({ items: items.map((i) => toDto(i, visible, !!unknown?.has(i.id))), characters: characters.map(toRef) });
});

itemsRouter.post('/', async (req, res) => {
  const visible = await requireManager(req);
  const input = validate(magicItemSchema, req.body);
  if (input.storyId) await requireStoryManage(req, input.storyId);
  else if (input.holderIds.length) throw badRequest('invalid_holder', 'storyId required for holders');
  const item = await prisma.magicItem.create({ data: await itemData(input) });
  const added = input.storyId ? await setStoryHolders(item.id, input.storyId, input.holderIds) : [];
  await notifyReceived(item.id, added, req.user!.username, req.user!.id);
  res.status(201).json({ item: await adminDto(item.id, visible, input.storyId) });
});

/** Gegenstand bearbeiten (gilt für alle Geschichten); mit storyId werden zugleich die Besitzer dieser Geschichte gesetzt */
itemsRouter.put('/:id', async (req, res) => {
  const visible = await requireManager(req);
  const existing = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) } });
  if (!existing) throw notFound();
  const input = validate(magicItemSchema, req.body);
  if (input.storyId) await requireStoryManage(req, input.storyId);
  await namesChanged(existing, await prisma.magicItem.update({ where: { id: existing.id }, data: await itemData(input) }), input.storyId);
  const added = input.storyId ? await setStoryHolders(existing.id, input.storyId, input.holderIds) : [];
  await notifyReceived(existing.id, added, req.user!.username, req.user!.id);
  res.json({ item: await adminDto(existing.id, visible, input.storyId) });
});

/** Nur die Besitzer innerhalb einer Geschichte setzen */
itemsRouter.put('/:id/holders', async (req, res) => {
  const visible = await requireManager(req);
  const existing = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) } });
  if (!existing) throw notFound();
  const input = validate(itemHoldersSchema, req.body);
  await requireStoryManage(req, input.storyId);
  const added = await setStoryHolders(existing.id, input.storyId, input.holderIds);
  await notifyReceived(existing.id, added, req.user!.username, req.user!.id);
  res.json({ item: await adminDto(existing.id, visible, input.storyId) });
});

/** Für die Spieler einer Geschichte aufdecken (oder wieder verbergen); wer ihn besitzt, wird benachrichtigt */
itemsRouter.put('/:id/reveal', async (req, res) => {
  const visible = await requireManager(req);
  const item = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) } });
  if (!item) throw notFound();
  const { storyId, revealed } = validate(itemRevealSchema, req.body);
  const story = await requireStoryManage(req, storyId);
  if (!item.unknownName) throw badRequest('item_not_unknown', 'Item has no name for the unknowing');
  const before = (await unknownItems(storyId, [item.id])).has(item.id);
  if (before === revealed) {
    for (const c of await setRevealed(item, storyId, revealed))
      if (revealed) await notifyUsers(c.users.filter((u) => u !== req.user!.id), 'item_revealed', { unknown: item.unknownName, item: item.name, story: story.name, link: `/characters/${c.id}?tab=items` });
  }
  res.json({ item: await adminDto(item.id, visible, storyId) });
});

itemsRouter.delete('/:id', async (req, res) => {
  await requireManager(req);
  const existing = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) } });
  if (!existing) throw notFound();
  await prisma.magicItem.delete({ where: { id: existing.id } });
  res.status(204).end();
});

// ---------------------------------------------------------------- Charakterbogen

/** offene Bögen neu laden lassen */
const publishSheets = (sheets: { id: string; users: string[] }[]) => sheets.forEach((s) => publishToUsers(s.users, { type: 'character', characterId: s.id }));

/** Lese-/Schreibrecht auf einen Bogen (wie beim Charakterbogen selbst) */
async function characterAccess(req: Request, characterId: string) {
  const c = await prisma.character.findUnique({ where: { id: characterId }, include: { editors: { select: { userId: true } }, user: { select: { username: true } } } });
  if (!c) throw notFound('character_not_found', 'Character not found');
  const me = req.user!;
  const canEdit = c.userId === me.id || c.editors.some((e) => e.userId === me.id);
  const storyDm = !!c.storyId && (await storyRole(me, c.storyId)) === 'dm';
  if (!canEdit && !storyDm && !isEditorRole(me.role)) throw notFound('character_not_found', 'Character not found');
  // Moderatoren verwalten die Datenbank; wer in der Geschichte mitspielt, sieht wie alle Spieler
  const role = c.storyId ? await storyRole(me, c.storyId) : null;
  return { c, canEdit, sees: storyDm || (isEditorRole(me.role) && role !== 'player' && !canEdit) };
}

/** Heiltränke, die dem Namen nach im Inventar liegen (z. B. mehrere aus einer Beute); unbekannte nie */
async function potionsIn(c: { data: string; storyId: string | null }) {
  const sheet = characterSheetSchema.safeParse(JSON.parse(c.data));
  const names = new Set(sheet.success ? [...sheet.data.inventory, ...sheet.data.extraEquipment].map((i) => i.name.trim()).filter(Boolean) : []);
  if (!names.size) return [];
  const potions = (await prisma.magicItem.findMany({ where: { healDice: { not: '' } } })).filter((i) => names.has(i.name) || (i.nameEn && names.has(i.nameEn)));
  const unknown = await unknownItems(c.storyId, potions.map((i) => i.id));
  return potions.filter((i) => !unknown.has(i.id)).map((i) => ({ name: i.name, nameEn: i.nameEn, dice: i.healDice }));
}

itemsRouter.get('/character/:characterId', async (req, res) => {
  const { c, canEdit, sees } = await characterAccess(req, String(req.params.characterId));
  const holdings = await prisma.magicItemHolder.findMany({ where: { characterId: c.id }, include: { item: { include: itemInclude } }, orderBy: { item: { name: 'asc' } } });
  // Besitzer und Empfänger: nur innerhalb der Geschichte des Bogens
  const visible = new Set(c.storyId ? [c.storyId] : []);
  const targets = c.storyId
    ? await prisma.character.findMany({ where: { storyId: c.storyId, id: { not: c.id } }, select: characterRefSelect, orderBy: [{ user: { username: 'asc' } }, { name: 'asc' }] })
    : [];
  const unknown = await unknownItems(c.storyId, holdings.map((h) => h.itemId));
  const items = holdings.map((h) => toDto(h.item, visible, unknown.has(h.itemId), !sees));
  // nach dem sichtbaren Namen, damit die Reihenfolge nichts verrät
  if (!sees) items.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const body: CharacterItemsDto = { items, potions: await potionsIn(c), canTransfer: canEdit, revealStoryId: sees ? c.storyId : null, targets: targets.map(toRef) };
  res.json(body);
});

/** Heiltrank getrunken: der Bogen gibt ihn ab (gewürfelt und geheilt wird im Bogen) */
itemsRouter.post('/:id/consume', async (req, res) => {
  const { characterId } = validate(itemConsumeSchema, req.body);
  const { c, canEdit } = await characterAccess(req, characterId);
  if (!canEdit) throw forbidden();
  const item = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) } });
  if (!item) throw notFound();
  if (!item.healDice || (await unknownItems(c.storyId, [item.id])).has(item.id)) throw badRequest('item_not_drinkable', 'Item is not a healing potion');
  const { count } = await prisma.magicItemHolder.deleteMany({ where: { itemId: item.id, characterId: c.id } });
  if (!count) throw badRequest('not_holder', 'Character does not hold this item');
  publishSheets([{ id: c.id, users: [c.userId, ...c.editors.map((e) => e.userId)] }]);
  res.status(204).end();
});

/** Weitergeben an einen anderen Bogen der Geschichte oder an den DM zurückgeben */
itemsRouter.post('/:id/transfer', async (req, res) => {
  const item = await prisma.magicItem.findUnique({ where: { id: String(req.params.id) }, include: { holders: true } });
  if (!item) throw notFound();
  const { fromCharacterId, toCharacterId } = validate(itemTransferSchema, req.body);
  const { c: from, canEdit } = await characterAccess(req, fromCharacterId);
  if (!canEdit) throw forbidden();
  if (!item.holders.some((h) => h.characterId === from.id)) throw badRequest('not_holder', 'Character does not hold this item');
  if (toCharacterId) {
    if (toCharacterId === from.id || !from.storyId) throw badRequest('invalid_target', 'Invalid target');
    const target = await prisma.character.findFirst({ where: { id: toCharacterId, storyId: from.storyId } });
    if (!target) throw badRequest('invalid_target', 'Target must belong to the story');
  }
  const moves = toCharacterId && !item.holders.some((h) => h.characterId === toCharacterId) ? toCharacterId : null;
  const changed = await prisma.$transaction(async (tx) => {
    await tx.magicItemHolder.delete({ where: { itemId_characterId: { itemId: item.id, characterId: from.id } } });
    if (toCharacterId) {
      await tx.magicItemHolder.upsert({ where: { itemId_characterId: { itemId: item.id, characterId: toCharacterId } }, create: { itemId: item.id, characterId: toCharacterId }, update: {} });
    }
    // verbrauchte Ladungen wandern mit
    return moveCharges(tx, item.id, from.id, moves);
  });
  publishSheets(changed);
  const fromName = from.name || '—';
  if (toCharacterId) {
    await notifyReceived(item.id, [toCharacterId], `${req.user!.username} (${fromName})`, req.user!.id);
  } else if (from.storyId) {
    // Zurück an den DM: Dungeon Master der Geschichte des Bogens informieren
    const story = await prisma.story.findUnique({ where: { id: from.storyId }, select: { name: true } });
    const dms = await prisma.storyMember.findMany({ where: { storyId: from.storyId, role: 'dm' }, select: { userId: true } });
    await notifyUsers(
      dms.map((d) => d.userId).filter((u) => u !== req.user!.id),
      'item_returned',
      { from: req.user!.username, character: fromName, item: item.name, story: story?.name ?? '', link: `/admin/items?story=${from.storyId}` },
    );
  }
  res.status(204).end();
});
