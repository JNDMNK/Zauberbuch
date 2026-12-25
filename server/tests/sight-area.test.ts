import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { FOG_SUB, addExplored, addThing, areaMask, computeSightArea, computeVisibility, decodeFogDetail, derivePlan, emptyPlan, encodeFog, encodeFogDetail, gridOf, lightPolygons, planGrid, type FogDetail, type LightSource, type Lighting, type MapWall, type StoryMapDto, type Viewer } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

const g = gridOf({ cols: 10, rows: 10 });
const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });
const idx = (i: number, j: number) => j * 10 + i;
const wall = (x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'] = 'wall', open = false): MapWall => ({ id: `${x1}${y1}${x2}${y2}${kind}`, x1: x1 / 10, y1: y1 / 10, x2: x2 / 10, y2: y2 / 10, kind, open, locked: false, secret: false, gate: false });
/** Mauer bei x = 4 mit Fenster zwischen y = 4 und y = 6 */
const windowed = [wall(4, 0, 4, 4), wall(4, 4, 4, 6, 'window'), wall(4, 6, 4, 10)];

const see = (walls: MapWall[], lighting: Lighting, viewers: Viewer[], lights: LightSource[] = [], grid = g) => {
  const mask = areaMask(grid, computeSightArea(grid, walls, lighting, viewers, lights));
  return (x: number, y: number) => mask[Math.floor(y * FOG_SUB) * grid.cols * FOG_SUB + Math.floor(x * FOG_SUB)] === 1;
};

describe('Sichtbereich mit geraden Kanten', () => {
  it('durch ein Fenster fällt die Sicht als Kegel, auch mitten durch Felder', () => {
    // Auge bei (2, 5): Kanten laufen durch (4, 4) und (4, 6), also y = 5 ± (x − 2) / 2
    const s = see(windowed, 'bright', [{ x: 0.2, y: 0.5, darkvision: 0 }]);
    for (const x of [5.1, 6.3, 7.6, 8.9]) {
      const half = (x - 2) / 2;
      expect(s(x, 5 - half + 0.2)).toBe(true);
      expect(s(x, 5 - half - 0.2)).toBe(false);
      expect(s(x, Math.min(9.9, 5 + half - 0.2))).toBe(true);
      if (half < 4.7) expect(s(x, 5 + half + 0.2)).toBe(false);
    }
    expect(s(1, 9)).toBe(true);
  });

  it('Lücken durch Rundung lassen nichts durch, geschlossene Türen auch nicht', () => {
    const third = 10 / 3;
    const s = see([wall(5, 0, 5, third - 1e-5), wall(5, third + 1e-5, 5, 8, 'door'), wall(5, 8, 5, 10)], 'bright', [{ ...at(1, 3), darkvision: 0 }]);
    for (let y = 0.1; y < 10; y += 0.25) for (const x of [5.4, 7, 9.9]) expect(s(x, y)).toBe(false);
  });

  it('Mauern, die sich mitten kreuzen, geben eine Ecke', () => {
    const s = see([wall(3, 6, 8, 6), wall(6, 3, 6, 8)], 'bright', [{ x: 0.45, y: 0.45, darkvision: 0 }]);
    expect(s(5.8, 5.8)).toBe(true);
    expect(s(6.4, 6.4)).toBe(false);
  });

  it('Säulen sind ganz zu sehen und werfen einen Schatten', () => {
    const plan = addThing(emptyPlan(10, 10), 'pillar', 5, 5);
    const { walls } = derivePlan(plan);
    expect(walls).toHaveLength(4);
    const s = see(walls, 'bright', [{ ...at(1, 5), darkvision: 0 }], [], planGrid(plan));
    expect(s(5.7, 5.5)).toBe(true);
    expect(s(6.4, 5.5)).toBe(false);
    expect(s(6.4, 3)).toBe(true);
  });

  it('Dunkelheit: Dunkelsicht als Kreis, Licht nur in Sichtlinie', () => {
    const dv = see([], 'dark', [{ ...at(0, 0), darkvision: 6 }]);
    expect(dv(4.5, 0.5)).toBe(true);
    expect(dv(4.5, 4.5)).toBe(false);
    const eye = [{ ...at(1, 5), darkvision: 0 }];
    const torch = [{ ...at(8, 5), bright: 1.5 }];
    expect(see(windowed, 'dark', eye, torch)(7.5, 5.5)).toBe(true);
    expect(see(windowed, 'dark', eye, torch)(5, 5.5)).toBe(false);
    expect(see([wall(4, 0, 4, 10)], 'dark', eye, torch)(7.5, 5.5)).toBe(false);
  });

  it('Lichtschein endet an der Mauer und fällt nur durch die offene Tür', () => {
    const walls = [wall(5, 0, 5, 4), wall(5, 4, 5, 5, 'door', false), wall(5, 5, 5, 10)];
    const far = (w: MapWall[]) => Math.max(...lightPolygons(g, w, [{ ...at(3, 4), radius: 6 }])[0].map(([x]) => x));
    expect(far(walls)).toBeLessThan(5.2);
    expect(far(walls.map((w) => ({ ...w, open: true })))).toBeGreaterThan(9);
  });

  it('stimmt an den Feldmitten mit der Feldberechnung überein', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let differs = 0, total = 0;
    for (let run = 0; run < 60; run++) {
      const walls = Array.from({ length: 12 }, () => {
        const x = Math.floor(rnd() * 9), y = Math.floor(rnd() * 9), l = 1 + Math.floor(rnd() * 4);
        return rnd() < 0.5 ? wall(x, y, Math.min(10, x + l), y) : wall(x, y, x, Math.min(10, y + l));
      });
      const viewers = [{ ...at(Math.floor(rnd() * 10), Math.floor(rnd() * 10)), darkvision: 4 }];
      const lights = [{ ...at(Math.floor(rnd() * 10), Math.floor(rnd() * 10)), bright: 3 }];
      for (const light of ['bright', 'dark'] as const) {
        const cells = computeVisibility(g, walls, light, viewers, lights);
        const s = see(walls, light, viewers, lights);
        cells.forEach((v, n) => {
          total++;
          // knapp neben der Mitte: Linien genau durch eine Mauerecke dürfen verschieden ausgehen
          const c = [0.44, 0.56].flatMap((a) => [0.44, 0.56].map((b) => s((n % 10) + a, Math.floor(n / 10) + b)));
          if (v ? !c.some(Boolean) : c.every(Boolean)) differs++;
        });
      }
    }
    expect(differs / total).toBeLessThan(0.002);
  });

  it('Erkundetes: angeschnittene Felder als Teilfelder, einmal ganz gesehen bleibt ganz offen', () => {
    const cells = new Array<boolean>(100).fill(false);
    const detail: FogDetail = new Map();
    const look = (x: number, y: number) => {
      const v = [{ x, y, darkvision: 0 }];
      return addExplored(g, cells, detail, computeSightArea(g, windowed, 'bright', v, []), computeVisibility(g, windowed, 'bright', v, []));
    };
    expect(look(0.25, 0.55)).toBe(true);
    expect(look(0.25, 0.55)).toBe(false);
    expect(cells[idx(1, 1)] && !detail.has(idx(1, 1))).toBe(true);
    expect(detail.size).toBeGreaterThan(5);
    expect(decodeFogDetail(encodeFogDetail(detail))).toEqual(detail);
    const before = detail.size;
    for (const y of [0.15, 0.35, 0.45, 0.65, 0.85]) look(0.35, y);
    expect(detail.size).not.toBe(before);
    expect(cells[idx(6, 5)] && !detail.has(idx(6, 5))).toBe(true);
  });
});

