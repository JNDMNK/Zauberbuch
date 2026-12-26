import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { addRoom, computeDaylight, computeSightArea, computeVisibility, areaMask, derivePlan, emptyPlan, findRooms, FOG_SUB, LIGHT_PX, gridOf, lightAt, planGrid, samplePlans, setEdges, addWall, type MapWall, type WallStyle } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

// 12 × 10 Felder; Haus von (2,2) bis (8,8)
const g = gridOf({ cols: 12, rows: 10 });
let n = 0;
const wall = (x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'] = 'wall', open = false): MapWall => ({ id: `m${n++}`, x1: x1 / 12, y1: y1 / 10, x2: x2 / 12, y2: y2 / 10, kind, open, locked: false, secret: false, gate: false });
/** Westseite mit Öffnung bei y = 4…5 */
const house = (gap: MapWall['kind'] = 'wall', open = false) => [wall(2, 2, 8, 2), wall(8, 2, 8, 8), wall(8, 8, 2, 8), wall(2, 8, 2, 5), wall(2, 5, 2, 4, gap, open), wall(2, 4, 2, 2)];
const at = (i: number, j: number) => ({ x: (i + 0.5) / 12, y: (j + 0.5) / 10 });
const cell = (i: number, j: number) => ({ x: i + 0.5, y: j + 0.5 });
const idx = (i: number, j: number) => j * 12 + i;

describe('Räume', () => {
  it('geschlossene Bereiche sind Räume, Lücken machen sie zu draußen', () => {
    const rooms = findRooms(g, house('door', true));
    expect(rooms.count).toBe(2);
    expect([rooms.at(cell(0, 0)), rooms.at(cell(4, 4)), rooms.at(cell(10, 9))]).toEqual([0, 1, 0]);
    expect(findRooms(g, house().slice(1)).count).toBe(1);
    // Haus am Kartenrand
    expect(findRooms(g, [wall(0, 0, 12, 0), wall(12, 0, 12, 10), wall(12, 10, 0, 10), wall(0, 10, 0, 0)]).count).toBe(2);
  });
  it('Schrägen genau durch die Feldmitten sind dicht und teilen das Feld', () => {
    const rooms = findRooms(g, [wall(1, 1, 7, 7), wall(7, 7, 1, 7), wall(1, 7, 1, 1)]);
    expect(rooms.count).toBe(2);
    expect(rooms.at({ x: 3.2, y: 3.8 })).toBe(1);
    expect(rooms.at({ x: 3.8, y: 3.2 })).toBe(0);
  });
  it('Bauplan: Säulen sind keine Räume, ein Zaun trägt kein Dach, Gitter und Fenster schon', () => {
    const tavern = samplePlans.tavern();
    expect(findRooms(planGrid(tavern), derivePlan(tavern).walls).count).toBe(4);
    const crypt = samplePlans.crypt();
    const r = findRooms(planGrid(crypt), derivePlan(crypt).walls);
    expect(r.at({ x: 11.5, y: 5.5 })).toBe(r.at({ x: 13.5, y: 7.5 }));
    const yard = (s: WallStyle) => {
      const p = addRoom(emptyPlan(10, 10, 'g'), 2, 2, 5, 5, 'g', true, s);
      return findRooms(planGrid(p), derivePlan(p).walls).count;
    };
    expect(['stone', 'fence', 'low', 'ruin', 'bars', 'magic'].map((s) => yard(s as WallStyle))).toEqual([2, 1, 1, 1, 2, 2]);
    // Fenster in schräger Mauer bleibt eine Raumgrenze
    let p = addRoom(emptyPlan(10, 10, 'g'), 1, 1, 6, 6, 'w');
    p = addWall(p, { x: 1, y: 7 }, { x: 7, y: 1 });
    p = { ...p, lines: p.lines.map((l) => ({ ...l, holes: [{ at: 4, kind: 'window' as const }] })) };
    expect(findRooms(planGrid(p), derivePlan(p).walls).count).toBe(3);
  });
});

describe('Tageslicht', () => {
  it('ohne Öffnung dunkel, mit Fenster Lichtkegel und sonst dämmrig', () => {
    const closed = computeDaylight(g, house('door'), 'bright', [])!;
    expect([closed.at(cell(0, 0)), closed.at(cell(4, 4))]).toEqual(['bright', 'dark']);
    for (const w of [house('window'), house('door', true)]) {
      const day = computeDaylight(g, w, 'bright', [])!;
      expect([day.at(cell(3, 4)), day.at(cell(5, 4)), day.at(cell(3, 7)), day.at(cell(7, 4)), day.at(cell(10, 4))]).toEqual(['bright', 'bright', 'dim', 'dim', 'bright']);
    }
  });
  it('eine Mauer im Raum hält den Lichtkegel auf', () => {
    const day = computeDaylight(g, [...house('window'), wall(4, 3, 4, 6)], 'bright', [])!;
    expect([day.at(cell(3, 4)), day.at(cell(5, 4))]).toEqual(['bright', 'dim']);
  });
  it('dämmrig draußen: nur der Lichtkegel ist dämmrig; dunkel oder ohne Räume gilt das Kartenlicht', () => {
    const day = computeDaylight(g, house('window'), 'dim', [])!;
    expect([day.at(cell(3, 4)), day.at(cell(3, 7))]).toEqual(['dim', 'dark']);
    expect(computeDaylight(g, house('window'), 'dark', [])).toBeNull();
    expect(computeDaylight(g, house().slice(1), 'bright', [])).toBeNull();
  });
  it('durch eine offene Tür geht es eine Stufe dunkler in den Nebenraum', () => {
    const inner = (open: boolean) => [...house('window'), wall(6, 2, 6, 4), wall(6, 4, 6, 5, 'door', open), wall(6, 5, 6, 8)];
    const shut = computeDaylight(g, inner(false), 'bright', [])!;
    expect([shut.at(cell(4, 6)), shut.at(cell(7, 6))]).toEqual(['dim', 'dark']);
    const open = computeDaylight(g, inner(true), 'bright', [])!;
    expect([open.at(cell(6, 4)), open.at(cell(7, 7))]).toEqual(['dim', 'dark']);
  });
  it('Innenhof: freier Himmel, der Raum daneben bekommt sein Licht von dort', () => {
    expect(computeDaylight(g, house(), 'bright', [at(4, 4)])).toBeNull();
    const day = computeDaylight(g, [...house(), wall(6, 2, 6, 4), wall(6, 4, 6, 5, 'window'), wall(6, 5, 6, 8)], 'bright', [at(3, 3)])!;
    expect([day.at(cell(4, 6)), day.at(cell(6, 4)), day.at(cell(7, 7))]).toEqual(['bright', 'bright', 'dim']);
  });

  it('Sicht: im dunklen Raum hilft nur Dunkelsicht oder eine Lichtquelle, hinaus sieht man weiter', () => {
    const see = (walls: MapWall[], from: { x: number; y: number }, dv = 0, lights: { x: number; y: number; bright: number }[] = []) => {
      const args = [g, walls, 'bright', [{ ...from, darkvision: dv }], lights, computeDaylight(g, walls, 'bright', [])] as const;
      const [G, W, L, V, S, D] = args;
      const cells = computeVisibility(G, W as MapWall[], L, [...V], [...S], D);
      const mask = areaMask(g, computeSightArea(G, W as MapWall[], L, [...V], [...S], D));
      const px = (i: number, j: number) => mask[(j * FOG_SUB + 4) * 12 * FOG_SUB + i * FOG_SUB + 4] === 1;
      return (i: number, j: number) => {
        expect(px(i, j)).toBe(cells[idx(i, j)]);
        return cells[idx(i, j)];
      };
    };
    const dark = see(house('door'), at(4, 4));
    expect([dark(4, 4), dark(6, 6), dark(0, 4)]).toEqual([true, false, false]);
    const elf = see(house('door'), at(4, 4), 18);
    expect([elf(6, 6), elf(0, 4)]).toEqual([true, false]);
    const torch = see(house('door'), at(4, 4), 0, [{ ...at(4, 4), bright: 6 }]);
    expect(torch(6, 6)).toBe(true);
    const window = see(house('window'), at(4, 4));
    expect([window(6, 6), window(0, 4)]).toEqual([true, true]);
    // von draußen durch das Fenster in den Raum, aber nicht weiter in den dunklen Nebenraum
    const peek = see([...house('window'), wall(6, 2, 6, 4), wall(6, 4, 6, 5, 'window'), wall(6, 5, 6, 8)], at(0, 4));
    expect([peek(5, 4), peek(6, 4)]).toEqual([true, true]);
    const walls = house('door');
    const day = computeDaylight(g, walls, 'bright', []);
    expect([lightAt(g, walls, 'bright', [], at(4, 4), day), lightAt(g, walls, 'bright', [{ ...at(4, 5), bright: 1.5 }], at(4, 4), day), lightAt(g, walls, 'bright', [], at(0, 4), day)]).toEqual(['dark', 'bright', 'bright']);
  });

  it('große Karten bleiben schnell', () => {
    let p = emptyPlan(60, 60, 'g');
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) p = setEdges(addRoom(p, 1 + i * 6, 1 + j * 6, 6, 6, 's', true), [`v${1 + i * 6},${4 + j * 6}`], 'window');
    const { walls } = derivePlan(p);
    const start = performance.now();
    const day = computeDaylight(planGrid(p), walls, 'bright', [])!;
    expect(performance.now() - start).toBeLessThan(1500);
    expect(day.lit.length).toBeGreaterThan(0);
  });
});

