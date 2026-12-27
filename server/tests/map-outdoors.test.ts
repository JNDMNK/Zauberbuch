import { describe, expect, it } from 'vitest';
import { GROWTH, PLAN_MAX_LIGHTS, PLAN_MAX_WALLS, SCATTER_KINDS, VILLAGE_STYLES, WILD_STYLES, addRoom, addThing, derivePlan, emptyPlan, generateVillage, generateWild, mapPlanSchema, paintFloor, planGrid, planRelief, planRooms, reachableCells, scatter, setEdges, setHeight, setRamp, sizeOf, stepWalls, thingInfo, unscatter, type MapPlan } from '@zauberbuch/shared';

const SIZES = [[16, 12], [24, 17], [36, 26], [50, 36]] as const;
const plain = (p: MapPlan) => ({ ...p, things: p.things.map(({ id: _i, ...t }) => t) });
const cellsOf = (p: MapPlan, t: MapPlan['things'][number]) => {
  const s = sizeOf(p, t);
  return Array.from({ length: s.w * s.h }, (_, n) => (t.j + Math.floor(n / s.w)) * p.cols + t.i + (n % s.w));
};
/** Felder, die eine Figur nicht erreicht, wenn alle Türen offen sind */
function unreached(p: MapPlan): number {
  const walls = derivePlan(p).walls.map((w) => (w.kind === 'door' ? { ...w, open: true } : w));
  const blocked = new Set(p.things.filter((t) => thingInfo(p, t.type).blocks).flatMap((t) => cellsOf(p, t)));
  const cells = Array.from(p.floor, (_, n) => n).filter((n) => !blocked.has(n)), c = cells[0];
  const seen = reachableCells(planGrid(p), stepWalls(planGrid(p), walls, planRelief(p)), { x: ((c % p.cols) + 0.5) / p.cols, y: (Math.floor(c / p.cols) + 0.5) / p.rows }, 5000);
  return cells.filter((n) => !seen.has(n)).length;
}
/** Objekte, die auf demselben Feld stehen (flache liegen unter anderen) */
const stacked = (p: MapPlan) => {
  const all = p.things.filter((t) => !thingInfo(p, t.type).flat).flatMap((t) => cellsOf(p, t));
  return all.length - new Set(all).size;
};
const check = (p: MapPlan, label: string) => {
  expect(mapPlanSchema.safeParse(p).success, label).toBe(true);
  expect(unreached(p), label).toBe(0);
  expect(stacked(p), label).toBe(0);
  const d = derivePlan(p);
  expect(d.walls.length, label).toBeLessThan(PLAN_MAX_WALLS * 0.75);
  expect(d.lights.length, label).toBeLessThan(PLAN_MAX_LIGHTS);
  expect(p.things.length, label).toBeLessThanOrEqual(440);
};

describe('Wildnis auswürfeln', () => {
  it('alles ist erreichbar, nichts steht übereinander, der Plan bleibt in den Grenzen', () => {
    for (const style of WILD_STYLES)
      for (const [cols, rows] of SIZES)
        for (let seed = 1; seed <= 8; seed++) check(generateWild({ cols, rows, style, seed, growth: GROWTH[seed % 3], trail: seed % 2 === 0, river: seed % 4 < 2 }), `${style} ${cols}×${rows} #${seed}`);
  });

  it('Weg, Fluss und Bewuchs folgen der Auswahl, gleicher Startwert ergibt dieselbe Karte', () => {
    const o = { cols: 36, rows: 26, style: 'forest' as const, seed: 5, growth: 'normal' as const, trail: true, river: true };
    const p = generateWild(o), side = (i: number) => Array.from({ length: p.rows }, (_, j) => p.floor[j * p.cols + i]);
    expect(plain(generateWild(o))).toEqual(plain(p));
    expect(p.floor).toContain('w'); // Brücke
    expect(side(0)).toContain('e');
    expect(side(35)).toContain('e');
    expect(generateWild({ ...o, trail: false, river: false }).floor).not.toContain('w');
    const count = (growth: (typeof GROWTH)[number]) => [1, 2, 3].reduce((s, seed) => s + generateWild({ ...o, seed, growth }).things.length, 0);
    expect(count('loose')).toBeLessThan(count('normal'));
    expect(count('normal')).toBeLessThan(count('dense'));
    expect(generateWild({ ...o, style: 'mountain' }).heights).toMatch(/[2-4]/);
  });
});

