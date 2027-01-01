import { z } from 'zod';
import { deepEqual, merge3 } from './merge';
import type { Advancement, Lifestyle } from './lifestyle';

/** Charakterbogen (angelehnt an den D&D-5e-Charakterbogen v2.7). Wird als JSON-Dokument gespeichert. */

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

/** Fertigkeiten mit zugehörigem Attribut (Reihenfolge = alphabetisch nach deutschem Namen, wie im Bogen) */
export const SKILLS = [
  ['acrobatics', 'dex'],
  ['arcana', 'int'],
  ['athletics', 'str'],
  ['performance', 'cha'],
  ['intimidation', 'cha'],
  ['sleightOfHand', 'dex'],
  ['history', 'int'],
  ['medicine', 'wis'],
  ['stealth', 'dex'],
  ['animalHandling', 'wis'],
  ['insight', 'wis'],
  ['investigation', 'int'],
  ['nature', 'int'],
  ['religion', 'int'],
  ['deception', 'cha'],
  ['survival', 'wis'],
  ['persuasion', 'cha'],
  ['perception', 'wis'],
] as const satisfies readonly (readonly [string, Ability])[];
export type SkillKey = (typeof SKILLS)[number][0];
export const SKILL_KEYS = SKILLS.map(([k]) => k) as SkillKey[];

/** Erfahrungspunkte, ab denen eine Stufe erreicht ist (Index = Stufe − 1), laut Spielerhandbuch */
export const XP_THRESHOLDS = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000,
  305000, 355000,
] as const;

/** Benötigte EP für die nächste Stufe; null auf Stufe 20 */
export function xpForNextLevel(level: number): number | null {
  const l = Math.max(1, Math.min(20, Math.floor(level)));
  return l >= 20 ? null : XP_THRESHOLDS[l];
}

/** Stufe, die mit den angegebenen EP erreicht ist */
export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < XP_THRESHOLDS.length; i++) if (xp >= XP_THRESHOLDS[i]) level = i + 1;
  return level;
}

const text = (max = 200) => z.string().max(max).catch('').default('');
const longText = () => z.string().max(20000).catch('').default('');
const int = (min: number, max: number, def: number) => z.coerce.number().int().min(min).max(max).catch(def).default(def);
const num = (min: number, max: number, def: number) => z.coerce.number().min(min).max(max).catch(def).default(def);
const bool = () => z.boolean().catch(false).default(false);
/** Bilder als Data-URL (clientseitig verkleinert), max. ~1,5 MB */
const image = () =>
  z
    .string()
    .max(1_500_000)
    .refine((v) => v === '' || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), 'image_invalid')
    .catch('')
    .default('');


/** 0 = keine Übung, 1 = geübt, 2 = Expertise */
const proficiencyLevel = () => z.union([z.literal(0), z.literal(1), z.literal(2)]).catch(0).default(0);

/** Kennung einer Zeile (Inventar, Angriffe, Zauber …), damit gleichzeitige Änderungen die richtige Zeile treffen */
const rid = () => z.string().max(40).optional().catch(undefined);

/** Maximale Anzahl Einträge unter „Waffen & Angriffszauber“ (wie im Papierbogen) */
export const MAX_ATTACKS = 5;

export const attackSchema = z.object({
  rid: rid(),
  name: text(100),
  ability: z.enum([...ABILITIES, 'none']).catch('none').default('none'),
  proficient: bool(),
  bonus: int(-20, 20, 0),
  range: text(50),
  damage: text(50),
  damageType: text(50),
  description: text(500),
  /** Munition aus dem Inventar (Name), wird bei jedem Angriffswurf um 1 verringert */
  ammo: text(150),
});

/** Gegenstand übergeben: Eintrag im Inventar (Index), Anzahl, Empfänger */
export const giveItemSchema = z.object({
  index: z.number().int().min(0).max(299),
  /** Name zur Sicherheit (falls sich die Liste inzwischen verschoben hat) */
  name: z.string().trim().max(150).optional(),
  qty: z.number().int().min(1).max(100000).default(1),
  toCharacterId: z.string().min(1).max(64),
  note: z.string().trim().max(200).optional(),
});

