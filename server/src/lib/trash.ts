import type { Prisma } from '@prisma/client';
import { TRASH_DAYS, type TrashKind } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { badRequest, conflict } from './errors';
import { logger } from './logger';
import { columnFromJson, ident, rowToJson, type Column } from './dbRows';

/**
 * Papierkorb für Charaktere, Karten und Geschichten. Gelöscht wird wirklich, damit keine Abfrage gelöschte Einträge
 * ausblenden muss; vorher wandern der Eintrag und alle Zeilen, die die Datenbank mitlöscht, als JSON in den Papierkorb.
 * Beim Wiederherstellen kommen sie mit denselben Kennungen zurück.
 */
type Tx = Prisma.TransactionClient;
const TABLE: Record<TrashKind, string> = { character: 'Character', map: 'StoryMap', story: 'Story' };
const TX = { timeout: 300_000, maxWait: 20_000 };
const DAY_MS = 86_400_000;

interface ForeignKey {
  table: string;
  column: string;
  parent: string;
  key: string;
  onDelete: string;
}
interface Link {
  table: string;
  column: string;
  /** Primärschlüssel der Zeile, deren Verweis geleert wurde */
  key: Record<string, unknown>;
  value: unknown;
}

const columns = (tx: Tx, table: string) => tx.$queryRawUnsafe<Column[]>(`PRAGMA table_info(${ident(table)})`);

async function foreignKeys(tx: Tx): Promise<ForeignKey[]> {
  const rows = await tx.$queryRawUnsafe<ForeignKey[]>(
    `SELECT m.name AS "table", f."from" AS "column", f."table" AS parent, coalesce(f."to", 'id') AS "key", f.on_delete AS onDelete
     FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table'`,
  );
  return rows;
}

/** Zeilen-Nummern als Zahlen (über JSON, sonst liefert die Datenbank BigInt) */
async function rowIds(tx: Tx, sql: string, ...params: unknown[]): Promise<number[]> {
  const r = await tx.$queryRawUnsafe<{ j: string | null }[]>(`SELECT json_group_array(rowid) AS j FROM (${sql})`, ...params);
  return JSON.parse(r[0]?.j ?? '[]') as number[];
}

/** Eintrag in den Papierkorb legen und löschen */
export async function moveToTrash(kind: TrashKind, id: string, by: { id: string; username: string }, tx?: Tx): Promise<void> {
  if (!tx) return void (await prisma.$transaction((t) => moveToTrash(kind, id, by, t), TX));
  const meta = await describe(tx, kind, id);
  const fks = await foreignKeys(tx);

  // alles einsammeln, was die Datenbank beim Löschen mitnimmt (ON DELETE CASCADE), auch über mehrere Ebenen
  const found = new Map<string, Set<number>>();
  const cleared: { fk: ForeignKey; ids: number[] }[] = [];
  const queue: { table: string; ids: number[] }[] = [{ table: TABLE[kind], ids: await rowIds(tx, `SELECT rowid FROM ${ident(TABLE[kind])} WHERE "id" = ?`, id) }];
  found.set(TABLE[kind], new Set(queue[0].ids));
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const fk of fks.filter((f) => f.parent === next.table)) {
      const ids = await rowIds(tx, `SELECT rowid FROM ${ident(fk.table)} WHERE ${ident(fk.column)} IN (SELECT ${ident(fk.key)} FROM ${ident(fk.parent)} WHERE rowid IN (SELECT value FROM json_each(?)))`, JSON.stringify(next.ids));
      if (!ids.length) continue;
      if (fk.onDelete !== 'CASCADE') {
        cleared.push({ fk, ids });
        continue;
      }
      const seen = found.get(fk.table) ?? new Set<number>();
      const fresh = ids.filter((x) => !seen.has(x));
      fresh.forEach((x) => seen.add(x));
      found.set(fk.table, seen);
      if (fresh.length) queue.push({ table: fk.table, ids: fresh });
    }
  }

  // Verweise bleibender Zeilen merken (z. B. Charakter → Geschichte, Kampf → Karte)
  const links: Link[] = [];
  for (const { fk, ids } of cleared) {
    // die gerade gewählte Geschichte eines Benutzers ist nur seine Ansicht, sie springt nicht zurück
    if (fk.table === 'User') continue;
    const rest = ids.filter((x) => !found.get(fk.table)?.has(x));
    if (!rest.length) continue;
    const pk = (await columns(tx, fk.table)).filter((c) => c.pk > 0);
    const rows = await tx.$queryRawUnsafe<{ k: string; v: string }[]>(`SELECT ${rowToJson(pk)} AS k, json_quote(${ident(fk.column)}) AS v FROM ${ident(fk.table)} WHERE rowid IN (SELECT value FROM json_each(?))`, JSON.stringify(rest));
    for (const r of rows) links.push({ table: fk.table, column: fk.column, key: JSON.parse(r.k), value: JSON.parse(r.v) });
  }

  const item = await tx.trashItem.create({ data: { kind, entityId: id, ...meta, deletedById: by.id, deletedByName: by.username, links: JSON.stringify(links) } });
  for (const [table, ids] of found) {
    const cols = await columns(tx, table);
    await tx.$executeRawUnsafe(`INSERT INTO "TrashRow" ("itemId", "tableName", "data") SELECT ?, ?, ${rowToJson(cols)} FROM ${ident(table)} WHERE rowid IN (SELECT value FROM json_each(?))`, item.id, table, JSON.stringify([...ids]));
  }
  await tx.$executeRawUnsafe(`DELETE FROM ${ident(TABLE[kind])} WHERE "id" = ?`, id);
}

