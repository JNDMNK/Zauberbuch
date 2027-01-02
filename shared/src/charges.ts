import { z } from 'zod';
import type { CatalogItemDto } from './catalog';
import type { CharacterSheet, SheetItem } from './character';
import { applyWildShapeHp } from './companions';
import { attackDamageRoll } from './spellcasting';

/**
 * Ladungen magischer Gegenstände und Heiltränke. Wie viele Ladungen ein Gegenstand hat und wie er sie zurückbekommt,
 * steht am Gegenstand; wie viele davon verbraucht sind, im Bogen des Besitzers (`itemCharges`, rid = MagicItem.id).
 */
export const MAX_CHARGES = 99;
/** Ladungen kommen zurück bei: jeder Rast, nur der langen Rast, nie */
export const CHARGE_RESETS = ['long', 'short', 'none'] as const;
export type ChargeReset = (typeof CHARGE_RESETS)[number];

/** „1W6 + 1“ → „1d6+1“ */
const plainDice = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '').replace(/w/g, 'd').replace(/−/g, '-');

/** Würfel eines Heiltranks; null = nicht lesbar oder zu groß für den Würfelbecher */
export function healRoll(dice: string): { pool: Record<string, number>; modifier: number } | null {
  if (/mod/i.test(dice) || [...dice.matchAll(/(\d+)\s*[dw]/gi)].some((m) => Number(m[1]) > 20)) return null;
  const r = attackDamageRoll(plainDice(dice), 0);
  return r && Math.abs(r.modifier) <= 30 ? { pool: r.pool, modifier: r.modifier } : null;
}

/** Zurückkehrende Ladungen: Zahl („3“) oder Würfel („1d6+1“) */
const regainRoll = (v: string) => (/^[1-9]\d?$/.test(v) ? { pool: {}, modifier: Number(v) } : healRoll(v));

/** leer = alle Ladungen kommen zurück */
export const chargesRegainSchema = z.string().max(20).transform(plainDice).refine((v) => v === '' || regainRoll(v) !== null, 'damage_dice_invalid');
/** leer = kein Heiltrank */
export const healDiceSchema = z.string().max(20).transform(plainDice).refine((v) => v === '' || healRoll(v) !== null, 'damage_dice_invalid');

export interface ChargedItem {
  id: string;
  name: string;
  charges: number;
  chargesRegain: string;
  chargesReset: ChargeReset;
}

/** Übrige Ladungen eines Gegenstands in diesem Bogen */
export function chargesLeft(sheet: Pick<CharacterSheet, 'itemCharges'>, item: Pick<ChargedItem, 'id' | 'charges'>): number {
  const used = sheet.itemCharges.find((c) => c.rid === item.id)?.used ?? 0;
  return Math.max(0, item.charges - used);
}

/** Neue Liste `itemCharges`, in der von diesem Gegenstand noch `left` Ladungen übrig sind */
export function withChargesLeft(sheet: Pick<CharacterSheet, 'itemCharges'>, item: Pick<ChargedItem, 'id' | 'charges'>, left: number): CharacterSheet['itemCharges'] {
  const used = item.charges - Math.max(0, Math.min(item.charges, left));
  const others = sheet.itemCharges.filter((c) => c.rid !== item.id);
  return used > 0 ? [...others, { rid: item.id, used }] : others;
}

/** Gegenstände, denen Ladungen fehlen und die bei dieser Rast welche zurückbekommen */
export const rechargeable = <T extends ChargedItem>(sheet: Pick<CharacterSheet, 'itemCharges'>, items: T[], kind: 'short' | 'long'): T[] =>
  items.filter((i) => i.charges > 0 && chargesLeft(sheet, i) < i.charges && (i.chargesReset === 'short' || (i.chargesReset === 'long' && kind === 'long')));

/** Davon die, deren Ladungen ausgewürfelt werden („1d6+1“, keine feste Zahl) */
export const rolledRecharges = <T extends ChargedItem>(sheet: Pick<CharacterSheet, 'itemCharges'>, items: T[], kind: 'short' | 'long'): T[] =>
  rechargeable(sheet, items, kind).filter((i) => /d/.test(i.chargesRegain));

/** Selbst gewürfelte Ladungen je Gegenstand (Gesamtergebnis mit Bonus) */
export type OwnCharges = Record<string, number>;

