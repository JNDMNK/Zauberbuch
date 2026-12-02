import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { decodeFog } from '@zauberbuch/shared';
import { CSRF, app, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });

describe('Tisch-Anzeige', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Link, Umschalten und Sicht der Gruppe ohne Anmeldung', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const base = `/api/display/stories/${story.id}`;
    // nur DMs
    expect((await frodo.agent.post(`${base}/token`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.get(base)).body).toMatchObject({ path: null, state: { kind: 'idle' }, rolls: true });
    const { path } = (await dm.agent.post(`${base}/token`).set(CSRF)).body;
    expect(path).toMatch(/^\/tisch\/[A-Za-z0-9_-]{32}$/);
    const token = path.split('/').pop();
    const pub = `/api/display/t/${token}`;
    let d = (await request(app).get(pub)).body;
    expect(d).toMatchObject({ storyName: 'Moria', state: { kind: 'idle' }, map: null, encounter: null, handout: null });

    // Karte mit automatischem Nebel: Sicht beider Spielerfiguren zusammen, Mauer dazwischen
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const s = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const other = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Geheim', imageUrl: url, cols: 10, rows: 10 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({
      autoFog: true,
      walls: [{ id: 'w', x1: 0.5, y1: 0, x2: 0.5, y2: 1, kind: 'wall', open: false, locked: false }],
      tokens: [
        { id: 'f', ...at(1, 5), label: 'Frodo', characterId: f.id },
        { id: 's', ...at(8, 5), label: 'Sam', characterId: s.id },
        { id: 'o', ...at(8, 2), label: 'Ork', visible: true },
      ],
    });
    expect((await frodo.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: map.id })).status).toBe(403);
    expect((await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: 'gibtsnicht' })).status).toBe(404);
    expect((await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: map.id })).body.state).toEqual({ kind: 'map', id: map.id });
    d = (await request(app).get(pub)).body;
    const vis = decodeFog(d.map.visible, 100);
    expect(vis[5 * 10 + 2]).toBe(true); // Frodos Seite
    expect(vis[5 * 10 + 7]).toBe(true); // Sams Seite
    expect(d.map.tokens.map((t: { label: string }) => t.label).sort()).toEqual(['Frodo', 'Ork', 'Sam']);
    expect(d.map.tokens.every((t: { mine: boolean }) => !t.mine)).toBe(true);
    expect(d.map.imageUrl.startsWith(`${pub}/maps/${map.id}/image?v=`)).toBe(true);
    const img = await request(app).get(d.map.imageUrl);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    // Charakterbild auf der Figur (Mitglieder und Tisch-Anzeige), ohne Bild weiter das Kürzel
    const full = (await frodo.agent.get(`/api/characters/${f.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${f.id}`).set(CSRF).send({ data: { ...full.data, portrait: PNG } });
    const pm = (await sam.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((x: { id: string }) => x.id === map.id) ?? (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((x: { id: string }) => x.id === map.id);
    const ft = pm.tokens.find((t: { label: string }) => t.label === 'Frodo');
    expect(ft.portraitUrl).toMatch(new RegExp(`^/api/maps/portraits/${f.id}\\?v=`));
    expect(pm.tokens.find((t: { label: string }) => t.label === 'Sam').portraitUrl).toBeUndefined();
    const pic = await sam.agent.get(ft.portraitUrl);
    expect(pic.status).toBe(200);
    expect(pic.headers['content-type']).toBe('image/webp');
    const fremd = await createUser('fremd');
    expect((await fremd.agent.get(ft.portraitUrl)).status).toBe(404);
    const dt = (await request(app).get(pub)).body.map.tokens.find((t: { label: string }) => t.label === 'Frodo');
    expect(dt.portraitUrl.startsWith(`${pub}/portraits/${f.id}?v=`)).toBe(true);
    expect((await request(app).get(dt.portraitUrl)).status).toBe(200);
    expect((await request(app).get(`${pub}/portraits/${s.id}`)).status).toBe(404);
    // andere Karten nicht über den Link
    expect((await request(app).get(`${pub}/maps/${other.id}/image`)).status).toBe(404);

    // Kampf: Werte wie für Spieler, Karte des Kampfs
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', count: 1, hpMax: 15, attack: 'Geheim' });
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'combat', id: enc.id });
    d = (await request(app).get(pub)).body;
    expect(d.encounter.name).toBe('Brücke');
    expect(d.encounter.canManage).toBe(false);
    const ork = d.encounter.combatants.find((c: { name: string }) => c.name.startsWith('Ork'));
    expect(ork.hpMax).toBeNull();
    expect(ork.attack).toBeNull();
    expect(d.map.id).toBe(map.id);

    // Handout mit Bild
    const h = (await dm.agent.post(`/api/handouts/stories/${story.id}`).set(CSRF).send({ title: 'Brief', body: 'Hallo', imageUrl: url })).body.handout;
    await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'handout', id: h.id });
    d = (await request(app).get(pub)).body;
    expect(d.handout).toMatchObject({ title: 'Brief', body: 'Hallo', imageUrl: `${pub}/handouts/${h.id}/image` });
    expect((await request(app).get(d.handout.imageUrl)).status).toBe(200);
    expect((await request(app).get(`${pub}/maps/${map.id}/image`)).status).toBe(404);

    // erneuern und widerrufen
    const renewed = (await dm.agent.post(`${base}/token`).set(CSRF)).body.path;
    expect(renewed).not.toBe(path);
    expect((await request(app).get(pub)).status).toBe(404);
    await dm.agent.delete(`${base}/token`).set(CSRF);
    expect((await request(app).get(`/api/display/t/${renewed.split('/').pop()}`)).status).toBe(404);
    expect((await prisma.story.findUnique({ where: { id: story.id } }))!.displayToken).toBeNull();
  });

  it('Stimmungsbild und Würfel-Einblendung', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Andere' })).body.story;
    const base = `/api/display/stories/${story.id}`;
    const token = (await dm.agent.post(`${base}/token`).set(CSRF)).body.path.split('/').pop();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const foreign = (await dm.agent.post(`/api/dm-notes/stories/${other.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    // Bild einer anderen Geschichte geht nicht
    expect((await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'scene', imageUrl: foreign, title: 'X', subtitle: '' })).status).toBe(404);
    expect((await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'scene', imageUrl: url, title: 'Taverne', subtitle: 'Pause' })).status).toBe(200);
    const d = (await request(app).get(`/api/display/t/${token}`)).body;
    expect(d.scene).toMatchObject({ title: 'Taverne', subtitle: 'Pause' });
    expect((await request(app).get(d.scene.imageUrl)).status).toBe(200);
    expect((await dm.agent.put(`${base}/rolls`).set(CSRF).send({ rolls: false })).body.rolls).toBe(false);
  });
});
