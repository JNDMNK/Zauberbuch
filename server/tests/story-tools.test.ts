import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Quest-Ketten, Fraktionen, Sitzungsplan, Chronik', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    return { dm, frodo, story, base: `/api/story-tools/stories/${story.id}` };
  }

  it('Teilziele, Ruf und Folgequest beim Abschluss; Abschlussdatum aus dem Kalender', async () => {
    const { dm, frodo, story, base } = await setup();
    await dm.agent.put(`/api/calendar/stories/${story.id}/date`).set(CSRF).send({ year: 1418, month: 2, day: 9, hour: 8 });
    const guild = (await dm.agent.post(`${base}/factions`).set(CSRF).send({ name: 'Diebesgilde', reputation: 0 })).body.faction;
    const secret = (await dm.agent.post(`${base}/factions`).set(CSRF).send({ name: 'Schattenrat', public: false })).body.faction;
    expect((await frodo.agent.post(`${base}/factions`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    expect((await frodo.agent.get(`${base}/factions`)).body.factions.map((f: { name: string }) => f.name)).toEqual(['Diebesgilde']);
    const q2 = (await dm.agent.post(`/api/quests/stories/${story.id}`).set(CSRF).send({ title: 'Teil 2', draft: true })).body.quest;
    const q1 = (await dm.agent.post(`/api/quests/stories/${story.id}`).set(CSRF).send({
      title: 'Teil 1',
      objectives: [{ id: 'a', text: 'Hehler finden' }, { id: 'b', text: 'Beute zurückholen' }],
      nextQuestId: q2.id,
      reputation: [{ factionId: guild.id, delta: 2 }, { factionId: secret.id, delta: -1 }],
    })).body.quest;
    expect(q1.objectives).toEqual([{ id: 'a', text: 'Hehler finden', done: false }, { id: 'b', text: 'Beute zurückholen', done: false }]);
    expect((await dm.agent.put(`/api/quests/${q1.id}`).set(CSRF).send({ nextQuestId: q1.id })).body.error.code).toBe('quest_not_found');
    let pq = (await frodo.agent.get(`/api/quests/stories/${story.id}`)).body.quests.find((q: { id: string }) => q.id === q1.id);
    expect(pq.nextQuestId).toBeNull();
    expect(pq.reputation).toEqual([]);
    expect(pq.objectives).toHaveLength(2);
    await dm.agent.put(`/api/quests/${q1.id}`).set(CSRF).send({ objectives: [{ id: 'a', text: 'Hehler finden', done: true }, { id: 'b', text: 'Beute zurückholen', done: true }], status: 'done' });
    pq = (await frodo.agent.get(`/api/quests/stories/${story.id}`)).body.quests.find((q: { id: string }) => q.id === q1.id);
    expect(pq.doneOn).toEqual({ year: 1418, month: 2, day: 9 });
    const fs = (await dm.agent.get(`${base}/factions`)).body.factions;
    expect(fs.map((f: { name: string; reputation: number }) => [f.name, f.reputation])).toEqual([['Diebesgilde', 2], ['Schattenrat', -1]]);
    // Folgequest wurde angeboten
    const next = (await frodo.agent.get(`/api/quests/stories/${story.id}`)).body.quests.find((q: { id: string }) => q.id === q2.id);
    expect(next.offer).toMatchObject({ kind: 'direct', open: true });
    expect(await prisma.notification.count({ where: { type: 'quest_offer', userId: frodo.user.id } })).toBe(1);
  });

  it('Sitzungsplan nur für den DM; Chronik aus Sitzungsberichten, Quests, Kämpfen und Kalender', async () => {
    const { dm, frodo, story, base } = await setup();
    expect((await frodo.agent.get(`${base}/plans`)).status).toBe(403);
    const p = (await dm.agent.post(`${base}/plans`).set(CSRF).send({ title: 'Sitzung 5', steps: [{ id: '1', kind: 'note', text: 'Ankunft in Bree' }, { id: '2', kind: 'map', refId: 'x', text: '' }] })).body.plan;
    expect(p.steps).toHaveLength(2);
    expect((await dm.agent.put(`/api/story-tools/plans/${p.id}`).set(CSRF).send({ current: 1 })).body.plan.current).toBe(1);
    await dm.agent.post(`/api/board/stories/${story.id}/posts`).set(CSRF).send({ title: 'Sitzung 4', body: 'Die Gruppe erreicht Bree.', category: 'sessions' });
    await dm.agent.put(`/api/calendar/stories/${story.id}/date`).set(CSRF).send({ year: 1418, month: 2, day: 9, hour: 8 });
    await dm.agent.post(`/api/calendar/stories/${story.id}/events`).set(CSRF).send({ title: 'Ankunft in Bree', year: 1418, month: 2, day: 1 });
    await dm.agent.post(`/api/calendar/stories/${story.id}/events`).set(CSRF).send({ title: 'Zukunft', year: 1419, month: 0, day: 1 });
    const q = (await dm.agent.post(`/api/quests/stories/${story.id}`).set(CSRF).send({ title: 'Ratten' })).body.quest;
    await dm.agent.put(`/api/quests/${q.id}`).set(CSRF).send({ status: 'done' });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Wölfe' })).body.encounter;
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ ended: true });
    const entries = (await frodo.agent.get(`${base}/chronicle`)).body.entries as { kind: string; title: string }[];
    expect(entries.map((e) => `${e.kind}:${e.title}`).sort()).toEqual(['encounter:Wölfe', 'event:Ankunft in Bree', 'quest:Ratten', 'session:Sitzung 4']);
  });
});