async function describe(tx: Tx, kind: TrashKind, id: string) {
  if (kind === 'character') {
    const c = await tx.character.findUniqueOrThrow({ where: { id }, select: { name: true, storyId: true, story: { select: { name: true } }, user: { select: { id: true, username: true } } } });
    return { name: c.name, storyId: c.storyId, storyName: c.story?.name ?? '', ownerId: c.user.id, ownerName: c.user.username };
  }
  if (kind === 'map') {
    const m = await tx.storyMap.findUniqueOrThrow({ where: { id }, select: { name: true, storyId: true, story: { select: { name: true } } } });
    return { name: m.name, storyId: m.storyId, storyName: m.story.name };
  }
  const s = await tx.story.findUniqueOrThrow({ where: { id }, select: { name: true } });
  return { name: s.name, storyId: id, storyName: s.name };
}

/** Eintrag wiederherstellen; ownerId: neuer Besitzer eines Charakters, dessen Benutzer es nicht mehr gibt */
export async function restoreFromTrash(itemId: string, ownerId?: string): Promise<{ kind: TrashKind; entityId: string; storyId: string | null }> {
  return prisma.$transaction(async (tx) => {
    const item = await tx.trashItem.findUniqueOrThrow({ where: { id: itemId } });
    const kind = item.kind as TrashKind;
    const root = TABLE[kind];
    if (kind === 'map' && !(await tx.story.count({ where: { id: item.storyId ?? '' } }))) throw conflict('trash_story_gone', 'The story of this map no longer exists');
    const owner = ownerId ?? item.ownerId;
    if (kind === 'character' && !(await tx.user.count({ where: { id: owner ?? '' } }))) throw conflict('trash_owner_gone', 'The owner of this character no longer exists');

    // Verweise erst am Ende prüfen: die Reihenfolge der Tabellen spielt keine Rolle
    await tx.$executeRawUnsafe('PRAGMA defer_foreign_keys = ON');
    if (kind === 'character' && owner !== item.ownerId) await tx.$executeRawUnsafe(`UPDATE "TrashRow" SET "data" = json_set("data", '$.userId', ?) WHERE "itemId" = ? AND "tableName" = 'Character'`, owner, item.id);
    const known = new Set((await tx.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name));
    const tables = (await tx.trashRow.groupBy({ by: ['tableName'], where: { itemId: item.id } })).map((r) => r.tableName).filter((t) => known.has(t));
    const before = new Set((await danglingRefs(tx, tables)).map(refKey));
    for (const table of tables) {
      // nur Spalten, die es damals schon und heute noch gibt; neue erhalten ihren Standardwert
      const stored = await tx.$queryRawUnsafe<{ key: string }[]>(`SELECT DISTINCT j.key AS key FROM (SELECT "data" FROM "TrashRow" WHERE "itemId" = ? AND "tableName" = ? LIMIT 1) r, json_each(r."data") j`, item.id, table);
      const keys = new Set(stored.map((r) => r.key));
      const cols = (await columns(tx, table)).filter((c) => keys.has(c.name));
      await tx.$executeRawUnsafe(
        `INSERT OR IGNORE INTO ${ident(table)} (${cols.map((c) => ident(c.name)).join(', ')}) SELECT ${cols.map((c) => columnFromJson(c, '"data"')).join(', ')} FROM "TrashRow" WHERE "itemId" = ? AND "tableName" = ?`,
        item.id,
        table,
      );
    }
    await dropDangling(tx, tables, before, root);
    if (!(await tx.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM ${ident(root)} WHERE "id" = ?`, item.entityId)).length) throw badRequest('trash_restore_failed', 'Entry could not be restored');

    // geleerte Verweise wieder setzen, sofern sie inzwischen nicht anders belegt sind
    const fks = await foreignKeys(tx);
    for (const l of JSON.parse(item.links) as Link[]) {
      const fk = fks.find((f) => f.table === l.table && f.column === l.column);
      if (!fk) continue;
      const pk = Object.entries(l.key);
      await tx.$executeRawUnsafe(
        `UPDATE ${ident(l.table)} SET ${ident(l.column)} = ? WHERE ${ident(l.column)} IS NULL AND ${pk.map(([k]) => `${ident(k)} = ?`).join(' AND ')} AND EXISTS (SELECT 1 FROM ${ident(fk.parent)} WHERE ${ident(fk.key)} = ?)`,
        l.value,
        ...pk.map(([, v]) => v),
        l.value,
      );
    }
    await tx.trashItem.delete({ where: { id: item.id } });
    return { kind, entityId: item.entityId, storyId: item.storyId };
  }, TX);
}

interface DanglingRef {
  table: string;
  id: number;
  column: string;
  onDelete: string;
}
const refKey = (r: DanglingRef) => `${r.table}:${r.id}:${r.column}`;

/** Zeilen dieser Tabellen, deren Verweis ins Leere zeigt */
async function danglingRefs(tx: Tx, tables: string[]): Promise<DanglingRef[]> {
  const out: DanglingRef[] = [];
  for (const table of tables) {
    const list = await tx.$queryRawUnsafe<{ id: number | bigint; column: string; onDelete: string }[]>(
      `SELECT v.rowid AS id, f."from" AS "column", f.on_delete AS onDelete FROM pragma_foreign_key_check(?) v JOIN pragma_foreign_key_list(?) f ON f.id = v.fkid`,
      table,
      table,
    );
    out.push(...list.map((v) => ({ ...v, id: Number(v.id), table })));
  }
  return out;
}

/**
 * Verweise auf inzwischen Gelöschtes bereinigen (z. B. Kommentar eines gelöschten Benutzers): leeren, wo die Datenbank
 * das beim Löschen auch getan hätte, sonst die Zeile weglassen. Wiederholt, da dadurch neue Lücken entstehen können.
 * `before` = Lücken, die es schon vorher gab; diese Zeilen gehören nicht zum Eintrag und bleiben unberührt.
 */
async function dropDangling(tx: Tx, tables: string[], before: Set<string>, root: string) {
  for (let round = 0; round < 10; round++) {
    const list = (await danglingRefs(tx, tables)).filter((r) => !before.has(refKey(r)));
    if (!list.length) return;
    for (const r of list) {
      if (r.onDelete === 'SET NULL') await tx.$executeRawUnsafe(`UPDATE ${ident(r.table)} SET ${ident(r.column)} = NULL WHERE rowid = ?`, r.id);
      else await tx.$executeRawUnsafe(`DELETE FROM ${ident(r.table)} WHERE rowid = ?`, r.id);
    }
  }
  throw badRequest('trash_restore_failed', `Could not resolve references for ${root}`);
}

/** Einträge nach Ablauf der Frist endgültig entfernen */
export async function purgeTrash(now = new Date()): Promise<number> {
  const { count } = await prisma.trashItem.deleteMany({ where: { deletedAt: { lt: new Date(now.getTime() - TRASH_DAYS * DAY_MS) } } });
  if (count > 0) logger.info(`Papierkorb: ${count} Einträge nach ${TRASH_DAYS} Tagen endgültig entfernt.`);
  return count;
}
