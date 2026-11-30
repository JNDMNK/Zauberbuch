import { describe, expect, it } from 'vitest';
import { emptyCharacterSheet, hitDicePools, longRest, parseHitDice, shortRest, suggestResources } from '@zauberbuch/shared';

const sheet = () => {
  const s = emptyCharacterSheet();
  s.identity.level = 5;
  s.identity.classLevel = 'Mönch 5';
  s.abilities.con = 14; // +2
  s.combat.hpMax = 38;
  s.combat.hpCurrent = 10;
  s.combat.hpTemp = 4;
  s.combat.hitDiceTotal = '5W8';
  s.combat.hitDiceCurrent = '3';
  s.combat.deathFailures = 2;
  s.spellcasting.slots[0] = { total: 4, used: 3 };
  s.resources = [
    { name: 'Ki', max: 5, used: 4, reset: 'short' },
    { name: 'Schriftrolle', max: 1, used: 1, reset: 'none' },
    { name: 'Tagesgebet', max: 2, used: 2, reset: 'long' },
  ];
  return s;
};

describe('Rast', () => {
  it('Trefferwürfel lesen', () => {
    expect(parseHitDice(sheet())).toEqual({ total: 5, die: 8, current: 3 });
    const s = sheet();
    s.combat.hitDiceTotal = '2d10 + 1W8';
    s.combat.hitDiceCurrent = '';
    expect(parseHitDice(s)).toEqual({ total: 3, die: 10, current: 3 });
  });

  it('kurze Rast: Trefferwürfel + KON, Ressourcen „kurz“, höchstens verfügbare Würfel', () => {
    const r = shortRest(sheet(), [6, 1, 8, 8]); // nur 3 verfügbar → 8+3+10 = 21
    expect(r.hitDiceSpent).toBe(3);
    expect(r.hpGained).toBe(21);
    expect(r.sheet.combat.hpCurrent).toBe(31);
    expect(r.sheet.combat.hitDiceCurrent).toBe('0');
    expect(r.resourcesReset).toEqual(['Ki']);
    expect(r.sheet.resources.map((x) => x.used)).toEqual([0, 1, 2]);
    expect(r.slotsRestored).toBe(false);
    expect(r.sheet.spellcasting.slots[0].used).toBe(3);
    // nie über das Maximum
    const full = sheet();
    full.combat.hpCurrent = 37;
    expect(shortRest(full, [8]).sheet.combat.hpCurrent).toBe(38);
  });

  it('kurze Rast: Hexenmeister erhalten Zauberplätze zurück', () => {
    const s = sheet();
    s.identity.classLevel = 'Hexenmeister 5';
    const r = shortRest(s, []);
    expect(r.slotsRestored).toBe(true);
    expect(r.sheet.spellcasting.slots[0].used).toBe(0);
  });

  it('lange Rast: alles zurück, halbe Trefferwürfel', () => {
    const r = longRest(sheet());
    expect(r.sheet.combat).toMatchObject({ hpCurrent: 38, hpTemp: 0, deathFailures: 0, hitDiceCurrent: '5' });
    expect(r.hitDiceRegained).toBe(2);
    expect(r.sheet.resources.map((x) => x.used)).toEqual([0, 1, 0]);
    expect(r.sheet.spellcasting.slots[0].used).toBe(0);
    // „3W8“-Schreibweise bleibt erhalten, mindestens 1 Würfel zurück
    const s = sheet();
    s.combat.hitDiceTotal = '1W8';
    s.combat.hitDiceCurrent = '0W8';
    expect(longRest(s).sheet.combat.hitDiceCurrent).toBe('1W8');
  });

  it('Klassenressourcen vorschlagen', () => {
    expect(suggestResources(sheet())).toEqual([{ key: 'ki', max: 5, reset: 'short' }]);
    const s = sheet();
    s.identity.classLevel = 'Fighter 17';
    s.identity.level = 17;
    expect(suggestResources(s)).toEqual([
      { key: 'secondWind', max: 1, reset: 'short' },
      { key: 'actionSurge', max: 2, reset: 'short' },
    ]);
    s.identity.classLevel = 'Barde 4';
    s.identity.level = 4;
    s.abilities.cha = 16;
    expect(suggestResources(s)).toEqual([{ key: 'bardicInspiration', max: 3, reset: 'long' }]);
  });

  it('gemischte Trefferwürfel (Multiclassing): je Art ausgeben und zurückbekommen', () => {
    const s = emptyCharacterSheet();
    s.identity.level = 5;
    s.abilities.con = 14; // +2
    s.combat.hpMax = 40;
    s.combat.hpCurrent = 10;
    s.combat.hitDiceTotal = '3W10 + 2W8';
    expect(hitDicePools(s)).toEqual([
      { die: 10, total: 3, current: 3 },
      { die: 8, total: 2, current: 2 },
    ]);
    // alte Angabe als Zahl: große Würfel zählen zuerst als verbleibend
    s.combat.hitDiceCurrent = '4';
    expect(hitDicePools(s).map((p) => p.current)).toEqual([3, 1]);
    s.combat.hitDiceCurrent = '';
    const r = shortRest(s, [{ die: 8, value: 5 }, { die: 8, value: 1 }, { die: 8, value: 7 }, { die: 10, value: 9 }]);
    // nur 2 W8 vorhanden → 5+2, 1+2, dann W10 9+2 = 21
    expect(r.hitDiceSpent).toBe(3);
    expect(r.sheet.combat.hpCurrent).toBe(31);
    expect(r.sheet.combat.hitDiceCurrent).toBe('2W10');
    expect(parseHitDice(r.sheet).current).toBe(2);
    // lange Rast: die Hälfte (2) zurück, große zuerst
    const l = longRest(r.sheet);
    expect(l.hitDiceRegained).toBe(2);
    expect(l.sheet.combat.hitDiceCurrent).toBe('3W10 + 1W8');
  });
});
