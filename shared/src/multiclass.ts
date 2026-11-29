import type { Ability } from './character';
import type { CasterType } from './wiki';

/**
 * Multiclassing nach SRD 5.1: „Klasse & Stufe“ mit mehreren Klassen („Kleriker (Leben) 3 / Magier 2“), Voraussetzungen,
 * Übungen beim Hinzunehmen einer Klasse und Zauberplätze eines Mehrklassen-Zauberwirkers.
 */

export const MULTICLASS_KEYS = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard', 'artificer'] as const;
export type MulticlassKey = (typeof MULTICLASS_KEYS)[number];

/** Klassennamen (deutsch/englisch) zum Erkennen der SRD-Klasse */
export const CLASS_NAMES: Record<MulticlassKey, string[]> = {
  barbarian: ['Barbar', 'Barbarian'],
  bard: ['Barde', 'Bard'],
  cleric: ['Kleriker', 'Cleric'],
  druid: ['Druide', 'Druid'],
  fighter: ['Kämpfer', 'Fighter'],
  monk: ['Mönch', 'Monk'],
  paladin: ['Paladin'],
  ranger: ['Waldläufer', 'Ranger'],
  rogue: ['Schurke', 'Rogue'],
  sorcerer: ['Zauberer', 'Sorcerer'],
  warlock: ['Hexenmeister', 'Warlock'],
  wizard: ['Magier', 'Wizard'],
  artificer: ['Magieschmied', 'Artificer', 'Erfinder'],
};

const lower = (s: string) => s.trim().toLocaleLowerCase('de');

/** SRD-Klasse eines Klassennamens (genau, ohne Groß-/Kleinschreibung) */
export function classKey(...names: (string | null | undefined)[]): MulticlassKey | null {
  for (const n of names) {
    if (!n) continue;
    const k = MULTICLASS_KEYS.find((key) => CLASS_NAMES[key].some((x) => lower(x) === lower(n)));
    if (k) return k;
  }
  return null;
}

/** Voraussetzungen: Liste von Alternativen, jede Alternative = alle genannten Attribute mindestens 13 */
export const MULTICLASS_PREREQS: Record<MulticlassKey, Ability[][]> = {
  barbarian: [['str']],
  bard: [['cha']],
  cleric: [['wis']],
  druid: [['wis']],
  fighter: [['str'], ['dex']],
  monk: [['dex', 'wis']],
  paladin: [['str', 'cha']],
  ranger: [['dex', 'wis']],
  rogue: [['dex']],
  sorcerer: [['cha']],
  warlock: [['cha']],
  wizard: [['int']],
  artificer: [['int']],
};

export const meetsPrereq = (key: MulticlassKey, abilities: Record<Ability, number>) => MULTICLASS_PREREQS[key].some((alt) => alt.every((a) => abilities[a] >= 13));

