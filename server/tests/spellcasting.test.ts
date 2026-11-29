import { describe, expect, it } from 'vitest';
import { castSpell, characterSheetSchema, longRest, lowestFreeSlot, type CharacterSheet } from '@zauberbuch/shared';

const sheet = (): CharacterSheet => {
  const s = characterSheetSchema.parse({});
  s.spellcasting.slots[0] = { total: 2, used: 0 };
  s.spellcasting.slots[1] = { total: 1, used: 1 };
  s.spellcasting.slots[2] = { total: 1, used: 0 };
  return s;
};

describe('Zauber wirken', () => {
  it('verbraucht den gewählten Platz und prüft Grad und freie Plätze', () => {
    const s = sheet();
    expect(lowestFreeSlot(s, 1)).toBe(1);
    expect(lowestFreeSlot(s, 2)).toBe(3); // Grad 2 ist verbraucht
    expect(lowestFreeSlot(s, 4)).toBeNull();
    const r = castSpell(s, { name: 'Magisches Geschoss', slug: 'magic-missile', level: 1, slotLevel: 1, concentration: false });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r.sheet.spellcasting.slots[0].used).toBe(1);
    expect(s.spellcasting.slots[0].used).toBe(0); // unverändert
    expect(castSpell(s, { name: 'x', slug: null, level: 2, slotLevel: 1, concentration: false })).toEqual({ error: 'slot_too_low' });
    expect(castSpell(s, { name: 'x', slug: null, level: 2, slotLevel: 2, concentration: false })).toEqual({ error: 'no_slot_left' });
  });

  it('Konzentration: setzt sie, ersetzt eine bestehende; Ritual/Zaubertrick ohne Platz; lange Rast beendet sie', () => {
    const s = sheet();
    const a = castSpell(s, { name: 'Segnen', slug: 'bless', level: 1, slotLevel: 1, concentration: true });
    if ('error' in a) throw new Error();
    expect(a.sheet.spellcasting.concentration).toEqual({ name: 'Segnen', slug: 'bless' });
    expect(a.endedConcentration).toBeNull();
    const b = castSpell(a.sheet, { name: 'Magie entdecken', slug: 'detect-magic', level: 1, slotLevel: null, concentration: true });
    if ('error' in b) throw new Error();
    expect(b.endedConcentration).toBe('Segnen');
    expect(b.sheet.spellcasting.slots[0].used).toBe(1); // Ritual: kein weiterer Platz
    expect(longRest(b.sheet).sheet.spellcasting.concentration).toBeNull();
    // ältere Bögen ohne Feld
    expect(characterSheetSchema.parse({ spellcasting: { slots: s.spellcasting.slots } }).spellcasting.concentration).toBeNull();
  });
});

describe('Zauberangriff und Schaden', () => {
  it('erkennt Zauberangriffe in DE/EN', async () => {
    const { spellAttackKind } = await import('@zauberbuch/shared');
    expect(spellAttackKind(['Du führst einen Fernkampf-Zauberangriff gegen das Ziel aus.'])).toBe('ranged');
    expect(spellAttackKind([null, 'Make a ranged spell attack against the target.'])).toBe('ranged');
    expect(spellAttackKind(['Führe einen Nahkampf-Zauberangriff aus.'])).toBe('melee');
    expect(spellAttackKind(['Jede Kreatur muss einen Geschicklichkeitsrettungswurf ablegen.'])).toBeNull();
  });

  it('Schaden: Bonus „mod“, Hochstufen, Zaubertrick-Skalierung, kritischer Treffer', async () => {
    const { spellDamageRoll, parseDamageDice, upcastDice } = await import('@zauberbuch/shared');
    expect(parseDamageDice('1W4+mod')).toEqual({ dice: { count: 1, sides: 4 }, bonus: 'mod' });
    expect(parseDamageDice('Unsinn')).toBeNull();
    expect(upcastDice('Wirkst du diesen Zauber mit einem Platz des 2. Grades oder höher, steigt der Schaden um 1W6 für jeden Grad über dem 1.')).toEqual({ count: 1, sides: 6 });
    expect(upcastDice('the damage increases by 1d8 for each slot level above 1st.')).toEqual({ count: 1, sides: 8 });
    // Lenkendes Geschoss 4W6, Platz Grad 3 → +2W6
    expect(spellDamageRoll({ dice: '4d6', level: 1, slotLevel: 3, characterLevel: 5, abilityMod: 3, higherLevels: 'increases by 1d6 for each slot level above 1st' })).toMatchObject({ pool: { '6': 6 }, modifier: 0, expression: '6d6' });
    // Feuerpfeil 1W10 auf Stufe 11 → 3W10, kritisch → 6W10
    expect(spellDamageRoll({ dice: '1d10', level: 0, slotLevel: null, characterLevel: 11, abilityMod: 3, crit: true })?.pool).toEqual({ '10': 6 });
    expect(spellDamageRoll({ dice: '1d4+mod', level: 1, slotLevel: 1, characterLevel: 1, abilityMod: 3 })).toMatchObject({ pool: { '4': 1 }, modifier: 3, expression: '1d4 + 3' });
  });
});

describe('Vorbereitete und bekannte Zauber', () => {
  it('nach SRD je Klasse', async () => {
    const { spellPreparation } = await import('@zauberbuch/shared');
    expect(spellPreparation('cleric', 5, 3)).toEqual({ kind: 'prepared', max: 8 });
    expect(spellPreparation('wizard', 1, -1)).toEqual({ kind: 'prepared', max: 1 });
    expect(spellPreparation('paladin', 5, 2)).toEqual({ kind: 'prepared', max: 4 });
    expect(spellPreparation('paladin', 1, 2)).toBeNull();
    expect(spellPreparation('bard', 3, 4)).toEqual({ kind: 'known', max: 6 });
    expect(spellPreparation('warlock', 20, 5)).toEqual({ kind: 'known', max: 15 });
    expect(spellPreparation('fighter', 5, 3)).toBeNull();
  });
});
