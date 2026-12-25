import fs from 'node:fs';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { PrismaClient } from '@prisma/client';
import { config } from '../config';
import { badRequest } from './errors';
import { ident, rowToJson, type Column } from './dbRows';
import { prisma } from './prisma';

/**
 * Gesamtsicherung als JSON-Datei: { format, version, …, tables: { Tabelle: [Zeile, …] } }. Geschrieben und gelesen wird
 * sie Stück für Stück, im Speicher liegen nie mehr als ein paar Zeilen. So gibt es keine Grenze für die Größe (ein
 * einzelner Text in Node fasst höchstens rund 500 MB). Das Format ist dasselbe wie in früheren Versionen.
 */
export const BACKUP_FORMAT = 'zauberbuch-backup';
const SKIP_TABLES = new Set(['_prisma_migrations']);
/** so viel wird höchstens auf einmal aus der Datenbank gelesen bzw. eingefügt (eine einzelne Zeile darf größer sein) */
export const BATCH_BYTES = 8 * 1024 * 1024;
export const BATCH_ROWS = 500;

type Db = Pick<PrismaClient, '$queryRawUnsafe'>;

export async function backupTables(db: Db = prisma): Promise<string[]> {
  const rows = await db.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return rows.map((r) => r.name).filter((n) => !SKIP_TABLES.has(n));
}

export const tableColumns = (table: string, db: Db = prisma) => db.$queryRawUnsafe<Column[]>(`PRAGMA table_info(${ident(table)})`);