describe('Dorf auswürfeln', () => {
  it('jedes Haus ist erreichbar und hat ein Dach, das Dorf selbst liegt unter freiem Himmel', () => {
    for (const style of VILLAGE_STYLES)
      for (const [cols, rows] of SIZES)
        for (let seed = 1; seed <= 8; seed++) {
          const label = `${style} ${cols}×${rows} #${seed}`, p = generateVillage({ cols, rows, style, seed, palisade: seed % 2 === 0 });
          check(p, label);
          const { rooms, open } = planRooms(p), indoors = new Set(rooms.cells.filter((n) => n > 0 && !open.has(n)));
          expect(indoors.size, label).toBeGreaterThanOrEqual(cols < 20 ? 2 : 4);
          // der Platz mit dem schwarzen Brett ist kein Raum mit Dach
          const board = p.things.find((t) => t.type === 'notice');
          if (board) expect(indoors.has(rooms.at({ x: board.i + 0.5, y: board.j + 0.5 })), label).toBe(false);
          if (seed % 2 === 0) expect(Object.values(p.edges), label).toContain('gate');
        }
  });
});

describe('Verstreuen', () => {
  const all = (p: MapPlan) => Array.from(p.floor, (_, n) => n);
  const dice = () => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647; };

  it('nichts auf Dielen, in Mauern, vor Türen, an Aufgängen oder auf anderen Objekten', () => {
    let p = addRoom(emptyPlan(20, 16, 'g'), 4, 4, 6, 5, 'w');
    p = setRamp(setHeight(setEdges(p, ['h6,9'], 'door'), 13, 8, 5, 5, 1), 'v13,10', 'ramp');
    p = addThing(paintFloor(p, 0, 13, 4, 3, 'O'), 'well', 15, 2);
    p = { ...p, starts: [{ id: 's1', x: 1.5, y: 1.5, side: 'party' }] };
    const out = scatter(p, all(p), SCATTER_KINDS, { density: 1, r: dice() });
    expect(out.things.length).toBeGreaterThan(40);
    expect(stacked(out)).toBe(0);
    const used = new Set(out.things.slice(1).flatMap((t) => cellsOf(out, t)));
    for (const n of used) expect('wO').not.toContain(p.floor[n]);
    for (const [i, j] of [[6, 9], [12, 10], [13, 10], [1, 1]]) expect(used.has(j * 20 + i), `${i},${j}`).toBe(false);
    for (const t of out.things) {
      const s = sizeOf(out, t);
      // kein Baum mitten auf einer Kliffkante
      expect(new Set(cellsOf(out, t).map((n) => out.heights[n])).size, `${t.type} ${t.i},${t.j} ${s.w}`).toBe(1);
    }
    expect(unreached({ ...out, floor: out.floor })).toBe(0);
    // Entfernen nimmt nur Verstreutes
    expect(unscatter(out, all(out)).things.map((t) => t.type)).toEqual(['well']);
    expect(unscatter(p, all(p))).toBe(p);
  });

  it('im Wasser wachsen nur Schilf und Seerosen, und nur mit Blumen', () => {
    const lake = emptyPlan(10, 10, 'o');
    expect(scatter(lake, all(lake), ['leafy', 'rocks'], { density: 1, r: dice() }).things).toHaveLength(0);
    expect(new Set(scatter(lake, all(lake), ['leafy', 'flowers'], { density: 1, r: dice() }).things.map((t) => t.type))).toEqual(new Set(['reeds', 'lilies']));
  });

  it('nie mehr als 500 Objekte, und Felsen bleiben unter der Grenze für Mauern', () => {
    const big = emptyPlan(60, 60, 'g');
    let p = big;
    for (let n = 0; n < 5; n++) p = scatter(p, all(big), ['rocks', 'bushes'], { density: 1, r: dice() });
    expect(p.things).toHaveLength(500);
    expect(derivePlan(p).walls.length).toBeLessThanOrEqual(800);
  });
});
