import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { clampTvFrame, gridOf, reframe, tvFocus, tvFollow, tvFrameAround, tvFrameRect, tvLayout, TV_RATIO } from '@zauberbuch/shared';
import { app, createUser, CSRF, prisma } from './helpers';

const g = gridOf({ cols: 50, rows: 40, gridX0: 0, gridY0: 0, cell: 1 / 50, aspect: 0.8 });
const at = (x: number, y: number, more = {}) => ({ x: x / 50, y: y / 40, ...more });
const W = 1600, H = 900;
/** sichtbare Felder: links, oben, rechts, unten */
const seen = (l: { width: number; x: number; y: number }) => [-l.x, -l.y, W - l.x, H - l.y].map((v) => (v / l.width) * 50);

describe('Ausschnitt auf der Tisch-Anzeige', () => {
  it('folgt im Kampf allen Figuren, sonst der Gruppe', () => {
    const hero = at(10, 10, { characterId: 'a' }), foe = at(24, 12);
    const fight = seen(tvFollow(null, tvFocus(g, [hero, foe], true), W, H, 0.8));
    expect(fight[0]).toBeLessThan(9);
    expect(fight[2]).toBeGreaterThan(25);
    const walk = seen(tvFollow(null, tvFocus(g, [hero, at(45, 35)], false), W, H, 0.8));
    expect(walk[2]).toBeLessThan(40);
    // besiegte Gegner halten das Bild nicht fest, gefallene Helden schon
    expect(tvFocus(g, [hero, { ...foe, down: true }], true)).toEqual(tvFocus(g, [hero], true));
    expect(tvFocus(g, [hero, { ...at(30, 30, { characterId: 'b' }), down: true }], true)).not.toEqual(tvFocus(g, [hero], true));
    // niemand da: ganze Karte
    expect(tvFocus(g, [foe], false)).toBeNull();
    expect(tvFollow(null, null, W, H, 0.8)).toEqual(tvLayout(null, W, H, 0.8));
  });

  it('bleibt bei kleinen Schritten stehen, fährt mit und zoomt heraus', () => {
    const view = (prev: Parameters<typeof tvFollow>[0], ...p: [number, number][]) => tvFollow(prev, tvFocus(g, p.map(([x, y]) => at(x, y, { characterId: 'c' })), true), W, H, 0.8);
    const first = view(null, [20, 20], [22, 20]);
    expect(view(first, [21, 20], [23, 20])).toBe(first);
    const moved = view(first, [30, 20], [32, 20]);
    expect(seen(moved)[0]).toBeGreaterThan(seen(first)[0]);
    const wide = view(moved, [3, 3], [47, 37]);
    expect(wide).toEqual(tvLayout(null, W, H, 0.8));
    // wieder beisammen: näher heran
    expect(view(wide, [20, 20], [22, 20]).width).toBeGreaterThan(wide.width * 1.6);
  });

  it('zeigt am Kartenrand keine Leere und die ganze Karte mittig', () => {
    const corner = tvFollow(null, tvFocus(g, [at(1, 1, { characterId: 'a' })], true), W, H, 0.8);
    expect(corner.x).toBeCloseTo(0);
    expect(corner.y).toBeCloseTo(0);
    const whole = tvLayout(null, W, H, 0.8);
    expect(whole.width * 0.8).toBeCloseTo(H);
    expect(whole.x).toBeCloseTo((W - whole.width) / 2);
  });

  it('hält den Rahmen auf der Karte und zeigt ihn ganz', () => {
    expect(clampTvFrame({ x: 0.9, y: 0.9, w: 0.5 }, 0.8)).toEqual({ x: 0.5, y: 1 - (0.5 * TV_RATIO) / 0.8, w: 0.5 });
    // breite, flache Karte: Rahmen nie höher als sie
    expect(clampTvFrame({ x: 0, y: 0, w: 1 }, 0.3).w).toBeCloseTo(0.3 / TV_RATIO);
    const f = tvFrameAround({ x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, 0.8);
    const l = tvLayout(tvFrameRect(f, 0.8), W, H, 0.8);
    expect(seen(l)[0]).toBeCloseTo(f.x * 50);
    expect(seen(l)[1] / 40).toBeCloseTo(f.y);
    // Karte links um 10 Felder größer: dieselbe Stelle
    expect(reframe({ x: 10, y: 0, cols: 50, rows: 40 }, { cols: 60, rows: 40 }).frame({ x: 0.2, y: 0.25, w: 0.5 })).toEqual({ x: 20 / 60, y: 0.25, w: 25 / 60 });
  });

  it('speichert je Karte, Spieler erfahren nichts davon', async () => {
    const dm = await createUser('tv-meister', 'dungeonmaster');
    const player = await createUser('tv-frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [player.user.id] })).body.story;
    const m = await prisma.storyMap.create({ data: { storyId: story.id, name: 'Halle', imageUrl: '/api/dm-notes/images/abcdefghij', cols: 20, rows: 10, shown: true } });
    const token = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'map', id: m.id });
    const tv = async () => (await request(app).get(`/api/display/t/${token}`)).body.map.tvView;
    const put = (tvView: unknown) => dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ tvView });
    // vorhandene Karten: automatisch folgen
    expect(await tv()).toEqual({ mode: 'auto', frame: null });
    const frame = { x: 0.1, y: 0.2, w: 0.4 };
    expect((await put({ mode: 'frame', frame })).body.map.tvView).toEqual({ mode: 'frame', frame });
    expect(await tv()).toEqual({ mode: 'frame', frame });
    const seenByPlayer = (await player.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(seenByPlayer.tvView).toEqual({ mode: 'auto', frame: null });
    expect((await player.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ tvView: { mode: 'all' } })).status).toBe(403);
    expect((await put({ mode: 'all', frame })).status).toBe(200);
    expect(await tv()).toEqual({ mode: 'all', frame });
    expect((await put({ mode: 'weg' })).status).toBe(400);
    expect((await put({ mode: 'frame', frame: { x: 2, y: 0, w: 1 } })).status).toBe(400);
    // andere Änderungen lassen den Ausschnitt stehen
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({ name: 'Große Halle' });
    expect(await tv()).toEqual({ mode: 'all', frame });
    const copy = (await dm.agent.post(`/api/maps/${m.id}/duplicate`).set(CSRF).send({ name: 'Kopie' })).body.map;
    expect(copy.tvView).toEqual({ mode: 'all', frame });
    await prisma.storyMap.update({ where: { id: m.id }, data: { tvView: 'kaputt' } });
    expect(await tv()).toEqual({ mode: 'auto', frame: null });
  });
});
