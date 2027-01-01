import { describe, expect, it } from 'vitest';
import { applySpellChoice, characterSheetSchema, clampSpellChoice, emptySpellChoice, hasSpellChoice, slotsFor, spellChoiceRules, type SheetSpell, type SpellPick } from '@zauberbuch/shared';

const pick = (slug: string, level: number): SpellPick => ({ slug, level, name: slug, names: [slug, `${slug} en`] });
const rows = (...list: Partial<SheetSpell>[]) => characterSheetSchema.parse({ spellcasting: { spells: list.map((s) => ({ slug: null, ...s })) } }).spellcasting.spells;
const known = (n: number, level = 1) => rows(...Array.from({ length: n }, (_, i) => ({ name: `z${i}`, level })));

describe('Erlaubte Zauberwahl', () => {
  it('Erstellen: Barde 2 + 4, Kleriker 3 + Mod + 1, Magier 3 + 6 Zauberbuch', () => {
    expect(spellChoiceRules({ classKey: 'bard', classLevel: 1, mod: 3, slots: slotsFor('full', 1), cantrips: 2 })).toEqual({ kind: 'known', maxGrade: 1, cantrips: 2, spells: 4, prepare: 0, swap: false });
    expect(spellChoiceRules({ classKey: 'cleric', classLevel: 1, mod: 3, slots: slotsFor('full', 1), cantrips: 3 })).toMatchObject({ kind: 'prepared', cantrips: 3, spells: 4, swap: false });
    expect(spellChoiceRules({ classKey: 'wizard', classLevel: 1, mod: 2, slots: slotsFor('full', 1), cantrips: 3 })).toMatchObject({ kind: 'book', cantrips: 3, spells: 6, prepare: 3 });
  });

  it('Paladin und Waldläufer: auf Stufe 1 nichts, ab Stufe 2 Zauber ohne Zaubertricks', () => {
    for (const classKey of ['paladin', 'ranger']) expect(hasSpellChoice(spellChoiceRules({ classKey, classLevel: 1, mod: 2, slots: slotsFor('half', 1), cantrips: null }))).toBe(false);
    expect(spellChoiceRules({ classKey: 'ranger', classLevel: 2, mod: 2, slots: slotsFor('half', 2), cantrips: null })).toMatchObject({ kind: 'known', maxGrade: 1, cantrips: 0, spells: 2, swap: false });
    expect(spellChoiceRules({ classKey: 'paladin', classLevel: 2, mod: 2, slots: slotsFor('half', 2), cantrips: null })).toMatchObject({ kind: 'prepared', cantrips: 0, spells: 3 });
  });

  it('Aufstieg: füllt bis zur erlaubten Anzahl auf, Bonuszauber und leere Zeilen zählen nicht', () => {
    const sheetSpells = [...known(4), ...rows({ name: 'Volkszauber', level: 1, extra: true }, { name: '', level: 1 }, { name: 'Licht', level: 0 })];
    const r = spellChoiceRules({ classKey: 'bard', classLevel: 3, mod: 3, slots: slotsFor('full', 3), cantrips: 2, cantripsBefore: 2, sheetSpells });
    expect(r).toMatchObject({ maxGrade: 2, cantrips: 1, spells: 2, swap: true });
    // schon mehr als erlaubt: nichts Neues, aber Austausch bleibt möglich
    expect(spellChoiceRules({ classKey: 'bard', classLevel: 3, mod: 3, slots: slotsFor('full', 3), cantrips: 2, sheetSpells: known(9) })).toMatchObject({ spells: 0, swap: true });
  });

  it('Vorbereitende Klassen zählen nur Vorbereitetes; höheres Attribut bringt mehr', () => {
    const sheetSpells = rows({ name: 'a', level: 1, prepared: true }, { name: 'b', level: 1, prepared: false });
    expect(spellChoiceRules({ classKey: 'cleric', classLevel: 4, mod: 4, slots: slotsFor('full', 4), cantrips: 4, sheetSpells }).spells).toBe(7);
  });

  it('Mehrere zauberwirkende Klassen: nur der Zuwachs der Klasse, Grad nach ihrer Klassenstufe', () => {
    const r = spellChoiceRules({ classKey: 'sorcerer', classLevel: 3, mod: 3, slots: slotsFor('full', 3), cantrips: 4, cantripsBefore: 4, sheetSpells: known(12), severalCasters: true });
    expect(r).toMatchObject({ maxGrade: 2, cantrips: 0, spells: 1 });
    // +1 Stufe und +1 Modifikator
    expect(spellChoiceRules({ classKey: 'cleric', classLevel: 4, mod: 4, modBefore: 3, slots: slotsFor('full', 4), cantrips: 4, cantripsBefore: 3, severalCasters: true })).toMatchObject({ spells: 2, cantrips: 1 });
  });

  it('Eigene Klasse: keine feste Anzahl, aber nur Grade mit Zauberplätzen', () => {
    expect(spellChoiceRules({ classKey: null, classLevel: 3, mod: 2, slots: slotsFor('third', 3), cantrips: null })).toMatchObject({ kind: 'free', maxGrade: 1, cantrips: null, spells: null });
    expect(spellChoiceRules({ classKey: null, classLevel: 2, mod: 2, slots: slotsFor('third', 2), cantrips: 0 })).toMatchObject({ maxGrade: 0, cantrips: 0, spells: 0 });
  });
});

