/**
 * Schwierigkeit von Begegnungen.
 * - Herausforderungsgrad → Erfahrungspunkte: SRD 5.1 (CC-BY-4.0)
 * - EP-Budget je Charakter für niedrige / mittlere / hohe Schwierigkeit: SRD 5.2 (CC-BY-4.0)
 */

/** EP je Herausforderungsgrad (SRD) */
export const CR_XP: Record<string, number> = {
  '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900, '8': 3900,
  '9': 5000, '10': 5900, '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000, '17': 18000, '18': 20000,
  '19': 22000, '20': 25000, '21': 33000, '22': 41000, '23': 50000, '24': 62000, '25': 75000, '26': 90000, '27': 105000, '28': 120000,
  '29': 135000, '30': 155000,
};

/** EP-Budget je Charakter nach Stufe (Index = Stufe − 1): [niedrig, mittel, hoch] (SRD 5.2) */
const XP_BUDGET: [number, number, number][] = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
  [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
  [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000],
];

/** „1/4“, „0,25“, „5“, „HG 5 (1.800 EP)“ → normierter HG („1/4“, „5“) oder null */
export function normalizeCr(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.replace(/^\s*(?:hg|cr|herausforderung(?:sgrad)?|challenge)\s*:?\s*/i, '').trim();
  const frac = /^(\d)\s*\/\s*(\d)/.exec(s);
  if (frac) {
    const key = `${frac[1]}/${frac[2]}`;
    return key in CR_XP ? key : null;
  }
  const dec = /^(\d+(?:[.,]\d+)?)/.exec(s);
  if (!dec) return null;
  const v = Number(dec[1].replace(',', '.'));
  const key = v === 0.125 ? '1/8' : v === 0.25 ? '1/4' : v === 0.5 ? '1/2' : Number.isInteger(v) ? String(v) : null;
  return key && key in CR_XP ? key : null;
}

export const crToXp = (raw: string | null | undefined): number | null => {
  const cr = normalizeCr(raw);
  return cr ? CR_XP[cr] : null;
};

export type EncounterRating = 'none' | 'trivial' | 'low' | 'moderate' | 'high' | 'beyond';

export interface EncounterDifficulty {
  /** Summe der Monster-EP */
  totalXp: number;
  /** Budgets der Gruppe (Summe über alle Charaktere) */
  budget: { low: number; moderate: number; high: number };
  rating: EncounterRating;
  /** EP je Charakter beim Verteilen */
  xpPerCharacter: number;
  /** Monster ohne bekannten HG (zählen nicht mit) */
  unknown: number;
}

/**
 * Bewertung: bis zum niedrigen Budget „niedrig“ (unter der Hälfte „sehr leicht“), bis zum mittleren „mittel“, bis zum
 * hohen „hoch“, darüber „über hoch“ (tödlich möglich).
 */
export function encounterDifficulty(partyLevels: number[], monsterCrs: (string | null | undefined)[]): EncounterDifficulty {
  const levels = partyLevels.filter((l) => l >= 1).map((l) => Math.min(20, Math.round(l)));
  const budget = levels.reduce((b, l) => ({ low: b.low + XP_BUDGET[l - 1][0], moderate: b.moderate + XP_BUDGET[l - 1][1], high: b.high + XP_BUDGET[l - 1][2] }), { low: 0, moderate: 0, high: 0 });
  let totalXp = 0;
  let unknown = 0;
  for (const cr of monsterCrs) {
    const xp = crToXp(cr);
    if (xp === null) unknown++;
    else totalXp += xp;
  }
  let rating: EncounterRating = 'none';
  if (levels.length && totalXp > 0) {
    if (totalXp > budget.high) rating = 'beyond';
    else if (totalXp > budget.moderate) rating = 'high';
    else if (totalXp > budget.low) rating = 'moderate';
    else if (totalXp >= budget.low / 2) rating = 'low';
    else rating = 'trivial';
  }
  return { totalXp, budget, rating, xpPerCharacter: levels.length ? Math.floor(totalXp / levels.length) : 0, unknown };
}
