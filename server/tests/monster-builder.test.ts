import { describe, expect, it } from 'vitest';
import { CHALLENGE_RATINGS, attackText, averageDice, diceForDamage, hitDiceFor, monsterOffense, monsterStatsSchema, monsterTargets, rateMonster, type MonsterStatsInput } from '@zauberbuch/shared';

const stats = (s: MonsterStatsInput) => monsterStatsSchema.parse(s);
const rate = (ac: number, hp: number, s: MonsterStatsInput) => {
  const st = stats(s);
  return rateMonster({ ac, hp, stats: st, offense: monsterOffense(st) });
};
const pos = (cr: string) => CHALLENGE_RATINGS.indexOf(cr);

describe('Monster-Baukasten', () => {
  it('Würfel: Durchschnitt, Trefferwürfel nach Größe und KON', () => {
    expect(averageDice('8W8 + 16')).toBe(52);
    expect(averageDice('2d6-1')).toBe(6);
    expect(averageDice('kein')).toBeNull();
    expect(hitDiceFor(52, 'medium', 14, 'W')).toEqual({ text: '8W8 + 16', average: 52 });
    expect(hitDiceFor(1, 'tiny', 8).average).toBe(1);
    expect(averageDice(diceForDamage(15, 3))).toBeGreaterThanOrEqual(12);
  });

  it('Richtwerte steigen mit dem HG und ergeben als Monster wieder diesen HG', () => {
    let prev = 0;
    for (const cr of CHALLENGE_RATINGS) {
      const t = monsterTargets(cr)!;
      expect(t.hp).toBeGreaterThan(prev);
      prev = t.hp;
      expect(rateMonster({ ac: t.ac, hp: t.hp, stats: stats({}), offense: { dpr: t.dpr, attack: t.attack, dc: null } })?.cr).toBe(cr);
    }
    expect(monsterTargets('0,25')?.hp).toBe(14);
    expect(monsterTargets('abc')).toBeNull();
  });

  it('liest Schaden pro Runde, Mehrfachangriff, Aufladung und SG aus deutschen und englischen Texten', () => {
    const bite = { name: 'Biss', text: 'Nahkampfangriff: +6 zum Treffen, Reichweite 1,5 m, ein Ziel. Treffer: 8 (1W8 + 4) Stichschaden.' };
    const claw = { name: 'Klauen', text: 'Nahkampfangriff: +5 zum Treffen. Treffer: 11 (2W6 + 4) Hiebschaden.' };
    expect(monsterOffense(stats({ actions: [bite, claw] }))).toEqual({ dpr: 11, attack: 6, dc: null });
    expect(monsterOffense(stats({ actions: [{ name: 'Mehrfachangriff', text: 'Führt drei Angriffe aus: einen mit dem Biss und zwei mit den Klauen.' }, bite, claw] })).dpr).toBe(30);
    expect(monsterOffense(stats({ actions: [{ name: 'Multiattack', text: 'Makes two melee attacks.' }, { name: 'Longsword', text: '+5 to hit. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.' }] })).dpr).toBe(16);
    const breath = { name: 'Feuerodem (Aufladung 5–6)', text: 'Jede Kreatur in einem Kegel von 9 m: SG 15, 42 (12W6) Feuerschaden.' };
    expect(monsterOffense(stats({ actions: [claw, breath] }))).toEqual({ dpr: 35, attack: 5, dc: 15 });
    expect(monsterOffense(stats({}), { attack: '+4 zum Treffen', damageDice: '1d6+2' })).toEqual({ dpr: 5, attack: 4, dc: null });
  });

  it('kommt bei bekannten SRD-Monstern höchstens zwei Stufen daneben', () => {
    const hit = (name: string, bonus: number, dmg: string) => ({ name, text: `+${bonus} to hit. Hit: (${dmg}) damage.` });
    const multi = (text: string) => ({ name: 'Multiattack', text });
    const known: [string, number, number, MonsterStatsInput][] = [
      ['1/4', 15, 7, { actions: [hit('Scimitar', 4, '1d6+2')] }], // Goblin
      ['1/2', 13, 15, { actions: [hit('Greataxe', 5, '1d12+3')] }], // Ork
      ['2', 11, 59, { actions: [hit('Greatclub', 6, '2d8+4')] }], // Oger
      ['5', 15, 84, { traits: [{ name: 'Regeneration', text: 'Regains 10 hit points.' }], actions: [multi('Makes three attacks: one with its bite and two with its claws.'), hit('Bite', 7, '1d6+4'), hit('Claw', 7, '2d6+4')] }], // Troll
      ['10', 17, 178, { actions: [multi('Makes two slam attacks.'), hit('Slam', 10, '3d8+6')] }], // Steingolem
      ['17', 19, 256, { actions: [multi('Makes three attacks: one with its bite and two with its claws.'), hit('Bite', 14, '2d10+8'), hit('Claw', 14, '2d6+8'), { name: 'Fire Breath (Recharge 5-6)', text: 'Each creature in a 60-foot cone, DC 21, 63 (18d6) fire damage.' }] }], // erwachsener roter Drache
    ];
    for (const [cr, ac, hp, s] of known) expect(Math.abs(pos(rate(ac, hp, s)!.cr) - pos(cr)), `HG ${cr} → ${rate(ac, hp, s)!.cr}`).toBeLessThanOrEqual(2);
  });

  it('Resistenzen, Magieresistenz und Regeneration erhöhen die Verteidigung', () => {
    const base = rate(13, 60, {})!;
    const tough = rate(13, 60, { resistances: 'Wucht, Stich und Hieb durch nichtmagische Angriffe', traits: [{ name: 'Magieresistenz', text: 'Vorteil' }, { name: 'Regeneration', text: 'Erhält 10 TP zurück' }] })!;
    expect(pos(tough.defensive)).toBeGreaterThan(pos(base.defensive));
    expect(tough.notes).toEqual(['regeneration', 'resistances', 'magicResistance']);
    expect(rateMonster({ ac: 10, hp: null, stats: stats({}), offense: { dpr: 5, attack: null, dc: null } })).toBeNull();
  });

  it('Aktionstext ist in der Kampfhilfe anklickbar und wird wieder richtig gelesen', () => {
    const de = attackText({ name: 'Biss', kind: 'melee', bonus: 5, reach: 5, dice: '2d6+3', type: 'piercing' }, 'de', 'Stich');
    expect(de).toBe('Nahkampfangriff: +5 zum Treffen, Reichweite 1,5 m, ein Ziel. Treffer: 10 (2W6 + 3) Stichschaden.');
    expect(monsterOffense(stats({ actions: [{ name: 'Biss', text: de }] }))).toEqual({ dpr: 10, attack: 5, dc: null });
    const en = attackText({ name: 'Bow', kind: 'ranged', bonus: 4, reach: 80, longRange: 320, dice: '1d8+2', type: 'piercing' }, 'en', 'Piercing');
    expect(en).toBe('Ranged Attack: +4 to hit, range 80/320 ft., one target. Hit: 6 (1d8 + 2) piercing damage.');
  });
});
