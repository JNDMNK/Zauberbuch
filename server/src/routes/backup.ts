import fs from 'node:fs';
import path from 'node:path';
import express, { Router, type Request, type Response } from 'express';
import { config } from '../config';
import { badRequest, conflict, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { columnFromJson, ident, type Column } from '../lib/dbRows';
import { BATCH_BYTES, BATCH_ROWS, backupTables, checkBackup, fileSource, objectSource, tableColumns, writeBackup, type BackupSource } from '../lib/backupFile';
import { shortError, startJob, waitForJob } from '../lib/backupJobs';
import { loadMailSettings } from '../lib/mailer';
import { requireAdmin } from '../middleware/auth';
import { ensureAdmin } from '../bootstrap';
import { seedCatalog } from './catalog';
import { backfillEnglish } from '../lib/englishSeed';
import { backfillBackgroundFields, backfillSubclassSources, seedWiki } from './wiki';
import { autoBackupSettingsSchema, remoteBackupSettingsSchema } from '@zauberbuch/shared';
import { getRemoteSettings, remoteDto, saveRemoteSettings, testRemote, uploadLatest, withSavedSecrets } from '../lib/remoteBackup';
import { validate } from '../lib/validate';
import { backupPath, createBackup, getAutoBackupSettings, isBackupFileName, listBackups, pruneBackups, setAutoBackupSettings, startUpload, uploadPath } from '../lib/autoBackup';

/**
 * Gesamt-Export / -Import (nur Admin): alle Tabellen der Datenbank als eine JSON-Datei – Zauber, Benutzer (inkl.
 * Passwort-Hashes), Charakterbögen mit Bildern, Geschichten, Infotafel, Kampf, Bestiarium, Wiki, Gegenstände, Quellen …
 * Werte werden roh über SQLite-JSON übertragen, damit Typen (Zahl/Text, Datumsformate) exakt erhalten bleiben.
 */
export const backupRouter = Router();

const largeJson = express.json({ limit: '500mb' });
/** Größe eines Upload-Stücks: klein genug für Reverse Proxys, die große Anfragen ablehnen */
const uploadChunk = express.raw({ type: 'application/octet-stream', limit: '9mb' });

/** Antwort einer lang laufenden Aufgabe: Ergebnis oder, wenn es dauert, 202 mit { job } zum Nachfragen */
async function sendJob(res: Response, id: string, status = 200) {
  const r = await waitForJob(id);
  if (!r) throw notFound('backup_job_not_found', 'Unknown job');
  if ('job' in r) res.status(202).json(r);
  else res.status(status).json(r.result);
}

backupRouter.get('/export', requireAdmin, async (req, res, next) => {
  logger.info(`Gesamt-Export durch ${req.user!.username}`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="zauberbuch-gesamt-${new Date().toISOString().slice(0, 10)}.json"`);
  try {
    await writeBackup(res);
  } catch (err) {
    // mitten im Download: Verbindung abbrechen, damit der Browser ihn als fehlgeschlagen meldet
    if (res.headersSent || res.destroyed) {
      logger.warn(`Gesamt-Export abgebrochen: ${(err as Error).message}`);
      res.destroy();
    } else {
      res.removeHeader('Content-Disposition');
      next(err);
    }
  }
});

/** Kleine Sicherungen direkt als JSON; die Oberfläche lädt die Datei in Stücken hoch (siehe /uploads) */
backupRouter.post('/import', requireAdmin, largeJson, async (req, res) => {
  const body = req.body as { backup?: unknown; confirm?: unknown };
  if (body?.confirm !== true) throw badRequest('confirm_required', 'Import must be confirmed');
  const by = req.user!.username;
  await sendJob(res, startJob(() => importAll(objectSource(body.backup), by)));
});

// ---------------------------------------------------------------- Sicherungsdatei hochladen und einspielen

const uploadFile = (req: Request) => {
  const file = uploadPath(String(req.params.id));
  if (!file) throw notFound('backup_not_found', 'Upload not found');
  return file;
};

backupRouter.post('/uploads', requireAdmin, (_req, res) => {
  res.status(201).json({ id: startUpload() });
});

/** Nächstes Stück anhängen; `offset` = bisherige Größe, damit nichts doppelt oder in falscher Reihenfolge landet */
backupRouter.put('/uploads/:id', requireAdmin, uploadChunk, (req, res) => {
  const file = uploadFile(req);
  if (!Buffer.isBuffer(req.body)) throw badRequest('backup_invalid', 'Expected application/octet-stream');
  if (Number(req.query.offset) !== fs.statSync(file).size) throw conflict('backup_upload_offset', 'Unexpected offset');
  fs.appendFileSync(file, req.body);
  res.json({ size: fs.statSync(file).size });
});

/** Vorschau: ganze Datei prüfen und Datensätze zählen, ohne etwas zu ändern */
backupRouter.post('/uploads/:id/check', requireAdmin, async (req, res) => {
  const file = uploadFile(req);
  await sendJob(res, startJob(() => checkBackup(fileSource(file)), true));
});

backupRouter.post('/uploads/:id/restore', requireAdmin, async (req, res) => {
  if ((req.body as { confirm?: unknown })?.confirm !== true) throw badRequest('confirm_required', 'Import must be confirmed');
  const file = uploadFile(req);
  const by = req.user!.username;
  await sendJob(
    res,
    startJob(async () => {
      const result = await importAll(fileSource(file), by);
      fs.rmSync(file, { force: true });
      return result;
    }),
  );
});

backupRouter.delete('/uploads/:id', requireAdmin, (req, res) => {
  fs.rmSync(uploadFile(req), { force: true });
  res.status(204).end();
});

/**
 * Nachfragen, ob eine Aufgabe fertig ist. Ohne Admin-Prüfung: Nach einer Wiederherstellung gibt es die Sitzung oft nicht
 * mehr. Die zufällige Kennung kennt nur, wer die Aufgabe gestartet hat, und das Ergebnis enthält keine Inhalte.
 */
backupRouter.get('/jobs/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  await sendJob(res, String(req.params.id));
});

/**
 * Sicherung einspielen: ersetzt alle Daten in einer Transaktion; vorher wird die ganze Datei geprüft und eine
 * Sicherheitskopie der Datenbank angelegt. Danach wie beim Start Admin und Grundausstattung sicherstellen.
 */
export async function importAll(source: BackupSource, by: string) {
  const summary = await checkBackup(source);
  const known = await backupTables();

  // Sicherheitskopie der aktuellen Datenbank, bevor sie ersetzt wird
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let safety = path.join(config.backupDir, `vor-import-${stamp}.db`);
  for (let n = 2; fs.existsSync(safety); n++) safety = path.join(config.backupDir, `vor-import-${stamp}-${n}.db`);
  try {
    fs.mkdirSync(config.backupDir, { recursive: true });
    await prisma.$executeRawUnsafe(`VACUUM INTO '${safety.replace(/'/g, "''")}'`);
  } catch (err) {
    logger.error(`Sicherheitskopie vor dem Import fehlgeschlagen: ${(err as Error).message}`);
    throw badRequest('backup_safety_failed', 'Could not create a safety copy');
  }

  const counts: Record<string, number> = Object.fromEntries(known.map((t) => [t, 0]));
  const ignored = Object.keys(summary.counts).filter((n) => !known.includes(n));
  try {
    await prisma.$transaction(
      async (tx) => {
        // Fremdschlüssel erst am Ende der Transaktion prüfen: Reihenfolge der Tabellen spielt keine Rolle
        await tx.$executeRawUnsafe('PRAGMA defer_foreign_keys = ON');
        for (const table of known) await tx.$executeRawUnsafe(`DELETE FROM ${ident(table)}`);
        const info = new Map<string, Column[]>();
        let batch: string[] = [];
        let size = 0;
        let present = new Set<string>();
        let current = '';
        const flush = async () => {
          if (!batch.length) return;
          if (!info.has(current)) info.set(current, await tableColumns(current, tx));
          // Nur Spalten, die es (noch) gibt; fehlende Spalten älterer Sicherungen erhalten ihren Standardwert
          const cols = info.get(current)!.filter((c) => present.has(c.name));
          if (cols.length) {
            await tx.$executeRawUnsafe(
              `INSERT INTO ${ident(current)} (${cols.map((c) => ident(c.name)).join(', ')}) SELECT ${cols.map((c) => columnFromJson(c, 'value')).join(', ')} FROM json_each(?)`,
              `[${batch.join(',')}]`,
            );
          }
          counts[current] += batch.length;
          batch = [];
          size = 0;
          present = new Set();
        };
        for await (const { table, json } of source.read()) {
          if (!known.includes(table)) continue;
          if (table !== current || batch.length >= BATCH_ROWS || size + json.length > BATCH_BYTES) await flush();
          current = table;
          batch.push(json);
          size += json.length;
          for (const key of Object.keys(JSON.parse(json) as object)) present.add(key);
        }
        await flush();
      },
      { timeout: 6 * 3600_000, maxWait: 20_000 },
    );
  } catch (err) {
    logger.error(`Gesamt-Import fehlgeschlagen: ${(err as Error).message}`);
    throw badRequest('backup_import_failed', shortError(err));
  }

  // Wie beim Start: Admin aus der Umgebung sicherstellen, fehlende Grundausstattung ergänzen
  await ensureAdmin();
  await seedCatalog();
  await seedWiki();
  await backfillEnglish();
  await backfillSubclassSources();
  await backfillBackgroundFields();
  await loadMailSettings();
  logger.info(`Gesamt-Import durch ${by}: ${Object.values(counts).reduce((a, b) => a + b, 0)} Datensätze, Sicherung: ${safety}`);
  return { counts, ignored, safetyCopy: path.basename(safety) };
}

