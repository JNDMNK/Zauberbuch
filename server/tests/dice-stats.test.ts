import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { diceCounts, luckOf, type DiceStatsRow } from '@zauberbuch/shared';
import { CSRF, app, createUser, prisma, resetDb } from './helpers';

const row = (name: string, d20Rolls: number, avg: number | null): DiceStatsRow => ({ userId: name, username: name, characterName: '', rolls: d20Rolls, d20Rolls, avgD20: avg, nat20: 0, nat1: 0 });

describe('Würfelstatistik', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('zählt nur behaltene W20 und bestimmt Glückspilz/Pechvogel ab 3 W20', () => {
    expect(diceCounts([{ sides: 20, value: 20 }, { sides: 20, value: 1 }, { sides: 6, value: 6 }])).toEqual({ d20Rolls: 2, d20Sum: 21, nat20: 1, nat1: 1 });
    const l = luckOf([row('a', 3, 14), row('b', 5, 6.5), row('c', 2, 20), row('d', 4, 10)]);
    expect(l.lucky?.username).toBe('a');
    expect(l.unlucky?.username).toBe('b');
    expect(luckOf([row('a', 3, 10)])).toEqual({ lucky: row('a', 3, 10), unlucky: null });
  });

  it('öffentliche Würfe zählen (heute und gesamt), verdeckte nicht; Tisch-Anzeige zeigt den Abend', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id] })).body.story;
    const base = `/api/dice/stories/${story.id}`;
    for (let i = 0; i < 4; i++) expect((await frodo.agent.post(base).set(CSRF).send({ pool: { '20': 1 }, modifier: 2, mode: 'advantage', label: 'Angriff', characterName: 'Frodo', visibility: 'public' })).status).toBe(201);
    await dm.agent.post(base).set(CSRF).send({ pool: { '20': 1 }, label: 'Geheim', visibility: 'dm' });
    await dm.agent.post(base).set(CSRF).send({ pool: { '6': 2 }, label: 'Schaden', visibility: 'public' });
    const today = (await frodo.agent.get(`${base}/stats?range=session`)).body;
    expect(today.rows).toHaveLength(2);
    const f = today.rows.find((r: DiceStatsRow) => r.characterName === 'Frodo');
    expect(f).toMatchObject({ username: 'frodo', rolls: 4, d20Rolls: 4 });
    expect(f.avgD20).toBeGreaterThanOrEqual(1);
    expect(today.lucky.characterName).toBe('Frodo');
    expect(today.rows.find((r: DiceStatsRow) => r.username === 'meister')).toMatchObject({ rolls: 1, d20Rolls: 0, avgD20: null });
    const all = (await frodo.agent.get(`${base}/stats?range=all`)).body;
    expect(all.rows.find((r: DiceStatsRow) => r.characterName === 'Frodo')).toMatchObject({ rolls: 4, d20Rolls: 4, avgD20: f.avgD20 });
    // gekürzter Verlauf: Gesamtzählung bleibt
    await prisma.diceRoll.deleteMany({});
    expect((await frodo.agent.get(`${base}/stats?range=session`)).body.rows).toHaveLength(0);
    expect((await frodo.agent.get(`${base}/stats?range=all`)).body.rows).toHaveLength(2);
    // fremde Geschichte: nicht sichtbar
    const other = await createUser('sam');
    expect((await other.agent.get(`${base}/stats`)).status).toBe(404);
    // Tisch-Anzeige
    await frodo.agent.post(base).set(CSRF).send({ pool: { '20': 1 }, characterName: 'Frodo', visibility: 'public' });
    const { path } = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body;
    expect((await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'stats' })).status).toBe(200);
    const d = (await request(app).get(`/api/display/t/${path.split('/').pop()}`)).body;
    expect(d.state).toEqual({ kind: 'stats' });
    expect(d.diceStats.rows[0]).toMatchObject({ characterName: 'Frodo', rolls: 1 });
  });
});