export const itemSchema = z.object({
  rid: rid(),
  name: text(150),
  qty: num(0, 100000, 1),
  weight: num(0, 100000, 0),
  /** Verknüpfung mit einem Eintrag der Gegenstands-Datenbank (Karte öffnen) */
  ref: z.string().max(64).nullable().catch(null).default(null),
  /** Brief oder Zettel des DMs (Letter.id), lässt sich im Bogen öffnen */
  letterId: z.string().max(64).catch('').optional(),
  /** Stück eines magischen Gegenstands, den die Spieler (noch) nicht kennen: beim Aufdecken wird der Name ersetzt */
  magicItemId: z.string().max(64).catch('').optional(),
  /** Schlüssel des DMs (DoorKey.id), passt in die Schlösser, denen er zugeordnet ist */
  keyId: z.string().max(64).catch('').optional(),
});

export const sheetSpellSchema = z.object({
  rid: rid(),
  level: int(0, 9, 0),
  name: text(150),
  prepared: bool(),
  /** Verknüpfung zur Zauberbibliothek (slug), falls vorhanden */
  slug: z.string().max(120).nullable().catch(null).default(null),
  /** Zählt nicht gegen bekannte/vorbereitete Zauber und Zaubertricks (Volk, Domäne, Schwur, Talent …); immer vorbereitet */
  extra: bool(),
});

/** Angriff eines Begleiters / einer Tiergestalt */
export const beastAttackSchema = z.object({
  name: text(60),
  bonus: int(-5, 20, 0),
  damage: text(40),
  damageType: text(30),
});

/** Begleiter: Tiergefährte, Vertrauter, Reittier oder Beschworenes */
export const COMPANION_KINDS = ['companion', 'familiar', 'mount', 'summon'] as const;
export const companionSchema = z.object({
  rid: rid(),
  name: text(60),
  kind: z.enum(COMPANION_KINDS).catch('companion').default('companion'),
  /** Schlüssel eines SRD-Tiers (Vorlage), sonst null */
  beast: z.string().max(40).nullable().catch(null).default(null),
  ac: int(0, 40, 10),
  hpMax: int(0, 999, 1),
  hpCurrent: int(-999, 999, 1),
  speed: text(80),
  abilities: z
    .object({ str: int(1, 30, 10), dex: int(1, 30, 10), con: int(1, 30, 10), int: int(1, 30, 10), wis: int(1, 30, 10), cha: int(1, 30, 10) })
    .prefault({}),
  attacks: z.array(beastAttackSchema).max(6).catch([]).default([]),
  notes: text(1000),
  /** betritt jeden Kampf zusammen mit dem Charakter (eigene Figur und Initiative) */
  fights: bool(),
});

/** Tiergestalt (Druide): eigene TP, KÖR/GES/KON und Angriffe der Gestalt; geistige Werte bleiben die des Charakters */
export const wildShapeSchema = z.object({
  active: bool(),
  beast: z.string().max(40).nullable().catch(null).default(null),
  form: text(60),
  ac: int(0, 40, 10),
  hpMax: int(0, 999, 0),
  hpCurrent: int(0, 999, 0),
  speed: text(80),
  str: int(1, 30, 10),
  dex: int(1, 30, 10),
  con: int(1, 30, 10),
  attacks: z.array(beastAttackSchema).max(6).catch([]).default([]),
});

