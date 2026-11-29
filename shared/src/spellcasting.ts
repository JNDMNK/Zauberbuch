import type { CharacterSheet } from './character';

/**
 * Zauber wirken vom Charakterbogen: Zauberplatz verbrauchen (oder als Ritual bzw. Zaubertrick ohne Platz) und
 * bei Konzentrationszaubern die Konzentration setzen – eine bestehende endet dabei.
 */
export interface CastOptions {
  name: string;
  slug: string | null;
  /** Grad des Zaubers (0 = Zaubertrick) */
  level: number;
  /** Grad des verbrauchten Platzes; null = ohne Platz (Zaubertrick oder Ritual) */
  slotLevel: number | null;
  concentration: boolean;
}

export type CastError = 'slot_too_low' | 'no_slot_left';

export interface CastResult {
  sheet: CharacterSheet;
  /** Konzentration, die durch diesen Zauber endet */
  endedConcentration: string | null;
}

/** Freie Plätze je Grad 1–9 */
export const freeSlots = (sheet: CharacterSheet) => sheet.spellcasting.slots.map((s) => Math.max(0, s.total - s.used));

/** Kleinster Grad ≥ Zaubergrad mit freiem Platz (null = keiner frei) */
export function lowestFreeSlot(sheet: CharacterSheet, level: number): number | null {
  const free = freeSlots(sheet);
  for (let l = Math.max(1, level); l <= 9; l++) if (free[l - 1] > 0) return l;
  return null;
}

export function castSpell(sheet: CharacterSheet, o: CastOptions): CastResult | { error: CastError } {
  const next = structuredClone(sheet);
  if (o.slotLevel !== null) {
    if (o.slotLevel < Math.max(1, o.level) || o.slotLevel > 9) return { error: 'slot_too_low' };
    const slot = next.spellcasting.slots[o.slotLevel - 1];
    if (slot.used >= slot.total) return { error: 'no_slot_left' };
    slot.used += 1;
  }
  let endedConcentration: string | null = null;
  if (o.concentration) {
    const current = next.spellcasting.concentration;
    if (current && current.name) endedConcentration = current.name;
    next.spellcasting.concentration = { name: o.name, slug: o.slug };
  }
  return { sheet: next, endedConcentration };
}
