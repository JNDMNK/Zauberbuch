import { characterSheetSchema, sheetPatch, type CharacterSheet } from '@zauberbuch/shared';
import { api, ApiError } from './api';

/**
 * Offline-Änderungen an Charakterbögen: Speichern ohne Netz legt den Stand auf dem Gerät ab (localStorage) und lädt ihn
 * hoch, sobald wieder Verbindung besteht. Hochgeladen werden nur die eigenen Änderungen (Vergleich mit `base`); was andere
 * inzwischen geändert haben, bleibt erhalten. Ältere Stände ohne `base`: Münzen, Inventar, Inspiration und EP kommen vom
 * Server, alles andere vom Gerät.
 */
const PREFIX = 'zb-offline-sheet:';

export interface PendingSheet {
  data: CharacterSheet;
  /** geänderte Abschnitte, wie sie vor den eigenen Änderungen waren */
  base?: Partial<CharacterSheet>;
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

/** base = Stand, auf dem die Änderungen in data beruhen */
export function storePendingSheet(id: string, p: { data: CharacterSheet; base: CharacterSheet | null; name: string; baseUpdatedAt: string | null }) {
  const prev = getPendingSheet(id);
  // bei weiteren Änderungen zählt der Stand vor der ersten; ein alter Eintrag ohne base bleibt ohne
  const base = prev ? prev.base && { ...(p.base && sheetPatch(p.base, p.data)?.base), ...prev.base } : p.base ? (sheetPatch(p.base, p.data)?.base ?? {}) : undefined;
  const entry: PendingSheet = { data: p.data, base, name: p.name, baseUpdatedAt: prev?.baseUpdatedAt ?? p.baseUpdatedAt, savedAt: new Date().toISOString() };
  safe(() => localStorage.setItem(PREFIX + id, JSON.stringify(entry)), undefined);
  window.dispatchEvent(new Event('zb-offline-sheets'));
}

/** nur die eigenen Änderungen eines offline gespeicherten Stands (null = alter Eintrag ohne Ausgangsstand) */
export function pendingPatch(p: PendingSheet) {
  if (!p.base) return null;
  const keys = Object.keys(p.base) as (keyof CharacterSheet)[];
  return { base: p.base, data: Object.fromEntries(keys.map((k) => [k, p.data[k]])) as Partial<CharacterSheet> };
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
        const patch = pendingPatch(p);
        if (patch) {
          await api.patchCharacter(id, patch);
          clearPendingSheet(id);
          synced.push(p.name || id);
          continue;
        }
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