// ---------------------------------------------------------------- Automatische Sicherungen

backupRouter.get('/auto', requireAdmin, async (_req, res) => {
  res.json({ settings: await getAutoBackupSettings(), files: listBackups(), directory: config.backupDir });
});

backupRouter.put('/auto/settings', requireAdmin, async (req, res) => {
  const settings = validate(autoBackupSettingsSchema, req.body);
  await setAutoBackupSettings(settings);
  await pruneBackups();
  res.json({ settings, files: listBackups() });
});

/** Jetzt sichern (manuell – wird beim Aufräumen nicht gelöscht) */
backupRouter.post('/auto/run', requireAdmin, async (req, res) => {
  const by = req.user!.username;
  const id = startJob(async () => {
    const file = await createBackup('manual');
    logger.info(`Manuelle Sicherung durch ${by}: ${file.name}`);
    return { file, files: listBackups() };
  });
  await sendJob(res, id, 201);
});

// ---------------------------------------------------------------- Externe Sicherung

backupRouter.get('/remote', requireAdmin, async (_req, res) => {
  res.json(await remoteDto());
});

backupRouter.put('/remote', requireAdmin, async (req, res) => {
  const input = validate(remoteBackupSettingsSchema, req.body);
  await saveRemoteSettings(input);
  logger.info(`Externe Sicherung ${input.enabled ? `eingestellt (${input.type})` : 'ausgeschaltet'} durch ${req.user!.username}`);
  res.json(await remoteDto());
});

