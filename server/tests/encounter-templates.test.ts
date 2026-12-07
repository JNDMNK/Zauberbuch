import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Begegnungsvorlagen', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('speichert Monstergruppen und übernimmt sie in einen anderen Kampf', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Ork-Lager' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', count: 3, hpMax: 15, ac: 13, initiativeBonus: 1, cr: '1/2' });
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Wolf', hpMax: 11, ac: 13, allied: true });
    // Spieler dürfen nicht speichern
    expect((await frodo.agent.post(`/api/combat/encounters/${enc.id}/template`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    const tpl = (await dm.agent.post(`/api/combat/encounters/${enc.id}/template`).set(CSRF).send({ name: 'Orks mit Wolf' })).body.template;
    expect(tpl.groups.map((g: { name: string; count: number; allied: boolean }) => [g.name, g.count, g.allied])).toEqual([
      ['Ork', 3, false],
      ['Wolf', 1, true],
    ]);
    // gleicher Name überschreibt
    await dm.agent.post(`/api/combat/encounters/${enc.id}/template`).set(CSRF).send({ name: 'Orks mit Wolf' });
    expect((await dm.agent.get('/api/combat/templates')).body.templates).toHaveLength(1);
    expect((await frodo.agent.get('/api/combat/templates')).body.templates).toHaveLength(0);
    // in neuen Kampf übernehmen – zweimal: Namen laufen weiter
    const enc2 = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Hinterhalt' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc2.id}/template/${tpl.id}`).set(CSRF).send({});
    const r = await dm.agent.post(`/api/combat/encounters/${enc2.id}/template/${tpl.id}`).set(CSRF).send({});
    const names = r.body.encounter.combatants.map((c: { name: string }) => c.name).sort();
    expect(names).toEqual(['Ork 1', 'Ork 2', 'Ork 3', 'Ork 4', 'Ork 5', 'Ork 6', 'Wolf', 'Wolf 2']);
    expect(r.body.encounter.combatants.every((c: { initiative: number | null }) => c.initiative !== null)).toBe(true);
    // fremde Vorlage / löschen
    expect((await frodo.agent.delete(`/api/combat/templates/${tpl.id}`).set(CSRF)).status).toBe(404);
    expect((await dm.agent.delete(`/api/combat/templates/${tpl.id}`).set(CSRF)).status).toBe(204);
  });
});
