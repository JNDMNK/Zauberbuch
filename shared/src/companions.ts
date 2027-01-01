import type { BeastAttack, CharacterSheet, SheetCompanion, WildShapeState } from './character';

/**
 * Tiere aus dem SRD 5.1 (CC BY 4.0) als Vorlagen für Begleiter, Vertraute, Reittiere und die Tiergestalt des Druiden.
 * Geschwindigkeiten in Fuß; die Anzeige rechnet je nach Sprache in Meter um (5 ft = 1,5 m).
 */
export interface SrdBeast {
  key: string;
  name: { de: string; en: string };
  size: 'tiny' | 'small' | 'medium' | 'large';
  /** Herausforderungsgrad als Zahl (1/4 = 0.25) */
  cr: number;
  ac: number;
  hp: number;
  hitDice: string;
  speed: { walk: number; climb?: number; swim?: number; fly?: number };
  abilities: { str: number; dex: number; con: number; int: number; wis: number; cha: number };
  attacks: { name: { de: string; en: string }; bonus: number; damage: string; type: { de: string; en: string } }[];
}

const P = { de: 'Stich', en: 'piercing' };
const S = { de: 'Hieb', en: 'slashing' };
const B = { de: 'Wucht', en: 'bludgeoning' };
const bite = { de: 'Biss', en: 'Bite' };
const claw = { de: 'Klauen', en: 'Claws' };

