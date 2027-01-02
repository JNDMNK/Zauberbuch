import { z } from 'zod';

/** Würfel, die der Würfelbecher kennt */
export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;

/** Wurf auf dem Server (gemeinsamer Würfelverlauf einer Geschichte) */
export const serverRollSchema = z.object({
  /** Anzahl je Würfel, z. B. { "20": 1, "6": 2 } */
  pool: z.partialRecord(z.enum(['4', '6', '8', '10', '12', '20', '100']), z.number().int().min(0).max(20)),
  modifier: z.number().int().min(-30).max(30).default(0),
  mode: z.enum(['normal', 'advantage', 'disadvantage']).default('normal'),
  /** Bezeichnung, z. B. „Heimlichkeit (Ireena)“ */
  label: z.string().trim().max(120).default(''),
  characterName: z.string().trim().max(100).default(''),
  /** public = für alle der Geschichte, dm = verdeckt (nur DMs und wer würfelt) */
  visibility: z.enum(['public', 'dm']).default('public'),
  /** mit echten Würfeln geworfen: Gesamtergebnis mit allen Boni, der Server würfelt dann nicht */
  own: z.number().int().min(-99).max(999).optional(),
});
export type ServerRollInput = z.input<typeof serverRollSchema>;

export interface DiceRollDto {
  id: string;
  storyId: string;
  user: { id: string; username: string };
  characterName: string;
  label: string;
  expression: string;
  mode: 'normal' | 'advantage' | 'disadvantage';
  modifier: number;
  /** Einzelwürfe; leer = selbst gewürfelt, nur das Gesamtergebnis ist bekannt */
  dice: { sides: number; value: number; dropped?: number }[];
  total: number;
  visibility: 'public' | 'dm';
  createdAt: string;
}

/** Würfelstatistik (nur öffentliche Würfe): gesamt seit Beginn der Zählung oder für den aktuellen Spielabend */
export const DICE_STATS_RANGES = ['session', 'all'] as const;
export type DiceStatsRange = (typeof DICE_STATS_RANGES)[number];

export interface DiceStatsRow {
  userId: string;
  username: string;
  characterName: string;
  rolls: number;
  d20Rolls: number;
  /** Durchschnitt der W20 (behaltene Würfel), null ohne W20 */
  avgD20: number | null;
  nat20: number;
  nat1: number;
}

export interface DiceStatsDto {
  range: DiceStatsRange;
  rows: DiceStatsRow[];
  /** höchster bzw. niedrigster W20-Durchschnitt (ab 3 W20) */
  lucky: DiceStatsRow | null;
  unlucky: DiceStatsRow | null;
}

/** Zähler aus den Einzelwürfen eines Wurfs (verworfene Würfel bei Vorteil/Nachteil zählen nicht) */
export function diceCounts(dice: { sides: number; value: number }[]) {
  const d20 = dice.filter((d) => d.sides === 20);
  return { d20Rolls: d20.length, d20Sum: d20.reduce((n, d) => n + d.value, 0), nat20: d20.filter((d) => d.value === 20).length, nat1: d20.filter((d) => d.value === 1).length };
}

/** Glückspilz und Pechvogel bestimmen (mindestens 3 W20, sonst null) */
export function luckOf(rows: DiceStatsRow[]): { lucky: DiceStatsRow | null; unlucky: DiceStatsRow | null } {
  const ok = rows.filter((r) => r.d20Rolls >= 3 && r.avgD20 !== null).sort((a, b) => b.avgD20! - a.avgD20! || b.nat20 - a.nat20);
  if (ok.length === 0) return { lucky: null, unlucky: null };
  return { lucky: ok[0], unlucky: ok.length > 1 ? ok[ok.length - 1] : null };
}
