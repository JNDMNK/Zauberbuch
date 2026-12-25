import { randomBytes } from 'node:crypto';
import { HttpError, conflict } from './errors';
import { logger } from './logger';

/**
 * Sichern und Wiederherstellen dauern bei vielen Daten länger, als ein Reverse Proxy auf eine Antwort wartet (meist
 * 60 Sekunden). Sie laufen deshalb im Hintergrund: Wer nach WAIT_MS noch keine Antwort hat, fragt mit der Kennung nach.
 */
const WAIT_MS = 20_000;
const KEEP_MS = 60 * 60 * 1000;

interface Job {
  done: Promise<void>;
  result?: unknown;
  error?: HttpError;
}
const jobs = new Map<string, Job>();
let busy = false;
export const backupBusy = () => busy;

/** Immer nur eine Sicherung oder Wiederherstellung gleichzeitig */
export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (busy) throw conflict('backup_busy', 'Another backup or restore is running');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

/** `shared`: darf neben einer Sicherung laufen (nur lesend) */
export function startJob(fn: () => Promise<unknown>, shared = false): string {
  const id = randomBytes(24).toString('base64url');
  const job: Job = {
    done: (shared ? fn() : exclusive(fn)).then(
      (result) => void (job.result = result),
      (err) => {
        if (!(err instanceof HttpError)) logger.error('Sicherung/Wiederherstellung fehlgeschlagen', err);
        job.error = err instanceof HttpError ? err : new HttpError(500, 'backup_failed', shortError(err));
      },
    ),
  };
  jobs.set(id, job);
  void job.done.then(() => setTimeout(() => jobs.delete(id), KEEP_MS).unref());
  return id;
}

/** Ergebnis, sobald es da ist; nach WAIT_MS stattdessen { job } zum Nachfragen. null = unbekannte Kennung */
export async function waitForJob(id: string, ms = WAIT_MS): Promise<{ job: string } | { result: unknown } | null> {
  const job = jobs.get(id);
  if (!job) return null;
  let timer: NodeJS.Timeout | undefined;
  const late = await Promise.race([job.done.then(() => false), new Promise<boolean>((r) => (timer = setTimeout(() => r(true), ms)))]);
  clearTimeout(timer);
  if (late) return { job: id };
  if (job.error) throw job.error;
  return { result: job.result };
}

/** Fehlertext für Anzeige und Benachrichtigung: letzte Zeile, ohne den Vorspann von Prisma */
export const shortError = (err: unknown) =>
  (String((err as Error)?.message ?? err)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop() ?? 'unknown').slice(0, 200);
