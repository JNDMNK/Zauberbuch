import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Gegenstände übergeben', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('übergibt Anzahl, führt beim Empfänger zusammen, protokolliert und benachrichtigt', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const s = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const other = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Fremd' })).body.character;
    const ff = (await frodo.agent.get(`/api/characters/${f.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${f.id}`).set(CSRF).send({ data: { ...ff.data, inventory: [{ name: 'Seil', qty: 1, weight: 10, ref: null }, { name: 'Fackel', qty: 5, weight: 1, ref: null }] } });
    const sf = (await sam.agent.get(`/api/characters/${s.id}`)).body.character;
    await sam.agent.put(`/api/characters/${s.id}`).set(CSRF).send({ data: { ...sf.data, inventory: [{ name: 'Fackel', qty: 1, weight: 1, ref: null }] } });
    expect((await frodo.agent.get(`/api/characters/${f.id}/give-targets`)).body.targets.map((x: { name: string }) => x.name)).toEqual(['Sam']);
    // fremder Bogen / andere Geschichte / nicht eigener
    expect([403, 404]).toContain((await sam.agent.post(`/api/characters/${f.id}/give`).set(CSRF).send({ index: 1, qty: 1, toCharacterId: s.id })).status);
    expect((await frodo.agent.post(`/api/characters/${f.id}/give`).set(CSRF).send({ index: 1, qty: 1, toCharacterId: other.id })).status).toBe(404);
    // Index verschoben: Name entscheidet
    const r = await frodo.agent.post(`/api/characters/${f.id}/give`).set(CSRF).send({ index: 0, name: 'Fackel', qty: 3, toCharacterId: s.id, note: 'für die Mine' });
    expect(r.status).toBe(200);
    expect(r.body.character.data.inventory).toMatchObject([{ name: 'Seil', qty: 1, weight: 10, ref: null }, { name: 'Fackel', qty: 2, weight: 1, ref: null }]);
    expect((await sam.agent.get(`/api/characters/${s.id}`)).body.character.data.inventory).toMatchObject([{ name: 'Fackel', qty: 4, weight: 1, ref: null }]);
    // ganzes Seil: Eintrag verschwindet
    await frodo.agent.post(`/api/characters/${f.id}/give`).set(CSRF).send({ index: 0, name: 'Seil', qty: 1, toCharacterId: s.id });
    expect((await frodo.agent.get(`/api/characters/${f.id}`)).body.character.data.inventory.map((x: { name: string }) => x.name)).toEqual(['Fackel']);
    const log = await prisma.partyLog.findMany({ where: { storyId: story.id, action: 'item_give' } });
    expect(log).toHaveLength(2);
    expect(JSON.parse(log[0].data)).toMatchObject({ item: 'Fackel', qty: 3, character: 'Frodo', to: 'Sam', note: 'für die Mine' });
    expect(await prisma.notification.count({ where: { userId: sam.user.id, type: 'item_given' } })).toBe(2);
  });
});
