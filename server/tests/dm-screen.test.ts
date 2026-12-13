import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('DM-Bildschirm', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('zeigt dem DM passive Werte, LP und Kampf; Spieler und Fremde haben keinen Zugriff', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const stranger = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    const data = {
      ...full.data,
      identity: { ...full.data.identity, name: 'Frodo Beutlin', classLevel: 'Schurke 3', level: 3 },
      abilities: { ...full.data.abilities, wis: 14, int: 12 },
      skills: { ...full.data.skills, perception: 2, insight: 1 },
      combat: { ...full.data.combat, ac: '14', hpMax: 20, hpCurrent: 0, deathSuccesses: 1 },
      features: { ...full.data.features, racialTraits: 'Dunkelsicht: 18 m' },
      proficiencies: { ...full.data.proficiencies, languages: 'Gemeinsprache\nElfisch' },
      inspiration: true,
    };
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data });
    await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' });
    const r = await dm.agent.get(`/api/dm-screen/stories/${story.id}`);
    expect(r.status).toBe(200);
    expect(r.body.storyName).toBe('Moria');
    expect(r.body.characters[0]).toMatchObject({
      name: 'Frodo Beutlin',
      owner: 'frodo',
      ac: '14',
      hpCurrent: 0,
      hpMax: 20,
      // WEI +2, Übungsbonus +2 bei Stufe 3: Expertise ×2 = 4 → 10 + 2 + 4
      passivePerception: 16,
      passiveInsight: 14,
      passiveInvestigation: 11,
      darkvision: 18,
      languages: 'Gemeinsprache, Elfisch',
      inspiration: true,
      deathSaves: { successes: 1, failures: 0 },
    });
    expect(r.body.encounter).toMatchObject({ name: 'Brücke', round: 1 });
    expect((await frodo.agent.get(`/api/dm-screen/stories/${story.id}`)).status).toBe(403);
    expect((await stranger.agent.get(`/api/dm-screen/stories/${story.id}`)).status).toBe(404);
  });
});
