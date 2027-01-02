import { abilityModifier, type CharacterSheet } from './character';
import { rechargeItems, type ChargedItem, type OwnCharges } from './charges';

/**
 * Kurze und lange Rast nach den Grundregeln (SRD 5.1):
 * - Kurze Rast: Trefferwürfel ausgeben (je Würfel Ergebnis + KON-Modifikator, mindestens 0), Ressourcen „kurze Rast“
 *   zurücksetzen; Hexenmeister (Paktmagie) erhalten ihre Zauberplätze zurück.
 * - Lange Rast: volle Trefferpunkte, temporäre TP und Todesrettungswürfe zurücksetzen, die Hälfte der Trefferwürfel
 *   (mindestens 1) zurück, alle Zauberplätze und alle Ressourcen mit kurzer/langer Rast zurück.
 * - Magische Gegenstände bekommen Ladungen zurück, wie es am Gegenstand steht.
 */

export type SheetResource = CharacterSheet['resources'][number];

/** Trefferwürfel aus „Trefferwürfel gesamt“ (z. B. „3W8“, „2d10 + 1W8“) und „verbleibend“ (Zahl oder „2W8“) */
export function parseHitDice(sheet: Pick<CharacterSheet, 'combat' | 'identity'>) {
  const parts = [...sheet.combat.hitDiceTotal.matchAll(/(\d*)\s*[WwDd]\s*(\d+)/g)].map((m) => ({ count: Number(m[1]) || 1, die: Number(m[2]) }));
  const total = parts.length ? parts.reduce((n, p) => n + p.count, 0) : sheet.identity.level;
  const die = parts[0]?.die ?? 8;
  const current = parts.length > 1 ? hitDicePools(sheet).reduce((n, p) => n + p.current, 0) : (() => {
    const cur = /^\s*(\d+)/.exec(sheet.combat.hitDiceCurrent);
    return sheet.combat.hitDiceCurrent.trim() === '' ? total : Math.min(total, cur ? Number(cur[1]) : total);
  })();
  return { total, die, current };
}

/** Verbleibende Trefferwürfel im Stil des Bogens schreiben („2“ bzw. „2W8“, wenn so begonnen) */
function writeHitDice(sheet: CharacterSheet, current: number, die: number) {
  return /[WwDd]/.test(sheet.combat.hitDiceCurrent) ? `${current}W${die}` : String(current);
}

export interface HitDiePool {
  die: number;
  total: number;
  current: number;
}

/**
 * Trefferwürfel je Würfelart (Multiclassing, z. B. „3W8 + 1W6“), größte zuerst. „Verbleibend“ darf je Art angegeben
 * sein („2W8 + 1W6“) oder als Zahl – dann zählen die großen Würfel zuerst als verbleibend.
 */
export function hitDicePools(sheet: Pick<CharacterSheet, 'combat' | 'identity'>): HitDiePool[] {
  const totals = new Map<number, number>();
  for (const m of sheet.combat.hitDiceTotal.matchAll(/(\d*)\s*[WwDd]\s*(\d+)/g)) totals.set(Number(m[2]), (totals.get(Number(m[2])) ?? 0) + (Number(m[1]) || 1));
  if (totals.size === 0) totals.set(8, Math.max(0, sheet.identity.level));
  const pools: HitDiePool[] = [...totals].map(([die, total]) => ({ die, total, current: total })).sort((a, b) => b.die - a.die);
  const raw = sheet.combat.hitDiceCurrent.trim();
  if (!raw) return pools;
  const terms = [...raw.matchAll(/(\d*)\s*[WwDd]\s*(\d+)/g)];
  if (terms.length) {
    const cur = new Map<number, number>();
    for (const m of terms) cur.set(Number(m[2]), (cur.get(Number(m[2])) ?? 0) + (Number(m[1] === '' ? '1' : m[1])));
    for (const p of pools) p.current = Math.min(p.total, cur.get(p.die) ?? 0);
    return pools;
  }
  let left = Math.max(0, Number(/^(\d+)/.exec(raw)?.[1] ?? 0));
  for (const p of pools) {
    p.current = Math.min(p.total, left);
    left -= p.current;
  }
  return pools;
}

