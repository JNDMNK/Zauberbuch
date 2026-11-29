import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Gruppenkasse', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const mk = async (u: typeof frodo, name: string, gp: number, inventory: { name: string; qty: number; weight: number }[] = []) => {
      const c = (await u.agent.post('/api/characters').set(CSRF).send({ name, storyId: story.id })).body.character;
      await u.agent.put(`/api/characters/${c.id}`).set(CSRF).send({ data: { ...c.data, identity: { ...c.data.identity, name }, coins: { ...c.data.coins, gp }, inventory } });
      return c.id as string;
    };
    const fc = await mk(frodo, 'Frodo', 50, [{ name: 'Seil', qty: 2, weight: 5 }]);
    const sc = await mk(sam, 'Sam', 5);
    const url = `/api/party/stories/${story.id}`;
    return { dm, frodo, sam, fremd, storyId: story.id as string, fc, sc, url };
  }
  const sheet = async (u: { agent: import('supertest').Agent }, id: string) => (await u.agent.get(`/api/characters/${id}`)).body.character.data;

  it('Münzen: Beute, Einzahlen aus dem Bogen, Entnehmen, nicht ins Minus; Verlauf', async () => {
    const { dm, frodo, sam, fremd, fc, sc, url } = await setup();
    expect((await fremd.agent.get(url)).status).toBe(404);
    // Beute vom DM
    let r = await dm.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: 100, sp: 7 }, note: 'Drachenhort' });
    expect(r.body.coins).toMatchObject({ gp: 100, sp: 7 });
    // Frodo zahlt 20 GM aus seinem Bogen ein
    r = await frodo.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: 20 }, characterId: fc });
    expect(r.body.coins.gp).toBe(120);
    expect(r.body.myCharacters).toEqual([expect.objectContaining({ id: fc, coins: expect.objectContaining({ gp: 30 }) })]);
    expect((await sheet(frodo, fc)).coins.gp).toBe(30);
    // zu viel aus dem eigenen Bogen bzw. aus der Kasse
    expect((await frodo.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: 31 }, characterId: fc })).body.error.code).toBe('party_character_not_enough');
    expect((await sam.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: -500 }, characterId: sc })).body.error.code).toBe('party_not_enough');
    // fremder Charakter
    expect((await sam.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: -10 }, characterId: fc })).status).toBe(403);
    // Sam entnimmt 10 GM
    r = await sam.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: -10 }, characterId: sc });
    expect(r.body.coins.gp).toBe(110);
    expect((await sheet(sam, sc)).coins.gp).toBe(15);
    expect(r.body.log.map((l: { action: string; user: string; data: { character?: string } }) => `${l.user}:${l.action}:${l.data.character ?? ''}`)).toEqual(['sam:coins:Sam', 'frodo:coins:Frodo', 'meister:coins:']);
    expect(r.body.log[2].data).toEqual({ coins: { gp: 100, sp: 7 }, note: 'Drachenhort' });
  });

  it('aufteilen: gleichmäßig je Münzart, Rest bleibt', async () => {
    const { dm, frodo, fc, sc, url } = await setup();
    await dm.agent.post(`${url}/coins`).set(CSRF).send({ delta: { gp: 101, sp: 3 } });
    const r = await dm.agent.post(`${url}/split`).set(CSRF).send({ characterIds: [fc, sc] });
    expect(r.body.coins).toMatchObject({ gp: 1, sp: 1 });
    expect((await sheet(frodo, fc)).coins).toMatchObject({ gp: 100, sp: 1 });
    expect(r.body.log[0]).toMatchObject({ action: 'split', data: { coins: { gp: 50, sp: 1 }, characters: expect.arrayContaining(['Frodo', 'Sam']) } });
  });

  it('Gegenstände: Beute, aus dem Bogen einlagern, in den Bogen nehmen, bearbeiten, löschen', async () => {
    const { dm, frodo, sam, fc, sc, url } = await setup();
    let r = await dm.agent.post(`${url}/items`).set(CSRF).send({ name: 'Heiltrank', qty: 3, weight: 0.5, note: 'aus der Truhe' });
    expect(r.status).toBe(201);
    // Frodo lagert 1 von 2 Seilen ein
    r = await frodo.agent.post(`${url}/items`).set(CSRF).send({ characterId: fc, index: 0, qty: 1 });
    expect(r.body.items.map((i: { name: string; qty: number }) => `${i.name}×${i.qty}`)).toEqual(['Heiltrank×3', 'Seil×1']);
    expect((await sheet(frodo, fc)).inventory).toEqual([expect.objectContaining({ name: 'Seil', qty: 1 })]);
    // Sam nimmt 2 Heiltränke
    const potion = r.body.items.find((i: { name: string }) => i.name === 'Heiltrank');
    r = await sam.agent.post(`/api/party/items/${potion.id}/take`).set(CSRF).send({ characterId: sc, qty: 2 });
    expect(r.body.items.find((i: { name: string }) => i.name === 'Heiltrank').qty).toBe(1);
    expect((await sheet(sam, sc)).inventory).toEqual([expect.objectContaining({ name: 'Heiltrank', qty: 2, weight: 0.5 })]);
    // nochmal (mehr als vorhanden) → Rest, Eintrag verschwindet; im Bogen zusammengefasst
    r = await sam.agent.post(`/api/party/items/${potion.id}/take`).set(CSRF).send({ characterId: sc, qty: 5 });
    expect(r.body.items.map((i: { name: string }) => i.name)).toEqual(['Seil']);
    expect((await sheet(sam, sc)).inventory[0].qty).toBe(3);
    const rope = r.body.items[0];
    r = await frodo.agent.patch(`/api/party/items/${rope.id}`).set(CSRF).send({ note: 'für Moria' });
    expect(r.body.items[0].note).toBe('für Moria');
    r = await frodo.agent.delete(`/api/party/items/${rope.id}`).set(CSRF);
    expect(r.body.items).toEqual([]);
    expect(r.body.log.map((l: { action: string }) => l.action)).toEqual(['item_delete', 'item_edit', 'item_take', 'item_take', 'item_deposit', 'item_add']);
  });
});
