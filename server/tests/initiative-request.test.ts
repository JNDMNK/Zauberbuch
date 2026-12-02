import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Initiative per Aufforderung', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Spieler würfeln oder tragen ihre Initiative selbst ein', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const s = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    const e = (await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [f.id, s.id] })).body.encounter;
    const fc = e.combatants.find((c: { name: string }) => c.name === 'Frodo');
    const sc = e.combatants.find((c: { name: string }) => c.name === 'Sam');
    expect((await frodo.agent.post(`/api/combat/encounters/${enc.id}/initiative-request`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.post(`/api/combat/encounters/${enc.id}/initiative-request`).set(CSRF)).body.requested).toBe(2);
    expect((await frodo.agent.post(`/api/combat/combatants/${sc.id}/initiative-roll`).set(CSRF).send({})).status).toBe(403);
    const r1 = (await frodo.agent.post(`/api/combat/combatants/${fc.id}/initiative-roll`).set(CSRF).send({})).body.encounter;
    const fi = r1.combatants.find((c: { id: string }) => c.id === fc.id).initiative;
    expect(fi).toBeGreaterThanOrEqual(1);
    expect(fi).toBeLessThanOrEqual(20);
    expect((await frodo.agent.post(`/api/combat/combatants/${fc.id}/initiative-roll`).set(CSRF).send({})).status).toBe(409);
    const r2 = (await sam.agent.post(`/api/combat/combatants/${sc.id}/initiative-roll`).set(CSRF).send({ total: 18 })).body.encounter;
    expect(r2.combatants.find((c: { id: string }) => c.id === sc.id).initiative).toBe(18);
  });
});
