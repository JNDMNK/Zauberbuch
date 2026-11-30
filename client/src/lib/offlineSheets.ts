import { characterSheetSchema, type CharacterSheet } from '@zauberbuch/shared';
import { api, ApiError } from './api';

/**
 * Offline-Änderungen an Charakterbögen: Speichern ohne Netz legt den Stand auf dem Gerät ab (localStorage) und lädt ihn
 * hoch, sobald wieder Verbindung besteht. Hat der Server den Bogen inzwischen geändert (z. B. EP oder Münzen vom DM),
 * gewinnen dort Münzen, Inventar, Inspiration und EP, alles andere kommt vom Gerät.
 */
const PREFIX = 'zb-offline-sheet:';

export interface PendingSheet {
  data: CharacterSheet;
  name: string;
  /** Stand des Servers, auf dem die Änderung beruht */
  baseUpdatedAt: string | null;
  savedAt: string;
}

export const isNetworkError = (err: unknown) => err instanceof ApiError && err.status === 0;

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export function storePendingSheet(id: string, p: Omit<PendingSheet, 'savedAt'>) {
  const prev = getPendingSheet(id);
  safe(() => localStorage.setItem(PREFIX + id, JSON.stringify({ ...p, baseUpdatedAt: prev?.baseUpdatedAt ?? p.baseUpdatedAt, savedAt: new Date().toISOString() })), undefined);
  window.dispatchEvent(new Event('zb-offline-sheets'));
}

export function getPendingSheet(id: string): PendingSheet | null {
  return safe(() => {
    const raw = localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingSheet;
    return { ...p, data: characterSheetSchema.parse(p.data) };
  }, null);
}

export function clearPendingSheet(id: string) {
  safe(() => localStorage.removeItem(PREFIX + id), undefined);
  window.dispatchEvent(new Event('zb-offline-sheets'));
}

export const pendingSheetIds = (): string[] =>
  safe(
    () =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .map((k) => k.slice(PREFIX.length)),
    [],
  );

let running: Promise<{ synced: string[]; failed: string[] }> | null = null;

/** Alle offline gespeicherten Bögen hochladen (nur eine Runde gleichzeitig) */
export function syncPendingSheets(): Promise<{ synced: string[]; failed: string[] }> {
  running ??= (async () => {
    const synced: string[] = [];
    const failed: string[] = [];
    for (const id of pendingSheetIds()) {
      const p = getPendingSheet(id);
      if (!p) {
        clearPendingSheet(id);
        continue;
      }
      try {
        const { character } = await api.character(id);
        const server = characterSheetSchema.parse(character.data);
        const changedMeanwhile = p.baseUpdatedAt !== null && character.updatedAt !== p.baseUpdatedAt;
        const data: CharacterSheet = changedMeanwhile
          ? { ...p.data, coins: server.coins, inventory: server.inventory, inspiration: server.inspiration, identity: { ...p.data.identity, xp: server.identity.xp } }
          : p.data;
        await api.saveCharacter(id, data);
        clearPendingSheet(id);
        synced.push(p.name || id);
      } catch (err) {
        if (isNetworkError(err)) break; // weiterhin offline
        // gelöscht oder keine Rechte mehr: nicht endlos wiederholen
        if (err instanceof ApiError && [403, 404].includes(err.status)) clearPendingSheet(id);
        failed.push(p.name || id);
      }
    }
    return { synced, failed };
  })().finally(() => {
    running = null;
  });
  return running;
}
