import { beforeEach, describe, expect, it } from 'vitest';
import { decodeFog, encodeFog } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });

describe('Kartenebenen, Schablonen, Gelände, Lichter', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const mk = async (name: string) => (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name, imageUrl: url, cols: 10, rows: 10 })).body.map;
    return { dm, frodo, sam, story, fc, mk };
  }

  it('Übergang: Gruppe und Kampf reisen auf die Zielkarte, Zielkarte wird freigegeben, Spieler sehen nur aufgedeckte Übergänge', async () => {
    const { dm, frodo, story, fc, mk } = await setup();
    const hall = await mk('Halle');
    const cellar = await mk('Keller');
    await dm.agent.put(`/api/maps/${hall.id}`).set(CSRF).send({
      shown: true,
      fogEnabled: true,
      autoFog: false,
      fog: encodeFog(Array.from({ length: 100 }, (_, i) => i < 50)),
      links: [
        { id: 'treppe', ...at(2, 2), label: 'Treppe', targetMapId: cellar.id, ...{ tx: 0.85, ty: 0.85 } },
        { id: 'geheim', ...at(8, 8), label: 'Falltür', targetMapId: cellar.id },
      ],
      tokens: [
        { id: 'f', ...at(3, 3), label: 'Frodo', characterId: fc.id },
        { id: 'fass', ...at(4, 4), label: 'Fass' },
      ],
    });
    // Spieler: Zielkarte noch nicht freigegeben → kein Übergang sichtbar
    let pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(pm.links).toEqual([]);
    await dm.agent.put(`/api/maps/${cellar.id}`).set(CSRF).send({ shown: true });
    pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: { id: string }) => m.id === hall.id);
    expect(pm.links.map((l: { label: string; targetName: string }) => [l.label, l.targetName])).toEqual([['Treppe', 'Keller']]);
    await dm.agent.put(`/api/maps/${cellar.id}`).set(CSRF).send({ shown: false });
    // Kampf auf der Halle
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Orks' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15 });
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: hall.id });
    expect((await frodo.agent.post(`/api/maps/${hall.id}/links/treppe/travel`).set(CSRF).send({})).status).toBe(403);
    const r = await dm.agent.post(`/api/maps/${hall.id}/links/treppe/travel`).set(CSRF).send({ party: true, encounterId: enc.id });
    expect(r.body.moved).toBe(2);
    expect(r.body.map.shown).toBe(true);
    const tokens = r.body.map.tokens as { label: string; x: number; y: number }[];
    expect(tokens.map((t) => t.label).sort()).toEqual(['Frodo', 'Ork']);
    // am Ankunftspunkt (unten rechts)
    expect(tokens.every((t) => t.x > 0.6 && t.y > 0.6)).toBe(true);
    const hallAfter = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: { id: string }) => m.id === hall.id);
    expect(hallAfter.tokens.map((t: { label: string }) => t.label)).toEqual(['Fass']);
    expect((await prisma.encounter.findUnique({ where: { id: enc.id } }))!.mapId).toBe(cellar.id);
  });

  it('Geteilte Schablonen: Spieler teilen und entfernen eigene, DM alle', async () => {
    const { dm, frodo, sam, story, mk } = await setup();
    const m = await mk('Feld');
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ shown: true });
    const tpl = { shape: 'sphere', size: 6, ox: 0.5, oy: 0.5, tx: 0.5, ty: 0.5, label: 'Feuerball' };
    const a = (await frodo.agent.post(`/api/maps/${m.id}/templates`).set(CSRF).send(tpl)).body.map.templates[0];
    expect(a).toMatchObject({ byName: 'frodo', label: 'Feuerball', shape: 'sphere' });
    expect((await sam.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].templates).toHaveLength(1);
    expect((await sam.agent.delete(`/api/maps/${m.id}/templates/${a.id}`).set(CSRF)).status).toBe(403);
    expect((await frodo.agent.delete(`/api/maps/${m.id}/templates/${a.id}`).set(CSRF)).body.map.templates).toEqual([]);
    await sam.agent.post(`/api/maps/${m.id}/templates`).set(CSRF).send(tpl);
    expect((await frodo.agent.delete(`/api/maps/${m.id}/templates`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.delete(`/api/maps/${m.id}/templates`).set(CSRF)).body.map.templates).toEqual([]);
  });

  it('Gelände nur im aufgedeckten Bereich für Spieler; feste Lichtquelle beleuchtet im Dunkeln', async () => {
    const { dm, frodo, story, fc, mk } = await setup();
    const m = await mk('Höhle');
    const terrain = encodeFog(Array.from({ length: 100 }, (_, i) => i % 10 === 5));
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ shown: true, fogEnabled: true, fog: encodeFog(Array.from({ length: 100 }, (_, i) => i < 50)), terrain });
    let pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    const cells = decodeFog(pm.terrain, 100);
    expect(cells[2 * 10 + 5]).toBe(true);
    expect(cells[7 * 10 + 5]).toBe(false);
    expect(pm.lights).toEqual([]);
    // Licht: Frodo ohne Dunkelsicht sieht im Dunkeln die beleuchteten Felder bei der Laterne
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ fog: '', autoFog: true, lighting: 'dark', tokens: [{ id: 'f', ...at(0, 0), label: 'Frodo', characterId: fc.id }], lights: [{ id: 'l', ...at(6, 0), bright: 1.5, label: 'Kerze' }] });
    pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    let vis = decodeFog(pm.visible, 100);
    expect(vis[6]).toBe(true);
    expect(vis[3]).toBe(false);
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ lights: [{ id: 'l', ...at(6, 0), bright: 1.5, on: false }] });
    vis = decodeFog((await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].visible, 100);
    expect(vis[6]).toBe(false);
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].lights).toEqual([expect.objectContaining({ id: 'l', on: false })]);
  });

  it('Geheimtür, Falle mit Rettungswurf, Raumnotiz (nur DM)', async () => {
    const { dm, frodo, story, fc, mk } = await setup();
    const m = await mk('Gruft');
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({
      shown: true,
      fogEnabled: false,
      walls: [{ id: 'g', x1: 0.5, y1: 0.3, x2: 0.5, y2: 0.4, kind: 'door', open: false, locked: false, secret: true }],
      traps: [{ id: 't1', ...at(5, 5), radius: 0, label: 'Fallgrube', note: '2W6', ability: 'dex', dc: 13 }],
      notes: [{ id: 'n1', ...at(1, 1), title: 'Wachstube', text: 'Zwei Pritschen' }],
      tokens: [{ id: 'fr', ...at(3, 5), label: 'Frodo', characterId: fc.id }],
    });
    let pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(pm.walls[0]).toMatchObject({ kind: 'wall', secret: false });
    expect(pm.traps).toEqual([]);
    expect(pm.notes).toEqual([]);
    expect((await frodo.agent.put(`/api/maps/${m.id}/doors/g`).set(CSRF).send({ open: true })).status).toBe(404);
    // DM öffnet: entdeckt
    await dm.agent.put(`/api/maps/${m.id}/doors/g`).set(CSRF).send({ open: true });
    pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(pm.walls[0]).toMatchObject({ kind: 'door', open: true });
    const dmv = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(dmv.notes[0]).toMatchObject({ title: 'Wachstube' });
    // Frodo tritt auf die Falle
    await frodo.agent.put(`/api/maps/${m.id}/tokens/fr`).set(CSRF).send(at(4, 5));
    expect(await prisma.rollRequest.count({ where: { storyId: story.id, purpose: 'trap' } })).toBe(0);
    await frodo.agent.put(`/api/maps/${m.id}/tokens/fr`).set(CSRF).send(at(5, 5));
    const rr = await prisma.rollRequest.findFirstOrThrow({ where: { storyId: story.id, purpose: 'trap' } });
    expect(rr).toMatchObject({ ability: 'dex', dc: 13, label: 'Falle: Fallgrube' });
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].traps[0].armed).toBe(false);
    // entschärft: kein zweites Auslösen
    await frodo.agent.put(`/api/maps/${m.id}/tokens/fr`).set(CSRF).send(at(4, 5));
    await frodo.agent.put(`/api/maps/${m.id}/tokens/fr`).set(CSRF).send(at(5, 5));
    expect(await prisma.rollRequest.count({ where: { storyId: story.id, purpose: 'trap' } })).toBe(1);
  });
});
