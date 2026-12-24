import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Sitzungsbericht', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('sammelt Termin-Zusagen, Kämpfe, Beute und Würfe; verdeckte Würfe nur für den DM', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const poll = (await dm.agent.post(`/api/polls/stories/${story.id}`).set(CSRF).send({ title: 'Abend 7', options: [new Date(Date.now() - 3600e3).toISOString()] })).body.poll;
    const opt = poll.options[0].id;
    await frodo.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [opt]: 'yes' } });
    await dm.agent.post(`/api/polls/${poll.id}/decide`).set(CSRF).send({ optionId: opt });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Hinterhalt' })).body.encounter;
    const withMonsters = (await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15 })).body.encounter;
    await dm.agent.post(`/api/combat/combatants/${withMonsters.combatants[0].id}/hp`).set(CSRF).send({ delta: -15 });
    await dm.agent.post(`/api/party/stories/${story.id}/coins`).set(CSRF).send({ delta: { gp: 30 }, note: 'Truhe' });
    await frodo.agent.post(`/api/dice/stories/${story.id}`).set(CSRF).send({ pool: { '20': 1 } });
    await dm.agent.post(`/api/dice/stories/${story.id}`).set(CSRF).send({ pool: { '20': 1 }, visibility: 'dm' });

    const sessions = (await frodo.agent.get(`/api/board/stories/${story.id}/recap/sessions`)).body.sessions;
    expect(sessions).toEqual([expect.objectContaining({ pollId: poll.id, title: 'Abend 7' })]);
    const r = (await frodo.agent.get(`/api/board/stories/${story.id}/recap?pollId=${poll.id}`)).body.recap;
    expect(r.participants).toEqual(['frodo']);
    expect(r.encounters).toEqual([expect.objectContaining({ name: 'Hinterhalt', defeated: ['Ork'] })]);
    expect(r.loot).toEqual([{ kind: 'coins', coins: { gp: 30 }, text: 'Truhe', by: 'meister' }]);
    expect(r.dice.total).toBe(1);
    const rd = (await dm.agent.get(`/api/board/stories/${story.id}/recap?pollId=${poll.id}`)).body.recap;
    expect(rd.dice.total).toBe(2);
    expect(rd.participants).toEqual(['frodo', 'meister']);

    const day = (await frodo.agent.get(`/api/board/stories/${story.id}/recap?from=${new Date(Date.now() - 3600e3).toISOString()}&to=${new Date(Date.now() + 60e3).toISOString()}`)).body.recap;
    expect(day.encounters).toHaveLength(1);
    expect((await frodo.agent.get(`/api/board/stories/${story.id}/recap?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z`)).status).toBe(400);
    const stranger = await createUser('gollum');
    expect((await stranger.agent.get(`/api/board/stories/${story.id}/recap/sessions`)).status).toBe(404);
  });

  it('Spielabend als Quelle: Anwesende, wer zu Boden ging, Notizen und öffentliche Quests', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Beutlin', storyId: story.id })).body.character;
    const done = async (body: object) => {
      const q = (await dm.agent.post(`/api/quests/stories/${story.id}`).set(CSRF).send(body)).body.quest;
      expect((await dm.agent.put(`/api/quests/${q.id}`).set(CSRF).send({ ...body, status: 'done' })).status).toBe(200);
    };
    await done({ title: 'Vor dem Abend' });
    const night = (await dm.agent.post(`/api/game-nights/stories/${story.id}/start`).set(CSRF).send({ title: 'Abend 8', present: [frodo.user.id, dm.user.id] })).body.night;
    await done({ title: 'Ring vernichten', reward: '100 GM' });
    await done({ title: 'Geheimer Plan', public: false });
    const url = `/api/combat/encounters`;
    const enc = (await dm.agent.post(url).set(CSRF).send({ storyId: story.id, name: 'Balrog' })).body.encounter;
    const full = (await dm.agent.post(`${url}/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] })).body.encounter;
    await dm.agent.post(url).set(CSRF).send({ storyId: story.id, name: 'Nur vorbereitet' });
    await prisma.combatLog.create({ data: { encounterId: enc.id, kind: 'down', round: 2, data: JSON.stringify({ name: full.combatants[0].name }) } });
    await prisma.combatLog.create({ data: { encounterId: enc.id, kind: 'down', round: 2, data: JSON.stringify({ name: 'Ork' }) } });
    expect((await dm.agent.post(`${url}/${enc.id}/log`).set(CSRF).send({ text: 'Die Brücke brach' })).status).toBeLessThan(300);
    await dm.agent.post(`/api/game-nights/${night.id}/end`).set(CSRF).send({});

    const sessions = (await dm.agent.get(`/api/board/stories/${story.id}/recap/sessions`)).body.sessions;
    expect(sessions).toEqual([expect.objectContaining({ nightId: night.id, pollId: null, title: 'Abend 8' })]);
    const r = (await dm.agent.get(`/api/board/stories/${story.id}/recap?nightId=${night.id}`)).body.recap;
    expect(r.participants).toEqual(['Beutlin', 'meister']);
    expect(r.quests).toEqual([{ title: 'Ring vernichten', reward: '100 GM' }]);
    expect(r.encounters).toEqual([expect.objectContaining({ name: 'Balrog', down: ['Beutlin'], died: [], notes: ['Die Brücke brach'] })]);
    expect((await dm.agent.get(`/api/board/stories/${story.id}/recap?nightId=nix`)).status).toBe(404);
  });
});
