import { z } from 'zod';
import type { MonsterStats } from './bestiary';

/** Begrenzte Fähigkeit eines Monsters: „Aufladung 5–6“ (recharge = ab dieser Zahl, max = 1) oder „2/Tag“ (recharge = null) */
export const limitedAbilitySchema = z.object({
  name: z.string().trim().min(1).max(80),
  max: z.number().int().min(1).max(9),
  used: z.number().int().min(0).max(9).default(0),
  /** kleinste Zahl auf dem W6, mit der die Fähigkeit zurückkommt; null = pro Tag */
  recharge: z.number().int().min(2).max(6).nullable().default(null),
});
export type LimitedAbility = z.output<typeof limitedAbilitySchema>;
export const MAX_ABILITIES = 12;
export const limitedAbilitiesSchema = z.array(limitedAbilitySchema).max(MAX_ABILITIES);

const RECHARGE = /(?:aufladung|recharge)\s*(?:bei\s*)?([2-6])(?:\s*(?:[-–—]|bis|to)\s*6)?(?!\d)/i;
const PER_DAY = /([1-9])\s*(?:[/×x]|mal|times)?\s*(?:pro|am|per|a|je|jeden)?\s*(?:tag|day)(?![a-zäöü])/i;
/** „Aufladung nach einer kurzen oder langen Rast“ */
const PER_REST = /(?:aufladung|recharges?)[^)\d]{0,30}(?:rast|rest)(?![a-zäöü])/i;
/** Beim Monster zählen Klammern im Namen („Feueratem (Aufladung 5–6)“); steht dort nichts, der Anfang des Textes */
const limitOf = (s: string): Pick<LimitedAbility, 'max' | 'recharge'> | null => {
  const r = RECHARGE.exec(s);
  if (r) return { max: 1, recharge: Number(r[1]) };
  const d = PER_DAY.exec(s);
  if (d) return { max: Number(d[1]), recharge: null };
  return PER_REST.test(s) ? { max: 1, recharge: null } : null;
};

/** Begrenzte Fähigkeiten aus dem Werteblock lesen (deutsch und englisch). */
export function limitedAbilities(stats: Pick<MonsterStats, 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions'>): LimitedAbility[] {
  const out: LimitedAbility[] = [];
  for (const f of [...stats.traits, ...stats.actions, ...stats.bonusActions, ...stats.reactions, ...stats.legendaryActions]) {
    const start = /^\s*\(([^)]{3,60})\)/.exec(f.text)?.[1] ?? '';
    const limit = limitOf(f.name) ?? limitOf(start);
    const name = f.name.replace(/\s*[([][^)\]]*(?:aufladung|recharge|tag|day|rast|rest)[^)\]]*[)\]]\s*/gi, ' ').replace(/[\s.:]+$/, '').trim().slice(0, 80);
    if (limit && name && !out.some((x) => x.name === name)) out.push({ name, ...limit, used: 0 });
  }
  return out.slice(0, MAX_ABILITIES);
}

/** Gespeicherte Liste; Ungültiges fällt weg */
export function parseAbilities(raw: string): LimitedAbility[] {
  try {
    return limitedAbilitiesSchema.parse(JSON.parse(raw)).map((a) => ({ ...a, used: Math.min(a.used, a.max) }));
  } catch {
    return [];
  }
}