/** Übungen beim Hinzunehmen einer Klasse; extras = Übersetzungsschlüssel für Wahl-Übungen (Fertigkeit, Werkzeug …) */
export const MULTICLASS_PROFICIENCIES: Record<MulticlassKey, { armor: ('light' | 'medium' | 'shields')[]; weapons: ('simple' | 'martial')[]; extras: string[] }> = {
  barbarian: { armor: ['shields'], weapons: ['simple', 'martial'], extras: [] },
  bard: { armor: ['light'], weapons: [], extras: ['oneSkill', 'oneInstrument'] },
  cleric: { armor: ['light', 'medium', 'shields'], weapons: [], extras: [] },
  druid: { armor: ['light', 'medium', 'shields'], weapons: [], extras: [] },
  fighter: { armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'], extras: [] },
  monk: { armor: [], weapons: ['simple'], extras: ['shortswords'] },
  paladin: { armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'], extras: [] },
  ranger: { armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'], extras: ['oneClassSkill'] },
  rogue: { armor: ['light'], weapons: [], extras: ['oneClassSkill', 'thievesTools'] },
  sorcerer: { armor: [], weapons: [], extras: [] },
  warlock: { armor: ['light'], weapons: ['simple'], extras: [] },
  wizard: { armor: [], weapons: [], extras: [] },
  artificer: { armor: ['light', 'medium', 'shields'], weapons: [], extras: ['thievesTools', 'tinkersTools'] },
};

// ---------------------------------------------------------------- „Klasse & Stufe“

export interface ClassLevelPart {
  /** Text ohne Stufenzahl, z. B. „Kleriker (Domäne des Lebens)“ */
  label: string;
  level: number;
}

/**
 * „Kleriker (Leben) 3 / Magier 2“ → Teile. Getrennt wird mit „/“, „;“ oder „+“. Eine einzelne Klasse ohne Zahl
 * („Magier“) bekommt die Gesamtstufe.
 */
export function parseClassLevels(text: string, totalLevel: number): ClassLevelPart[] {
  const segments = text.split(/\s*[/;+]\s*/).map((s) => s.trim()).filter(Boolean);
  const parts = segments.map((s) => {
    const m = /^(.*?)\s*(\d{1,2})\s*$/.exec(s);
    return m && m[1].trim() ? { label: m[1].trim(), level: Math.max(0, Math.min(20, Number(m[2]))) } : { label: s, level: 0 };
  });
  if (parts.length === 1 && parts[0].level === 0) parts[0].level = Math.max(1, totalLevel);
  return parts;
}

export const formatClassLevels = (parts: ClassLevelPart[]) =>
  parts
    .filter((p) => p.label.trim())
    .map((p) => `${p.label.trim()} ${p.level}`)
    .join(' / ')
    .slice(0, 100);

// ---------------------------------------------------------------- Trefferwürfel

/** „3W8 + 1W10“ → { 8: 3, 10: 1 } */
export function parseHitDicePool(text: string): Map<number, number> {
  const pool = new Map<number, number>();
  for (const m of text.matchAll(/(\d*)\s*[WwDd]\s*(\d+)/g)) pool.set(Number(m[2]), (pool.get(Number(m[2])) ?? 0) + (Number(m[1]) || 1));
  return pool;
}

export const formatHitDicePool = (pool: Map<number, number>) =>
  [...pool.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([die, n]) => `${n}W${die}`)
    .join(' + ');

// ---------------------------------------------------------------- Zauberplätze

/** Zauberplätze eines Vollzauberers je Stufe (Index = Zauberwirkerstufe − 1) nach SRD */
const FULL_CASTER: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
/** Paktmagie des Hexenmeisters: [Anzahl, Grad] je Stufe */
const PACT: [number, number][] = [
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
];

const fullCasterSlots = (casterLevel: number) => {
  const out = Array.from({ length: 9 }, () => 0);
  if (casterLevel > 0) FULL_CASTER[Math.min(20, casterLevel) - 1].forEach((n, i) => (out[i] = n));
  return out;
};

/** Zauberplätze je Grad (9 Einträge) für eine Art des Zauberwirkens auf einer Klassenstufe; `table` bei „custom“ */
export function slotsFor(type: CasterType, level: number, table: number[][] = []): number[] {
  const out = Array.from({ length: 9 }, () => 0);
  const l = Math.max(1, Math.min(20, level));
  if (type === 'none') return out;
  if (type === 'custom') {
    (table[l - 1] ?? []).forEach((n, i) => (out[i] = Math.max(0, n || 0)));
    return out;
  }
  if (type === 'pact') {
    const [n, grade] = PACT[l - 1];
    out[grade - 1] = n;
    return out;
  }
  // Halbzauberer ab Stufe 2 (aufgerundet), Halbzauberer ab Stufe 1 (Artificer), Drittelzauberer ab Stufe 3
  const casterLevel = type === 'half' ? (l < 2 ? 0 : Math.ceil(l / 2)) : type === 'halfEarly' ? Math.ceil(l / 2) : type === 'third' ? (l < 3 ? 0 : Math.ceil(l / 3)) : l;
  return fullCasterSlots(casterLevel);
}

/** Anteil einer Klasse an der Zauberwirkerstufe beim Multiclassing (SRD: Halb- und Drittelzauberer abgerundet) */
export function casterLevelShare(type: CasterType | null, level: number): number {
  switch (type) {
    case 'full':
      return level;
    case 'half':
      return Math.floor(level / 2);
    case 'halfEarly':
      return Math.ceil(level / 2);
    case 'third':
      return Math.floor(level / 3);
    default:
      return 0;
  }
}

/**
 * Zauberplätze für alle Klassen: Eine einzelne zauberwirkende Klasse nutzt ihre eigene Tabelle. Mehrere Klassen mit
 * Zauberplätzen (voll/halb/drittel) addieren ihre Zauberwirkerstufen und nutzen die Tabelle des Vollzauberers.
 * Paktmagie kommt jeweils hinzu. null = keine zauberwirkende Klasse.
 */
export function multiclassSlots(parts: { type: CasterType | null; level: number; table?: number[][] }[]): number[] | null {
  const casters = parts.filter((p) => p.type && p.type !== 'none' && p.level > 0);
  if (!casters.length) return null;
  const slotted = casters.filter((p) => p.type !== 'pact');
  let out: number[];
  if (slotted.length === 1) out = slotsFor(slotted[0].type!, slotted[0].level, slotted[0].table);
  else if (slotted.length > 1) {
    // eigene Tabellen („custom“) zählen beim Multiclassing nicht mit – der DM entscheidet
    out = fullCasterSlots(slotted.reduce((n, p) => n + casterLevelShare(p.type, p.level), 0));
  } else out = Array.from({ length: 9 }, () => 0);
  for (const p of casters.filter((c) => c.type === 'pact')) slotsFor('pact', p.level).forEach((n, i) => (out[i] += n));
  return out;
}
