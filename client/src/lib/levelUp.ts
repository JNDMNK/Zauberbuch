import { XP_THRESHOLDS, abilityModifier, applySpellChoice, formatHitDicePool, parseHitDicePool, slotsFor, type Ability, type CasterType, type CharacterSheet, type SpellChoice, type SpellChoiceRules, type SpellClass, type WikiLevelFeature } from '@zauberbuch/shared';
import { SPELLCASTING, type ClassEntry } from './characterWizard';

export { slotsFor } from '@zauberbuch/shared';

/** Art des Zauberwirkens der SRD-Klassen */
export const AUTO_CASTER: Record<SpellClass, CasterType> = {
  bard: 'full',
  cleric: 'full',
  druid: 'full',
  sorcerer: 'full',
  wizard: 'full',
  warlock: 'pact',
  paladin: 'half',
  ranger: 'half',
  artificer: 'halfEarly',
};

/** Gesamtzahl der Zauberplätze je Grad für eine SRD-Zauberklasse */
export function spellSlots(spellClass: SpellClass, level: number): number[] {
  return slotsFor(AUTO_CASTER[spellClass], level);
}

/** Bekannte Zaubertricks der SRD-Klassen: [ab Stufe, Anzahl] */
const AUTO_CANTRIPS: Partial<Record<SpellClass, [number, number][]>> = {
  bard: [[1, 2], [4, 3], [10, 4]],
  cleric: [[1, 3], [4, 4], [10, 5]],
  druid: [[1, 2], [4, 3], [10, 4]],
  sorcerer: [[1, 4], [4, 5], [10, 6]],
  warlock: [[1, 2], [4, 3], [10, 4]],
  wizard: [[1, 3], [4, 4], [10, 5]],
  artificer: [[1, 2], [10, 3], [14, 4]],
};
export function autoCantrips(spellClass: SpellClass, level: number): number | null {
  const steps = AUTO_CANTRIPS[spellClass];
  if (!steps) return null;
  return steps.reduce((n, [from, count]) => (level >= from ? count : n), 0);
}

/**
 * Zauberwirken einer Klasse: eigene Angaben im Wiki (Typ, Attribut, Zauberlisten) gehen vor, sonst automatisch nach
 * der am Namen erkannten SRD-Klasse. type null = zaubert nicht.
 */
export function resolveCaster(cls: ClassEntry | null, auto: SpellClass | null) {
  const type = cls?.data.casterType ?? (auto ? AUTO_CASTER[auto] : null);
  const ability: Ability | null = cls?.data.castingAbility ?? (auto ? SPELLCASTING[auto].ability : null);
  const lists: SpellClass[] = cls?.data.spellLists.length ? cls.data.spellLists : auto ? [auto] : [];
  const active = type && type !== 'none' ? type : null;
  const ownCantrips = cls?.data.cantripsKnown ?? [];
  // SRD-Klasse, deren feste Zahlen gelten (nicht, wenn die Wiki-Klasse auf eine andere Art zaubert)
  const srdKey = auto && (!cls?.data.casterType || cls.data.casterType === AUTO_CASTER[auto]) ? auto : null;
  const cantrips = (level: number): number | null =>
    ownCantrips.length ? (ownCantrips[Math.max(1, Math.min(20, level)) - 1] ?? 0) : srdKey ? autoCantrips(srdKey, level) : null;
  // Frei benannte Spalten (nur mit Namen)
  const extras = (cls?.data.extraColumns ?? []).filter((c) => c.name.trim());
  return { type: active, ability, lists, slots: (level: number) => (active ? slotsFor(active, level, cls?.data.slotTable) : null), cantrips, srdKey, extras };
}

const lower = (s: string) => s.toLocaleLowerCase('de');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text: string, name: string) => new RegExp(`(?<![\\p{L}])${escapeRe(lower(name))}(?![\\p{L}])`, 'u').test(lower(text));

