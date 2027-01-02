import { beforeEach, describe, expect, it } from 'vitest';
import { emptyCharacterSheet, longRest, rolledRecharges, shortRest, type ChargedItem } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const wand = (o: Partial<ChargedItem> = {}): ChargedItem => ({ id: 'w', name: 'Stab', charges: 7, chargesRegain: '1d6+1', chargesReset: 'long', ...o });

describe('Selbst gewürfelte Ladungen', () => {
  it('eigener Wert ersetzt den Würfel, höchstens bis voll; feste Zahlen bleiben', () => {
    const s = emptyCharacterSheet();
    s.itemCharges = [{ rid: 'w', used: 6 }, { rid: 'fest', used: 5 }, { rid: 'kurz', used: 5 }];
    const items = [wand(), wand({ id: 'fest', chargesRegain: '2' }), wand({ id: 'kurz', chargesReset: 'short' })];
    const die = () => 1;
    expect(rolledRecharges(s, items, 'long').map((i) => i.id)).toEqual(['w', 'kurz']);
    expect(rolledRecharges(s, items, 'short').map((i) => i.id)).toEqual(['kurz']);
    expect(longRest(s, { items, die, own: { w: 5, fest: 5 } }).recharged.map((x) => x.gained)).toEqual([5, 2, 2]);
    expect(longRest(s, { items, die, own: { w: 50 } }).recharged[0].gained).toBe(6);
    expect(longRest(s, { items, die, own: { w: 0 } }).recharged[0].gained).toBe(0);
    expect(shortRest(s, [], { items, die, own: { kurz: 4 } }).recharged).toEqual([{ name: 'Stab', gained: 4 }]);
  });
});

describe('Selbst gewürfelte Werte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    return { dm, frodo, story, ch };
  }

  it('Würfelverlauf: nimmt das Gesamtergebnis, ohne Einzelwürfel und ohne Statistik', async () => {
    const { frodo, story } = await setup();
    const url = `/api/dice/stories/${story.id}`;
    const r = await frodo.agent.post(url).set(CSRF).send({ pool: { '20': 1 }, modifier: 5, mode: 'advantage', label: 'Angriff', characterName: 'Frodo', own: 23 });
    expect(r.status).toBe(201);
    expect(r.body.roll).toMatchObject({ total: 23, dice: [], expression: '1W20 + 5', mode: 'advantage' });
    for (const own of [1.5, 1000, '12']) expect((await frodo.agent.post(url).set(CSRF).send({ pool: { '20': 1 }, own })).status).toBe(400);
    for (const range of ['session', 'all']) expect((await frodo.agent.get(`${url}/stats?range=${range}`)).body.rows).toEqual([]);
    await frodo.agent.post(url).set(CSRF).send({ pool: { '20': 1 }, characterName: 'Frodo' });
    for (const range of ['session', 'all']) expect((await frodo.agent.get(`${url}/stats?range=${range}`)).body.rows).toMatchObject([{ rolls: 1, d20Rolls: 1 }]);
  });

  it('Todesrettungswurf mit eigener Augenzahl', async () => {
    const { dm, frodo, story, ch } = await setup();
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...ch.data, combat: { ...ch.data.combat, hpMax: 10, hpCurrent: 0 } } });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    const cid = (await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] })).body.encounter.combatants[0].id;
    const save = (own: number) => frodo.agent.post(`/api/combat/combatants/${cid}/death-save`).set(CSRF).send({ action: 'roll', own });
    for (const own of [0, 21]) expect((await save(own)).status).toBe(400);
    expect((await save(1)).body.notices[0]).toMatchObject({ roll: 1, failures: 2 });
    expect(await prisma.diceRoll.findFirst({ where: { label: 'Todesrettungswurf' } })).toMatchObject({ total: 1, dice: '[]' });
    expect(await prisma.diceStat.count()).toBe(0);
    expect((await save(20)).body.notices[0]).toMatchObject({ result: 'revived' });
  });

  it('Rettungswurf: auf Wunsch würfelt der DM für Monster selbst', async () => {
    const { dm, story } = await setup();
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Halle' })).body.encounter;
    const ork = (await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', count: 1, hpMax: 15 })).body.encounter.combatants[0];
    const ask = async (more: object) => (await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request`).set(CSRF).send({ ability: 'dex', dc: 12, combatantIds: [ork.id], ...more })).body.encounter.saveRequest.entries[0];
    expect((await ask({})).success).not.toBeNull();
    expect(await ask({ rollMonsters: false })).toMatchObject({ total: null, success: null, canRoll: true });
    const r = await dm.agent.post(`/api/combat/encounters/${enc.id}/save-request/roll`).set(CSRF).send({ combatantId: ork.id, total: 14 });
    expect(r.body.encounter.saveRequest.entries[0]).toMatchObject({ roll: null, total: 14, success: true });
  });

  it('Gruppen-Rast: der DM trägt Ladungen je Charakter ein', async () => {
    const { dm, frodo, story, ch } = await setup();
    const item = (await dm.agent.post('/api/items').set(CSRF).send({ name: 'Stab', charges: 7, chargesRegain: '1W6+1', chargesReset: 'long', storyId: story.id, holderIds: [ch.id] })).body.item;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...ch.data, itemCharges: [{ rid: item.id, used: 7 }] } });
    const url = `/api/calendar/stories/${story.id}`;
    expect((await dm.agent.get(`${url}/rest`)).body.characters[0].chargeRolls).toEqual([{ itemId: item.id, name: 'Stab', dice: '1d6+1' }]);
    const r = await dm.agent.post(`${url}/advance`).set(CSRF).send({ hours: 8, rest: 'long', characterIds: [ch.id], charges: [{ characterId: ch.id, itemId: item.id, total: 1 }] });
    expect(r.status).toBe(200);
    // 1 ist mit 1W6+1 nicht würfelbar: es zählt wirklich der eingetragene Wert
    expect((await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data.itemCharges).toEqual([{ rid: item.id, used: 6 }]);
  });

  it('Reise: eigener W100 entscheidet über die Begegnung', async () => {
    const { dm, story } = await setup();
    const j = (await dm.agent.post(`/api/travel/stories/${story.id}`).set(CSRF).send({ name: 'Nach Bree', distance: 200, encounterChance: 50, terrain: 'forest' })).body;
    const day = (encounterRoll: number) => dm.agent.post(`/api/travel/${j.id}/day`).set(CSRF).send({ encounterRoll });
    expect((await day(51)).body.day).toMatchObject({ encounterRoll: 51, encounter: null });
    const hit = (await day(50)).body.day;
    expect(hit.encounterRoll).toBe(50);
    expect(hit.encounter).not.toBeNull();
    expect((await day(101)).status).toBe(400);
  });
});