export const characterSheetSchema = z.object({
  version: z.literal(1).catch(1).default(1),
  identity: z
    .object({
      name: text(100),
      classLevel: text(100),
      level: int(1, 20, 1),
      background: text(100),
      race: text(100),
      playerName: text(100),
      xp: int(0, 10_000_000, 0),
      xpNext: int(0, 10_000_000, 300),
      alignment: text(50),
      faith: text(100),
      age: text(30),
      size: text(30),
      height: text(30),
      weight: text(30),
      gender: text(50),
      eyes: text(50),
      hair: text(50),
      skin: text(50),
    })
    .prefault({}),
  abilities: z
    .object({ str: int(1, 30, 10), dex: int(1, 30, 10), con: int(1, 30, 10), int: int(1, 30, 10), wis: int(1, 30, 10), cha: int(1, 30, 10) })
    .prefault({}),
  savingThrows: z.object({ str: bool(), dex: bool(), con: bool(), int: bool(), wis: bool(), cha: bool() }).prefault({}),
  skills: z
    .object({
      acrobatics: proficiencyLevel(), arcana: proficiencyLevel(), athletics: proficiencyLevel(), performance: proficiencyLevel(),
      intimidation: proficiencyLevel(), sleightOfHand: proficiencyLevel(), history: proficiencyLevel(), medicine: proficiencyLevel(),
      stealth: proficiencyLevel(), animalHandling: proficiencyLevel(), insight: proficiencyLevel(), investigation: proficiencyLevel(),
      nature: proficiencyLevel(), religion: proficiencyLevel(), deception: proficiencyLevel(), survival: proficiencyLevel(),
      persuasion: proficiencyLevel(), perception: proficiencyLevel(),
    })
    .prefault({}),
  inspiration: bool(),
  /** leer = aus der Stufe berechnet */
  proficiencyBonusOverride: z.coerce.number().int().min(0).max(10).nullable().catch(null).default(null),
  combat: z
    .object({
      ac: text(20),
      initiativeBonus: int(-20, 20, 0),
      speed: text(30),
      hpMax: int(0, 9999, 0),
      hpCurrent: int(-9999, 9999, 0),
      hpTemp: int(0, 9999, 0),
      hitDiceTotal: text(30),
      hitDiceCurrent: text(30),
      deathSuccesses: int(0, 3, 0),
      deathFailures: int(0, 3, 0),
      /** Dunkelsicht in Metern (0 = aus Sinne/Volksmerkmalen lesen) */
      darkvision: int(0, 300, 0),
    })
    .prefault({}),
  personality: z
    .object({ traits: longText(), ideals: longText(), bonds: longText(), flaws: longText() })
    .prefault({}),
  attacks: z.array(attackSchema).max(50).catch([]).default([]),
  proficiencies: z
    .object({
      armor: z.object({ light: bool(), medium: bool(), heavy: bool(), shields: bool() }).prefault({}),
      weapons: z.object({ simple: bool(), martial: bool(), other: bool() }).prefault({}),
      otherWeapons: text(500),
      languages: longText(),
      tools: longText(),
    })
    .prefault({}),
  features: z
    .object({
      classFeatures: longText(),
      racialTraits: longText(),
      senses: longText(),
      enemies: longText(),
      moreFeatures: longText(),
      allies: longText(),
      appearance: longText(),
      backstory: longText(),
      development: longText(),
    })
    .prefault({}),
  lifestyle: z.object({ name: text(50), dailyCost: text(30) }).prefault({}),
  inventory: z.array(itemSchema).max(300).catch([]).default([]),
  extraEquipment: z.array(itemSchema).max(300).catch([]).default([]),
  attunedItems: z.array(text(150)).max(3).catch([]).default([]),
  coins: z.object({ cp: int(0, 10_000_000, 0), sp: int(0, 10_000_000, 0), ep: int(0, 10_000_000, 0), gp: int(0, 10_000_000, 0), pp: int(0, 10_000_000, 0) }).prefault({}),
  spellcasting: z
    .object({
      className: text(100),
      ability: z.enum([...ABILITIES, 'none']).catch('none').default('none'),
      slots: z
        .array(z.object({ total: int(0, 20, 0), used: int(0, 20, 0) }))
        .length(9)
        .catch(Array.from({ length: 9 }, () => ({ total: 0, used: 0 })))
        .default(Array.from({ length: 9 }, () => ({ total: 0, used: 0 }))),
      spells: z.array(sheetSpellSchema).max(300).catch([]).default([]),
      /** Zauber, auf den sich der Charakter gerade konzentriert (null = keiner) */
      concentration: z.object({ name: text(150), slug: z.string().max(120).nullable().catch(null).default(null) }).nullable().catch(null).default(null),
    })
    .prefault({}),
  /** Ressourcen wie Ki, Kampfrausch oder eigene (zurückgesetzt bei kurzer/langer Rast oder nie) */
  resources: z
    .array(z.object({ rid: rid(), name: text(60), max: int(0, 999, 1), used: int(0, 999, 0), reset: z.enum(['short', 'long', 'none']).catch('long').default('long') }))
    .max(30)
    .catch([])
    .default([]),
  /** Verbrauchte Ladungen magischer Gegenstände; rid = MagicItem.id, ohne Eintrag ist der Gegenstand voll */
  itemCharges: z.array(z.object({ rid: z.string().min(1).max(64), used: int(0, 99, 0) })).max(100).catch([]).default([]),
  companions: z.array(companionSchema).max(10).catch([]).default([]),
  wildShape: wildShapeSchema.catch(() => wildShapeSchema.parse({})).prefault({}),
  /** Verschossene Munition seit dem letzten Einsammeln (Name → Anzahl) */
  ammoSpent: z.array(z.object({ name: text(150), count: int(0, 9999, 0) })).max(20).catch([]).default([]),
  portrait: image(),
  symbol: image(),
  symbolName: text(100),
}).transform((sheet) => {
  // „Nächste Stufe“ wird immer aus der Stufe berechnet (0 = Höchststufe erreicht)
  sheet.identity.xpNext = xpForNextLevel(sheet.identity.level) ?? 0;
  fillRowIds(sheet, null);
  return sheet;
});