/** Klasse (und Unterklasse) aus „Klasse & Stufe“ des Bogens, z. B. „Kleriker (Domäne des Lebens) 3“ */
export function detectClass(classLevel: string, classes: ClassEntry[]) {
  // deutscher oder englischer Klassenname (Bögen können in beiden Sprachen angelegt sein)
  const names = (c: ClassEntry) => [c.name, c.nameEn].filter((n): n is string => !!n?.trim());
  const longest = (c: ClassEntry) => Math.max(...names(c).map((n) => n.length));
  const cls = [...classes].sort((a, b) => longest(b) - longest(a)).find((c) => names(c).some((n) => contains(classLevel, n))) ?? null;
  const subclass = cls?.data.subclasses.find((s) => contains(classLevel, s.name)) ?? null;
  return { cls, subclass };
}

export const isAsi = (f: WikiLevelFeature) => /attributswerterhöhung|ability score improvement/i.test(f.name);

/** Durchschnittlicher Trefferpunktezuwachs (aufgerundet) eines Trefferwürfels */
export const averageHp = (die: number) => Math.floor(die / 2) + 1;

/** Trefferwürfel aus der Klasse oder aus „Trefferwürfel gesamt“ des Bogens („3W8“) */
export function hitDie(sheet: CharacterSheet, cls: ClassEntry | null): number {
  const fromClass = Number.parseInt((cls?.data.hitDie ?? '').replace(/\D/g, ''), 10);
  if (fromClass) return fromClass;
  const m = /\d*\s*[WwDd](\d+)/.exec(sheet.combat.hitDiceTotal);
  return m ? Number(m[1]) : 8;
}

export interface LevelUpPlan {
  newLevel: number;
  hpGain: number;
  /** zusätzliche TP durch höheren KON-Modifikator (rückwirkend für alle Stufen) */
  conBonus: number;
  features: { name: string; text: string; from: string }[];
  /** Klasse, die aufsteigt, und ihre neue Klassenstufe (für die Merkmalszeilen) */
  className: string;
  classLevel: number;
  /** neues „Klasse & Stufe“ (alle Klassen) */
  classLevelText: string;
  abilityIncrease: Partial<Record<Ability, number>>;
  feat: string | null;
  slots: number[] | null;
  /** Zauberwirken ergänzen, falls im Bogen noch leer (Klasse, Zauberattribut) */
  caster?: { className: string; ability: Ability } | null;
  /** Gewählte Zauber (neu, ausgetauscht, vorbereitet) */
  spells?: { rules: SpellChoiceRules; choice: SpellChoice } | null;
  die: number;
  /** Multiclassing: Übungen der neuen Klasse und Hinweise (Wahl-Übungen) */
  proficiencies?: { armor: ('light' | 'medium' | 'shields')[]; weapons: ('simple' | 'martial')[]; notes: string[] } | null;
}

/** Trefferwürfel nach dem Aufstieg: Würfel der aufsteigenden Klasse +1, „verbleibend“ ebenfalls +1 */
export function nextHitDice(sheet: CharacterSheet, die: number, newLevel: number): { total: string; current: string } {
  const pool = parseHitDicePool(sheet.combat.hitDiceTotal);
  const sum = [...pool.values()].reduce((a, b) => a + b, 0);
  // Ohne lesbare Angabe: alle bisherigen Stufen mit dem Würfel der Klasse
  if (sum === 0) pool.set(die, newLevel - 1);
  pool.set(die, (pool.get(die) ?? 0) + 1);
  const total = formatHitDicePool(pool);
  const curRaw = sheet.combat.hitDiceCurrent.trim();
  const cur = /^\s*(\d+)/.exec(curRaw);
  const totalCount = [...pool.values()].reduce((a, b) => a + b, 0);
  const curCount = curRaw === '' ? totalCount : Math.min(totalCount, (cur ? Number(cur[1]) : totalCount - 1) + 1);
  // einfache Schreibweise („3W8“) bleibt erhalten, solange es nur eine Würfelart gibt
  const current = pool.size === 1 && /[WwDd]/.test(curRaw) ? `${curCount}W${die}` : curRaw === '' && pool.size === 1 ? `${curCount}W${die}` : String(curCount);
  return { total, current };
}

