import { beforeEach, describe, expect, it } from 'vitest';
import {
  SRD_BEASTS,
  applyWildShapeHp,
  beastAllowed,
  characterSheetSchema,
  emptyCharacterSheet,
  recoverAmmo,
  spendAmmo,
  srdBeast,
  startWildShape,
  wildShapeLimits,
} from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

describe('Begleiter, Tiergestalt und Munition', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Tiergestalt-Grenzen nach SRD (Stufe, Zirkel des Mondes)', () => {
    expect(wildShapeLimits(1)).toBeNull();
    expect(wildShapeLimits(2)).toEqual({ maxCr: 0.25, fly: false, swim: false, hours: 1 });
    expect(wildShapeLimits(4)).toMatchObject({ maxCr: 0.5, swim: true, fly: false });
    expect(wildShapeLimits(8)).toMatchObject({ maxCr: 1, fly: true, hours: 4 });
    expect(wildShapeLimits(2, true)?.maxCr).toBe(1);
    expect(wildShapeLimits(9, true)?.maxCr).toBe(3);
    const l2 = wildShapeLimits(2)!;
    expect(beastAllowed(srdBeast('wolf')!, l2)).toBe(true);
    expect(beastAllowed(srdBeast('brown-bear')!, l2)).toBe(false);
    expect(beastAllowed(srdBeast('owl')!, l2)).toBe(false); // fliegt
    expect(new Set(SRD_BEASTS.map((b) => b.key)).size).toBe(SRD_BEASTS.length);
  });

  it('Schaden in Tiergestalt: temporäre TP, dann Gestalt, Rest auf normale TP; Anwendung wird verbraucht', () => {
    const base = emptyCharacterSheet();
    base.combat.hpMax = 20;
    base.combat.hpCurrent = 20;
    base.combat.hpTemp = 2;
    base.resources = [{ name: 'Tiergestalt', max: 2, used: 0, reset: 'short' }];
    const s = startWildShape(base, srdBeast('wolf')!, 'de');
    expect(s.wildShape).toMatchObject({ active: true, form: 'Wolf', hpMax: 11, hpCurrent: 11, ac: 13, str: 12 });
    expect(s.resources[0].used).toBe(1);
    const a = applyWildShapeHp(s, -6); // 2 temp + 4
    expect(a.sheet.combat.hpTemp).toBe(0);
    expect(a.sheet.wildShape.hpCurrent).toBe(7);
    expect(applyWildShapeHp(a.sheet, 99).sheet.wildShape.hpCurrent).toBe(11);
    const b = applyWildShapeHp(a.sheet, -10); // 7 Gestalt, 3 Rest
    expect(b.reverted).toBe(true);
    expect(b.sheet.wildShape.active).toBe(false);
    expect(b.sheet.combat.hpCurrent).toBe(17);
  });

  it('Munition: Schuss zieht ab, leer = null, Hälfte einsammeln', () => {
    const s = emptyCharacterSheet();
    s.inventory = [{ name: 'Pfeile', qty: 3, weight: 0.05, ref: null }];
    let cur = s;
    for (let i = 0; i < 3; i++) cur = spendAmmo(cur, 'pfeile')!;
    expect(cur.inventory[0].qty).toBe(0);
    expect(cur.ammoSpent).toEqual([{ name: 'Pfeile', count: 3 }]);
    expect(spendAmmo(cur, 'Pfeile')).toBeNull();
    const r = recoverAmmo(cur);
    expect(r.recovered).toEqual([{ name: 'Pfeile', count: 1 }]);
    expect(r.sheet.inventory[0].qty).toBe(1);
    expect(r.sheet.ammoSpent).toEqual([]);
    // alte Bögen ohne die neuen Felder bleiben gültig
    const old = characterSheetSchema.parse({ attacks: [{ name: 'Bogen' }] });
    expect(old.companions).toEqual([]);
    expect(old.wildShape.active).toBe(false);
    expect(old.attacks[0].ammo).toBe('');
  });

  it('Kampfhilfe: Schaden trifft zuerst die Tiergestalt, bei 0 TP Rückverwandlung mit Hinweis und Protokoll', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Wald', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Radagast', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    const sheet = startWildShape(characterSheetSchema.parse({ ...full.data, combat: { ...full.data.combat, hpMax: 15, hpCurrent: 15 } }), srdBeast('wolf')!, 'de');
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: sheet });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Lichtung' })).body.encounter;
    const withChar = (await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] })).body.encounter;
    const pc = withChar.combatants[0];
    expect(pc).toMatchObject({ wildShape: 'Wolf', hpCurrent: 11, hpMax: 11, ac: '13' });
    const hit = await dm.agent.post(`/api/combat/combatants/${pc.id}/hp`).set(CSRF).send({ delta: -5 });
    expect(hit.body.encounter.combatants[0]).toMatchObject({ wildShape: 'Wolf', hpCurrent: 6 });
    const big = await dm.agent.post(`/api/combat/combatants/${pc.id}/hp`).set(CSRF).send({ delta: -10 });
    expect(big.body.notices).toContainEqual({ type: 'wildShapeEnded', name: 'Radagast', note: 'Wolf' });
    expect(big.body.encounter.combatants[0]).toMatchObject({ wildShape: null, hpCurrent: 11, hpMax: 15 });
    const after = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data;
    expect(after.wildShape.active).toBe(false);
    expect(after.combat.hpCurrent).toBe(11);
  });
});