describe('Kartenbild mit Sichtkanten', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('brennt den Kegel ein, merkt sich angeschnittene Felder, der Pinsel öffnet sie ganz', async () => {
    const white = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#fff' } }).png().toBuffer();
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: `data:image/png;base64,${white.toString('base64')}` })).body;
    const { id } = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const put = async (body: object) => (await dm.agent.put(`/api/maps/${id}`).set(CSRF).send(body)).body.map as StoryMapDto;
    const view = async () => (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0] as StoryMapDto;
    const pixels = async () => {
      const { data, info } = await sharp((await frodo.agent.get((await view()).imageUrl)).body).raw().toBuffer({ resolveWithObject: true });
      return (x: number, y: number) => data[(Math.round(y * 40) * info.width + Math.round(x * 40)) * info.channels];
    };
    const tokens = (x: number, y: number) => [{ id: 'f', x, y, label: 'Frodo', characterId: ch.id }];
    const first = await put({ shown: true, autoFog: true, walls: windowed, tokens: tokens(0.2, 0.5) });
    expect(first.fogDetail).not.toBe('');
    let px = await pixels();
    // Kante bei x = 7: y = 2,5 – beide Punkte liegen im selben Feld
    expect(px(7, 2.7)).toBeGreaterThan(240);
    expect(px(7, 2.2)).toBeLessThan(30);
    expect((await view()).sight).toBeNull();
    const dmMap = (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0] as StoryMapDto;
    expect(dmMap.sight?.near).toHaveLength(1);

    // weg vom Fenster: Erkundetes bleibt abgedunkelt, mit derselben Kante
    await put({ tokens: tokens(0.35, 0.05) });
    px = await pixels();
    expect(px(7, 2.8)).toBeGreaterThan(40);
    expect(px(7, 2.8)).toBeLessThan(140);
    expect(px(7, 2.1)).toBeLessThan(30);

    // Pinsel über das angeschnittene Feld: ganz offen, die übrigen Kanten bleiben
    const now = await put({ autoFog: false });
    const brushed = await put({ fog: now.fog, fogPainted: encodeFog(Array.from({ length: 100 }, (_, n) => n === idx(7, 2))) });
    expect(decodeFogDetail(brushed.fogDetail).has(idx(7, 2))).toBe(false);
    expect(brushed.fogDetail).not.toBe('');
    // „Alles verdecken“ räumt auch angeschnittene Felder weg
    expect((await put({ fog: encodeFog(new Array(100).fill(false)) })).fogDetail).toBe('');
    px = await pixels();
    expect(px(7, 3.5)).toBeLessThan(30);
  });
});
