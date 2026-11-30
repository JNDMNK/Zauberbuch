import { lazy, type ComponentType } from 'react';

/**
 * Seite erst bei Bedarf laden. Nach einem Update können alte Teil-Dateien fehlen (neue Prüfsummen) –
 * dann einmal neu laden statt einer leeren Seite.
 */
export function lazyPage<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  return lazy(async () => {
    try {
      const m = await load();
      return { default: m[name] as ComponentType<Record<string, unknown>> };
    } catch (err) {
      const key = 'zb-chunk-reload';
      let reloaded = false;
      try {
        reloaded = sessionStorage.getItem(key) === '1';
        sessionStorage.setItem(key, '1');
      } catch {
        /* egal */
      }
      if (!reloaded && navigator.onLine) {
        window.location.reload();
        return new Promise<never>(() => undefined);
      }
      throw err;
    }
  });
}

/** Häufig genutzte Seiten im Leerlauf vorladen (schneller Wechsel; offline verfügbar, weil der Service Worker sie speichert) */
export function preloadPages() {
  const run = () => {
    void import('../pages/CharacterSheetPage');
    void import('../pages/CharactersPage');
    void import('../pages/BoardPage');
    void import('../pages/WikiPage');
    void import('../pages/CombatPage');
    void import('../pages/EncounterPage');
    void import('../pages/SpellPage');
    void import('../pages/AccountPage');
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2500);
}