/** Wendet einen Stufenaufstieg auf den Bogen an und liefert den neuen Bogen */
export function applyLevelUp(sheet: CharacterSheet, plan: LevelUpPlan): CharacterSheet {
  const s: CharacterSheet = structuredClone(sheet);
  const n = plan.newLevel;
  s.identity.level = n;
  // Ohne eingetragene Klasse bleibt das Feld leer (nur die Stufe ändert sich)
  if (plan.classLevelText.trim()) s.identity.classLevel = plan.classLevelText;

  for (const [a, v] of Object.entries(plan.abilityIncrease)) s.abilities[a as Ability] = Math.min(20, s.abilities[a as Ability] + (v ?? 0));
  const gain = Math.max(1, plan.hpGain) + plan.conBonus;
  s.combat.hpMax = Math.min(9999, s.combat.hpMax + gain);
  s.combat.hpCurrent = Math.min(s.combat.hpMax, s.combat.hpCurrent + gain);
  const hd = nextHitDice(sheet, plan.die, n);
  s.combat.hitDiceTotal = hd.total.slice(0, 30);
  s.combat.hitDiceCurrent = hd.current.slice(0, 30);

  const prefix = plan.className ? `Stufe ${n} (${plan.className} ${plan.classLevel})` : `Stufe ${n}`;
  if (plan.features.length) {
    const lines = plan.features.map((f) => `${prefix} – ${f.name.replace(/\*/g, '')}: ${f.text.replace(/\*\*?/g, '')}`);
    s.features.classFeatures = [s.features.classFeatures.trim(), ...lines].filter(Boolean).join('\n\n').slice(0, 20000);
  }
  if (plan.proficiencies) {
    for (const a of plan.proficiencies.armor) s.proficiencies.armor[a] = true;
    for (const w of plan.proficiencies.weapons) s.proficiencies.weapons[w] = true;
    if (plan.proficiencies.notes.length) s.features.classFeatures = [s.features.classFeatures.trim(), `${prefix} – Multiclassing: ${plan.proficiencies.notes.join(', ')}`].filter(Boolean).join('\n\n').slice(0, 20000);
  }
  if (plan.feat) s.features.moreFeatures = [s.features.moreFeatures.trim(), `Talent (Stufe ${n}): ${plan.feat}`].filter(Boolean).join('\n\n').slice(0, 20000);
  if (plan.slots) s.spellcasting.slots = s.spellcasting.slots.map((slot, i) => ({ total: plan.slots![i], used: Math.min(slot.used, plan.slots![i]) }));
  if (plan.caster) {
    if (!s.spellcasting.className.trim()) s.spellcasting.className = plan.caster.className.slice(0, 100);
    if (s.spellcasting.ability === 'none') s.spellcasting.ability = plan.caster.ability;
  }
  if (plan.spells) s.spellcasting.spells = applySpellChoice(s.spellcasting.spells, plan.spells.rules, plan.spells.choice);
  return s;
}

/** KON-Modifikator nach der Erhöhung minus vorher, mal neue Stufe (rückwirkende TP) */
export function conBonusFor(sheet: CharacterSheet, increase: Partial<Record<Ability, number>>, newLevel: number) {
  const before = abilityModifier(sheet.abilities.con);
  const after = abilityModifier(Math.min(20, sheet.abilities.con + (increase.con ?? 0)));
  return (after - before) * newLevel;
}

export const xpForLevel = (level: number) => XP_THRESHOLDS[Math.max(1, Math.min(20, level)) - 1];