export const SRD_BEASTS: SrdBeast[] = [
  { key: 'bat', name: { de: 'Fledermaus', en: 'Bat' }, size: 'tiny', cr: 0, ac: 12, hp: 1, hitDice: '1d4-1', speed: { walk: 5, fly: 30 }, abilities: { str: 2, dex: 15, con: 8, int: 2, wis: 12, cha: 4 }, attacks: [{ name: bite, bonus: 0, damage: '1', type: P }] },
  { key: 'cat', name: { de: 'Katze', en: 'Cat' }, size: 'tiny', cr: 0, ac: 12, hp: 2, hitDice: '1d4', speed: { walk: 40, climb: 30 }, abilities: { str: 3, dex: 15, con: 10, int: 3, wis: 12, cha: 7 }, attacks: [{ name: claw, bonus: 0, damage: '1', type: S }] },
  { key: 'frog', name: { de: 'Frosch', en: 'Frog' }, size: 'tiny', cr: 0, ac: 11, hp: 1, hitDice: '1d4-1', speed: { walk: 20, swim: 20 }, abilities: { str: 1, dex: 13, con: 8, int: 1, wis: 8, cha: 3 }, attacks: [] },
  { key: 'hawk', name: { de: 'Falke', en: 'Hawk' }, size: 'tiny', cr: 0, ac: 13, hp: 1, hitDice: '1d4-1', speed: { walk: 10, fly: 60 }, abilities: { str: 5, dex: 16, con: 8, int: 2, wis: 14, cha: 6 }, attacks: [{ name: { de: 'Krallen', en: 'Talons' }, bonus: 5, damage: '1', type: S }] },
  { key: 'owl', name: { de: 'Eule', en: 'Owl' }, size: 'tiny', cr: 0, ac: 11, hp: 1, hitDice: '1d4-1', speed: { walk: 5, fly: 60 }, abilities: { str: 3, dex: 13, con: 8, int: 2, wis: 12, cha: 7 }, attacks: [{ name: { de: 'Krallen', en: 'Talons' }, bonus: 3, damage: '1', type: S }] },
  { key: 'rat', name: { de: 'Ratte', en: 'Rat' }, size: 'tiny', cr: 0, ac: 10, hp: 1, hitDice: '1d4-1', speed: { walk: 20 }, abilities: { str: 2, dex: 11, con: 9, int: 2, wis: 10, cha: 4 }, attacks: [{ name: bite, bonus: 0, damage: '1', type: P }] },
  { key: 'raven', name: { de: 'Rabe', en: 'Raven' }, size: 'tiny', cr: 0, ac: 12, hp: 1, hitDice: '1d4-1', speed: { walk: 10, fly: 50 }, abilities: { str: 2, dex: 14, con: 8, int: 2, wis: 12, cha: 6 }, attacks: [{ name: { de: 'Schnabel', en: 'Beak' }, bonus: 4, damage: '1', type: P }] },
  { key: 'mastiff', name: { de: 'Dogge', en: 'Mastiff' }, size: 'medium', cr: 0.125, ac: 12, hp: 5, hitDice: '1d8+1', speed: { walk: 40 }, abilities: { str: 13, dex: 14, con: 12, int: 3, wis: 12, cha: 7 }, attacks: [{ name: bite, bonus: 3, damage: '1d6+1', type: P }] },
  { key: 'boar', name: { de: 'Wildschwein', en: 'Boar' }, size: 'medium', cr: 0.25, ac: 11, hp: 11, hitDice: '2d8+2', speed: { walk: 40 }, abilities: { str: 13, dex: 11, con: 12, int: 2, wis: 9, cha: 5 }, attacks: [{ name: { de: 'Hauer', en: 'Tusk' }, bonus: 3, damage: '1d6+1', type: S }] },
  { key: 'panther', name: { de: 'Panther', en: 'Panther' }, size: 'medium', cr: 0.25, ac: 12, hp: 13, hitDice: '3d8', speed: { walk: 50, climb: 40 }, abilities: { str: 14, dex: 15, con: 10, int: 3, wis: 14, cha: 7 }, attacks: [{ name: bite, bonus: 4, damage: '1d6+2', type: P }, { name: claw, bonus: 4, damage: '1d4+2', type: S }] },
  { key: 'riding-horse', name: { de: 'Reitpferd', en: 'Riding Horse' }, size: 'large', cr: 0.25, ac: 10, hp: 13, hitDice: '2d10+2', speed: { walk: 60 }, abilities: { str: 16, dex: 10, con: 12, int: 2, wis: 11, cha: 7 }, attacks: [{ name: { de: 'Hufe', en: 'Hooves' }, bonus: 2, damage: '2d4+3', type: B }] },
  { key: 'wolf', name: { de: 'Wolf', en: 'Wolf' }, size: 'medium', cr: 0.25, ac: 13, hp: 11, hitDice: '2d8+2', speed: { walk: 40 }, abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, attacks: [{ name: bite, bonus: 4, damage: '2d4+2', type: P }] },
  { key: 'ape', name: { de: 'Menschenaffe', en: 'Ape' }, size: 'medium', cr: 0.5, ac: 12, hp: 19, hitDice: '3d8+6', speed: { walk: 30, climb: 30 }, abilities: { str: 16, dex: 14, con: 14, int: 6, wis: 12, cha: 7 }, attacks: [{ name: { de: 'Faust (2×)', en: 'Fist (2×)' }, bonus: 5, damage: '1d6+3', type: B }] },
  { key: 'black-bear', name: { de: 'Schwarzbär', en: 'Black Bear' }, size: 'medium', cr: 0.5, ac: 11, hp: 19, hitDice: '3d8+6', speed: { walk: 40, climb: 30 }, abilities: { str: 15, dex: 10, con: 14, int: 2, wis: 12, cha: 7 }, attacks: [{ name: bite, bonus: 4, damage: '1d6+2', type: P }, { name: claw, bonus: 4, damage: '2d4+2', type: S }] },
  { key: 'crocodile', name: { de: 'Krokodil', en: 'Crocodile' }, size: 'large', cr: 0.5, ac: 12, hp: 19, hitDice: '3d10+3', speed: { walk: 20, swim: 30 }, abilities: { str: 15, dex: 10, con: 13, int: 2, wis: 10, cha: 5 }, attacks: [{ name: bite, bonus: 4, damage: '1d10+2', type: P }] },
  { key: 'brown-bear', name: { de: 'Braunbär', en: 'Brown Bear' }, size: 'large', cr: 1, ac: 11, hp: 34, hitDice: '4d10+12', speed: { walk: 40, climb: 30 }, abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, attacks: [{ name: bite, bonus: 6, damage: '1d8+4', type: P }, { name: claw, bonus: 6, damage: '2d6+4', type: S }] },
  { key: 'dire-wolf', name: { de: 'Schreckenswolf', en: 'Dire Wolf' }, size: 'large', cr: 1, ac: 14, hp: 37, hitDice: '5d10+10', speed: { walk: 50 }, abilities: { str: 17, dex: 15, con: 15, int: 3, wis: 12, cha: 7 }, attacks: [{ name: bite, bonus: 5, damage: '2d6+3', type: P }] },
  { key: 'giant-spider', name: { de: 'Riesenspinne', en: 'Giant Spider' }, size: 'large', cr: 1, ac: 14, hp: 26, hitDice: '4d10+4', speed: { walk: 30, climb: 30 }, abilities: { str: 14, dex: 16, con: 12, int: 2, wis: 11, cha: 4 }, attacks: [{ name: bite, bonus: 5, damage: '1d8+3', type: { de: 'Stich (+2W8 Gift)', en: 'piercing (+2d8 poison)' } }] },
  { key: 'tiger', name: { de: 'Tiger', en: 'Tiger' }, size: 'large', cr: 1, ac: 12, hp: 37, hitDice: '5d10+10', speed: { walk: 40 }, abilities: { str: 17, dex: 15, con: 14, int: 3, wis: 12, cha: 8 }, attacks: [{ name: bite, bonus: 5, damage: '1d10+3', type: P }, { name: claw, bonus: 5, damage: '1d8+3', type: S }] },
];

