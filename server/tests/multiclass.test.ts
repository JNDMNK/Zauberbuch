import { describe, expect, it } from 'vitest';
import { classKey, formatClassLevels, formatHitDicePool, meetsPrereq, multiclassSlots, parseClassLevels, parseHitDicePool, slotsFor } from '@zauberbuch/shared';

const abilities = (o: Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>) => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...o });

describe('Multiclassing', () => {
  it('liest und schreibt „Klasse & Stufe“', () => {
    expect(parseClassLevels('Kleriker (Domäne des Lebens) 3 / Magier 2', 5)).toEqual([
      { label: 'Kleriker (Domäne des Lebens)', level: 3 },
      { label: 'Magier', level: 2 },
    ]);
    expect(parseClassLevels('Magier', 4)).toEqual([{ label: 'Magier', level: 4 }]);
    expect(parseClassLevels('Kämpfer 5; Schurke 1', 6)).toHaveLength(2);
    expect(parseClassLevels('', 3)).toEqual([]);
    expect(formatClassLevels([{ label: 'Kleriker (Leben)', level: 4 }, { label: 'Magier', level: 1 }])).toBe('Kleriker (Leben) 4 / Magier 1');
  });

  it('erkennt Klassen und prüft Voraussetzungen (SRD)', () => {
    expect(classKey('Waldläufer')).toBe('ranger');
    expect(classKey(null, 'Sorcerer')).toBe('sorcerer');
    expect(classKey('Hexenkessel')).toBeNull();
    expect(meetsPrereq('fighter', abilities({ dex: 13 }))).toBe(true); // STÄ oder GES
    expect(meetsPrereq('monk', abilities({ dex: 15, wis: 12 }))).toBe(false); // GES und WEI
    expect(meetsPrereq('paladin', abilities({ str: 13, cha: 13 }))).toBe(true);
  });

  it('Trefferwürfel mehrerer Klassen', () => {
    const pool = parseHitDicePool('3W8');
    pool.set(10, (pool.get(10) ?? 0) + 1);
    expect(formatHitDicePool(pool)).toBe('1W10 + 3W8');
    expect([...parseHitDicePool('2d6 + 1W10 + 1w6')]).toEqual([[6, 3], [10, 1]]);
  });

  it('Zauberplätze: einzelne Klasse eigene Tabelle, mehrere addieren Zauberwirkerstufen, Pakt kommt hinzu', () => {
    // Paladin 5 allein: Halbzauberer aufgerundet → Stufe 3 → 4/2
    expect(multiclassSlots([{ type: 'half', level: 5 }, { type: null, level: 3 }])).toEqual(slotsFor('half', 5));
    // Paladin 5 + Magier 3: 2 + 3 = Zauberwirkerstufe 5 → 4/3/2
    expect(multiclassSlots([{ type: 'half', level: 5 }, { type: 'full', level: 3 }])?.slice(0, 3)).toEqual([4, 3, 2]);
    // Kleriker 3 + Hexenmeister 2: 4/2 + Pakt 2 Plätze 1. Grades
    expect(multiclassSlots([{ type: 'full', level: 3 }, { type: 'pact', level: 2 }])?.slice(0, 2)).toEqual([6, 2]);
    // Arkaner Betrüger 3 (Drittel) + Kämpfer: einzelne Klasse → 2 Plätze
    expect(multiclassSlots([{ type: 'third', level: 3 }])?.[0]).toBe(2);
    expect(multiclassSlots([{ type: null, level: 5 }])).toBeNull();
  });
});
