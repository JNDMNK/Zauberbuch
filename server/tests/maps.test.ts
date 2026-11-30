import { beforeEach, describe, expect, it } from 'vitest';
import { decodeFog, encodeFog } from '@zauberbuch/shared';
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
    const baked = await bakeFog(white, 10, 8, encodeFog(Array.from({ length: 80 }, (_, i) => i < 10)));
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
});
