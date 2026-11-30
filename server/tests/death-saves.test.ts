import { beforeEach, describe, expect, it } from 'vitest';
import { applyDeathSave } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Todesrettungswürfe', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Regeln: ≥10 Erfolg, 1 = zwei Fehlschläge, 20 = 1 TP, 3 Erfolge stabil, 3 Fehlschläge tot', () => {
    expect(applyDeathSave(10, 0, 0)).toMatchObject({ successes: 1, failures: 0, result: 'success' });
    expect(applyDeathSave(9, 0, 0)).toMatchObject({ successes: 0, failures: 1, result: 'failure' });
    expect(applyDeathSave(1, 0, 0)).toMatchObject({ failures: 2, result: 'critFailure' });
    expect(applyDeathSave(1, 0, 2)).toMatchObject({ failures: 3, result: 'dead' });
    expect(applyDeathSave(20, 2, 2)).toMatchObject({ successes: 0, failures: 0, result: 'revived', revived: true });
    expect(applyDeathSave(15, 2, 1)).toMatchObject({ successes: 3, result: 'stable' });
  });

  it('Spieler würfelt selbst bei 0 TP; Ergebnis im Bogen, Würfelverlauf und Protokoll; nur DM setzt den Stand', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...full.data, combat: { ...full.data.combat, hpMax: 10, hpCurrent: 5 } } });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    const withChar = (await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] })).body.encounter;
    const cid = withChar.combatants[0].id;
    expect(withChar.combatants[0]).toMatchObject({ deathSaves: { successes: 0, failures: 0 } });
    // noch nicht bei 0 TP
    expect((await frodo.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'roll' })).body.error.code).toBe('death_save_not_down');
    const sheet = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...sheet, combat: { ...sheet.combat, hpCurrent: 0 } } });
    expect((await sam.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'roll' })).status).toBe(403);
    const r = await frodo.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'roll' });
    expect(r.status).toBe(200);
    const n = r.body.notices[0];
    expect(n).toMatchObject({ type: 'deathSave', name: 'Frodo' });
    expect(n.roll).toBeGreaterThanOrEqual(1);
    const after = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data.combat;
    expect({ s: after.deathSuccesses, f: after.deathFailures }).toEqual({ s: n.successes, f: n.failures });
    if (n.result === 'revived') expect(after.hpCurrent).toBe(1);
    expect(await prisma.diceRoll.count({ where: { label: 'Todesrettungswurf', total: n.roll } })).toBe(1);
    expect(await prisma.combatLog.count({ where: { encounterId: enc.id, kind: 'death_save' } })).toBe(1);
    // Stand setzen: nur DM
    expect((await frodo.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'set', successes: 3, failures: 0 })).status).toBe(403);
    const set = await dm.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'set', successes: 0, failures: 3 });
    expect(set.body.encounter.combatants[0].deathSaves).toEqual({ successes: 0, failures: 3 });
    expect((await frodo.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'roll' })).body.error.code).toBe('death_save_dead');
  });
});
