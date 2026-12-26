import { describe, expect, it } from 'vitest';
import { addRoom, arcPoints, arcWalls, cliffArcs, computeVisibility, cornerNear, cutPiece, derivePlan, emptyPlan, findRooms, floorAtPoint, heightAt, inNook, mainFloor, mapPlanSchema, movePiece, paintAt, pastePiece, planGrid, planRelief, reachableCells, resizePlan, rotatePiece, setEdges, setHeight, setRound, sightWalls, stepWalls, tidyRounds, wallArcs, type MapPlan } from '@zauberbuch/shared';

const at = (p: MapPlan, i: number, j: number) => ({ x: (i + 0.5) / p.cols, y: (j + 0.5) / p.rows });
const sees = (p: MapPlan, from: [number, number], to: [number, number]) =>
  computeVisibility(planGrid(p), derivePlan(p).walls, 'bright', [{ ...at(p, ...from), darkvision: 0 }], [], null, planRelief(p))[to[1] * p.cols + to[0]];
const walks = (p: MapPlan, from: [number, number]) => reachableCells(planGrid(p), derivePlan(p).walls, at(p, ...from), 60, undefined, undefined, planRelief(p));
const room = (r: number | false, w = 6, h = 6) => addRoom(emptyPlan(14, 14, 'g'), 3, 3, w, h, 's', r);