interface RowLists {
  inventory: { rid?: string }[];
  extraEquipment: { rid?: string }[];
  attacks: { rid?: string }[];
  resources: { rid?: string }[];
  companions: { rid?: string }[];
  spellcasting: { spells: { rid?: string }[] };
}

/**
 * Zeilen ohne (oder mit doppelter) Kennung bekommen eine. Beim Lesen (make = null) hängt sie nur von den gespeicherten
 * Daten ab, damit alle denselben Bogen gleich sehen; neue Zeilen im Browser bekommen eine zufällige.
 * Die Zeilenobjekte werden nicht verändert, sondern ersetzt.
 */
export function fillRowIds(sheet: RowLists, make: (() => string) | null) {
  const fill = <T extends { rid?: string }>(rows: T[]): T[] => {
    const seen = new Set<string>();
    if (rows.every((r) => r.rid && !seen.has(r.rid) && seen.add(r.rid))) return rows;
    const used = new Set(rows.map((r) => r.rid));
    seen.clear();
    return rows.map((r, i) => {
      if (r.rid && !seen.has(r.rid)) {
        seen.add(r.rid);
        return r;
      }
      let n = i;
      while (!make && used.has(`r${n}`)) n++;
      const id = make ? make() : `r${n}`;
      used.add(id);
      return { ...r, rid: id };
    });
  };
  sheet.inventory = fill(sheet.inventory);
  sheet.extraEquipment = fill(sheet.extraEquipment);
  sheet.attacks = fill(sheet.attacks);
  sheet.resources = fill(sheet.resources);
  sheet.companions = fill(sheet.companions);
  const spells = fill(sheet.spellcasting.spells);
  if (spells !== sheet.spellcasting.spells) sheet.spellcasting = { ...sheet.spellcasting, spells };
}

export type CharacterSheet = z.infer<typeof characterSheetSchema>;
export type SheetAttack = z.infer<typeof attackSchema>;
export type SheetItem = z.infer<typeof itemSchema>;
export type SheetSpell = z.infer<typeof sheetSpellSchema>;
export type SheetCompanion = z.infer<typeof companionSchema>;
export type BeastAttack = z.infer<typeof beastAttackSchema>;
export type WildShapeState = z.infer<typeof wildShapeSchema>;

