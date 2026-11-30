import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Karte und Kampf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Verknüpfen stellt Figuren auf (Größe aus der Monster-Datenbank), Entfernen nimmt sie wieder weg', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Brücke', imageUrl: url, cols: 20, rows: 12 })).body.map;
    const tpl = await prisma.monsterTemplate.create({ data: { name: 'Balrog', hp: 300, stats: JSON.stringify({ size: 'huge' }) } });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Khazad-dûm' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] });
    await prisma.combatant.create({ data: { encounterId: enc.id, kind: 'monster', name: 'Balrog', hpMax: 300, hpCurrent: 300, templateId: tpl.id } });
    expect((await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: 'gibtsnicht' })).body.error.code).toBe('map_not_found');
    const linked = await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    expect(linked.body.encounter.mapId).toBe(map.id);
    let tokens = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens;
    expect(tokens).toHaveLength(2);
    expect(tokens.find((t: { label: string }) => t.label === 'Frodo')).toMatchObject({ color: 'blue', characterId: ch.id, size: 1 });
    expect(tokens.find((t: { label: string }) => t.label === 'Balrog')).toMatchObject({ color: 'red', size: 3 });
    // weiterer Teilnehmer → neue Figur, nicht auf derselben Stelle
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15 });
    tokens = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens;
    expect(tokens).toHaveLength(3);
    const pos = new Set(tokens.map((t: { x: number; y: number }) => `${t.x.toFixed(3)},${t.y.toFixed(3)}`));
    expect(pos.size).toBe(3);
    // Teilnehmer entfernen → Figur weg; freie Figur bleibt
    const ork = tokens.find((t: { label: string }) => t.label === 'Ork');
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ tokens: [...tokens.map(({ mine, ...t }: { mine: boolean }) => (void mine, t)), { id: 'frei', x: 0.1, y: 0.1, label: 'Fass' }] });
    await dm.agent.delete(`/api/combat/combatants/${ork.combatantId}`).set(CSRF);
    tokens = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens;
    expect(tokens.map((t: { label: string }) => t.label).sort()).toEqual(['Balrog', 'Fass', 'Frodo']);
  });
});
