import { beforeEach, describe, expect, it } from 'vitest';
import { cellAt, computeGrid, decodeFog, encodeFog, gridDistance, gridOf, snapToGrid } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Karten', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Nebel-Kodierung', () => {
    const cells = Array.from({ length: 37 }, (_, i) => i % 3 === 0);
    expect(decodeFog(encodeFog(cells), 37)).toEqual(cells);
    expect(decodeFog('', 5)).toEqual([false, false, false, false, false]);
  });

  it('DM legt Karte an; Spieler sehen nur freigegebene mit sichtbaren Markierungen; Original bleibt verborgen', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const base = `/api/maps/stories/${story.id}`;
    expect((await frodo.agent.post(base).set(CSRF).send({ name: 'x', imageUrl: url, cols: 10, rows: 8 })).status).toBe(403);
    const map = (await dm.agent.post(base).set(CSRF).send({ name: 'Minen', imageUrl: url, cols: 10, rows: 8 })).body.map;
    expect((await frodo.agent.get(base)).body.maps).toEqual([]);
    expect((await frodo.agent.get(url)).status).toBe(404);
    const fog = encodeFog(Array.from({ length: 80 }, (_, i) => i < 30));
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({
      shown: true,
      fog,
      markers: [
        { id: 'a', x: 0.2, y: 0.3, label: 'Eingang', color: 'green', visible: true, note: 'Wache schläft' },
        { id: 'b', x: 0.8, y: 0.9, label: 'Schatzkammer', color: 'amber', visible: false, note: 'Falle' },
      ],
    });
    const pv = (await frodo.agent.get(base)).body.maps[0];
    expect(pv).toMatchObject({ name: 'Minen', shown: true, fog });
    expect(pv.markers).toEqual([expect.objectContaining({ label: 'Eingang', note: '' })]);
    // Spieler bekommen nur das Bild mit eingebranntem Nebel, das Original bleibt verborgen
    expect(pv.imageUrl).toMatch(new RegExp(`^/api/maps/${map.id}/image\\?v=`));
    expect((await frodo.agent.get(url)).status).toBe(404);
    const img = await frodo.agent.get(pv.imageUrl);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    // Markierung unter dem Nebel wird gar nicht erst ausgeliefert
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ fog: encodeFog(Array.from({ length: 80 }, (_, i) => i < 10)) });
    expect((await frodo.agent.get(base)).body.maps[0].markers).toEqual([]);
    expect((await dm.agent.post(`/api/maps/${map.id}/present`).set(CSRF)).status).toBe(200);
    expect((await frodo.agent.delete(`/api/maps/${map.id}`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF)).status).toBe(204);
  });

  it('brennt verdeckte Felder ins Bild ein', async () => {
    const sharp = (await import('sharp')).default;
    const { bakeFog } = await import('../src/routes/maps');
    const white = await sharp({ create: { width: 100, height: 80, channels: 3, background: '#ffffff' } }).png().toBuffer();
    // 10 × 8 Felder, nur die obere Zeile aufgedeckt
    const baked = await bakeFog(white, gridOf({ cols: 10, rows: 8 }), encodeFog(Array.from({ length: 80 }, (_, i) => i < 10)));
    const { data, info } = await sharp(baked).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => data[(y * info.width + x) * info.channels];
    expect(info.width).toBe(100);
    expect(px(50, 4)).toBeGreaterThan(200); // aufgedeckt: weiß
    expect(px(50, 60)).toBeLessThan(30); // verdeckt: dunkel
    expect(px(99, 79)).toBeLessThan(30);
  });

  it('Figuren: Spieler bewegen nur eigene, Figuren unter dem Nebel bleiben verborgen; Ping', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const base = `/api/maps/stories/${story.id}`;
    const map = (await dm.agent.post(base).set(CSRF).send({ name: 'Minen', imageUrl: url, cols: 10, rows: 8 })).body.map;
    expect((await dm.agent.get(base)).body.characters).toEqual([{ id: ch.id, name: 'Frodo' }]);
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({
      shown: true,
      autoFog: false,
      fog: encodeFog(Array.from({ length: 80 }, (_, i) => i < 10)),
      tokens: [
        { id: 't1', x: 0.05, y: 0.05, label: 'Frodo', color: 'blue', characterId: ch.id },
        { id: 't2', x: 0.9, y: 0.9, label: 'Ork', color: 'red', characterId: null },
      ],
    });
    // Frodo sieht seine Figur (auch im Nebel), den Ork im Nebel nicht
    let fm = (await frodo.agent.get(base)).body.maps[0];
    expect(fm.tokens).toEqual([expect.objectContaining({ id: 't1', mine: true })]);
    expect((await frodo.agent.put(`/api/maps/${map.id}/tokens/t1`).set(CSRF).send({ x: 0.5, y: 0.9 })).status).toBe(200);
    fm = (await frodo.agent.get(base)).body.maps[0];
    expect(fm.tokens[0]).toMatchObject({ x: 0.5, y: 0.9 });
    // Sam sieht Frodos Figur jetzt nicht mehr (im Nebel) und darf sie nicht bewegen
    expect((await sam.agent.get(base)).body.maps[0].tokens).toEqual([]);
    expect((await sam.agent.put(`/api/maps/${map.id}/tokens/t1`).set(CSRF).send({ x: 0.1, y: 0.1 })).status).toBe(403);
    expect((await frodo.agent.put(`/api/maps/${map.id}/tokens/t2`).set(CSRF).send({ x: 0.1, y: 0.1 })).status).toBe(403);
    expect((await dm.agent.put(`/api/maps/${map.id}/tokens/t2`).set(CSRF).send({ x: 0.1, y: 0.05 })).status).toBe(200);
    expect((await sam.agent.get(base)).body.maps[0].tokens).toEqual([expect.objectContaining({ id: 't2', mine: false })]);
    expect((await sam.agent.post(`/api/maps/${map.id}/ping`).set(CSRF).send({ x: 0.3, y: 0.3 })).status).toBe(204);
    expect((await sam.agent.post(`/api/maps/${map.id}/ping`).set(CSRF).send({ x: 3, y: 0.3 })).status).toBe(400);
  });

  it('Raster-Mathematik: Kalibrierung, Feld unter Punkt, Einrasten, Entfernung', () => {
    // Bild 1000 × 800 px (aspect 0,8), Felder 50 px (= 0,05 Bildbreiten), erste Linie bei 20 px
    const g = computeGrid(0.05, 0.02, 0.03, 0.8);
    expect(g.gridX0).toBeCloseTo(-0.03);
    expect(g.gridY0).toBeCloseTo(-0.02);
    expect(g.cols).toBe(21);
    expect(g.rows).toBe(17);
    expect(cellAt(g, 0.021, 0.04)).toEqual({ i: 1, j: 1 }); // y 32 px → 0,032 Bildbreiten
    expect(cellAt(g, 0.01, 0.01)).toEqual({ i: 0, j: 0 });
    const s1 = snapToGrid(g, 0.03, 0.05, 1);
    expect(s1.x).toBeCloseTo(0.045);
    const s2 = snapToGrid(g, 0.03, 0.05, 2);
    expect(s2.x).toBeCloseTo(0.02);
    expect(gridDistance(g, { x: 0.045, y: 0.05 / 0.8 }, { x: 0.245, y: 0.15 / 0.8 })).toBe(4);
    // alte Karte ohne Kalibrierung
    expect(gridOf({ cols: 10, rows: 8 })).toMatchObject({ cell: 0.1, gridX0: 0, aspect: 0.8 });
  });

  it('Kalibrieren setzt Raster, löscht den Nebel und rastet Figuren ein', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 32, rows: 26, aspect: 0.8 })).body.map;
    expect(map).toMatchObject({ calibrated: false });
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ fog: encodeFog(Array.from({ length: 832 }, () => true)), tokens: [{ id: 'd', x: 0.33, y: 0.33, label: 'Drache', size: 4 }] });
    const r = await dm.agent.put(`/api/maps/${map.id}/grid`).set(CSRF).send({ cell: 0.05, offsetX: 0.02, offsetY: 0.03, aspect: 0.8 });
    expect(r.body.map).toMatchObject({ calibrated: true, cols: 21, rows: 17, fog: '' });
    // gerade Größe → Rasterkreuzung: x = -0,03 + k·0,05
    const tx = r.body.map.tokens[0].x;
    expect(Math.abs(((tx + 0.03) / 0.05) - Math.round((tx + 0.03) / 0.05))).toBeLessThan(1e-6);
    expect(r.body.map.tokens[0].size).toBe(4);
  });

  it('Mauern und Türen: Spieler erhalten nur Linien im aufgedeckten Bereich und öffnen nur unverschlossene', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({
      shown: true,
      fog: encodeFog(Array.from({ length: 100 }, (_, i) => i < 50)), // obere Hälfte aufgedeckt
      walls: [
        { id: 'w1', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.1 },
        { id: 'd1', x1: 0.2, y1: 0.3, x2: 0.3, y2: 0.3, kind: 'door' },
        { id: 'd2', x1: 0.6, y1: 0.2, x2: 0.7, y2: 0.2, kind: 'door', locked: true },
        { id: 'd3', x1: 0.2, y1: 0.8, x2: 0.3, y2: 0.8, kind: 'door' },
      ],
    });
    const pw = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].walls;
    expect(pw.map((w: { id: string }) => w.id).sort()).toEqual(['d1', 'd2', 'w1']);
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].walls).toHaveLength(4);
    expect((await frodo.agent.put(`/api/maps/${map.id}/doors/d1`).set(CSRF).send({ open: true })).body.map.walls.find((w: { id: string }) => w.id === 'd1').open).toBe(true);
    expect((await frodo.agent.put(`/api/maps/${map.id}/doors/d2`).set(CSRF).send({ open: true })).body.error.code).toBe('door_locked');
    expect((await frodo.agent.put(`/api/maps/${map.id}/doors/d3`).set(CSRF).send({ open: true })).status).toBe(404);
    expect((await frodo.agent.put(`/api/maps/${map.id}/doors/w1`).set(CSRF).send({ open: true })).status).toBe(404);
    const r = await dm.agent.put(`/api/maps/${map.id}/doors/d2`).set(CSRF).send({ open: true, locked: false });
    expect(r.body.map.walls.find((w: { id: string }) => w.id === 'd2')).toMatchObject({ open: true, locked: false });
  });
});