describe('Auswahl übernehmen', () => {
  const bard = (sheetSpells: SheetSpell[] = [], level = 1) => spellChoiceRules({ classKey: 'bard', classLevel: level, mod: 3, slots: slotsFor('full', level), cantrips: 2, sheetSpells });

  it('kürzt auf die erlaubte Anzahl und lässt zu hohe Grade weg', () => {
    const c = clampSpellChoice(bard(), { ...emptySpellChoice(), cantrips: ['a', 'b', 'c'].map((s) => pick(s, 0)), spells: [pick('hoch', 2), ...['d', 'e', 'f', 'g', 'h'].map((s) => pick(s, 1))] });
    expect(c.cantrips.map((s) => s.slug)).toEqual(['a', 'b']);
    expect(c.spells.map((s) => s.slug)).toEqual(['d', 'e', 'f', 'g']);
  });

  it('tauscht einen bekannten Zauber gegen einen neuen und verändert die alte Liste nicht', () => {
    const before = known(5);
    const rules = bard(before, 2);
    expect(rules.spells).toBe(0);
    const after = applySpellChoice(before, rules, { ...emptySpellChoice(), spells: [pick('neu', 1), pick('zuviel', 1)], replace: before[0].rid! });
    expect(after.map((s) => s.name)).toEqual(['z1', 'z2', 'z3', 'z4', 'neu']);
    expect(after.at(-1)).toMatchObject({ prepared: true, slug: 'neu', extra: false });
    expect(before).toHaveLength(5);
  });

  it('Kleriker: ein Zauber, der schon im Bogen steht, wird vorbereitet statt doppelt eingetragen', () => {
    const before = rows({ name: 'Segnen EN', level: 1, prepared: false });
    const rules = spellChoiceRules({ classKey: 'cleric', classLevel: 1, mod: 2, slots: slotsFor('full', 1), cantrips: 3, sheetSpells: before });
    const after = applySpellChoice(before, rules, { ...emptySpellChoice(), spells: [{ slug: 'bless', level: 1, name: 'Segnen', names: ['Segnen', 'segnen en'] }] });
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ slug: 'bless', prepared: true });
  });

  it('Magier: alles kommt ins Zauberbuch, vorbereitet nur das Gewählte (neu oder schon vorhanden)', () => {
    const before = rows({ name: 'Schild', level: 1, slug: 'shield' }, { name: 'Licht', level: 0, slug: 'light' });
    const rules = spellChoiceRules({ classKey: 'wizard', classLevel: 2, mod: 1, slots: slotsFor('full', 2), cantrips: 3, sheetSpells: before });
    expect(rules).toMatchObject({ spells: 2, prepare: 3, cantrips: 2 });
    const after = applySpellChoice(before, rules, { ...emptySpellChoice(), spells: [pick('m1', 1), pick('m2', 1)], prepare: ['slug:m2', `rid:${before[0].rid}`, 'slug:weg'] });
    expect(after.map((s) => [s.slug, s.prepared])).toEqual([['shield', true], ['light', false], ['m1', false], ['m2', true]]);
  });
});