describe('Karten mit überdachten Räumen', () => {
  beforeEach(async () => {
    await resetDb();
  });
  it('neue Karten haben überdachte Räume; Spieler sehen im Dunkeln nichts und bekommen Schatten übers Bild', async () => {
    const white = `data:image/png;base64,${(await sharp({ create: { width: 480, height: 400, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')}`;
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: white })).body;
    const { map } = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Haus', imageUrl: url, cols: 12, rows: 10 })).body;
    expect(map).toMatchObject({ indoor: true, skies: [] });
    const put = async (body: object) => (await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send(body)).body.map;
    const mine = async () => (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    const names = async () => (await mine()).tokens.map((t: { label: string }) => t.label).sort();
    const tone = async (i: number, j: number) => {
      // im Browser liegt das Licht multipliziert über dem Bild
      const m = await mine();
      const at = async (url: string, k: number) => (url ? (await sharp((await frodo.agent.get(url)).body).greyscale().raw().toBuffer())[(j * k + k / 2) * 12 * k + i * k + k / 2] : 255);
      return ((await at(m.imageUrl, 40)) * (await at(m.lightUrl, LIGHT_PX))) / 255;
    };
    const walls = house('door');
    await put({ shown: true, autoFog: true, walls, tokens: [{ id: 'f', ...at(4, 4), label: 'Frodo', characterId: ch.id }, { id: 'o', ...at(6, 6), label: 'Ork' }] });
    expect(await names()).toEqual(['Frodo']);
    // Tür auf: Licht fällt hinein, der Ork steht im Dämmerlicht
    await dm.agent.put(`/api/maps/${map.id}/doors/${walls[4].id}`).set(CSRF).send({ open: true });
    expect(await names()).toEqual(['Frodo', 'Ork']);
    expect(await tone(3, 4)).toBeGreaterThan(245);
    expect(await tone(6, 6)).toBeLessThan(190);
    expect(await tone(6, 6)).toBeGreaterThan(140);
    // ohne Nebel sind die Schatten ebenfalls da
    await put({ fogEnabled: false });
    expect(await tone(6, 6)).toBeLessThan(190);
    expect(await tone(0, 0)).toBeGreaterThan(245);
    // Innenhof und Schalter: überall hell; beides steht nur beim DM
    expect((await put({ skies: [at(4, 4)] })).skies).toHaveLength(1);
    expect(await tone(6, 6)).toBeGreaterThan(245);
    expect(await mine()).toMatchObject({ indoor: false, skies: [] });
    await put({ skies: [], indoor: false });
    expect(await tone(6, 6)).toBeGreaterThan(245);
  });
});