/** Leerer Bogen mit allen Standardwerten */
export const emptyCharacterSheet = (): CharacterSheet => characterSheetSchema.parse({});

export const createCharacterSchema = z.object({
  name: z.string().trim().max(100).optional(),
  /** Geschichte, in der der Charakter mitspielt (Assistent) */
  storyId: z.string().min(1).max(64).nullable().optional(),
});

/** Strenge Prüfung für PUT: Objekt muss parsebar sein; unbekannte Felder werden verworfen. */
export const updateCharacterSchema = z.object({ data: characterSheetSchema });

/**
 * PUT mit Ausgangsstand: nur die geänderten Abschnitte des Bogens, in base so, wie sie vor den eigenen Änderungen
 * waren. Der Server führt sie mit dem aktuellen Stand zusammen. Ohne base ersetzt data den ganzen Bogen.
 */
export const mergeCharacterSchema = z.object({ data: z.record(z.string(), z.unknown()), base: z.record(z.string(), z.unknown()) });

/** Eigene Änderungen (base → mine) auf einen anderen Stand übertragen */
export function mergeSheets(base: CharacterSheet, mine: CharacterSheet, theirs: CharacterSheet): CharacterSheet {
  const s = merge3(base, mine, theirs) as CharacterSheet;
  // Obergrenzen des Schemas: sonst würde eine zu lange Liste beim Prüfen ganz verworfen
  return characterSheetSchema.parse({
    ...s,
    inventory: s.inventory.slice(0, 300),
    extraEquipment: s.extraEquipment.slice(0, 300),
    attacks: s.attacks.slice(0, 50),
    resources: s.resources.slice(0, 30),
    companions: s.companions.slice(0, 10),
    itemCharges: s.itemCharges.slice(0, 100),
    spellcasting: { ...s.spellcasting, spells: s.spellcasting.spells.slice(0, 300) },
    personality: cutTexts(s.personality),
    features: cutTexts(s.features),
  });
}
const cutTexts = <T extends Record<string, string>>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.slice(0, 20000)])) as T;

export type SheetPatch = { data: Partial<CharacterSheet>; base: Partial<CharacterSheet> };

/** Geänderte Abschnitte zwischen zwei Ständen (null = nichts geändert) */
export function sheetPatch(base: CharacterSheet, mine: CharacterSheet): SheetPatch | null {
  const keys = (Object.keys(mine) as (keyof CharacterSheet)[]).filter((k) => !deepEqual(base[k], mine[k]));
  if (!keys.length) return null;
  const pick = (s: CharacterSheet) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<CharacterSheet>;
  return { data: pick(mine), base: pick(base) };
}

/** Änderungen eines Browsers auf den gespeicherten Stand anwenden */
export function applySheetPatch(current: CharacterSheet, patch: { data: object; base: object }): CharacterSheet {
  return mergeSheets(characterSheetSchema.parse({ ...current, ...patch.base }), characterSheetSchema.parse({ ...current, ...patch.data }), current);
}

export interface CharacterSummaryDto {
  id: string;
  name: string;
  classLevel: string;
  race: string;
  level: number;
  updatedAt: string;
  createdAt: string;
  owner?: { id: string; username: string };
  /** Zugeordnete Geschichte */
  story?: { id: string; name: string } | null;
}

export interface CharacterDto extends CharacterSummaryDto {
  data: CharacterSheet;
  /** Besitzer oder Mitbearbeiter */
  canEdit: boolean;
  /** Besitzer, Dungeon Master oder Admin: Mitbearbeiter und Geschichte ändern */
  canManageSettings: boolean;
  /** Betrachter ist Besitzer (löschen/duplizieren) */
  isOwner: boolean;
  /** Lebensstile mit täglichen Kosten (aus der zugeordneten Geschichte, sonst Standardwerte) */
  lifestyles: Lifestyle[];
  /** Auswahllisten für Sprachen und Werkzeuge & andere (Geschichte bzw. Standardwerte) */
  languages: string[];
  tools: string[];
  /** Götter für „Glaube / Gottheit“ (Geschichte bzw. alle aus dem Wiki) */
  gods: string[];
  /** Dungeon Master der Geschichte des Bogens (darf Meilenstein-Aufstiege freigeben) */
  isStoryDm: boolean;
  /** Vom DM freigegebene Zielstufe für einen Meilenstein-Aufstieg (null = keine) */
  milestoneLevel: number | null;
  /** Erlaubte Quellen der Geschichte des Bogens (null = alle) */
  sources: string[] | null;
  /** Stufenaufstieg der Geschichte (ohne Geschichte: Erfahrungspunkte) */
  advancement: Advancement;
}

