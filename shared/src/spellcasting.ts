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

// ---------------------------------------------------------------- Zauberangriff und Schaden

/** Zauberangriff laut Beschreibung (DE/EN): Fernkampf, Nahkampf oder keiner (z. B. Rettungswurf) */
export function spellAttackKind(texts: (string | null | undefined)[]): 'ranged' | 'melee' | null {
  const text = texts.filter(Boolean).join('\n');
  if (/fernkampf[\s-]*zauberangriff|fernkampfangriff mit (?:einem|dem) zauber|ranged spell attack/i.test(text)) return 'ranged';
  if (/nahkampf[\s-]*zauberangriff|nahkampfangriff mit (?:einem|dem) zauber|melee spell attack/i.test(text)) return 'melee';
  return null;
}

export interface DiceTerm {
  count: number;
  sides: number;
}

/** „2d10“, „1W4+mod“, „3d6 + 2“ → Würfel und Bonus (mod = Zauberattribut) */
export function parseDamageDice(expr: string): { dice: DiceTerm; bonus: number | 'mod' } | null {
  const m = expr.trim().match(/^(\d{1,2})\s*[dwDW]\s*(\d{1,3})(?:\s*([+-])\s*(mod|\d{1,3}))?$/i);
  if (!m) return null;
  const bonus = m[4] ? (m[4].toLowerCase() === 'mod' ? 'mod' : (m[3] === '-' ? -1 : 1) * Number(m[4])) : 0;
  return { dice: { count: Number(m[1]), sides: Number(m[2]) }, bonus };
}

/** Zusätzliche Würfel je Grad aus „Auf höheren Graden“, z. B. „… um 1W6 für jeden Grad über dem 1.“ */
export function upcastDice(higherLevels: string | null | undefined): DiceTerm | null {
  if (!higherLevels) return null;
  const m = higherLevels.match(/(\d{1,2})\s*[dwDW]\s*(\d{1,3})[^.\n]{0,80}?(?:for each|für jede[nm]?|je |pro )/i);
  return m ? { count: Number(m[1]), sides: Number(m[2]) } : null;
}

/** Zaubertricks: Schadenswürfel ×2 ab Stufe 5, ×3 ab 11, ×4 ab 17 */
export const cantripMultiplier = (characterLevel: number) => (characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1);

/** Schadenswurf eines Zaubers: Würfel (bei kritischem Treffer verdoppelt) und fester Bonus */
export function spellDamageRoll(o: { dice: string; level: number; slotLevel: number | null; characterLevel: number; abilityMod: number; higherLevels?: string | null; crit?: boolean }): { pool: Record<string, number>; modifier: number; expression: string; upcast: DiceTerm | null } | null {
  const parsed = parseDamageDice(o.dice);
  if (!parsed) return null;
  const terms: DiceTerm[] = [{ ...parsed.dice }];
  if (o.level === 0) terms[0].count *= cantripMultiplier(o.characterLevel);
  const extra = o.level > 0 && o.slotLevel && o.slotLevel > o.level ? upcastDice(o.higherLevels) : null;
  if (extra) terms.push({ count: extra.count * (o.slotLevel! - o.level), sides: extra.sides });
  if (o.crit) terms.forEach((t) => (t.count *= 2));
  const pool: Record<string, number> = {};
  for (const t of terms) pool[String(t.sides)] = Math.min(20, (pool[String(t.sides)] ?? 0) + t.count);
  const modifier = parsed.bonus === 'mod' ? o.abilityMod : parsed.bonus;
  const expression = Object.entries(pool).map(([s, n]) => `${n}d${s}`).join(' + ') + (modifier ? (modifier > 0 ? ` + ${modifier}` : ` − ${Math.abs(modifier)}`) : '');
  return { pool, modifier, expression, upcast: extra };
}

// ---------------------------------------------------------------- Vorbereitete / bekannte Zauber (SRD 5.1)

/** Bekannte Zauber der Klassen ohne Vorbereitung je Stufe (Index = Klassenstufe − 1) */
const KNOWN_SPELLS: Record<string, number[]> = {
  bard: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  sorcerer: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  ranger: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
};
/** Vorbereitende Klassen: Anteil der Klassenstufe (1 = ganz, 0.5 = halb, abgerundet) */
const PREPARED: Record<string, number> = { cleric: 1, druid: 1, wizard: 1, paladin: 0.5, artificer: 0.5 };

export type SpellPreparation = { kind: 'prepared' | 'known'; max: number } | null;

/**
 * Höchstzahl vorbereiteter (Kleriker, Druide, Magier: Mod + Stufe; Paladin, Magieschmied: Mod + halbe Stufe; mind. 1)
 * bzw. bekannter Zauber (Barde, Zauberer, Hexenmeister, Waldläufer) für eine SRD-Klasse auf ihrer Klassenstufe.
 */
export function spellPreparation(classKey: string | null, classLevel: number, abilityMod: number): SpellPreparation {
  if (!classKey || classLevel < 1) return null;
  const l = Math.min(20, classLevel);
  if (classKey in KNOWN_SPELLS) return { kind: 'known', max: KNOWN_SPELLS[classKey][l - 1] };
  if (classKey in PREPARED) {
    const share = Math.floor(l * PREPARED[classKey]);
    // Paladin/Magieschmied zaubern ab Stufe 2 bzw. 1
    if (classKey === 'paladin' && l < 2) return null;
    return { kind: 'prepared', max: Math.max(1, abilityMod + share) };
  }
  return null;
}

/**
 * Schadenswurf einer Waffe aus dem freien Text des Bogens, z. B. „1W8 + 3“, „2d6“, „1W6 + 1W4 + mod“.
 * Ohne festen Bonus (nur Würfel) wird der Attributsmodifikator addiert. Kritisch: Würfel verdoppelt.
 */
export function attackDamageRoll(text: string, abilityMod: number, crit = false): { pool: Record<string, number>; modifier: number; expression: string } | null {
  const src = text.trim();
  if (!src) return null;
  const tokens = src.replace(/\s+/g, '').match(/[+-]?[^+-]+/g);
  if (!tokens) return null;
  const pool: Record<string, number> = {};
  let modifier = 0;
  let hasConst = false;
  for (const tok of tokens) {
    const sign = tok.startsWith('-') ? -1 : 1;
    const body = tok.replace(/^[+-]/, '');
    const dice = body.match(/^(\d{0,2})[dwDW](\d{1,3})$/);
    if (dice) {
      if (sign < 0) return null;
      const sides = Number(dice[2]);
      if (![4, 6, 8, 10, 12, 20, 100].includes(sides)) return null;
      const count = (Number(dice[1]) || 1) * (crit ? 2 : 1);
      pool[String(sides)] = Math.min(20, (pool[String(sides)] ?? 0) + count);
    } else if (/^\d{1,3}$/.test(body)) {
      modifier += sign * Number(body);
      hasConst = true;
    } else if (/^mod$/i.test(body)) {
      modifier += sign * abilityMod;
      hasConst = true;
    } else return null;
  }
  if (Object.keys(pool).length === 0) return null;
  if (!hasConst) modifier += abilityMod;
  const expression = Object.entries(pool).map(([s, n]) => `${n}W${s}`).join(' + ') + (modifier ? (modifier > 0 ? ` + ${modifier}` : ` − ${Math.abs(modifier)}`) : '');
  return { pool, modifier, expression };
}
