import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Beziehungsnetz', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM verbindet NPCs, Fraktionen und Charaktere; Spieler sehen nur öffentliche Verbindungen sichtbarer Knoten', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const gandalf = (await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Gandalf', revealed: true })).body.npc;
    const saruman = (await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Saruman' })).body.npc;
    const rel = (a: object) => dm.agent.post(`/api/relations/stories/${story.id}`).set(CSRF).send(a);
    expect((await rel({ fromKind: 'npc', fromId: gandalf.id, toKind: 'pc', toId: fc.id, label: 'Mentor', tone: 'friend', public: true })).status).toBe(201);
    expect((await rel({ fromKind: 'npc', fromId: gandalf.id, toKind: 'npc', toId: saruman.id, label: 'Verrat', tone: 'enemy', public: true })).status).toBe(201);
    expect((await rel({ fromKind: 'npc', fromId: gandalf.id, toKind: 'pc', toId: fc.id, tone: 'family' })).status).toBe(201);
    expect((await rel({ fromKind: 'npc', fromId: gandalf.id, toKind: 'npc', toId: gandalf.id })).status).toBe(400);
    expect((await rel({ fromKind: 'npc', fromId: gandalf.id, toKind: 'faction', toId: 'gibtsnicht' })).status).toBe(400);
    expect((await frodo.agent.post(`/api/relations/stories/${story.id}`).set(CSRF).send({ fromKind: 'npc', fromId: gandalf.id, toKind: 'pc', toId: fc.id })).status).toBe(403);
    const dmGraph = (await dm.agent.get(`/api/relations/stories/${story.id}`)).body;
    expect(dmGraph.relations).toHaveLength(3);
    expect(dmGraph.nodes.map((n: { name: string }) => n.name).sort()).toEqual(['Frodo', 'Gandalf', 'Saruman']);
    const pg = (await frodo.agent.get(`/api/relations/stories/${story.id}`)).body;
    // Saruman ist nicht freigegeben → Verrat fällt weg; private Verbindung ebenso
    expect(pg.relations.map((r: { label: string }) => r.label)).toEqual(['Mentor']);
    expect(pg.canManage).toBe(false);
    const id = dmGraph.relations[0].id;
    expect((await dm.agent.put(`/api/relations/${id}`).set(CSRF).send({ ...dmGraph.relations[0], label: 'Lehrer' })).body.relation.label).toBe('Lehrer');
    expect((await dm.agent.delete(`/api/relations/${id}`).set(CSRF)).status).toBe(204);
  });
});