/** Ladungen bei einer Rast auffüllen; die Würfel wirft `die` (1..Seiten), außer der Wert steht schon in `own` */
export function rechargeItems(sheet: Pick<CharacterSheet, 'itemCharges'>, items: ChargedItem[], kind: 'short' | 'long', die: (sides: number) => number, own: OwnCharges = {}) {
  let itemCharges = sheet.itemCharges;
  const recharged: { name: string; gained: number }[] = [];
  for (const i of rechargeable(sheet, items, kind)) {
    const left = chargesLeft(sheet, i);
    const r = i.chargesRegain ? regainRoll(i.chargesRegain) : null;
    const back = r && /d/.test(i.chargesRegain) && own[i.id] !== undefined ? own[i.id] : r ? Object.entries(r.pool).reduce((n, [sides, count]) => n + Array.from({ length: count }, () => die(Number(sides))).reduce((a, b) => a + b, 0), r.modifier) : i.charges;
    const gained = Math.min(i.charges - left, Math.max(0, back));
    itemCharges = withChargesLeft({ itemCharges }, i, left + gained);
    recharged.push({ name: i.name, gained });
  }
  return { itemCharges, recharged };
}

// ---------------------------------------------------------------- Heiltränke

/** Heiltrank mit Würfeln, z. B. ein magischer Gegenstand, dessen Name im Inventar steht */
export interface PotionRef {
  name: string;
  nameEn: string;
  dice: string;
}

const key = (s: string) => s.trim().toLocaleLowerCase('de');
const TEXT_HEAL = /(\d{1,2}\s*[wd]\s*\d{1,3}(?:\s*[+−-]\s*\d{1,2})?)\s*(?:TP\s+|LP\s+|HP\s+)?(?:heilung|healing)/i;

/**
 * Heilwürfel einer Inventarzeile (null = kein Heiltrank): laut verknüpfter Karte, sonst laut Name
 * („Trank · 2W4 + 2 Heilung“) oder weil ein Heiltrank genau so heißt.
 */
export function potionDice(item: Pick<SheetItem, 'name' | 'qty' | 'ref' | 'letterId' | 'keyId' | 'magicItemId'>, catalog: Pick<CatalogItemDto, 'id' | 'name' | 'nameEn' | 'damage'>[], potions: PotionRef[]): string | null {
  if (!item.name.trim() || item.qty <= 0 || item.letterId || item.keyId) return null;
  const ok = (dice: string | undefined) => (dice && healRoll(dice) ? plainDice(dice) : null);
  const named = (x: { name: string; nameEn: string }) => key(x.name) === key(item.name) || (!!x.nameEn && key(x.nameEn) === key(item.name));
  const magic = potions.find(named);
  // ein unbekannter Gegenstand, der nur wie ein Heiltrank heißt, soll sich nicht verraten und nichts Falsches heilen
  if (magic || item.magicItemId) return ok(magic?.dice);
  const heals = (c: (typeof catalog)[number] | undefined) => ok(c?.damage?.type === 'healing' ? c.damage.dice : undefined);
  const linked = item.ref ? catalog.find((c) => c.id === item.ref) : undefined;
  if (linked) return heals(linked);
  return ok(TEXT_HEAL.exec(item.name)?.[1]) ?? heals(catalog.find((c) => c.damage?.type === 'healing' && named(c)));
}

/** Ein Stück aus dem Inventar nehmen; null = nicht mehr da */
export function takeOne(sheet: CharacterSheet, list: 'inventory' | 'extraEquipment', rid: string): CharacterSheet | null {
  const row = sheet[list].find((x) => x.rid === rid);
  if (!row || row.qty <= 0) return null;
  return { ...sheet, [list]: row.qty <= 1 ? sheet[list].filter((x) => x !== row) : sheet[list].map((x) => (x === row ? { ...x, qty: x.qty - 1 } : x)) };
}

/** Trefferpunkte, die eine Heilung trifft: in Tiergestalt die der Gestalt (max 0 = kein Maximum eingetragen) */
export const healTarget = (sheet: CharacterSheet) => (sheet.wildShape.active ? { hp: sheet.wildShape.hpCurrent, max: sheet.wildShape.hpMax } : { hp: sheet.combat.hpCurrent, max: sheet.combat.hpMax });

/** Heilung auf den Bogen anwenden, höchstens bis zum Maximum; wer bei 0 lag, steht wieder auf */
export function applyHealing(sheet: CharacterSheet, amount: number): { sheet: CharacterSheet; gained: number } {
  const { hp, max } = healTarget(sheet);
  if (sheet.wildShape.active) {
    const next = applyWildShapeHp(sheet, Math.max(0, amount)).sheet;
    return { sheet: next, gained: next.wildShape.hpCurrent - hp };
  }
  const healed = Math.max(0, hp) + Math.max(0, amount);
  const now = max > 0 ? Math.max(hp, Math.min(max, healed)) : healed;
  const up = hp <= 0 && now > 0;
  return { sheet: { ...sheet, combat: { ...sheet.combat, hpCurrent: now, ...(up && { deathSuccesses: 0, deathFailures: 0 }) } }, gained: now - hp };
}

/** Drei gescheiterte Todesrettungswürfe: da hilft kein Trank mehr */
export const isDead = (sheet: CharacterSheet) => sheet.combat.hpMax > 0 && sheet.combat.hpCurrent <= 0 && sheet.combat.deathFailures >= 3;
