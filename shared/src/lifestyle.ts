import { z } from 'zod';

/** Lebensstil mit täglichen Kosten (z. B. „Einfach“ – „1 GM“) */
export interface Lifestyle {
  name: string;
  cost: string;
  /** Englischer Name (optional) */
  nameEn?: string;
}

/** Standardwerte wie im Charakterbogen-PDF (Spielerhandbuch) – für neue Geschichten und Bögen ohne Geschichte */
export const DEFAULT_LIFESTYLES: Lifestyle[] = [
  { name: 'Jämmerlich', nameEn: 'Wretched', cost: '—' },
  { name: 'Ärmlich', nameEn: 'Squalid', cost: '1 SM' },
  { name: 'Schlecht', nameEn: 'Poor', cost: '2 SM' },
  { name: 'Einfach', nameEn: 'Modest', cost: '1 GM' },
  { name: 'Komfortabel', nameEn: 'Comfortable', cost: '2 GM' },
  { name: 'Wohlhabend', nameEn: 'Wealthy', cost: '4 GM' },
  { name: 'Edel', nameEn: 'Aristocratic', cost: '10 GM min.' },
];

export const lifestylesSchema = z
  .array(z.object({ name: z.string().trim().min(1).max(50), cost: z.string().trim().max(30), nameEn: z.string().trim().max(50).optional() }))
  .min(1)
  .max(20)
  .refine((list) => new Set(list.map((l) => l.name.toLocaleLowerCase('de'))).size === list.length, 'lifestyle_duplicate');

/** Gespeicherte Tabelle lesen; leer oder ungültig = Standardwerte */
export function parseLifestyles(raw: string | null | undefined): Lifestyle[] {
  if (!raw) return DEFAULT_LIFESTYLES;
  try {
    const parsed = lifestylesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_LIFESTYLES;
    // Ohne eigenen englischen Namen: den der Standardwerte übernehmen (gleicher deutscher Name)
    return parsed.data.map((l) => (l.nameEn ? l : { ...l, nameEn: DEFAULT_LIFESTYLES.find((d) => d.name.toLocaleLowerCase('de') === l.name.toLocaleLowerCase('de'))?.nameEn }));
  } catch {
    return DEFAULT_LIFESTYLES;
  }
}

/** Kosten zu einem Lebensstil (Groß-/Kleinschreibung egal); null = nicht in der Tabelle */
export function lifestyleCost(list: Lifestyle[], name: string): string | null {
  const key = name.trim().toLocaleLowerCase('de');
  return list.find((l) => l.name.toLocaleLowerCase('de') === key)?.cost ?? null;
}

// ---------------------------------------------------------------- Übung und Sprachen

/** Standard-Sprachen wie im Charakterbogen-PDF */
export const DEFAULT_LANGUAGES: string[] = [
  'Gemeinsprache',
  'Zwergisch',
  'Elfisch',
  'Riesisch',
  'Gnomisch',
  'Halblingisch',
  'Orkisch',
  'Abyssisch',
  'Celestisch',
  'Tiefensprache',
  'Drakonisch',
  'Infernalisch',
  'Urtümlich',
  'Sylvanisch',
  'Gemeinsprache der Unterreiche',
];

/** Standard-Werkzeuge & andere wie im Charakterbogen-PDF */
export const DEFAULT_TOOLS: string[] = [
  'Fälscherausrüstung',
  'Alchemistenlabor',
  'Brauereivorräte',
  'Glasbläserwerkzeuge',
  'Holzschnitzwerkzeuge',
  'Juwelierwerkzeuge',
  'Kalligraphiewerkzeuge',
  'Kochutensilien',
  'Ledererwerkzeuge',
  'Malutensilien',
  'Maurerwerkzeuge',
  'Schmiedewerkzeuge',
  'Schreinerwerkzeuge',
  'Schusterwerkzeuge',
  'Töpferwerkzeuge',
  'Tüftlerwerkzeuge',
  'Weberwerkzeuge',
  'Dudelsack',
  'Flöte',
  'Gambe',
  'Hackbrett',
  'Horn',
  'Laute',
  'Leier',
  'Panflöte',
  'Schalmei',
  'Trommel',
  'Drachenschach-Spielsatz',
  'Satz Spielkarten',
  'Satz Würfel',
  'Drei-Drachen-Kartensatz',
  'Diebeswerkzeug',
  'Giftmischerausrüstung',
  'Kräuterkundeausrüstung',
  'Navigationswerkzeuge',
  'Verkleidungsausrüstung',
];

