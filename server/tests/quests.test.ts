import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Quests', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM pflegt Quests; Spieler sehen freigegebene; Auftraggeber-NPC; Frist im Kalender', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const base = `/api/quests/stories/${story.id}`;
    const npc = (await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Gerstenmann Butterblume' })).body.npc;
    expect((await frodo.agent.post(base).set(CSRF).send({ title: 'x' })).status).toBe(403);
    expect((await dm.agent.post(base).set(CSRF).send({ title: 'x', giverNpcId: 'gibtsnicht' })).body.error.code).toBe('npc_not_found');
    const q = (await dm.agent.post(base).set(CSRF).send({ title: 'Brief an Gandalf', giverNpcId: npc.id, reward: '10 GM', due: { year: 1418, month: 8, day: 30 } })).body.quest;
    expect(q).toMatchObject({ giver: 'Gerstenmann Butterblume', giverNpcId: npc.id, status: 'open' });
    await dm.agent.post(base).set(CSRF).send({ title: 'Geheimauftrag', public: false });
    // Spieler: nur freigegeben; NPC (noch nicht freigegeben) erscheint nicht als Name
    let list = (await frodo.agent.get(base)).body;
    expect(list.quests).toHaveLength(1);
    expect(list.quests[0]).toMatchObject({ title: 'Brief an Gandalf', giverNpcId: null });
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'quest_new' } })).toBe(1);
    await dm.agent.put(`/api/npcs/${npc.id}`).set(CSRF).send({ revealed: true });
    list = (await frodo.agent.get(base)).body;
    expect(list.quests[0].giver).toBe('Gerstenmann Butterblume');
    // Frist im Kalender (nur offene/aktive)
    let cal = (await frodo.agent.get(`/api/calendar/stories/${story.id}`)).body;
    expect(cal.events).toEqual([expect.objectContaining({ id: `quest:${q.id}`, questId: q.id, kind: 'deadline', year: 1418, month: 8, day: 30 })]);
    await dm.agent.put(`/api/quests/${q.id}`).set(CSRF).send({ status: 'done' });
    cal = (await frodo.agent.get(`/api/calendar/stories/${story.id}`)).body;
    expect(cal.events).toEqual([]);
    expect((await dm.agent.delete(`/api/quests/${q.id}`).set(CSRF)).status).toBe(204);
  });
});
