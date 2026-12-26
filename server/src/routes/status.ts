import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { ChangelogEntryDto, ServerStatusDto } from '@zauberbuch/shared';
import changelog from '../changelog.json';
import { config } from '../config';
import { prisma } from '../lib/prisma';
import { requireAdmin } from '../middleware/auth';
import { autoBackupState, getAutoBackupSettings, listBackups } from '../lib/autoBackup';
import { mailEnabled, smtpSource } from '../lib/mailer';
import { pushPublicKey } from '../lib/push';
import { liveClientCount } from '../lib/events';
import { getRemoteSettings, getRemoteState } from '../lib/remoteBackup';

/** Verwaltung → Status: Speicher, Datenbank, Sicherungen, Mail/Push und Version auf einen Blick (nur Admin) */
export const statusRouter = Router();
statusRouter.use(requireAdmin);

/** Änderungsverlauf, neueste Version zuerst (gepflegt in changelog.json) */
statusRouter.get('/changelog', (_req, res) => {
  res.json({ entries: changelog satisfies ChangelogEntryDto[] });
});

const startedAt = new Date();

/** Größe eines Ordners (rekursiv, Fehler ignorieren) */
function dirSize(dir: string): number {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) total += dirSize(p);
      else if (e.isFile()) total += fs.statSync(p).size;
    }
  } catch {
    /* fehlt */
  }
  return total;
}

function databaseFile(): string {
  const url = process.env.DATABASE_URL ?? '';
  const file = url.startsWith('file:') ? url.slice(5).split('?')[0] : '';
  // relativer Pfad bezieht sich bei Prisma auf das Schema-Verzeichnis
  return file ? (path.isAbsolute(file) ? file : path.resolve('prisma', file)) : '';
}

statusRouter.get('/', async (_req, res) => {
  const dbFile = databaseFile();
  const fileSize = (f: string) => {
    try {
      return fs.statSync(f).size;
    } catch {
      return 0;
    }
  };
  let disk: ServerStatusDto['disk'] = null;
  try {
    const s = fs.statfsSync(config.dataDir);
    disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize, path: config.dataDir };
  } catch {
    /* nicht verfügbar */
  }
  const backups = listBackups();
  const settings = await getAutoBackupSettings();
  const lastAuto = backups.find((b) => b.kind === 'auto')?.createdAt ?? null;
  const [users, stories, characters, spells, sessions, subscriptions, adminsWithout2fa] = await Promise.all([
    prisma.user.count(),
    prisma.story.count(),
    prisma.character.count(),
    prisma.spell.count(),
    prisma.authSession.count(),
    prisma.pushSubscription.count(),
    prisma.user.count({ where: { role: 'admin', totpEnabled: false, passkeys: { none: {} } } }),
  ]);

  const [remoteSettings, remoteState] = await Promise.all([getRemoteSettings(), getRemoteState()]);
  const warnings: ServerStatusDto['warnings'] = [];
  if (disk && disk.total > 0 && disk.free / disk.total < 0.1) warnings.push({ key: 'diskLow', values: { percent: Math.round((disk.free / disk.total) * 100) } });
  if (!settings.enabled) warnings.push({ key: 'backupsOff' });
  else if (lastAuto ? Date.now() - new Date(lastAuto).getTime() > settings.intervalHours * 2 * 3600_000 + 3600_000 : process.uptime() > 600) warnings.push({ key: 'backupOld' });
  if (autoBackupState.lastError) warnings.push({ key: 'backupFailed', values: { error: autoBackupState.lastError } });
  if (remoteSettings.enabled && remoteState.lastError) warnings.push({ key: 'remoteFailed', values: { error: remoteState.lastError } });
  if (!mailEnabled()) warnings.push({ key: 'mailOff' });
  if (!config.appUrl) warnings.push({ key: 'noAppUrl' });
  else if (!config.appUrl.startsWith('https://')) warnings.push({ key: 'noHttps' });
  if (adminsWithout2fa) warnings.push({ key: 'admin2fa', values: { count: adminsWithout2fa } });

  const status: ServerStatusDto = {
    version: config.version,
    node: process.version,
    startedAt: startedAt.toISOString(),
    uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    disk,
    database: { size: fileSize(dbFile) + fileSize(`${dbFile}-wal`), path: dbFile },
    dataSize: { uploads: dirSize(config.uploadDir), backups: dirSize(config.backupDir), logs: dirSize(config.logDir) },
    backups: { ...settings, count: backups.length, lastAuto, lastAny: backups[0]?.createdAt ?? null, ...autoBackupState },
    remote: { enabled: remoteSettings.enabled, type: remoteSettings.type, lastSuccessAt: remoteState.lastSuccessAt, lastError: remoteState.lastError },
    mail: { enabled: mailEnabled(), source: smtpSource() },
    push: { enabled: !!pushPublicKey(), subscriptions },
    appUrl: config.appUrl,
    counts: { users, stories, characters, spells, sessions, live: liveClientCount() },
    warnings,
  };
  res.json({ status });
});
