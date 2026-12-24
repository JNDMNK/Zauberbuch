import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@zauberbuch/shared';
import de from './locales/de.json';

export const LANG_STORAGE_KEY = 'zb-language';

/** Gespeicherte Gast-Sprache (localStorage) oder null. */
export function storedLanguage(): Locale | null {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === 'de' || stored === 'en') return stored;
  } catch {
    // localStorage nicht verfügbar
  }
  return null;
}

export function storeLanguage(lang: Locale): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignorieren
  }
}

function initialLanguage(): Locale {
  return storedLanguage() ?? (navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'de');
}

/** Englisch wird erst bei Bedarf geladen (kleineres Startpaket); Deutsch ist immer da (Rückfallsprache) */
let enLoaded: Promise<void> | null = null;
function ensureLanguage(lng: string | undefined): Promise<void> {
  if (lng !== 'en') return Promise.resolve();
  enLoaded ??= import('./locales/en.json').then((m) => {
    i18n.addResourceBundle('en', 'translation', m.default, true, true);
  });
  return enLoaded;
}
const originalChange = i18n.changeLanguage.bind(i18n);
i18n.changeLanguage = (async (lng?: string, cb?: Parameters<typeof originalChange>[1]) => {
  await ensureLanguage(lng);
  return originalChange(lng, cb);
}) as typeof i18n.changeLanguage;

const startLanguage = initialLanguage();
void i18n.use(initReactI18next).init({
  resources: { de: { translation: de } },
  partialBundledLanguages: true,
  lng: startLanguage === 'en' ? 'de' : startLanguage,
  fallbackLng: 'de',
  supportedLngs: ['de', 'en'],
  interpolation: { escapeValue: false },
  returnNull: false,
  // Leere Texte (z. B. Hinweis bewusst ohne Inhalt) bleiben leer statt den Schlüssel anzuzeigen (Vorgabe seit i18next 27: false)
  returnEmptyString: true,
});

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

/** Erst rendern, wenn die Startsprache geladen ist (kein kurzes Aufblitzen auf Deutsch) */
export const i18nReady: Promise<unknown> = startLanguage === 'en' ? i18n.changeLanguage('en') : Promise.resolve();

export default i18n;
