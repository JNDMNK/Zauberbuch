import { z } from 'zod';
import type { DamageType } from './enums';
import { parseDamageDice } from './spellcasting';

/**
 * Gefährliche Böden selbst gebauter Karten: Wer Lava oder Säure betritt oder dort seinen Zug beginnt, löst beim DM einen
 * Schadensvorschlag aus. Angewendet wird erst, was der DM bestätigt.
 */
export const HAZARDS = {
  lava: { floor: 'l', dice: '10d10', type: 'fire' },
  acid: { floor: 'f', dice: '4d10', type: 'acid' },
} as const satisfies Record<string, { floor: string; dice: string; type: DamageType }>;
export type HazardKind = keyof typeof HAZARDS;
export const HAZARD_KINDS = Object.keys(HAZARDS) as [HazardKind, ...HazardKind[]];
export const hazardOfFloor = (f: string): HazardKind | null => HAZARD_KINDS.find((k) => HAZARDS[k].floor === f) ?? null;

export const HAZARD_MAX_DICE = 40;
/** „10W10 + 5“ → „10d10+5“, feste Zahl bleibt, „0“ = kein Schaden; null = nicht lesbar */
export function normalizeHazardDice(input: string): string | null {
  const s = input.toLowerCase().replace(/\s/g, '').replace(/w/g, 'd').replace('−', '-');
  if (/^\d{1,4}$/.test(s)) return String(Number(s));
  const p = parseDamageDice(s);
  return p && typeof p.bonus === 'number' && p.dice.count >= 1 && p.dice.count <= HAZARD_MAX_DICE && p.dice.sides >= 1 ? s : null;
}
export const hazardDiceSchema = z.string().max(20).refine((s) => normalizeHazardDice(s) === s, { message: 'Damage must be a number or dice like 10d10' });

export type HazardDefense = 'resistant' | 'vulnerable';
/** Wie ein Monster laut Werteblock auf eine Schadensart reagiert */
export function hazardDefense(stats: { immunities?: string; resistances?: string; vulnerabilities?: string }, type: DamageType): HazardDefense | 'immune' | null {
  const re = type === 'fire' ? /feuer|\bfire\b/i : /säure|\bacid\b/i;
  if (re.test(stats.immunities ?? '')) return 'immune';
  if (re.test(stats.resistances ?? '')) return 'resistant';
  return re.test(stats.vulnerabilities ?? '') ? 'vulnerable' : null;
}

/** offener Schadensvorschlag auf einer Karte (nur für den DM) */
export const mapHazardSchema = z.object({
  id: z.string(),
  tokenId: z.string(),
  name: z.string(),
  kind: z.enum(HAZARD_KINDS),
  /** Figur ist hineingezogen worden oder beginnt dort ihren Zug */
  reason: z.enum(['enter', 'turn']),
  dice: z.string(),
  rolls: z.array(z.number()),
  /** gewürfelte Summe und der daraus vorgeschlagene Schaden (Resistenz halbiert, Anfälligkeit verdoppelt) */
  total: z.number(),
  amount: z.number(),
  defense: z.enum(['resistant', 'vulnerable']).nullable(),
});
export type MapHazard = z.output<typeof mapHazardSchema>;
export const hazardApplySchema = z.object({ amount: z.number().int().min(0).max(9999) });

/** Gefahr unter einer Figur; bei mehreren Feldern zählt die schlimmere (Lava vor Säure) */
export const hazardUnder = (at: (n: number) => HazardKind | null, cells: number[]): HazardKind | null => HAZARD_KINDS.find((k) => cells.some((n) => at(n) === k)) ?? null;