export const srdBeast = (key: string | null | undefined) => SRD_BEASTS.find((b) => b.key === key) ?? null;

/** Herausforderungsgrad anzeigen: 0.25 → „1/4“ */
export const formatCr = (cr: number) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));

/** Geschwindigkeit für die Anzeige: Deutsch in Metern, Englisch in Fuß */
export function formatBeastSpeed(speed: SrdBeast['speed'], locale: string): string {
  const de = !locale.startsWith('en');
  const v = (ft: number) => (de ? `${String(Math.round(ft * 0.3 * 2) / 2).replace('.', ',')} m` : `${ft} ft.`);
  const labels = de ? { climb: 'Klettern', swim: 'Schwimmen', fly: 'Fliegen' } : { climb: 'climb', swim: 'swim', fly: 'fly' };
  const parts = [v(speed.walk)];
  for (const k of ['climb', 'swim', 'fly'] as const) if (speed[k]) parts.push(`${labels[k]} ${v(speed[k]!)}`);
  return parts.join(', ');
}

const lang = (locale: string) => (locale.startsWith('en') ? 'en' : 'de');

export function beastAttacks(beast: SrdBeast, locale: string): BeastAttack[] {
  const l = lang(locale);
  return beast.attacks.map((a) => ({ name: a.name[l], bonus: a.bonus, damage: a.damage, damageType: a.type[l] }));
}

/** Begleiter aus einer SRD-Vorlage */
export function companionFromBeast(beast: SrdBeast, kind: SheetCompanion['kind'], locale: string): SheetCompanion {
  return {
    name: beast.name[lang(locale)],
    kind,
    beast: beast.key,
    ac: beast.ac,
    hpMax: beast.hp,
    hpCurrent: beast.hp,
    speed: formatBeastSpeed(beast.speed, locale),
    abilities: { ...beast.abilities },
    attacks: beastAttacks(beast, locale),
    notes: '',
    fights: false,
  };
}

/**
 * Tiergestalt nach SRD 5.1: Höchster Herausforderungsgrad und Einschränkungen je Druidenstufe.
 * Zirkel des Mondes: ab Stufe 2 HG 1, ab Stufe 6 HG = Stufe / 3 (abgerundet). null = noch keine Tiergestalt.
 */
export function wildShapeLimits(level: number, moon = false): { maxCr: number; fly: boolean; swim: boolean; hours: number } | null {
  if (level < 2) return null;
  const hours = Math.max(1, Math.floor(level / 2));
  const base = level >= 8 ? 1 : level >= 4 ? 0.5 : 0.25;
  const maxCr = moon ? Math.max(base, level >= 6 ? Math.floor(level / 3) : 1) : base;
  return { maxCr, fly: level >= 8, swim: level >= 4, hours };
}

/** Ist der Charakter ein Druide (bzw. des Zirkels des Mondes)? */
export function druidInfo(sheet: Pick<CharacterSheet, 'identity' | 'spellcasting'>) {
  const text = `${sheet.identity.classLevel} ${sheet.spellcasting.className}`.toLowerCase();
  return { druid: /druide|druid/.test(text), moon: /mond|moon/.test(text) };
}

export function beastAllowed(beast: SrdBeast, limits: NonNullable<ReturnType<typeof wildShapeLimits>>): boolean {
  if (beast.cr > limits.maxCr) return false;
  if (beast.speed.fly && !limits.fly) return false;
  if (beast.speed.swim && !limits.swim) return false;
  return true;
}

