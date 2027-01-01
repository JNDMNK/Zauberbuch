import { z } from 'zod';
import { patchSchema } from './patch';
import { TERRAINS, type EncounterSuggestion, type Terrain } from './randomEncounter';
import type { WeatherKind } from './display';
import { routeSchema, type RoutePoint } from './route';

/**
 * Reise-Modus: Der DM legt eine Reise an (Strecke, Tempo, Gelände) und lässt Tag für Tag vergehen. Je Tag: Strecke
 * nach Reisetempo (schwieriges Gelände halbiert), Wetter, Wurf auf eine Zufallsbegegnung, Verbrauch von Rationen aus
 * den Inventaren (sonst aus dem gemeinsamen Inventar) und ein Tag im Kampagnenkalender.
 */
export const TRAVEL_PACES = ['fast', 'normal', 'slow'] as const;
export type TravelPace = (typeof TRAVEL_PACES)[number];

/** Strecke je Reisetag in km (SRD: 30/24/18 Meilen; 1 Meile ≈ 1,5 km) */
export const PACE_KM: Record<TravelPace, number> = { fast: 45, normal: 36, slow: 27 };
export const kmPerDay = (pace: TravelPace, difficult: boolean) => (difficult ? PACE_KM[pace] / 2 : PACE_KM[pace]);
/** km → Meilen für die englische Anzeige */
export const kmToMiles = (km: number) => Math.round((km / 1.5) * 10) / 10;
export const formatDistance = (km: number, lang: string) => (lang.startsWith('en') ? `${kmToMiles(km).toLocaleString(lang)} mi` : `${(Math.round(km * 10) / 10).toLocaleString(lang)} km`);

/** Ration im Inventar erkennen */
export const looksLikeRation = (name: string) => /ration|proviant|verpflegung|reiseessen/i.test(name);

export const TEMPERATURES = ['freezing', 'cold', 'mild', 'warm', 'hot'] as const;
export const WINDS = ['calm', 'light', 'strong'] as const;
export const PRECIPITATION = ['none', 'light', 'heavy', 'fog'] as const;
export interface TravelWeather {
  temperature: (typeof TEMPERATURES)[number];
  wind: (typeof WINDS)[number];
  precipitation: (typeof PRECIPITATION)[number];
}

const pick = <T>(list: readonly T[], rnd: () => number) => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];

/** Wetter für einen Reisetag würfeln (eigene einfache Tabelle, abhängig vom Gelände) */
export function rollWeather(terrain: Terrain, rnd: () => number = Math.random): TravelWeather {
  const temps: Record<string, readonly TravelWeather['temperature'][]> = {
    arctic: ['freezing', 'freezing', 'cold'],
    mountains: ['freezing', 'cold', 'cold', 'mild'],
    desert: ['mild', 'warm', 'hot', 'hot'],
    swamp: ['mild', 'warm', 'warm'],
    underdark: ['cold', 'mild'],
  };
  const temperature = pick(temps[terrain] ?? ['cold', 'mild', 'mild', 'warm'], rnd);
  const wind = pick(terrain === 'underdark' || terrain === 'dungeon' ? (['calm'] as const) : (['calm', 'calm', 'light', 'light', 'strong'] as const), rnd);
  const r = rnd();
  const precipitation: TravelWeather['precipitation'] = terrain === 'desert' ? (r < 0.9 ? 'none' : 'light') : terrain === 'underdark' || terrain === 'dungeon' ? 'none' : r < 0.55 ? 'none' : r < 0.8 ? 'light' : r < 0.92 ? 'heavy' : 'fog';
  return { temperature, wind, precipitation };
}

/** Passender Effekt für die Tisch-Anzeige */
export function weatherEffect(w: TravelWeather): WeatherKind {
  if (w.precipitation === 'fog') return 'fog';
  if (w.precipitation === 'none') return 'none';
  if (w.temperature === 'freezing' || w.temperature === 'cold') return w.temperature === 'freezing' || w.precipitation === 'heavy' ? 'snow' : 'rain';
  return w.precipitation === 'heavy' && w.wind === 'strong' ? 'storm' : 'rain';
}

export const journeyInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  from: z.string().trim().max(120).optional().default(''),
  to: z.string().trim().max(120).optional().default(''),
  /** Gesamtstrecke in km */
  distance: z.number().min(0.5).max(100000),
  pace: z.enum(TRAVEL_PACES).optional().default('normal'),
  terrain: z.enum(TERRAINS).optional().default('grassland'),
  difficult: z.boolean().optional().default(false),
  /** Chance auf eine Zufallsbegegnung je Tag in Prozent */
  encounterChance: z.number().int().min(0).max(100).optional().default(15),
  /** Rationen automatisch abziehen */
  rations: z.boolean().optional().default(true),
  /** Wetter auf die Tisch-Anzeige übernehmen */
  showWeather: z.boolean().optional().default(false),
  /** Spieler sehen die Reise */
  public: z.boolean().optional().default(true),
  /** Karte, auf der der Weg eingezeichnet ist */
  mapId: z.string().max(40).nullable().optional().default(null),
  route: routeSchema.optional().default([]),
  /** Spieler sehen auf der Karte auch den Weg, der noch vor ihnen liegt */
  routeAhead: z.boolean().optional().default(true),
});
export type JourneyInput = z.input<typeof journeyInputSchema>;
export const journeyUpdateSchema = patchSchema(journeyInputSchema).extend({ active: z.boolean().optional() }).refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export interface JourneyDay {
  day: number;
  /** Datum im Kampagnenkalender (falls eingerichtet) */
  date: string | null;
  km: number;
  pace: TravelPace;
  terrain: Terrain;
  weather: TravelWeather;
  /** gewürfelte Begegnung (nur für DMs sichtbar) */
  encounter: EncounterSuggestion | null;
  encounterRoll: number;
  /** Rationen: wer hat gegessen, wem fehlte etwas */
  fed: string[];
  fromParty: string[];
  hungry: string[];
  note: string;
}

export interface JourneyDto {
  id: string;
  name: string;
  from: string;
  to: string;
  distance: number;
  travelled: number;
  pace: TravelPace;
  terrain: Terrain;
  difficult: boolean;
  encounterChance: number;
  rations: boolean;
  showWeather: boolean;
  public: boolean;
  active: boolean;
  /** Karte mit dem eingezeichneten Weg (Spieler: nur, wenn sie freigegeben ist) */
  mapId: string | null;
  /** eingezeichneter Weg – nur für den DM */
  route: RoutePoint[];
  routeAhead: boolean;
  days: JourneyDay[];
  createdAt: string;
}

export interface TravelStateDto {
  journeys: JourneyDto[];
  isDm: boolean;
  canEdit: boolean;
  /** Rationen der Gruppe: je Charakter und im gemeinsamen Inventar */
  supplies: { name: string; rations: number }[];
  partyRations: number;
}

/** verbleibende Reisetage bei aktuellem Tempo */
export const daysLeft = (j: Pick<JourneyDto, 'distance' | 'travelled' | 'pace' | 'difficult'>) => Math.ceil(Math.max(0, j.distance - j.travelled) / kmPerDay(j.pace, j.difficult));
