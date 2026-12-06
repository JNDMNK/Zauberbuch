import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Kampf: Schaden auf Charaktere, Rettungswürfe, Zug-Tracker, Boss', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${fc.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${fc.id}`).set(CSRF).send({ data: { ...full.data, abilities: { ...full.data.abilities, dex: 16 }, savingThrows: { ...full.data.savingThrows, dex: true }, combat: { ...full.data.combat, hpMax: 20, hpCurrent: 20, hpTemp: 3 } } });
    const tpl = await prisma.monsterTemplate.create({ data: { name: 'Drache', hp: 100, stats: JSON.stringify({ abilities: { dex: 10 }, saves: 'Ges +7, Wei +4' }) } });
    let enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Hort' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [fc.id] });
    enc = (await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Drache', hpMax: 100, templateId: tpl.id })).body.encounter;
    const fcomb = enc.combatants.find((c: { kind: string }) => c.kind === 'character');
    const drake = enc.combatants.find((c: { name: string }) => c.name === 'Drache');
    return { dm, frodo, sam, story, fc, enc, fcomb, drake };
  }

  it('DM wendet Schaden auf einen Spielercharakter an: temporäre TP zuerst, Bogen aktualisiert', async () => {
    const { dm, frodo, fc, fcomb } = await setup();
    expect((await frodo.agent.post(`/api/combat/combatants/${fcomb.id}/hp`).set(CSRF).send({ delta: -5 })).status).toBe(403);
    await dm.agent.post(`/api/combat/combatants/${fcomb.id}/hp`).set(CSRF).send({ delta: -5 });
    const sheet = (await frodo.agent.get(`/api/characters/${fc.id}`)).body.character.data;
    expect([sheet.combat.hpTemp, sheet.combat.hpCurrent]).toEqual([0, 18]);
    await dm.agent.post(`/api/combat/combatants/${fcomb.id}/hp`).set(CSRF).send({ delta: 10 });
    expect((await frodo.agent.get(`/api/characters/${fc.id}`)).body.character.data.combat.hpCurrent).toBe(20);
  });

  it('Rettungswurf: Monster sofort (Bonus aus dem Werteblock), Spieler würfelt selbst (Bonus aus dem Bogen), Schaden halb bei Erfolg', async () => {
    const { dm, frodo, sam, enc, fcomb, drake } = await setup();
    const r = (await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request`).set(CSRF).send({ ability: 'dex', dc: 15, label: 'Feuerball', combatantIds: [fcomb.id, drake.id] })).body.encounter;
    expect(await prisma.notification.count({ where: { type: 'save_request', userId: frodo.user.id } })).toBe(1);
    const de = r.saveRequest.entries.find((x: { combatantId: string }) => x.combatantId === drake.id);
    expect(de.bonus).toBe(7);
    expect(de.total).toBe(de.roll + 7);
    // Spieler: Monsterwerte verborgen, eigener Wurf möglich, fremder nicht
    const pv = (await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.saveRequest;
    expect(pv.entries.find((x: { combatantId: string }) => x.combatantId === drake.id)).toMatchObject({ total: null, roll: null });
    expect(pv.entries.find((x: { combatantId: string }) => x.combatantId === fcomb.id).canRoll).toBe(true);
    expect((await sam.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: fcomb.id })).status).toBe(403);
    const fr = (await frodo.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: fcomb.id })).body.encounter.saveRequest.entries.find((x: { combatantId: string }) => x.combatantId === fcomb.id);
    expect(fr.bonus).toBe(5); // GES 16 (+3) + Übung (+2)
    expect(fr.success).toBe(fr.roll + 5 >= 15);
    expect((await frodo.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: fcomb.id })).body.error.code).toBe('already_rolled');
    const after = (await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request/apply`).set(CSRF).send({ damage: 20, halfOnSuccess: true })).body.encounter;
    expect(after.saveRequest).toBeNull();
    const dragon = after.combatants.find((c: { id: string }) => c.id === drake.id);
    expect(dragon.hpCurrent).toBe(de.success ? 90 : 80);
    // selbst gewürfelt: eingetragener Gesamtwert
    await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request`).set(CSRF).send({ ability: 'con', dc: 12, combatantIds: [fcomb.id] });
    const own = (await frodo.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: fcomb.id, total: 13 })).body.encounter.saveRequest.entries[0];
    expect(own).toMatchObject({ roll: null, total: 13, success: true });
    // Flächenschaden: Würfel vorab, automatisch anwenden, sobald alle gewürfelt haben
    expect((await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request`).set(CSRF).send({ ability: 'dex', dc: 30, combatantIds: [fcomb.id, drake.id], damage: 'xyz' })).status).toBe(400);
    const fl = (await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request`).set(CSRF).send({ ability: 'dex', dc: 30, combatantIds: [fcomb.id, drake.id], damage: '2d6+1', autoApply: true })).body.encounter;
    const dmg = fl.saveRequest.damage;
    expect(dmg.rolls).toHaveLength(2);
    expect(dmg.total).toBe(dmg.rolls[0] + dmg.rolls[1] + 1);
    const before = fl.combatants.find((c: { id: string }) => c.id === drake.id).hpCurrent;
    const done = (await frodo.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: fcomb.id, total: 5 })).body.encounter;
    expect(done.saveRequest).toBeNull();
    // Taktik nur für den DM
    await dm.agent.patch(`/api/combat/combatants/${drake.id}`).set(CSRF).send({ tactics: 'flieht bei halben LP' });
    expect((await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.combatants.find((c: { id: string }) => c.id === drake.id).tactics).toBeNull();
    const after2 = (await dm.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(after2.combatants.find((c: { id: string }) => c.id === drake.id).hpCurrent).toBe(Math.max(0, before - dmg.total));
    expect(after2.combatants.find((c: { id: string }) => c.id === drake.id).tactics).toBe('flieht bei halben LP');
  });

  it('Zug-Tracker: abhaken, Bewegung beim Ziehen mitzählen, Reset zu Beginn des Zugs; legendäre Aktionen', async () => {
    const { dm, frodo, story, fc, enc, fcomb, drake } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Hort', imageUrl: url, cols: 10, rows: 10 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    await dm.agent.patch(`/api/combat/combatants/${fcomb.id}`).set(CSRF).send({ initiative: 20 });
    await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 });
    // Frodo hakt Aktion ab und zieht seine Figur 3 Felder
    await frodo.agent.post(`/api/combat/combatants/${fcomb.id}/turn-state`).set(CSRF).send({ action: true });
    const tok = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens.find((t: { characterId: string }) => t.characterId === fc.id);
    await frodo.agent.put(`/api/maps/${map.id}/tokens/${tok.id}`).set(CSRF).send({ x: tok.x + 0.3, y: tok.y });
    let e = (await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(e.combatants.find((c: { id: string }) => c.id === fcomb.id).turnState).toEqual({ action: true, bonus: false, reaction: false, moved: 4.5 });
    expect((await frodo.agent.post(`/api/combat/combatants/${drake.id}/turn-state`).set(CSRF).send({ action: true })).status).toBe(403);
    // Drache: legendäre Aktionen
    await dm.agent.patch(`/api/combat/combatants/${drake.id}`).set(CSRF).send({ legendaryMax: 3, legendaryUsed: 2, resistMax: 3, resistUsed: 1 });
    e = (await dm.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(e.combatants.find((c: { id: string }) => c.id === drake.id).legendary).toEqual({ max: 3, used: 2, resistMax: 3, resistUsed: 1 });
    expect((await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.combatants.find((c: { id: string }) => c.id === drake.id).legendary).toBeNull();
    // nächster Zug: Drache frisch (legendäre Aktionen voll), Frodo behält seinen Stand bis zu seinem Zug
    await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 });
    e = (await dm.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(e.combatants.find((c: { id: string }) => c.id === drake.id).legendary.used).toBe(0);
    await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 });
    e = (await dm.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(e.combatants.find((c: { id: string }) => c.id === fcomb.id).turnState).toEqual({ action: false, bonus: false, reaction: false, moved: 0 });
  });

  it('Gelegenheitsangriff: Figur verlässt die Reichweite eines Gegners', async () => {
    const { dm, frodo, story, fc, enc, fcomb, drake } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Hort', imageUrl: url, cols: 10, rows: 10 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });
    const tokens = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens.map(({ mine, portraitUrl, ...t }: Record<string, unknown>) => (void mine, void portraitUrl, { ...t, ...(t.characterId === fc.id ? at(4, 4) : t.combatantId === drake.id ? at(5, 4) : {}) }));
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ tokens });
    const ft = tokens.find((t: { characterId?: string }) => t.characterId === fc.id);
    // innerhalb der Reichweite bleiben: kein Hinweis
    expect((await frodo.agent.put(`/api/maps/${map.id}/tokens/${ft.id}`).set(CSRF).send(at(4, 5))).body.opportunity).toEqual([]);
    // wegziehen
    const r = await frodo.agent.put(`/api/maps/${map.id}/tokens/${ft.id}`).set(CSRF).send(at(1, 5));
    expect(r.body.opportunity).toEqual([{ tokenId: expect.any(String), name: 'Drache' }]);
    // Reaktion schon verbraucht: kein Hinweis
    await frodo.agent.put(`/api/maps/${map.id}/tokens/${ft.id}`).set(CSRF).send(at(4, 4));
    await dm.agent.post(`/api/combat/combatants/${drake.id}/turn-state`).set(CSRF).send({ reaction: true });
    expect((await frodo.agent.put(`/api/maps/${map.id}/tokens/${ft.id}`).set(CSRF).send(at(1, 1))).body.opportunity).toEqual([]);
    void fcomb;
  });
});
