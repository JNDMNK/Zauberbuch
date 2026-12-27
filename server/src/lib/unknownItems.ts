import type { MagicItem } from '@prisma/client';
import { characterSheetSchema } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { publishToStory, publishToUsers } from './events';
import { inTurn } from './inTurn';

/**
 * Unbekannte magische Gegenstände: Hat ein Gegenstand einen Namen für Unwissende („verzierter Ring“), sehen Spieler nur
 * diesen, bis der DM ihn für ihre Geschichte aufdeckt (MagicItemReveal). In Bögen und Gruppenkasse steht bis dahin auch
 * in der Datenbank nur dieser Name, zusammen mit `magicItemId`; beim Aufdecken wird er dort ersetzt.
 */
export type ItemNames = Pick<MagicItem, 'name' | 'nameEn' | 'unknownName' | 'unknownNameEn'>;

/** Von diesen Gegenständen die, welche die Spieler der Geschichte noch nicht kennen */
export async function unknownItems(storyId: string | null, ids: (string | null | undefined)[]): Promise<Map<string, MagicItem>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await prisma.magicItem.findMany({ where: { id: { in: wanted }, unknownName: { not: '' }, ...(storyId && { reveals: { none: { storyId } } }) } });
  return new Map(rows.map((i) => [i.id, i]));
}

/** Name für Unwissende, passend zur Sprache des Namens, den der DM gewählt hat */
export const maskedName = (i: ItemNames, shown = i.name) => (shown !== i.name && shown === i.nameEn && i.unknownNameEn ? i.unknownNameEn : i.unknownName);
const pairs = (i: ItemNames) => ({ real: [i.name, i.nameEn || i.name], masked: [i.unknownName, i.unknownNameEn || i.unknownName] });

const sheetsWith = (itemId: string, storyId?: string) =>
  prisma.character.findMany({ where: { storyId: storyId ?? { not: null }, data: { contains: `"magicItemId":"${itemId}"` } }, select: { id: true, storyId: true, userId: true, data: true, editors: { select: { userId: true } } } });

/** Geschichten, in denen Spieler den Gegenstand haben (Bogen, Inventar oder Gruppenkasse) */
export async function storiesWithItem(itemId: string): Promise<string[]> {
  const [holders, stash, sheets] = await Promise.all([
    prisma.magicItemHolder.findMany({ where: { itemId, character: { storyId: { not: null } } }, select: { character: { select: { storyId: true } } } }),
    prisma.partyItem.findMany({ where: { magicItemId: itemId }, select: { storyId: true } }),
    sheetsWith(itemId),
  ]);
  return [...new Set([...holders.map((h) => h.character.storyId!), ...stash.map((s) => s.storyId), ...sheets.map((s) => s.storyId!)])];
}

/** Namen in Inventaren und Gruppenkasse ersetzen; was Spieler selbst umbenannt haben, bleibt */
async function rename(itemId: string, storyId: string, from: string[], to: string[]) {
  const next = (name: string) => {
    const at = from.indexOf(name);
    return at < 0 || to[at] === name ? null : to[at];
  };
  await inTurn(storyId, async () => {
    for (const p of await prisma.partyItem.findMany({ where: { storyId, magicItemId: itemId } })) {
      const name = next(p.name);
      if (name) await prisma.partyItem.update({ where: { id: p.id }, data: { name } });
    }
    for (const c of await sheetsWith(itemId, storyId)) {
      const sheet = characterSheetSchema.parse(JSON.parse(c.data));
      let changed = false;
      for (const list of [sheet.inventory, sheet.extraEquipment])
        for (const row of list) {
          const name = row.magicItemId === itemId ? next(row.name) : null;
          if (name) (row.name = name), (changed = true);
        }
      if (changed) await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
    }
  });
}

/** offene Bögen, Gruppenkasse und Behälter dieser Geschichte neu laden lassen */
async function publish(itemId: string, storyId: string) {
  const [holders, sheets, containers] = await Promise.all([
    prisma.magicItemHolder.findMany({ where: { itemId, character: { storyId } }, select: { character: { select: { id: true, userId: true, editors: { select: { userId: true } } } } } }),
    sheetsWith(itemId, storyId),
    prisma.mapContainer.findMany({ where: { map: { storyId }, items: { some: { magicItemId: itemId } } }, select: { id: true, mapId: true, openFor: true } }),
  ]);
  const chars = new Map([...holders.map((h) => h.character), ...sheets].map((c) => [c.id, c]));
  const usersOf = (c: { userId: string; editors: { userId: string }[] }) => [c.userId, ...c.editors.map((e) => e.userId)];
  for (const c of chars.values()) publishToUsers(usersOf(c), { type: 'character', characterId: c.id });
  publishToStory(storyId, { type: 'party', storyId });
  for (const c of containers) {
    const event = { type: 'containers', storyId, mapId: c.mapId, containerId: c.id } as const;
    publishToStory(storyId, event, 'dm');
    const open = await prisma.character.findMany({ where: { storyId, id: { in: JSON.parse(c.openFor) as string[] } }, select: { userId: true, editors: { select: { userId: true } } } });
    publishToUsers([...new Set(open.flatMap(usersOf))], event);
  }
  return [...chars.values()].map((c) => ({ id: c.id, users: usersOf(c) }));
}

/** Aufdecken bzw. wieder verbergen; liefert die Bögen, in denen der Gegenstand steckt */
export async function setRevealed(item: MagicItem, storyId: string, revealed: boolean) {
  const key = { itemId: item.id, storyId };
  if (revealed) await prisma.magicItemReveal.upsert({ where: { itemId_storyId: key }, create: key, update: {} });
  else await prisma.magicItemReveal.deleteMany({ where: key });
  const { real, masked } = pairs(item);
  await (revealed ? rename(item.id, storyId, masked, real) : rename(item.id, storyId, real, masked));
  return publish(item.id, storyId);
}

/**
 * Nach dem Bearbeiten: Wird ein Gegenstand erst nachträglich unbekannt, behalten andere Geschichten, die ihn schon
 * haben, ihr Wissen; nur in `storyId` wird er verborgen. Sonst ziehen Inventare und Gruppenkassen den neuen Namen nach.
 */
export async function namesChanged(old: MagicItem, now: MagicItem, storyId: string | null) {
  if (old.unknownName === now.unknownName && old.unknownNameEn === now.unknownNameEn && old.unknownDescription === now.unknownDescription && old.unknownDescriptionEn === now.unknownDescriptionEn) return;
  const stories = await storiesWithItem(now.id);
  if (!old.unknownName) {
    for (const s of stories.filter((x) => x !== storyId)) await prisma.magicItemReveal.upsert({ where: { itemId_storyId: { itemId: now.id, storyId: s } }, create: { itemId: now.id, storyId: s }, update: {} });
    if (storyId) await setRevealed(now, storyId, false);
    return;
  }
  const known = new Set((await prisma.magicItemReveal.findMany({ where: { itemId: now.id } })).map((r) => r.storyId));
  for (const s of stories.filter((x) => !known.has(x))) {
    await rename(now.id, s, pairs(old).masked, now.unknownName ? pairs(now).masked : pairs(now).real);
    await publish(now.id, s);
  }
  if (!now.unknownName) await prisma.magicItemReveal.deleteMany({ where: { itemId: now.id } });
}
