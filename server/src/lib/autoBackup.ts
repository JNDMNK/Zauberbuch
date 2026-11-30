import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { autoBackupSettingsSchema, type AutoBackupSettings, type BackupFileDto } from '@zauberbuch/shared';
import { config } from '../config';
import { prisma } from './prisma';
import { logger } from './logger';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

/**
 * Automatische Sicherungen: vollständige Gesamtsicherung (wie „Gesamt-Export“) als komprimierte JSON-Datei in
 * /data/backups. Zeitplan und Aufbewahrung sind in der Verwaltung einstellbar; ältere automatische Sicherungen werden
 * gelöscht, manuell angelegte bleiben. Die Dateien lassen sich herunterladen und direkt wiederherstellen.
 */

const SETTINGS_KEY = 'autoBackup';
export const DEFAULT_AUTO_BACKUP: AutoBackupSettings = { enabled: true, intervalHours: 24, keep: 14 };
/** Dateinamen: zauberbuch-JJJJMMTT-HHMMSS-auto|manual.json.gz bzw. vor-import-….db */
const FILE_RE = /^(zauberbuch-\d{8}-\d{6}-(auto|manual)(-\d+)?\.json\.gz|vor-import-[\d-]+\.db)$/;
const CHECK_MS = 10 * 60 * 1000;

export async function getAutoBackupSettings(): Promise<AutoBackupSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row) return DEFAULT_AUTO_BACKUP;
  try {
    const parsed = autoBackupSettingsSchema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : DEFAULT_AUTO_BACKUP;
  } catch {
    return DEFAULT_AUTO_BACKUP;
  }
}

export async function setAutoBackupSettings(s: AutoBackupSettings) {
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: JSON.stringify(s) }, update: { value: JSON.stringify(s) } });
}

export const isBackupFileName = (name: string) => FILE_RE.test(name) && path.basename(name) === name;
export const backupPath = (name: string) => path.join(config.backupDir, name);

/** Vorhandene Sicherungen, neueste zuerst */
export function listBackups(): BackupFileDto[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(config.backupDir).filter(isBackupFileName);
  } catch {
    return [];
  }
  return names
    .map((name) => {
      const st = fs.statSync(backupPath(name));
      const kind: BackupFileDto['kind'] = name.startsWith('vor-import') ? 'safety' : name.includes('-manual') ? 'manual' : 'auto';
      return { name, kind, size: st.size, createdAt: st.mtime.toISOString(), restorable: name.endsWith('.json.gz') };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Neue Sicherung schreiben; bei automatischen danach ältere über die Aufbewahrungsgrenze hinaus löschen */
export async function createBackup(kind: 'auto' | 'manual', exportAll: () => Promise<unknown>): Promise<BackupFileDto> {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let name = `zauberbuch-${stamp}-${kind}.json.gz`;
  for (let n = 2; fs.existsSync(backupPath(name)); n++) name = `zauberbuch-${stamp}-${kind}-${n}.json.gz`;
  const data = await gzip(Buffer.from(JSON.stringify(await exportAll())));
  // erst vollständig schreiben, dann umbenennen – so entstehen keine halben Dateien
  fs.writeFileSync(`${backupPath(name)}.tmp`, data);
  fs.renameSync(`${backupPath(name)}.tmp`, backupPath(name));
  logger.info(`Sicherung angelegt: ${name} (${Math.round(data.length / 1024)} KB)`);
  if (kind === 'auto') await pruneBackups();
  // zusätzlich aufs externe Ziel (im Hintergrund; Fehler stehen im Status)
  void import('./remoteBackup').then((m) => m.uploadToRemote(name));
  return listBackups().find((b) => b.name === name)!;
}

export async function pruneBackups() {
  const { keep } = await getAutoBackupSettings();
  const autos = listBackups().filter((b) => b.kind === 'auto');
  for (const old of autos.slice(keep)) {
    try {
      fs.unlinkSync(backupPath(old.name));
      logger.info(`Alte Sicherung entfernt: ${old.name}`);
    } catch (err) {
      logger.warn(`Sicherung konnte nicht entfernt werden: ${old.name} (${String(err)})`);
    }
  }
}

/** Sicherungsdatei lesen (für die Wiederherstellung) */
export async function readBackup(name: string): Promise<unknown> {
  const raw = await gunzip(fs.readFileSync(backupPath(name)));
  return JSON.parse(raw.toString('utf8'));
}

/** Zeitplan: alle 10 Minuten prüfen, ob die letzte automatische Sicherung älter als das Intervall ist */
/** Ergebnis der letzten automatischen Sicherung (für die Status-Seite) */
export const autoBackupState: { lastError: string | null; lastErrorAt: string | null } = { lastError: null, lastErrorAt: null };

export function startAutoBackups(exportAll: () => Promise<unknown>) {
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      const s = await getAutoBackupSettings();
      if (!s.enabled) return;
      const last = listBackups().find((b) => b.kind === 'auto');
      if (last && Date.now() - new Date(last.createdAt).getTime() < s.intervalHours * 3600_000) return;
      await createBackup('auto', exportAll);
      autoBackupState.lastError = null;
    } catch (err) {
      autoBackupState.lastError = (err as Error).message;
      autoBackupState.lastErrorAt = new Date().toISOString();
      logger.error(`Automatische Sicherung fehlgeschlagen: ${(err as Error).message}`);
    } finally {
      running = false;
    }
  };
  // kurz nach dem Start, danach regelmäßig
  setTimeout(check, 60_000).unref();
  setInterval(check, CHECK_MS).unref();
}