/** Einstellungen eines Bogens: Mitbearbeiter und Geschichte */
export const characterSettingsSchema = z.object({
  storyId: z.string().min(1).max(64).nullable(),
  editorIds: z.array(z.string().min(1).max(64)).max(50),
});
export type CharacterSettingsInput = z.infer<typeof characterSettingsSchema>;

export interface CharacterSettingsDto {
  storyId: string | null;
  editors: { id: string; username: string }[];
  /** Auswahlmöglichkeiten: Geschichten (nicht archiviert) und Benutzer (ohne Besitzer) */
  options: { stories: { id: string; name: string }[]; users: { id: string; username: string }[] };
}

// ---------------------------------------------------------------- Berechnungen

export const abilityModifier = (score: number) => Math.floor((score - 10) / 2);

export const proficiencyBonusForLevel = (level: number) => Math.ceil(Math.max(1, Math.min(20, level)) / 4) + 1;

export function proficiencyBonus(sheet: CharacterSheet): number {
  return sheet.proficiencyBonusOverride ?? proficiencyBonusForLevel(sheet.identity.level);
}

export const formatModifier = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

export function savingThrowBonus(sheet: CharacterSheet, ability: Ability): number {
  return abilityModifier(sheet.abilities[ability]) + (sheet.savingThrows[ability] ? proficiencyBonus(sheet) : 0);
}

export function skillBonus(sheet: CharacterSheet, skill: SkillKey): number {
  const ability = SKILLS.find(([k]) => k === skill)![1];
  return abilityModifier(sheet.abilities[ability]) + sheet.skills[skill] * proficiencyBonus(sheet);
}

export const passivePerception = (sheet: CharacterSheet) => 10 + skillBonus(sheet, 'perception');

export const initiative = (sheet: CharacterSheet) => abilityModifier(sheet.abilities.dex) + sheet.combat.initiativeBonus;

export function attackBonus(sheet: CharacterSheet, attack: SheetAttack): number {
  const mod = attack.ability === 'none' ? 0 : abilityModifier(sheet.abilities[attack.ability]);
  return mod + (attack.proficient ? proficiencyBonus(sheet) : 0) + attack.bonus;
}

export function spellSaveDc(sheet: CharacterSheet): number | null {
  const a = sheet.spellcasting.ability;
  return a === 'none' ? null : 8 + proficiencyBonus(sheet) + abilityModifier(sheet.abilities[a]);
}

