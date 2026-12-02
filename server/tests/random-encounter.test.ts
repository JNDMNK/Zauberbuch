import { beforeEach, describe, expect, it } from 'vitest';
import { builtinFor, encounterDifficulty, suggestEncounters, TERRAINS } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Zufallsbegegnung', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Vorschläge liegen im Budget der gewünschten Schwierigkeit', () => {
    for (const t of TERRAINS) expect(builtinFor(t).length).toBeGreaterThan(3);
    const levels = [3, 3, 3, 3];
    const { budget } = encounterDifficulty(levels, []);
    for (const d of ['low', 'moderate', 'high'] as const) {
      const s = suggestEncounters(levels, d, builtinFor('forest'));
      expect(s.length).toBeGreaterThan(0);
      for (const x of s) {
        expect(x.totalXp).toBeLessThanOrEqual(budget[d]);
        expect(x.totalXp).toBeGreaterThan(d === 'low' ? budget.low / 2 : d === 'moderate' ? budget.low : budget.moderate);
      }
    }
    expect(suggestEncounters([], 'low', builtinFor('forest'))).toEqual([]);
  });

  it('Route: Gruppe aus der Geschichte, eigene Datenbank nach Lebensraum', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${f.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${f.id}`).set(CSRF).send({ data: { ...full.data, identity: { ...full.data.identity, level: 4 } } });
    await prisma.monsterTemplate.create({ data: { name: 'Sumpfschrecken', hp: 30, ac: 13, stats: JSON.stringify({ cr: '1', habitat: 'Sumpf, Moor', abilities: { dex: 14 } }) } });
    expect((await frodo.agent.post('/api/combat/random-encounter').set(CSRF).send({ storyId: story.id, terrain: 'swamp', difficulty: 'moderate' })).status).toBe(403);
    const r = (await dm.agent.post('/api/combat/random-encounter').set(CSRF).send({ storyId: story.id, terrain: 'swamp', difficulty: 'high', builtin: false })).body;
    expect(r.levels).toEqual([4]);
    expect(r.poolSize).toBe(1);
    expect(r.suggestions[0].groups[0]).toMatchObject({ name: 'Sumpfschrecken', templateId: expect.any(String), init: 2 });
  });
});
