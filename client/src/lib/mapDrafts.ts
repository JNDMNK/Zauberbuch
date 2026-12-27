import type { MapPlan, MapSky } from '@zauberbuch/shared';

/**
 * Entwürfe des Karten-Editors: Jede Änderung liegt kurz danach auf dem Gerät (localStorage), damit ein Klick auf „Zurück“,
 * ein Neuladen oder ein leerer Akku nichts kostet. Speichern, Verwerfen und Abmelden räumen sie weg.
 */
const PREFIX = 'zb-map-draft:';
export interface MapDraft {
  key: string;
  at: number;
  /** null = noch nie gespeicherte Karte */
  mapId: string | null;
  name: string;
  indoor: boolean;
  /** nur in Entwürfen von früher; jetzt stehen die Räume ohne Dach im Bauplan */
  skies?: MapSky[];
  /** gespeicherter Stand, auf dem der Entwurf beruht (null = noch keiner) */
  base: MapPlan | null;
  plan: MapPlan;
}
const safe = <T>(f: () => T, or: T): T => {
  try {
    return f();
  } catch {
    return or;
  }
};
const scope = (userId: string, storyId: string) => `${PREFIX}${userId}:${storyId}:`;
export const draftKey = (userId: string, storyId: string, mapId: string | null) => `${scope(userId, storyId)}${mapId ?? `new-${Date.now().toString(36)}`}`;
/** falsch, wenn der Speicher des Geräts voll oder gesperrt ist */
export const storeDraft = (d: MapDraft): boolean => safe(() => (localStorage.setItem(d.key, JSON.stringify(d)), true), false);
export const dropDraft = (key: string): void => safe(() => localStorage.removeItem(key), undefined);
const keys = (prefix: string) => safe(() => Object.keys(localStorage).filter((k) => k.startsWith(prefix)), []);
/** Entwürfe dieser Geschichte, der neueste zuerst */
export const draftsOf = (userId: string, storyId: string): MapDraft[] =>
  keys(scope(userId, storyId))
    .flatMap((k) => {
      const d = safe(() => JSON.parse(localStorage.getItem(k) ?? 'null') as MapDraft | null, null);
      return d?.plan ? [d] : [];
    })
    .sort((a, b) => b.at - a.at);
export const clearDrafts = (): void => keys(PREFIX).forEach(dropDraft);
