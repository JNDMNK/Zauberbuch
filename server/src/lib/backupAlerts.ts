import { prisma } from './prisma';
import { logger } from './logger';
import { notifyRole } from './notifications';
import { shortError } from './backupJobs';

/** Admins über die Glocke warnen, wenn eine Sicherung fehlschlägt: beim ersten Mal, danach wöchentlich, bis es wieder klappt */
const KEY = 'backupAlerts';
const REPEAT_MS = 7 * 24 * 3600_000;
const TYPE = { auto: 'backup_failed', remote: 'backup_remote_failed' } as const;
type Kind = keyof typeof TYPE;

async function load(): Promise<Partial<Record<Kind, string>>> {
  try {
    return JSON.parse((await prisma.appSetting.findUnique({ where: { key: KEY } }))?.value ?? '{}');
  } catch {
    return {};
  }
}
const save = (value: string) => prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });

export async function backupFailed(kind: Kind, err: unknown, now = Date.now()) {
  try {
    const sent = await load();
    if (sent[kind] && now - Date.parse(sent[kind]) < REPEAT_MS) return;
    await notifyRole('admin', TYPE[kind], { error: shortError(err), link: '/admin/status' });
    await save(JSON.stringify({ ...sent, [kind]: new Date(now).toISOString() }));
  } catch (e) {
    logger.error('Warnung zur Sicherung konnte nicht verschickt werden', e);
  }
}

export async function backupWorked(kind: Kind) {
  const { [kind]: failed, ...rest } = await load();
  if (failed) await save(JSON.stringify(rest));
}