export function spellAttackBonus(sheet: CharacterSheet): number | null {
  const a = sheet.spellcasting.ability;
  return a === 'none' ? null : proficiencyBonus(sheet) + abilityModifier(sheet.abilities[a]);
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Sprungweiten in Metern (wie im Bogen: 1 Fuß = 0,3 m) */
export function jumps(sheet: CharacterSheet) {
  const str = sheet.abilities.str;
  const strMod = abilityModifier(str);
  const high = Math.max(0, (strMod + 3) * 0.3);
  const long = str * 0.3;
  return {
    highStanding: round(high / 2),
    highRunning: round(high),
    longStanding: round(long / 2),
    longRunning: round(long),
  };
}

/** Gewicht der Münzen: 50 Münzen = 1 lb */
export const coinWeight = (sheet: CharacterSheet) =>
  (sheet.coins.cp + sheet.coins.sp + sheet.coins.ep + sheet.coins.gp + sheet.coins.pp) / 50;

export const itemsWeight = (items: SheetItem[]) => round(items.reduce((s, i) => s + i.qty * i.weight, 0));

/** Last; `extraWeight` = weiteres Gewicht außerhalb des Bogens (z. B. magische Gegenstände des Charakters) */
export function carrying(sheet: CharacterSheet, extraWeight = 0) {
  const str = sheet.abilities.str;
  const total = round(itemsWeight(sheet.inventory) + itemsWeight(sheet.extraEquipment) + coinWeight(sheet) + extraWeight);
  return {
    total,
    extra: round(extraWeight),
    encumberedFrom: str * 5 + 1,
    encumberedTo: str * 10,
    heavyFrom: str * 10 + 1,
    heavyTo: str * 15,
    maxPushDrag: str * 30,
    state: total > str * 10 ? 'heavy' : total > str * 5 ? 'encumbered' : 'normal',
  } as const;
}

// ---------------------------------------------------------------- Export / Import (nur Admin)

export const CHARACTER_EXPORT_FORMAT = 'zauberbuch-characters';

export interface CharacterExportEntry {
  /** Benutzername des Besitzers */
  owner: string;
  name: string;
  createdAt?: string;
  data: CharacterSheet;
  /** Name der zugeordneten Geschichte (Zuordnung beim Import über den Namen) */
  story?: string | null;
  /** Benutzernamen der Mitbearbeiter */
  editors?: string[];
}

export interface CharacterExportFile {
  format: typeof CHARACTER_EXPORT_FORMAT;
  version: 1;
  exportedAt: string;
  characters: CharacterExportEntry[];
}

export const characterImportSchema = z.object({
  characters: z.array(z.unknown()).min(1).max(2000),
  /** Ziel für Bögen, deren Besitzer es nicht (mehr) gibt; null = solche Bögen überspringen */
  fallbackOwnerId: z.string().min(1).max(100).nullable().optional().default(null),
  duplicates: z.enum(['skip', 'create']).optional().default('skip'),
});

export type CharacterImportStatus = 'new' | 'duplicate' | 'no_owner' | 'invalid';

export interface CharacterImportPreviewItem {
  index: number;
  name: string;
  owner: string | null;
  targetUser: string | null;
  status: CharacterImportStatus;
}

export interface CharacterImportPreview {
  items: CharacterImportPreviewItem[];
  summary: Record<CharacterImportStatus, number> & { total: number };
}

export interface CharacterImportResult {
  created: number;
  skipped: number;
  invalid: number;
}

/** Kategorien persönlicher Notizen im Charakterbogen */
export const NOTE_CATEGORIES = ['general', 'quest', 'npc', 'place', 'lore', 'loot', 'todo'] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export const characterNoteSchema = z.object({
  title: z.string().trim().max(150).optional().default(''),
  body: z.string().max(20000).optional().default(''),
  category: z.enum(NOTE_CATEGORIES).optional().default('general'),
  pinned: z.boolean().optional().default(false),
  /** auch für den Dungeon Master der Geschichte (und Admin) sichtbar */
  sharedWithDm: z.boolean().optional().default(false),
});
/** Ändern mit Ausgangsstand (base): gleichzeitige Änderungen anderer bleiben erhalten */
export const updateCharacterNoteSchema = characterNoteSchema.extend({ base: characterNoteSchema.optional() });
export type CharacterNoteInput = z.input<typeof characterNoteSchema>;

export interface CharacterNoteDto {
  id: string;
  title: string;
  body: string;
  category: NoteCategory;
  pinned: boolean;
  sharedWithDm: boolean;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------- Versionen

export interface CharacterVersionDto {
  id: string;
  kind: 'auto' | 'manual' | 'restore' | 'rest';
  label: string;
  createdBy: string | null;
  createdAt: string;
  /** Kurzfassung des damaligen Stands */
  summary: { name: string; classLevel: string; level: number; xp: number; hpMax: number; items: number; spells: number };
}
