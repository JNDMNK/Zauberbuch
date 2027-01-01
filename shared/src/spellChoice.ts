import type { SheetSpell } from './character';
import { spellPreparation } from './spellcasting';

/**
 * Zauber beim Erstellen und beim Stufenaufstieg wählen: wie viele Zaubertricks und Zauber bis zu welchem Grad erlaubt
 * sind (SRD 5.1) und wie die Auswahl in die Zauberliste des Bogens kommt.
 *
 * known = Barde, Zauberer, Hexenmeister, Waldläufer (bekannte Zauber) · prepared = Kleriker, Druide, Paladin,
 * Magieschmied (bereiten aus der ganzen Klassenliste vor) · book = Magier (Zauberbuch, daraus vorbereitet) ·
 * free = eigene Klasse ohne hinterlegte Anzahl
 */
export type SpellChoiceKind = 'known' | 'prepared' | 'book' | 'free';

export interface SpellChoiceRules {
  kind: SpellChoiceKind;
  /** Höchster wählbarer Zaubergrad (0 = noch keine Zauber ab Grad 1) */
  maxGrade: number;
  /** Noch wählbare Zaubertricks bzw. Zauber ab Grad 1; null = keine feste Anzahl */
  cantrips: number | null;
  spells: number | null;
  /** Nur Zauberbuch: so viele Zauber daraus dürfen zusätzlich vorbereitet werden */
  prepare: number;
  /** Beim Aufstieg darf ein bekannter Zauber gegen einen anderen getauscht werden */
  swap: boolean;
}

export interface SpellPick {
  slug: string;
  level: number;
  /** Name im Bogen (Sprache der Oberfläche) */
  name: string;
  /** Alle Namen, um einen von Hand eingetragenen Zauber wiederzuerkennen */
  names: string[];
}

export interface SpellChoice {
  cantrips: SpellPick[];
  spells: SpellPick[];
  /** Zauberbuch: vorzubereitende Zauber – `slug:…` (neu gewählt) oder `rid:…` (steht schon im Bogen) */
  prepare: string[];
  /** Zeile (rid) des bekannten Zaubers, der ersetzt wird */
  replace: string | null;
}

export const emptySpellChoice = (): SpellChoice => ({ cantrips: [], spells: [], prepare: [], replace: null });

const lower = (s: string) => s.trim().toLocaleLowerCase('de');
/** Zeilen, die gegen die erlaubte Anzahl zählen (Bonuszauber und leere Zeilen nicht) */
const counted = (spells: SheetSpell[]) => spells.filter((s) => s.name.trim() && !s.extra);

/** Steht der Zauber schon im Bogen? (verknüpft oder unter einem seiner Namen) */
export const findSheetSpell = (spells: SheetSpell[], pick: Pick<SpellPick, 'slug' | 'names'>) =>
  spells.find((s) => (s.slug ? s.slug === pick.slug : !!s.name.trim() && pick.names.some((n) => lower(n) === lower(s.name))));