/** Tiergestalt annehmen (verbraucht eine Anwendung der Ressource „Tiergestalt“, falls vorhanden) */
export function startWildShape(sheet: CharacterSheet, beast: SrdBeast, locale: string): CharacterSheet {
  const next = structuredClone(sheet);
  next.wildShape = {
    active: true,
    beast: beast.key,
    form: beast.name[lang(locale)],
    ac: beast.ac,
    hpMax: beast.hp,
    hpCurrent: beast.hp,
    speed: formatBeastSpeed(beast.speed, locale),
    str: beast.abilities.str,
    dex: beast.abilities.dex,
    con: beast.abilities.con,
    attacks: beastAttacks(beast, locale),
  };
  const res = next.resources.find((r) => /tiergestalt|wild\s*shape/i.test(r.name) && r.used < r.max);
  if (res) res.used += 1;
  return next;
}

export function endWildShape(sheet: CharacterSheet): CharacterSheet {
  const next = structuredClone(sheet);
  next.wildShape = { ...next.wildShape, active: false };
  return next;
}

/**
 * Schaden in Tiergestalt: zuerst temporäre TP, dann die TP der Gestalt. Fällt sie auf 0, endet die Tiergestalt und
 * der übrige Schaden geht auf die normalen TP. Heilung geht an die Gestalt (bis zu ihrem Maximum).
 */
export function applyWildShapeHp(sheet: CharacterSheet, delta: number): { sheet: CharacterSheet; reverted: boolean } {
  const next = structuredClone(sheet);
  const ws: WildShapeState = next.wildShape;
  if (!ws.active) return { sheet: next, reverted: false };
  if (delta >= 0) {
    ws.hpCurrent = Math.min(ws.hpMax, ws.hpCurrent + delta);
    return { sheet: next, reverted: false };
  }
  let dmg = -delta;
  const temp = Math.min(next.combat.hpTemp || 0, dmg);
  next.combat.hpTemp = (next.combat.hpTemp || 0) - temp;
  dmg -= temp;
  if (dmg < ws.hpCurrent) {
    ws.hpCurrent -= dmg;
    return { sheet: next, reverted: false };
  }
  const rest = dmg - ws.hpCurrent;
  ws.hpCurrent = 0;
  ws.active = false;
  next.combat.hpCurrent = Math.max(0, next.combat.hpCurrent - rest);
  return { sheet: next, reverted: true };
}

/** Munition: ein Schuss (Inventar −1, als verschossen merken). null = keine Munition mehr vorhanden */
export function spendAmmo(sheet: CharacterSheet, name: string): CharacterSheet | null {
  const key = name.trim().toLocaleLowerCase('de');
  if (!key) return sheet;
  const next = structuredClone(sheet);
  const list = [next.inventory, next.extraEquipment];
  const item = list.flat().find((i) => i.name.trim().toLocaleLowerCase('de') === key && i.qty >= 1);
  if (!item) return null;
  item.qty -= 1;
  const spent = next.ammoSpent.find((a) => a.name.trim().toLocaleLowerCase('de') === key);
  if (spent) spent.count += 1;
  else if (next.ammoSpent.length < 20) next.ammoSpent.push({ name: item.name, count: 1 });
  return next;
}

/** Nach dem Kampf: Hälfte der verschossenen Munition (abgerundet) zurück ins Inventar; Liste leeren */
export function recoverAmmo(sheet: CharacterSheet): { sheet: CharacterSheet; recovered: { name: string; count: number }[] } {
  const next = structuredClone(sheet);
  const recovered: { name: string; count: number }[] = [];
  for (const a of next.ammoSpent) {
    const n = Math.floor(a.count / 2);
    if (n <= 0) continue;
    const key = a.name.trim().toLocaleLowerCase('de');
    const item = [...next.inventory, ...next.extraEquipment].find((i) => i.name.trim().toLocaleLowerCase('de') === key);
    if (item) item.qty += n;
    else if (next.inventory.length < 300) next.inventory.push({ name: a.name, qty: n, weight: 0, ref: null });
    recovered.push({ name: a.name, count: n });
  }
  next.ammoSpent = [];
  return { sheet: next, recovered };
}

/** Inventar-Einträge, die nach Munition aussehen (für die Auswahl am Angriff zuerst angeboten) */
export const looksLikeAmmo = (name: string) => /pfeil|bolzen|kugel|nadel|munition|arrow|bolt|bullet|needle|ammo|stein|stone/i.test(name);