describe('Runde Mauerecken', () => {
  it('ersetzt die Enden beider Mauern durch einen geschlossenen Bogen', () => {
    for (const r of [1, 2, 3]) {
      const p = room(r), walls = derivePlan(p).walls;
      expect(wallArcs(p)).toHaveLength(4);
      // jedes Ende trifft genau ein anderes: ein geschlossener Ring
      const ends = new Map<string, number>();
      for (const w of walls) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { const k = `${(x * 14).toFixed(4)},${(y * 14).toFixed(4)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
      expect([...ends.values()].every((n) => n === 2)).toBe(true);
      const rooms = findRooms(planGrid(p), walls);
      expect(rooms.count).toBe(2);
      expect(rooms.cells[6 * 14 + 6]).toBe(1);
      expect(rooms.cells[3 * 14 + 3]).toBe(r > 1 ? 0 : 1);
    }
  });
  it('kommt mit keinem Radius einer Feldmitte zu nahe', () => {
    for (let r = 0.5; r <= 8; r += 0.5) {
      const pts = arcPoints({ x: 0, y: 0, sx: 1, sy: 1, r });
      for (let j = 0; j < r; j++)
        for (let i = 0; i < r; i++)
          for (let n = 1; n < pts.length; n++) {
            const a = pts[n - 1], b = pts[n], dx = b.x - a.x, dy = b.y - a.y;
            const t = Math.max(0, Math.min(1, ((i + 0.5 - a.x) * dx + (j + 0.5 - a.y) * dy) / (dx * dx + dy * dy)));
            expect(Math.hypot(a.x + dx * t - i - 0.5, a.y + dy * t - j - 0.5)).toBeGreaterThan(0.01);
          }
    }
  });
  it('Sicht und Bewegung enden am Bogen, das Eckfeld gehört bei großem Radius nach draußen', () => {
    const p = room(2);
    expect(sees(p, [6, 6], [2, 2])).toBe(false);
    expect(walks(p, [6, 6]).has(2 * 14 + 2)).toBe(false);
    expect(walks(p, [6, 6]).has(3 * 14 + 3)).toBe(false);
    expect(walks(p, [1, 1]).has(3 * 14 + 3)).toBe(true);
    expect(walks(p, [1, 1]).has(4 * 14 + 4)).toBe(false);
    expect(sees(p, [2, 2], [3, 3])).toBe(true);
    expect(sees(p, [2, 2], [6, 6])).toBe(false);
  });
  it('zeigt im Zwickel den Boden von draußen, auch beim Malen', () => {
    const p = room(2);
    expect(floorAtPoint(p, 3.1, 3.1)).toBe('g');
    expect(floorAtPoint(p, 4.5, 4.5)).toBe('s');
    expect(mainFloor(p, 3 * 14 + 3)).toBe('g');
    expect(mainFloor(room(1), 3 * 14 + 3)).toBe('s');
    const q = paintAt(p, 3.1, 3.1, 'a');
    expect([floorAtPoint(q, 3.1, 3.1), floorAtPoint(q, 2.5, 2.5)]).toEqual(['a', 'a']);
  });
  it('wird neben Türen, Abzweigungen und Nachbarecken kleiner', () => {
    expect(wallArcs(room(8)).map((a) => a.r)).toEqual([3, 3, 3, 3]);
    const door = setEdges(room(3), ['h4,3'], 'door');
    expect(wallArcs(door).find((a) => a.x === 3 && a.y === 3)?.r).toBe(1);
    expect(derivePlan(door).walls.some((w) => w.id === 'plan-h4,3')).toBe(true);
    // Mauer, die an die Ecke stößt: keine Ecke mehr
    const joint = setEdges(room(3), ['h2,3'], 'wall');
    expect(wallArcs(joint)).toHaveLength(3);
    expect(tidyRounds(joint).rounds).toEqual({ '9,3': 3, '3,9': 3, '9,9': 3 });
    // Mauerstück im Zwickel
    const big = room(5, 10, 10), first = (q: MapPlan) => wallArcs(q).find((a) => a.x === 3 && a.y === 3)!.r;
    expect([first(big), first(setEdges(big, ['v4,4'], 'wall'))]).toEqual([5, 3]);
  });
  it('halbiert die Mauerart und lässt eckige Pläne unverändert', () => {
    const p = setEdges(room(2), ['v3,3', 'v3,4'], 'wall', 'low');
    expect(new Set(arcWalls(p, (k) => p.styles[k] ?? 'stone').map((w) => w.group))).toEqual(new Set(['stone', 'low']));
    const plain = room(false);
    expect('rounds' in plain).toBe(false);
    expect(derivePlan(plain).walls).toHaveLength(4);
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(room(2)))).rounds).toEqual(room(2).rounds);
    expect(mapPlanSchema.safeParse({ ...plain, rounds: { '3,3': 9 } }).success).toBe(false);
  });
  it('findet Ecken unter dem Zeiger, auch am schon runden Bogen', () => {
    expect(cornerNear(room(false), { x: 3.2, y: 2.9 }, 'wall', 2)?.key).toBe('3,3');
    expect(cornerNear(room(false), { x: 6, y: 3 }, 'wall', 2)).toBeNull();
    const mid = arcPoints(wallArcs(room(3))[0])[4];
    expect(cornerNear(room(3), mid, 'wall', 3)?.key).toBe(`${wallArcs(room(3))[0].x},${wallArcs(room(3))[0].y}`);
  });
  it('zieht beim Kopieren, Drehen, Verschieben und Zuschneiden mit', () => {
    const p = setRound(room(false), '3,3', 2), piece = cutPiece(p, { i: 3, j: 3, w: 6, h: 6 });
    expect(piece.rounds).toEqual({ '0,0': 2 });
    expect(rotatePiece(piece).rounds).toEqual({ '6,0': 2 });
    expect(pastePiece(emptyPlan(14, 14, 'g'), piece, 1, 1).rounds).toEqual({ '1,1': 2 });
    expect(movePiece(p, { i: 3, j: 3, w: 6, h: 6 }, { i: 7, j: 7 }).rounds).toEqual({ '7,7': 2 });
    expect(resizePlan(p, { left: 2, top: 1, right: 0, bottom: 0 }).rounds).toEqual({ '5,4': 2 });
    expect(addRoom(p, 3, 3, 6, 6, 's').rounds).toBeUndefined();
  });
});

describe('Runde Berge', () => {
  const hill = (r: number, level = 1) => ['3,3', '9,3', '3,9', '9,9'].reduce((p, k) => setRound(p, k, r), setHeight(emptyPlan(14, 14, 'g'), 3, 3, 6, 6, level));
  it('rundet die Kliffkante und senkt den Zwickel ab', () => {
    const p = hill(2), r = planRelief(p)!, g = planGrid(p);
    expect(cliffArcs(p)).toHaveLength(4);
    expect(heightAt(g, r, { x: 3.5, y: 3.5 })).toBe(0);
    expect(heightAt(g, r, { x: 4.5, y: 4.5 })).toBe(1);
    expect(walks(p, [1, 1]).has(3 * 14 + 3)).toBe(true);
    expect(walks(p, [1, 1]).has(4 * 14 + 4)).toBe(false);
    expect(sees(p, [1, 1], [6, 6])).toBe(false);
    expect(sees(p, [6, 6], [1, 1])).toBe(true);
    // geschlossener Ring aus Kanten und Bögen
    const ends = new Map<string, number>();
    for (const w of stepWalls(g, [], r)) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { const k = `${(x * 14).toFixed(4)},${(y * 14).toFixed(4)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
    const odd = [...ends.values()].filter((n) => n % 2);
    expect(odd).toEqual([]);
  });
  it('rundet auch einspringende Ecken und gestufte Berge', () => {
    // L-Form: an der inneren Ecke wird aufgefüllt
    const l = setRound(setHeight(hill(1), 6, 6, 3, 3, 0), '6,6', 2);
    const inner = cliffArcs(l).find((a) => a.x === 6 && a.y === 6)!;
    expect([inner.from, inner.to, inner.sx, inner.sy]).toEqual([0, 1, 1, 1]);
    expect(heightAt(planGrid(l), planRelief(l), { x: 6.5, y: 6.5 })).toBe(1);
    // zweite Stufe nah an der Ecke begrenzt den Bogen der ersten
    const steps = setHeight(hill(6), 4, 4, 4, 4, 2);
    for (const a of cliffArcs(steps)) expect(inNook(a, { x: 4.01, y: 4.01 })).toBe(false);
    // Stufe 0 auf 2: beide Stufen folgen demselben Bogen
    const tall = hill(2, 2), g = planGrid(tall);
    for (const h of [0, 1]) expect(sightWalls(g, [], planRelief(tall), h).length).toBeGreaterThan(8);
    expect(sightWalls(g, [], planRelief(tall), 2)).toEqual([]);
  });
  it('lässt Aufgänge frei', () => {
    const p = { ...hill(3), ramps: { 'h4,3': 'ramp' as const } };
    expect(cliffArcs(p).find((a) => a.x === 3 && a.y === 3)!.r).toBe(1);
    expect(walks(p, [4, 2]).has(6 * 14 + 6)).toBe(true);
  });
});
