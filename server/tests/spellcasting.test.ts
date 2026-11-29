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