/** Name der zuletzt angewendeten Migration (Stand des Datenbankschemas) */
export async function currentMigration(db: Db = prisma): Promise<string | null> {
  try {
    const rows = await db.$queryRawUnsafe<{ migration_name: string }[]>(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1',
    );
    return rows[0]?.migration_name ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- Schreiben

async function* backupChunks(db: Db): AsyncGenerator<string> {
  const head = { format: BACKUP_FORMAT, version: 1, appVersion: config.version, migration: await currentMigration(db), exportedAt: new Date().toISOString() };
  yield `${JSON.stringify(head).slice(0, -1)},"tables":{`;
  let firstTable = true;
  for (const table of await backupTables(db)) {
    const cols = await tableColumns(table, db);
    if (!cols.length) continue;
    yield `${firstTable ? '' : ','}${JSON.stringify(table)}:[`;
    firstTable = false;
    const row = rowToJson(cols);
    const size = cols.map((c) => `coalesce(octet_length(${ident(c.name)}), 0)`).join(' + ');
    let after: number | null = null;
    let firstRow = true;
    for (;;) {
      // erst nur Zeilennummern und Größen, dann so viele Zeilen, wie in ein Stück passen
      const where: string = after === null ? '' : `WHERE rowid > ${after}`;
      const list: { j: string }[] = await db.$queryRawUnsafe(`SELECT json_group_array(json_array(id, size)) AS j FROM (SELECT rowid AS id, ${size} AS size FROM ${ident(table)} ${where} ORDER BY rowid LIMIT ${BATCH_ROWS})`);
      const sizes = JSON.parse(list[0].j) as [number, number][];
      if (!sizes.length) break;
      let n = 1;
      for (let sum = sizes[0][1]; n < sizes.length && (sum += sizes[n][1]) <= BATCH_BYTES; ) n++;
      const last: number = sizes[n - 1][0];
      const rows = await db.$queryRawUnsafe<{ j: string }[]>(`SELECT group_concat(j, ',') AS j FROM (SELECT ${row} AS j FROM ${ident(table)} WHERE rowid BETWEEN ${sizes[0][0]} AND ${last} ORDER BY rowid)`);
      yield `${firstRow ? '' : ','}\n${rows[0].j}`;
      firstRow = false;
      after = last;
    }
    yield ']';
  }
  yield '}}\n';
}

/**
 * Alle Tabellen in `target` schreiben (Datei, Download …). Gelesen wird über eine eigene Verbindung in einer lesenden
 * Transaktion: Die Sicherung zeigt durchgehend denselben Stand, und währenddessen kann normal weitergespielt werden.
 */
export async function writeBackup(...target: [Writable, ...Writable[]]): Promise<void> {
  const url = process.env.DATABASE_URL ?? '';
  const db = new PrismaClient({ datasourceUrl: `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` });
  try {
    // kein $transaction: Prisma sperrt dabei sofort alle Schreibzugriffe
    await db.$executeRawUnsafe('BEGIN');
    await pipeline([Readable.from(backupChunks(db)), ...target]);
    await db.$executeRawUnsafe('COMMIT');
  } finally {
    await db.$disconnect();
  }
}

// ---------------------------------------------------------------- Lesen

export interface BackupMeta {
  format?: unknown;
  version?: unknown;
  appVersion?: unknown;
  migration?: unknown;
  exportedAt?: unknown;
  tables?: unknown;
}
export interface BackupRow {
  table: string;
  /** Zeile als JSON-Text */
  json: string;
}
/** Sicherung zum Einspielen; `read` liefert bei jedem Aufruf alle Zeilen von vorn und am Ende die übrigen Angaben */
export interface BackupSource {
  read(): AsyncGenerator<BackupRow, BackupMeta>;
}

const invalid = (message = 'Not a Zauberbuch backup file') => badRequest('backup_invalid', message);
/** Angaben außerhalb der Zeilen; mehr hat keine Sicherung */
const MAX_META = 1024 * 1024;
const MAX_ROW = 400 * 1024 * 1024;

const QUOTE = 0x22, BACKSLASH = 0x5c, OPEN = 0x7b, CLOSE = 0x7d, OPEN_LIST = 0x5b, CLOSE_LIST = 0x5d, COMMA = 0x2c;
const isSpace = (b: number) => b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09;

/**
 * JSON-Text der Sicherung lesen, ohne ihn ganz zu laden: Die Zeilen in tables.<Name>[…] werden einzeln herausgereicht,
 * alles andere bleibt als kleines JSON-Gerüst mit leeren Listen übrig und wird am Ende geprüft.
 */
export async function* parseBackup(input: AsyncIterable<Buffer>): AsyncGenerator<BackupRow, BackupMeta> {
  const frame: Buffer[] = [];
  let frameSize = 0;
  let row: Buffer[] | null = null;
  let rowSize = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  /** letzter Text auf Ebene 1 bzw. 2 (dort steht vor einem Wert sein Name) */
  let text: Buffer[] = [];
  let name = '';
  let inTables = false;
  let table: string | null = null;

  const keep = (part: Buffer) => {
    if (!part.length) return;
    if (row) {
      if ((rowSize += part.length) > MAX_ROW) throw invalid('Row too large');
      row.push(part);
    } else {
      if ((frameSize += part.length) > MAX_META) throw invalid();
      frame.push(Buffer.from(part));
    }
  };

  for await (const buf of input) {
    let start = 0;
    let slash = -2; // nächster Backslash in diesem Stück (-2 = noch nicht gesucht)
    let i = 0;
    while (i < buf.length) {
      if (inString) {
        if (escaped) {
          escaped = false;
          i++;
          continue;
        }
        const quote = buf.indexOf(QUOTE, i);
        if (slash !== -1 && slash < i) slash = buf.indexOf(BACKSLASH, i);
        const end = quote === -1 ? buf.length : quote;
        if (slash !== -1 && slash < end) {
          if (!row) text.push(Buffer.from(buf.subarray(i, slash + 1)));
          escaped = true;
          i = slash + 1;
          continue;
        }
        if (!row) text.push(Buffer.from(buf.subarray(i, end)));
        if (!row && frameSize + (end - start) > MAX_META) throw invalid();
        i = end;
        if (quote !== -1) {
          inString = false;
          i++;
          if (!row) name = Buffer.concat(text).toString('utf8');
        }
        continue;
      }
      const b = buf[i];
      if (table !== null && !row) {
        // zwischen den Zeilen einer Tabelle
        if (b === OPEN) {
          row = [];
          rowSize = 0;
          start = i;
          depth++;
        } else if (b === CLOSE_LIST) {
          table = null;
          depth--;
          start = i;
        } else if (b !== COMMA && !isSpace(b)) throw invalid('Invalid rows');
        i++;
        continue;
      }
      i++;
      if (b === QUOTE) {
        inString = true;
        text = [];
      } else if (b === OPEN || b === OPEN_LIST) {
        depth++;
        if (row) continue;
        if (depth === 2) inTables = b === OPEN && name === 'tables';
        else if (depth === 3 && inTables && b === OPEN_LIST) {
          table = name;
          keep(buf.subarray(start, i));
        }
      } else if (b === CLOSE || b === CLOSE_LIST) {
        depth--;
        if (row && depth === 3) {
          keep(buf.subarray(start, i));
          const json = Buffer.concat(row).toString('utf8');
          row = null;
          yield { table: table!, json };
        } else if (depth === 1) inTables = false;
      }
    }
    if (table === null || row) keep(buf.subarray(start));
  }
  try {
    return JSON.parse(Buffer.concat(frame).toString('utf8').replace(/^\uFEFF/, '')) as BackupMeta;
  } catch {
    throw invalid();
  }
}

/** Sicherungsdatei (JSON, auch gzip-komprimiert – erkannt am Inhalt, nicht am Namen) */
export function fileSource(file: string): BackupSource {
  return {
    async *read() {
      const magic = Buffer.alloc(2);
      const handle = await fs.promises.open(file, 'r');
      try {
        await handle.read(magic, 0, 2, 0);
      } finally {
        await handle.close();
      }
      const raw = fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
      let input: Readable = raw;
      if (magic[0] === 0x1f && magic[1] === 0x8b) {
        const unzip = createGunzip({ chunkSize: 1024 * 1024 });
        raw.on('error', (err) => unzip.destroy(err));
        input = raw.pipe(unzip);
      }
      try {
        return yield* parseBackup(input);
      } catch (err) {
        // abgebrochener Download oder beschädigte Datei
        if (/^Z_/.test((err as NodeJS.ErrnoException).code ?? '')) throw invalid('Damaged file');
        throw err;
      } finally {
        input.destroy();
        raw.destroy();
      }
    },
  };
}

/** Sicherung, die schon als Objekt vorliegt (JSON im Aufruf der Schnittstelle) */
export function objectSource(raw: unknown): BackupSource {
  return {
    async *read() {
      if (!raw || typeof raw !== 'object') throw invalid();
      const { tables, ...meta } = raw as BackupMeta;
      if (!tables || typeof tables !== 'object' || Array.isArray(tables)) return { ...meta, tables };
      for (const [table, rows] of Object.entries(tables)) if (Array.isArray(rows)) for (const row of rows) yield { table, json: JSON.stringify(row) ?? 'null' };
      return { ...meta, tables: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, Array.isArray(v) ? [] : v])) };
    },
  };
}

