import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Notiz-Nadeln der Spieler', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('eigene und geteilte Nadeln; private bleiben privat; DM darf geteilte entfernen', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const m = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    // nicht freigegebene Karte: Spieler dürfen keine Nadel setzen
    expect((await frodo.agent.post(`/api/maps/${m.id}/pins`).set(CSRF).send({ x: 0.2, y: 0.2, label: 'Falle' })).status).toBe(404);
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ shown: true });
    const shared = (await frodo.agent.post(`/api/maps/${m.id}/pins`).set(CSRF).send({ x: 0.2, y: 0.2, label: 'Hier war die Falle' })).body.map.pins[0];
    expect(shared).toMatchObject({ label: 'Hier war die Falle', shared: true, username: 'frodo', mine: true, color: 'blue' });
    const priv = (await frodo.agent.post(`/api/maps/${m.id}/pins`).set(CSRF).send({ x: 0.5, y: 0.5, label: 'Geheimversteck', shared: false })).body.map.pins;
    expect(priv).toHaveLength(2);
    const pid = priv.find((p: { shared: boolean }) => !p.shared).id;
    // Sam und der DM sehen nur die geteilte
    const samPins = (await sam.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].pins;
    expect(samPins.map((p: { label: string; mine: boolean }) => [p.label, p.mine])).toEqual([['Hier war die Falle', false]]);
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].pins).toHaveLength(1);
    // fremde: ändern/löschen verboten, private: nicht gefunden
    expect((await sam.agent.put(`/api/maps/${m.id}/pins/${shared.id}`).set(CSRF).send({ x: 0.1, y: 0.1, label: 'x' })).status).toBe(403);
    expect((await sam.agent.delete(`/api/maps/${m.id}/pins/${shared.id}`).set(CSRF)).status).toBe(403);
    expect((await sam.agent.delete(`/api/maps/${m.id}/pins/${pid}`).set(CSRF)).status).toBe(404);
    // eigene ändern
    const upd = (await frodo.agent.put(`/api/maps/${m.id}/pins/${pid}`).set(CSRF).send({ x: 0.6, y: 0.6, label: 'Versteck', color: 'red', shared: true })).body.map.pins;
    expect(upd.find((p: { id: string }) => p.id === pid)).toMatchObject({ label: 'Versteck', color: 'red', shared: true, x: 0.6 });
    // DM entfernt geteilte Nadel
    expect((await dm.agent.delete(`/api/maps/${m.id}/pins/${shared.id}`).set(CSRF)).body.map.pins).toHaveLength(1);
  });

  it('Stockwerke: Gebäude, Ebene und Reihenfolge werden gespeichert und ausgeliefert', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Burg' })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const m = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Keller', imageUrl: url, cols: 10, rows: 10 })).body.map;
    expect(m).toMatchObject({ building: '', floor: 0, floorLabel: '' });
    const r = await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ building: ' Burg Rabenstein ', floor: -1, floorLabel: 'Keller' });
    expect(r.body.map).toMatchObject({ building: 'Burg Rabenstein', floor: -1, floorLabel: 'Keller' });
    expect((await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ floor: 99 })).status).toBe(400);
  });
});
