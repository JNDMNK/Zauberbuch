import { describe, expect, it } from 'vitest';
import { MAX_OPENING, addRoom, addThing, addWall, clearPiece, computeVisibility, cutPiece, derivePlan, emptyPlan, eraseEdge, findRooms, holeWidth, leverTargets, mapPlanSchema, movePiece, openingPreview, openings, pastePiece, placeOpening, planDoors, planGrid, pullLever, reachableCells, resizePlan, rotatePiece, setEdges, targetDistance, tidyLocks, toggleHole, toggleLock, toggleTarget, type MapPlan, type OpeningKind } from '@zauberbuch/shared';

/** Raum 10 × 6 ab Feld 2,2; obere Mauer = h2..11,2, linke = v2,2..7 */
const room = () => addRoom(emptyPlan(16, 12, 'g'), 2, 2, 10, 6, 's');
/** Tipp auf eine Kante in der Mitte ihres Felds */
const tap = (p: MapPlan, key: string, kind: OpeningKind, width = 1) => {
  const [i, j] = key.slice(1).split(',').map(Number);
  return placeOpening(p, { key, at: 0 }, key[0] === 'h' ? { x: i + 0.5, y: j } : { x: i, y: j + 0.5 }, kind, width);
};
const wide = (p: MapPlan) => openings(p).map((o) => `${o.key}×${o.n} ${o.kind}`);
const valid = (p: MapPlan) => expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);

