import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Gruppenwurf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Fertigkeitsprobe anfordern, würfeln oder eigenen Wert eintragen, verdeckt', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const s = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const base = `/api/roll-requests/stories/${story.id}`;
    const g = (await dm.agent.get(base)).body;
    expect(g.candidates.map((c: { name: string }) => c.name).sort()).toEqual(['Frodo', 'Sam']);
    expect(g.candidates[0].passivePerception).toBe(10);
    expect((await frodo.agent.post(base).set(CSRF).send({ kind: 'check', skill: 'perception', characterIds: [f.id] })).status).toBe(403);
    const r = (await dm.agent.post(base).set(CSRF).send({ kind: 'check', skill: 'perception', dc: 12, hidden: true, label: 'Geräusch', characterIds: [f.id, s.id] })).body.request;
    // Frodo sieht verdeckt nur sich selbst, ohne SG
    let fv = (await frodo.agent.get(base)).body.request;
    expect(fv.entries).toHaveLength(1);
    expect(fv.dc).toBeNull();
    expect(fv.entries[0].canRoll).toBe(true);
    // fremder Charakter: verboten
    expect((await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: s.id })).status).toBe(403);
    // würfeln
    fv = (await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: f.id })).body.request;
    expect(fv.entries[0].roll).toBeGreaterThan(0);
    expect(fv.entries[0].success).toBeNull();
    expect((await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: f.id })).status).toBe(409);
    // eigener Wert
    const sv = await sam.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: s.id, total: 15 });
    expect(sv.body.done).toBe(true);
    const dv = (await dm.agent.get(base)).body.request;
    const se = dv.entries.find((e: { characterId: string }) => e.characterId === s.id);
    expect(se).toMatchObject({ total: 15, manual: true, success: true, roll: null });
    expect(dv.dc).toBe(12);
    expect((await dm.agent.delete(`/api/roll-requests/${r.id}`).set(CSRF)).body.request.open).toBe(false);
  });
});
