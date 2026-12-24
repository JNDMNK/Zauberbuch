import { z } from 'zod';

/**
 * Laufende Effekte außerhalb des Kampfes (Magierrüstung, Segen, Fluch …): enden mit der Zeit im Kampagnenkalender, bei
 * einer Rast oder von Hand. Verdeckte Effekte (z. B. ein unbemerkter Fluch) sieht nur der DM.
 */
export const EFFECT_RESTS = ['none', 'short', 'long'] as const;
export type EffectRest = (typeof EFFECT_RESTS)[number];
export const MAX_EFFECT_HOURS = 24 * 3650;

export const effectInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  note: z.string().trim().max(300).default(''),
  /** Dauer in Stunden der Spielwelt; null = ohne Zeitbegrenzung */
  hours: z.number().int().min(1).max(MAX_EFFECT_HOURS).nullable().default(null),
  /** endet auch bei kurzer (oder langer) bzw. nur bei langer Rast */
  rest: z.enum(EFFECT_RESTS).default('none'),
  /** nur für den DM sichtbar */
  hidden: z.boolean().default(false),
});
export type EffectInput = z.input<typeof effectInputSchema>;
export const effectUpdateSchema = z.object({ hidden: z.boolean() });
export const effectRestSchema = z.object({ kind: z.enum(['short', 'long']) });

export interface EffectDto {
  id: string;
  characterId: string;
  name: string;
  note: string;
  /** verbleibende Stunden; null = ohne Zeitbegrenzung */
  remaining: number | null;
  /** Ende als Datum der Spielwelt, z. B. „15. Nachtwind 1492“ */
  until: string | null;
  untilHour: number | null;
  rest: EffectRest;
  hidden: boolean;
  /** vom DM eingetragen – Spieler können ihn nicht selbst beenden */
  byDm: boolean;
  canEnd: boolean;
}

export interface CharacterEffectsDto {
  effects: EffectDto[];
  canAdd: boolean;
  /** DM der Geschichte: darf verdeckte Effekte eintragen */
  isDm: boolean;
}

/** Zauberdauer in ganzen Stunden („8 Stunden“, „1 hour“, „10 Tage“); null = kürzer als eine Stunde oder nicht lesbar */
export function durationHours(...texts: (string | null | undefined)[]): number | null {
  for (const text of texts) {
    const m = /(\d+)\s*(stunden?|std\.?|hours?|hrs?|tagen?|tage|tag|days?)(?![a-zäöü])/i.exec(text ?? '');
    if (!m) continue;
    const n = Number(m[1]) * (/^(t|d)/i.test(m[2]) ? 24 : 1);
    if (n >= 1 && n <= MAX_EFFECT_HOURS) return n;
  }
  return null;
}