/** Namen ohne Wiederholungen (Groß-/Kleinschreibung egal, der erste gewinnt) – das Wiki erlaubt gleiche Namen, z. B. aus zwei Büchern */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const key = n.trim().toLocaleLowerCase('de');
    return !seen.has(key) && !!seen.add(key);
  });
}

/** Auswahlliste (z. B. Sprachen): eindeutige, nicht leere Einträge (so lang wie Gegenstandsnamen, aus denen Werkzeuge kommen) */
export const optionListSchema = z
  .array(z.string().trim().min(1).max(100))
  .min(1)
  .max(150)
  .refine((list) => new Set(list.map((l) => l.toLocaleLowerCase('de'))).size === list.length, 'option_duplicate');

/** Gespeicherte Liste lesen; leer oder ungültig = Standardwerte */
export function parseOptionList(raw: string | null | undefined, defaults: string[]): string[] {
  if (!raw) return defaults;
  try {
    const parsed = optionListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : defaults;
  } catch {
    return defaults;
  }
}

/** Götterliste einer Geschichte (darf leer sein – z. B. eine Welt ohne Götter) */
export const godListSchema = z
  .array(z.string().trim().min(1).max(100))
  .max(300)
  .refine((list) => new Set(list.map((l) => l.toLocaleLowerCase('de'))).size === list.length, 'option_duplicate');

/** Gespeicherte Götterliste lesen; nicht gesetzt = Standard (alle Götter aus dem Wiki) */
export function parseGodList(raw: string | null | undefined, defaults: string[]): string[] {
  if (!raw) return defaults;
  try {
    const parsed = godListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : defaults;
  } catch {
    return defaults;
  }
}

/** Kennung für „Homebrew / ohne Quelle“ in der Quellenauswahl einer Geschichte */
export const HOMEBREW_SOURCE = 'homebrew';
/** Quellen einer Geschichte: IDs der erlaubten Quellen (+ HOMEBREW_SOURCE); null = keine Einschränkung */
export const storySourcesSchema = z.array(z.string().min(1).max(64)).max(200).nullable();

export function parseStorySources(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = storySourcesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Ob ein Eintrag mit dieser Quelle (null = ohne Quelle) in einer Geschichte mit diesen Quellen erlaubt ist */
export function sourceAllowed(sources: string[] | null | undefined, sourceId: string | null | undefined): boolean {
  if (!sources) return true;
  return sourceId ? sources.includes(sourceId) : sources.includes(HOMEBREW_SOURCE);
}

/** Stufenaufstieg einer Geschichte: Erfahrungspunkte oder Meilensteine (gilt für alle ihre Charaktere) */
export const ADVANCEMENTS = ['xp', 'milestone'] as const;
export type Advancement = (typeof ADVANCEMENTS)[number];
export const advancementSchema = z.enum(ADVANCEMENTS);

/** Listen einer Geschichte (bzw. Standardwerte), wie sie Bogen und Verwaltung erhalten */
export interface StoryOptionLists {
  lifestyles: Lifestyle[];
  languages: string[];
  tools: string[];
  /** Götter (Geschichte bzw. alle aus dem Wiki) */
  gods: string[];
  /** Erlaubte Quellen der Geschichte (null = alle) */
  sources: string[] | null;
  /** Stufenaufstieg über Erfahrungspunkte oder Meilensteine */
  advancement: Advancement;
}

/** defaults.languages: Standard-Sprachen aus dem Wiki (ohne eigene Liste der Geschichte bzw. ohne Geschichte) */
export function storyOptionLists(
  story: { lifestyles?: string | null; languages?: string | null; tools?: string | null; gods?: string | null; sources?: string | null; advancement?: string | null } | null | undefined,
  defaults: { languages?: string[]; gods?: string[] } = {},
): StoryOptionLists {
  const languages = defaults.languages?.length ? defaults.languages : DEFAULT_LANGUAGES;
  return {
    lifestyles: parseLifestyles(story?.lifestyles),
    languages: parseOptionList(story?.languages, languages),
    tools: parseOptionList(story?.tools, DEFAULT_TOOLS),
    gods: parseGodList(story?.gods, defaults.gods ?? []),
    sources: parseStorySources(story?.sources),
    advancement: story?.advancement === 'milestone' ? 'milestone' : 'xp',
  };
}