export function spellChoiceRules(o: {
  /** SRD-Klasse, deren Anzahl gilt (null = eigene Klasse) */
  classKey: string | null;
  /** neue Klassenstufe */
  classLevel: number;
  /** Modifikator des Zauberattributs nach bzw. vor dem Aufstieg */
  mod: number;
  modBefore?: number;
  /** Zauberplätze dieser Klasse allein auf ihrer Stufe (Multiclassing: Grade richten sich nach der Klassenstufe) */
  slots: number[] | null;
  /** Zaubertricks laut Klassentabelle auf der neuen und der vorigen Stufe (null = nicht hinterlegt) */
  cantrips: number | null;
  cantripsBefore?: number | null;
  /** Zauber, die schon im Bogen stehen */
  sheetSpells?: SheetSpell[];
  /** Mehrere zauberwirkende Klassen: Zauber im Bogen gehören keiner bestimmten, es zählt nur der Zuwachs */
  severalCasters?: boolean;
}): SpellChoiceRules {
  const rows = counted(o.sheetSpells ?? []);
  const leveled = rows.filter((s) => s.level > 0);
  const left = (max: number, before: number, have: number) => Math.max(0, o.severalCasters ? max - before : max - have);

  const maxGrade = (o.slots ?? []).reduce((top, n, i) => (n > 0 ? i + 1 : top), 0);
  const prep = spellPreparation(o.classKey, o.classLevel, o.mod);
  const prepMax = prep?.max ?? 0;
  const prepBefore = spellPreparation(o.classKey, o.classLevel - 1, o.modBefore ?? o.mod)?.max ?? 0;
  // SRD-Klassen ohne Zaubertricks (Paladin, Waldläufer) haben keine Angabe
  const cantrips = o.cantrips === null ? (o.classKey ? 0 : null) : left(o.cantrips, o.cantripsBefore ?? 0, rows.length - leveled.length);
  const base = { maxGrade, cantrips, prepare: 0, swap: false };

  if (!o.classKey) return { ...base, kind: 'free', spells: maxGrade ? null : 0 };
  if (o.classKey === 'wizard') {
    return { ...base, kind: 'book', spells: o.classLevel <= 1 ? 6 : 2, prepare: left(prepMax, prepBefore, leveled.filter((s) => s.prepared).length) };
  }
  if (prep?.kind === 'known') {
    return { ...base, kind: 'known', spells: maxGrade ? left(prepMax, prepBefore, leveled.length) : 0, swap: maxGrade > 0 && o.classLevel > 1 && leveled.length > 0 };
  }
  return { ...base, kind: 'prepared', spells: maxGrade ? left(prepMax, prepBefore, leveled.filter((s) => s.prepared).length) : 0 };
}

/** Gibt es überhaupt etwas zu wählen? */
export const hasSpellChoice = (r: SpellChoiceRules) => r.cantrips !== 0 || r.spells !== 0 || r.prepare > 0 || r.swap;

/** Erlaubte Anzahl Zauber ab Grad 1, mit Austausch einer mehr (null = keine feste Anzahl) */
export const spellLimit = (r: SpellChoiceRules, choice: Pick<SpellChoice, 'replace'>) => (r.spells === null ? null : r.spells + (r.swap && choice.replace ? 1 : 0));

/** Auswahl an die Regeln anpassen, z. B. wenn sich danach Attributswerte oder die Klasse geändert haben */
export function clampSpellChoice(rules: SpellChoiceRules, choice: SpellChoice): SpellChoice {
  const replace = rules.swap ? choice.replace : null;
  const cut = (list: SpellPick[], max: number | null) => (max === null ? list : list.slice(0, max));
  const spells = cut(choice.spells.filter((s) => s.level >= 1 && s.level <= rules.maxGrade), spellLimit(rules, { replace }));
  return {
    cantrips: cut(choice.cantrips.filter((s) => s.level === 0), rules.cantrips),
    spells,
    prepare: choice.prepare.filter((k) => !k.startsWith('slug:') || spells.some((s) => `slug:${s.slug}` === k)).slice(0, rules.prepare),
    replace,
  };
}

/** Zauberliste des Bogens mit der Auswahl; die übergebene Liste bleibt unverändert */
export function applySpellChoice(spells: SheetSpell[], rules: SpellChoiceRules, raw: SpellChoice): SheetSpell[] {
  const choice = clampSpellChoice(rules, raw);
  let out = choice.replace ? spells.filter((s) => s.rid !== choice.replace) : [...spells];
  for (const p of [...choice.cantrips, ...choice.spells]) {
    // Bekannte Zauber sind immer wirkbar; aus dem Zauberbuch nur die ausgewählten
    const prepared = p.level > 0 && (rules.kind !== 'book' || choice.prepare.includes(`slug:${p.slug}`));
    const known = findSheetSpell(out, p);
    if (known) out = out.map((s) => (s === known ? { ...s, slug: p.slug, prepared: s.prepared || prepared } : s));
    else out.push({ level: p.level, name: p.name.slice(0, 150), slug: p.slug, prepared, extra: false });
  }
  return out.map((s) => (s.rid && choice.prepare.includes(`rid:${s.rid}`) ? { ...s, prepared: true } : s)).slice(0, 300);
}