export interface BackupSummary {
  appVersion: string | null;
  exportedAt: string | null;
  migration: string | null;
  /** Zeilen je Tabelle */
  counts: Record<string, number>;
}

/** Ganze Sicherung prüfen, ohne etwas zu verändern: Aufbau, Zeilen und Version */
export async function checkBackup(source: BackupSource): Promise<BackupSummary> {
  const counts: Record<string, number> = {};
  const rows = source.read();
  let next = await rows.next();
  for (; !next.done; next = await rows.next()) {
    const { table, json } = next.value;
    let row: unknown;
    try {
      row = JSON.parse(json);
    } catch {
      row = null;
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw invalid(`Invalid rows for ${table}`);
    counts[table] = (counts[table] ?? 0) + 1;
  }
  const meta = next.value;
  if (!meta || meta.format !== BACKUP_FORMAT || meta.version !== 1 || !meta.tables || typeof meta.tables !== 'object' || Array.isArray(meta.tables)) throw invalid();
  const known = new Set(await backupTables());
  for (const [name, value] of Object.entries(meta.tables)) {
    if (known.has(name) && !Array.isArray(value)) throw invalid(`Invalid rows for ${name}`);
    counts[name] ??= 0;
  }
  // Sicherung aus einer neueren Version (Schema mit späteren Migrationen) lässt sich nicht sicher einspielen
  const current = await currentMigration();
  const migration = typeof meta.migration === 'string' ? meta.migration : null;
  if (migration && current && migration > current) throw badRequest('backup_newer', 'Backup is from a newer version');
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return { appVersion: str(meta.appVersion), exportedAt: str(meta.exportedAt), migration, counts };
}