/** Verbleibende Trefferwürfel schreiben: eine Art wie bisher, mehrere als „2W10 + 1W8“ */
function writePools(sheet: CharacterSheet, pools: HitDiePool[]) {
  if (pools.length === 1) return writeHitDice(sheet, pools[0].current, pools[0].die);
  const parts = pools.filter((p) => p.current > 0).map((p) => `${p.current}W${p.die}`);
  return parts.length ? parts.join(' + ') : '0';
}

const isWarlock = (sheet: CharacterSheet) => /hexenmeister|warlock/i.test(`${sheet.identity.classLevel} ${sheet.spellcasting.className}`);

export interface RestResult {
  sheet: CharacterSheet;
  hpGained: number;
  hitDiceSpent: number;
  hitDiceRegained: number;
  resourcesReset: string[];
  slotsRestored: boolean;
  /** Gegenstände, die Ladungen zurückbekommen haben */
  recharged: { name: string; gained: number }[];
}

/** Magische Gegenstände des Bogens und der Würfel für ihre Ladungen */
export interface RestItems {
  items: ChargedItem[];
  die: (sides: number) => number;
  /** selbst gewürfelte Ladungen je Gegenstand */
  own?: OwnCharges;
}
const NO_ITEMS: RestItems = { items: [], die: () => 1 };

/** Gruppen-Rast (DM): Vorschau je Charakter */
export interface RestCharacterDto {
  id: string;
  name: string;
  player: string;
  hp: number;
  hpMax: number;
  hpGained: number;
  hitDiceRegained: number;
  slotsRestored: boolean;
  resourcesReset: string[];
  /** magische Gegenstände, die Ladungen zurückbekommen */
  recharged: string[];
  /** davon ausgewürfelt: hier kann der DM einen selbst gewürfelten Wert eintragen */
  chargeRolls: { itemId: string; name: string; dice: string }[];
  /** drei gescheiterte Todesrettungswürfe: rastet nur mit, wenn der DM es ankreuzt */
  dead: boolean;
}

export interface PartyRestDto {
  characters: RestCharacterDto[];
  /** laufender Kampf der Geschichte (Hinweis) */
  fight: string | null;
}

/**
 * Kurze Rast; rolls = ausgegebene Trefferwürfel (ohne Modifikator): Zahl (Würfel der größten verfügbaren Art) oder
 * { die, value } bei gemischten Trefferwürfeln.
 */
export function shortRest(sheet: CharacterSheet, rolls: (number | { die: number; value: number })[], { items, die: throwDie, own }: RestItems = NO_ITEMS): RestResult {
  const next = structuredClone(sheet);
  const pools = hitDicePools(sheet);
  const used: number[] = [];
  for (const r of rolls) {
    const die = typeof r === 'number' ? undefined : r.die;
    const pool = die === undefined ? pools.find((p) => p.current > 0) : pools.find((p) => p.die === die && p.current > 0);
    if (!pool) continue;
    pool.current -= 1;
    used.push(typeof r === 'number' ? r : r.value);
  }
  const con = abilityModifier(sheet.abilities.con);
  const heal = used.reduce((n, r) => n + Math.max(0, r + con), 0);
  const before = next.combat.hpCurrent;
  next.combat.hpCurrent = Math.min(next.combat.hpMax || Number.MAX_SAFE_INTEGER, Math.max(0, before) + heal);
  if (used.length) next.combat.hitDiceCurrent = writePools(sheet, pools);
  const resourcesReset: string[] = [];
  next.resources = next.resources.map((r) => (r.reset === 'short' && r.used > 0 ? (resourcesReset.push(r.name), { ...r, used: 0 }) : r));
  const slotsRestored = isWarlock(sheet) && next.spellcasting.slots.some((s) => s.used > 0);
  if (slotsRestored) next.spellcasting.slots = next.spellcasting.slots.map((s) => ({ ...s, used: 0 }));
  const { itemCharges, recharged } = rechargeItems(sheet, items, 'short', throwDie, own);
  next.itemCharges = itemCharges;
  return { sheet: next, hpGained: next.combat.hpCurrent - before, hitDiceSpent: used.length, hitDiceRegained: 0, resourcesReset, slotsRestored, recharged };
}