describe('breite Türen, Tore und Fenster', () => {
  it('sind auf der Karte ein einziges Element', () => {
    for (const kind of ['door', 'gate', 'secret', 'window'] as const) {
      const p = tap(room(), 'h6,2', kind, 3);
      expect(wide(p)).toEqual([`h5,2×3 ${kind}`]);
      const made = derivePlan(p).walls.filter((w) => w.kind !== 'wall');
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({ id: 'plan-h5,2', kind: kind === 'window' ? 'window' : 'door', gate: kind === 'gate', secret: kind === 'secret' });
      expect([made[0].x1 * 16, made[0].x2 * 16]).toEqual([5, 8]);
      valid(p);
    }
    const old = room();
    expect('spans' in old).toBe(false);
    expect(wide(setEdges(old, ['h5,2', 'h6,2'], 'door'))).toEqual(['h5,2×1 door', 'h6,2×1 door']);
    expect(mapPlanSchema.safeParse({ ...old, spans: { 'h5,2': MAX_OPENING + 1 } }).success).toBe(false);
  });

  it('gehen als Ganzes auf: Weg und Sicht auf voller Breite', () => {
    const p = tap(room(), 'v2,4', 'door', 3), g = planGrid(p);
    expect(wide(p)).toEqual(['v2,3×3 door']);
    const shut = derivePlan(p).walls, open = pullLever(['plan-v2,3'], shut, []).walls;
    const eye = [{ x: 0.5 / 16, y: 4.5 / 12, darkvision: 0 }];
    const seen = (walls: typeof shut) => [3, 4, 5].map((j) => computeVisibility(g, walls, 'bright', eye, [])[j * 16 + 2]);
    expect([seen(shut), seen(open)]).toEqual([[false, false, false], [true, true, true]]);
    // ein Schritt geradeaus durch jedes der drei Felder
    const goes = (walls: typeof shut) => [3, 4, 5].map((j) => reachableCells(g, walls, { x: 1.5 / 16, y: (j + 0.5) / 12 }, 1.5).has(j * 16 + 2));
    expect([goes(shut), goes(open)]).toEqual([[false, false, false], [true, true, true]]);
    expect(findRooms(g, open).count).toBe(2);
  });

  it('passen sich der Mauer an und enden an Ecken, Abzweigungen und anderen Öffnungen', () => {
    expect(wide(tap(room(), 'h2,2', 'door', 3))).toEqual(['h2,2×3 door']);
    expect(wide(tap(room(), 'v2,7', 'gate', 8))).toEqual(['v2,2×6 gate']);
    const split = addWall(room(), { x: 6, y: 2 }, { x: 6, y: 8 });
    expect(wide(tap(split, 'h4,2', 'door', 8))).toEqual(['h2,2×4 door']);
    const slant = addWall(room(), { x: 6, y: 2 }, { x: 9, y: 6 });
    expect(wide(tap(slant, 'h4,2', 'door', 8))).toEqual(['h2,2×4 door']);
    expect(wide(tap(tap(room(), 'h5,2', 'window'), 'h7,2', 'door', 4)).sort()).toEqual(['h5,2×1 window', 'h6,2×4 door']);
    const p = room();
    expect(openingPreview(p, { key: 'h2,2', at: 0 }, { x: 2.1, y: 2 }, 3)).toEqual([{ x: 2, y: 2 }, { x: 5, y: 2 }]);
  });

  it('lassen sich ändern, zusammenfassen und entfernen; Schloss und Hebel gehen mit', () => {
    let p = addThing(tap(room(), 'h6,2', 'door'), 'lever', 4, 4);
    const lever = p.things[0].id;
    p = toggleTarget(toggleLock({ ...p, locked: [] }, 'plan-h6,2'), lever, 'plan-h6,2');
    p = tap(p, 'h6,2', 'door', 3);
    expect([wide(p), p.locked, p.things[0].lever!.targets]).toEqual([['h5,2×3 door'], ['plan-h5,2'], ['plan-h5,2']]);
    // andere Art am Rand angetippt: dieselbe Stelle, dieselbe Breite
    p = tap(p, 'h7,2', 'gate', 3);
    expect([wide(p), p.locked]).toEqual([['h5,2×3 gate'], ['plan-h5,2']]);
    p = tap(p, 'h5,2', 'gate', 1);
    expect([wide(p), p.locked, p.edges['h5,2'], p.edges['h7,2']]).toEqual([['h6,2×1 gate'], ['plan-h6,2'], 'wall', 'wall']);
    const none = tidyLocks(tap(tap(p, 'h6,2', 'gate', 2), 'h7,2', 'gate', 2));
    expect([wide(none), none.locked, none.spans]).toEqual([[], [], undefined]);
    // zwei Türen nebeneinander werden zu einer, egal welche man antippt
    const pair = setEdges(room(), ['h6,2', 'h7,2'], 'door');
    for (const k of ['h6,2', 'h7,2']) expect(wide(tap(pair, k, 'door', 2))).toEqual(['h6,2×2 door']);
    const gone = eraseEdge(tap(room(), 'h6,2', 'door', 3), 'h7,2');
    expect([wide(gone), gone.edges['h5,2'], gone.edges['h6,2'], gone.edges['h4,2']]).toEqual([[], undefined, undefined, 'wall']);
  });

  it('werden schmaler, wenn etwas anderes darüber gezeichnet wird', () => {
    const p = tap(room(), 'h6,2', 'door', 5);
    expect(wide(p)).toEqual(['h4,2×5 door']);
    expect(wide(addWall(p, { x: 4, y: 2 }, { x: 6, y: 2 }))).toEqual(['h6,2×3 door']);
    expect(wide(setEdges(p, ['h6,2'], 'window')).sort()).toEqual(['h4,2×2 door', 'h6,2×1 window', 'h7,2×2 door']);
    // ein Raum nebenan lässt die Tür in der gemeinsamen Mauer stehen
    expect(wide(addRoom(p, 2, 0, 10, 2, 'w'))).toEqual(['h4,2×5 door']);
  });

  it('gehen auch in schrägen Mauern', () => {
    let p = addWall(emptyPlan(16, 12, 'g'), { x: 1, y: 1 }, { x: 9, y: 7 });
    p = toggleHole(p, p.lines[0], 5, 'gate', 4);
    expect(p.lines[0].holes).toEqual([{ at: 5, kind: 'gate', w: 4 }]);
    valid(p);
    const gate = derivePlan(p).walls.filter((w) => w.kind === 'door');
    expect(gate).toHaveLength(1);
    expect(Math.hypot((gate[0].x2 - gate[0].x1) * 16, (gate[0].y2 - gate[0].y1) * 12)).toBeCloseTo(4);
    // zu breit: so weit, wie die Mauer reicht; am Rand rückt sie hinein
    const full = toggleHole(p, p.lines[0], 5, 'gate', 8).lines[0].holes[0];
    expect(holeWidth(full)).toBe(8);
const bare = { ...p, lines: [{ ...p.lines[0], holes: [] }] };
    expect(toggleHole(bare, bare.lines[0], 1, 'door', 4).lines[0].holes).toEqual([{ at: 2.2, kind: 'door', w: 4 }]);
    // neben einem Tor bleibt nur Platz für ein schmaleres Fenster; dasselbe noch einmal entfernt es
    const two = toggleHole(p, p.lines[0], 1, 'window', 4);
    expect(two.lines[0].holes).toEqual([{ at: 1.2, kind: 'window', w: 2 }, { at: 5, kind: 'gate', w: 4 }]);
    expect(toggleHole(two, two.lines[0], 1.5, 'window', 4).lines[0].holes).toEqual(p.lines[0].holes);
  });

  it('bleiben beim Kopieren, Drehen, Verschieben und Größe ändern ganz', () => {
    let p = addThing(tap(tap(room(), 'v2,4', 'gate', 3), 'h6,2', 'door', 2), 'lever', 4, 4);
    const lever = p.things[0].id;
    p = toggleTarget(toggleTarget({ ...p, locked: ['plan-v2,3'] }, lever, 'plan-v2,3'), lever, 'plan-h6,2');
    const piece = cutPiece(p, { i: 2, j: 2, w: 10, h: 6 });
    expect(wide(piece).sort()).toEqual(['h4,0×2 door', 'v0,1×3 gate']);
    // viermal gedreht steht alles wieder an seinem Platz
    let q = piece;
    for (let n = 0; n < 4; n++) {
      q = rotatePiece(q);
      const ids = planDoors(q).map((d) => d.id);
      expect(openings(q).map((o) => o.n).sort()).toEqual([2, 3]);
      expect(ids).toEqual(expect.arrayContaining([...q.locked!, ...q.things[0].lever!.targets]));
      expect(q.things[0].lever!.targets).toHaveLength(2);
    }
    expect([wide(q).sort(), q.locked, q.things[0].lever]).toEqual([wide(piece).sort(), piece.locked, piece.things[0].lever]);
    const put = pastePiece(emptyPlan(16, 12, 'g'), rotatePiece(piece), 1, 1);
    expect(openings(put)).toHaveLength(2);
    valid(put);
    const moved = movePiece(p, { i: 2, j: 2, w: 10, h: 6 }, { i: 1, j: 1 }, true);
    expect(moved.things[0].lever!.targets.sort()).toEqual(planDoors(moved).map((d) => d.id).sort());
    const big = resizePlan(p, { left: 2, top: 1, right: 0, bottom: 0 });
    expect([wide(big).sort(), big.locked]).toEqual([['h8,3×2 door', 'v4,4×3 gate'], ['plan-v4,4']]);
    // angeschnitten: der Rest bleibt eine schmalere Tür
    expect(wide(cutPiece(p, { i: 2, j: 4, w: 10, h: 4 }))).toEqual(['v0,0×2 gate']);
    expect(openings(clearPiece(p, { i: 2, j: 2, w: 10, h: 6 }))).toEqual([]);
    // ein Stück mit schmaler Tür über einer breiten: die neue Tür gilt
    const small = setEdges(addRoom(emptyPlan(4, 4), 0, 0, 4, 4, 'w'), ['h1,0'], 'door');
    expect(wide(pastePiece(tap(room(), 'h6,2', 'door', 4), small, 6, 2)).sort()).toEqual(['h5,2×2 door', 'h7,2×1 door', 'h8,2×1 door']);
  });

  it('sind auf ganzer Breite zu treffen', () => {
    const [door] = leverTargets(tap(room(), 'h6,2', 'door', 5));
    expect([door.x, door.y]).toEqual([6.5, 2]);
    expect(targetDistance(door, { x: 4.2, y: 2 })).toBeCloseTo(0);
    expect(targetDistance(door, { x: 10, y: 2 })).toBeCloseTo(1);
  });
});