/** Verbindung mit den eingegebenen (noch nicht gespeicherten) Einstellungen prüfen */
backupRouter.post('/remote/test', requireAdmin, async (req, res) => {
  const input = validate(remoteBackupSettingsSchema, { ...req.body, enabled: true });
  try {
    await testRemote(await withSavedSecrets(input));
  } catch (err) {
    throw badRequest('remote_failed', (err as Error).message);
  }
  res.json({ ok: true });
});

/** Neueste Sicherung jetzt hochladen */
backupRouter.post('/remote/run', requireAdmin, async (_req, res) => {
  if (!(await getRemoteSettings()).enabled) throw badRequest('remote_disabled', 'External backup is not enabled');
  try {
    await uploadLatest();
  } catch (err) {
    if ((err as Error).message === 'no_backup') throw badRequest('no_backup', 'No backup yet');
    throw err;
  }
  res.json(await remoteDto());
});

function backupFile(name: string) {
  if (!isBackupFileName(name) || !fs.existsSync(backupPath(name))) throw notFound('backup_not_found', 'Backup not found');
  return backupPath(name);
}

backupRouter.get('/files/:name', requireAdmin, (req, res) => {
  const file = backupFile(String(req.params.name));
  res.download(file, path.basename(file), { dotfiles: 'allow' });
});

backupRouter.delete('/files/:name', requireAdmin, (req, res) => {
  fs.unlinkSync(backupFile(String(req.params.name)));
  res.json({ files: listBackups() });
});

/** Sicherung vom Server wiederherstellen (wie ein Gesamt-Import, mit Sicherheitskopie vorher) */
backupRouter.post('/files/:name/restore', requireAdmin, async (req, res) => {
  if ((req.body as { confirm?: unknown })?.confirm !== true) throw badRequest('confirm_required', 'Restore must be confirmed');
  const name = String(req.params.name);
  const file = backupFile(name);
  if (!name.endsWith('.json.gz')) throw badRequest('backup_not_restorable', 'Only full backups can be restored');
  const by = req.user!.username;
  await sendJob(res, startJob(async () => ({ ...(await importAll(fileSource(file), by)), files: listBackups() })));
});