export function longRest(sheet: CharacterSheet, { items, die, own }: RestItems = NO_ITEMS): RestResult {
  const next = structuredClone(sheet);
  const hd = parseHitDice(sheet);
  const before = next.combat.hpCurrent;
  if (next.combat.hpMax > 0) next.combat.hpCurrent = next.combat.hpMax;
  next.combat.hpTemp = 0;
  next.combat.deathSuccesses = 0;
  next.combat.deathFailures = 0;
  const regained = Math.min(hd.total - hd.current, Math.max(1, Math.floor(hd.total / 2)));
  if (regained > 0) {
    // zuerst die großen Würfel zurück
    const pools = hitDicePools(sheet);
    let left = regained;
    for (const p of pools) {
      const add = Math.min(left, p.total - p.current);
      p.current += add;
      left -= add;
    }
    next.combat.hitDiceCurrent = writePools(sheet, pools);
  }
  const resourcesReset: string[] = [];
  next.resources = next.resources.map((r) => (r.reset !== 'none' && r.used > 0 ? (resourcesReset.push(r.name), { ...r, used: 0 }) : r));
  const slotsRestored = next.spellcasting.slots.some((s) => s.used > 0);
  next.spellcasting.slots = next.spellcasting.slots.map((s) => ({ ...s, used: 0 }));
  // Schlaf beendet die Konzentration
  next.spellcasting.concentration = null;
  const { itemCharges, recharged } = rechargeItems(sheet, items, 'long', die, own);
  next.itemCharges = itemCharges;
  return { sheet: next, hpGained: next.combat.hpCurrent - before, hitDiceSpent: 0, hitDiceRegained: Math.max(0, regained), resourcesReset, slotsRestored, recharged };
}

/** Klassenressourcen nach SRD; key = Übersetzungsschlüssel, max für die angegebene Stufe */
export interface ResourceSuggestion {
  key: string;
  max: number;
  reset: 'short' | 'long';
}

const RAGES = [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 99];

export function suggestResources(sheet: Pick<CharacterSheet, 'identity' | 'abilities' | 'spellcasting'>): ResourceSuggestion[] {
  const text = `${sheet.identity.classLevel} ${sheet.spellcasting.className}`.toLowerCase();
  const lvl = sheet.identity.level;
  const has = (...names: string[]) => names.some((n) => text.includes(n));
  const out: ResourceSuggestion[] = [];
  if (has('barbar')) out.push({ key: 'rage', max: RAGES[lvl - 1], reset: 'long' });
  if (has('barde', 'bard')) out.push({ key: 'bardicInspiration', max: Math.max(1, abilityModifier(sheet.abilities.cha)), reset: lvl >= 5 ? 'short' : 'long' });
  if (has('kleriker', 'cleric') && lvl >= 2) out.push({ key: 'channelDivinity', max: lvl >= 18 ? 3 : lvl >= 6 ? 2 : 1, reset: 'short' });
  if (has('druide', 'druid') && lvl >= 2) out.push({ key: 'wildShape', max: 2, reset: 'short' });
  if (has('kämpfer', 'fighter')) {
    out.push({ key: 'secondWind', max: 1, reset: 'short' });
    if (lvl >= 2) out.push({ key: 'actionSurge', max: lvl >= 17 ? 2 : 1, reset: 'short' });
  }
  if (has('mönch', 'monk') && lvl >= 2) out.push({ key: 'ki', max: lvl, reset: 'short' });
  if (has('paladin')) {
    out.push({ key: 'layOnHands', max: 5 * lvl, reset: 'long' });
    if (lvl >= 3) out.push({ key: 'channelDivinity', max: 1, reset: 'short' });
  }
  if (has('zauberer', 'sorcerer') && lvl >= 2) out.push({ key: 'sorceryPoints', max: lvl, reset: 'long' });
  if (has('magier', 'wizard')) out.push({ key: 'arcaneRecovery', max: 1, reset: 'long' });
  return out;
}
