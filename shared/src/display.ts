import { z } from 'zod';
import type { EncounterDto } from './combat';
import type { StoryMapDto } from './maps';
import type { DiceStatsDto } from './dice';
import type { LetterDto } from './letters';
import type { ClockFaceDto } from './clocks';

/**
 * Tisch-Anzeige: ein Bildschirm am Spieltisch (z. B. TV), der über einen geheimen Link ohne Anmeldung zeigt, was der
 * DM dorthin schickt – Karte (Sicht der Gruppe), Kampf, Handout oder ein Wartebild.
 */
export const DISPLAY_KINDS = ['idle', 'map', 'combat', 'handout', 'board', 'scene', 'stats', 'recap'] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];

/** wohin „Zurück“ führt, wenn ein Brett von einer Karte aus gezeigt wird */
const displayBackSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('map'), id: z.string().min(1).max(64) }), z.object({ kind: z.literal('combat'), id: z.string().min(1).max(64) })]);

export const displayStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idle') }),
  z.object({ kind: z.literal('map'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('combat'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('handout'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('board'), id: z.string().min(1).max(64), back: displayBackSchema.optional() }),
  /** Rückblick: Sitzungsbericht von der Infotafel („Was bisher geschah“) */
  z.object({ kind: z.literal('recap'), id: z.string().min(1).max(64) }),
  /** Würfelstatistik des Spielabends (Glückspilz und Pechvogel) */
  z.object({ kind: z.literal('stats') }),
  /** Stimmungsbild: Bild (aus den Bildern der Geschichte) mit Titel und Untertitel, z. B. Szene oder Pause */
  z.object({
    kind: z.literal('scene'),
    imageUrl: z.string().regex(/^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/).nullable(),
    title: z.string().trim().max(120),
    subtitle: z.string().trim().max(300),
  }),
]);
export type DisplayState = z.infer<typeof displayStateSchema>;

/** Wetter-/Stimmungseffekt über dem Inhalt der Tisch-Anzeige */
export const WEATHER_KINDS = ['none', 'rain', 'storm', 'snow', 'fog', 'flicker', 'embers'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

/** Geräuschkulisse und Wetter (unabhängig davon, was die Anzeige gerade zeigt) */
export const ambienceSchema = z.object({
  soundId: z.string().min(1).max(64).nullable().default(null),
  playing: z.boolean().default(false),
  loop: z.boolean().default(true),
  volume: z.number().min(0).max(1).default(0.6),
  /** Lautstärke der kurzen Geräusche, die über der Musik spielen */
  effectVolume: z.number().min(0).max(1).default(0.8),
  weather: z.enum(WEATHER_KINDS).default('none'),
  /** Countdown auf der Anzeige (z. B. Pause) */
  timer: z.object({ label: z.string().trim().max(60).default(''), endsAt: z.string().datetime() }).nullable().default(null),
  /** Zug-Uhr im Kampf: Sekunden je Zug (0 = aus) */
  turnSeconds: z.number().int().min(0).max(600).default(0),
});
export type Ambience = z.infer<typeof ambienceSchema>;

/** eingebaute kurze Geräusche (der Browser erzeugt sie selbst, client/src/lib/soundfx.ts) */
export const EFFECTS = ['doorCreak', 'doorSlam', 'knock', 'thunder', 'wolf', 'roar', 'swords', 'explosion', 'bell', 'horn', 'magic', 'coins'] as const;
export type EffectName = (typeof EFFECTS)[number];

/** Geräusch auf Knopfdruck: eingebaut, eigene Datei oder alle laufenden anhalten */
export const playEffectSchema = z.union([z.object({ effect: z.enum(EFFECTS) }), z.object({ soundId: z.string().min(1).max(64) }), z.object({ stop: z.literal(true) })]);
export type PlayEffect = z.infer<typeof playEffectSchema>;

/** music = Geräuschkulisse (eine zur Zeit), effect = kurzes Geräusch über der Musik */
export type SoundKind = 'music' | 'effect';

/** hochgeladene Audiodatei */
export interface SoundDto {
  id: string;
  kind: SoundKind;
  name: string;
  size: number;
  url: string;
}

/** Einstellungen für den DM */
export interface DisplaySettingsDto {
  /** Pfad der Tisch-Anzeige (null = kein Link) */
  path: string | null;
  state: DisplayState;
  /** Karte, die dabei zu sehen ist (direkt oder als Karte des gezeigten Kampfs), bei einem Brett die, zu der es zurückgeht */
  mapId: string | null;
  /** öffentliche Würfe groß auf der Anzeige einblenden */
  rolls: boolean;
  ambience: Ambience;
}

/** Wurf, der kurz groß auf der Tisch-Anzeige erscheint */
export interface DisplayRollDto {
  id: string;
  name: string;
  label: string;
  expression: string;
  mode: 'normal' | 'advantage' | 'disadvantage';
  dice: { sides: number; value: number; dropped?: number }[];
  total: number;
  /** Erfolg/Fehlschlag, falls bekannt (z. B. Rettungswurf gegen SG) */
  success?: boolean | null;
}

/** Was die Tisch-Anzeige lädt */
export interface DisplayDto {
  storyName: string;
  state: DisplayState;
  map: StoryMapDto | null;
  encounter: EncounterDto | null;
  handout: { id: string; title: string; body: string; imageUrl: string | null } | null;
  /** schwarzes Brett mit seinen Zetteln (wie Spieler es sehen) */
  /** Geräuschkulisse (Adresse über den Anzeige-Link) und Wetter */
  ambience: Ambience & { soundUrl: string | null; soundName: string | null };
  /** Stimmungsbild (Bildadresse über den Anzeige-Link) */
  scene: { title: string; subtitle: string; imageUrl: string | null } | null;
  /** Rückblick auf den letzten Spielabend */
  recap: { title: string; body: string; date: string } | null;
  /** Fortschrittsuhren am Rand oder groß darüber */
  clocks: ClockFaceDto[];
  /** Würfelstatistik des Spielabends */
  diceStats: DiceStatsDto | null;
  board: { id: string; name: string; description: string; open: boolean; quests: { id: string; title: string; description: string; giver: string; reward: string; participants: string[] }[]; /** Briefe, die auf der Karte an diesem Brett hängen (Bildadresse über den Anzeige-Link) */ letters: LetterDto[] } | null;
}
