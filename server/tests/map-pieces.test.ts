import { beforeEach, describe, expect, it } from 'vitest';
import { BUILT_IN_ROOMS, DUNGEON_STYLES, PLAN_MAX_LIGHTS, PLAN_MAX_WALLS, addRoom, addThing, addWall, clampPiece, clearPiece, cutPiece, derivePlan, emptyPlan, floorAt, floorAtPoint, generateDungeon, leverTargets, mapPlanSchema, movePiece, toggleTarget, ownThingSchema, paintAt, parseEdge, sizeOf, thingInfo, levelOf, planRelief, stepWalls, paintFloor, pastePiece, planGrid, planPieceSchema, reachableCells, rotatePiece, samplePlans, setEdges, setHeight, setOwn, setRamp, toggleHole, type MapPlan } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

/** ohne Kennungen, die beim Einsetzen neu vergeben werden */
const plain = (p: MapPlan) => ({ ...p, things: p.things.map(({ id: _i, ...t }) => t) });

/** Raum mit allem, was ein Bauplan kennt */
function rich(): MapPlan {
  let p = addRoom(emptyPlan(14, 12), 2, 2, 7, 5, 'w', true, 'brick');
  p = setEdges(p, ['h4,2'], 'door');
  p = addWall(p, { x: 4, y: 7 }, { x: 7, y: 5 }, 'wood');
  p = toggleHole(p, p.lines[p.lines.length - 1], 1.5, 'door');
  p = paintAt(p, 4.1, 5.1, 'c');
  p = setRamp(setHeight(p, 6, 3, 2, 2, 2), 'v6,3', 'stairs');
  p = setOwn(p, 'x1', ownThingSchema.parse({ name: 'Tor', w: 2, h: 1, parts: [{ shape: 'rect', x: 1, y: 0.5, w: 2, h: 1 }] }));
  return addThing(addThing(p, 'own-x1', 3, 3, 1), 'bed', 5, 3);
}

describe('Bereich kopieren', () => {
  it('Ausschneiden und Einsetzen ergibt an anderer Stelle dasselbe', () => {
    const p = rich(), r = { i: 2, j: 2, w: 7, h: 5 };
    const piece = cutPiece(p, r);
    expect(planPieceSchema.parse(JSON.parse(JSON.stringify(piece)))).toEqual(piece);
    expect([piece.lines.length, piece.things.length, Object.keys(piece.ramps)]).toEqual([5, 2, ['v4,1']]);
    const out = pastePiece(emptyPlan(14, 12), piece, 6, 6);
    expect(plain(cutPiece(out, { i: 6, j: 6, w: 7, h: 5 }))).toEqual(plain(piece));
    expect(mapPlanSchema.safeParse(out).success).toBe(true);
    // neue Kennungen beim Kopieren, dieselben beim Verschieben
    expect(out.things.some((t) => piece.things.some((x) => x.id === t.id))).toBe(false);
    expect(pastePiece(clearPiece(p, r), piece, 6, 6, true).things.map((t) => t.id)).toEqual(p.things.map((t) => t.id));
  });

  it('viermal drehen führt zurück, Böden bleiben auf ihrer Seite schräger Mauern', () => {
    const piece = cutPiece(rich(), { i: 2, j: 2, w: 7, h: 5 });
    let q = piece;
    for (let n = 0; n < 4; n++) {
      const before = q;
      q = rotatePiece(q);
      expect([q.cols, q.rows]).toEqual([before.rows, before.cols]);
      expect(planPieceSchema.safeParse(q).success).toBe(true);
      for (let y = 0.13; y < before.rows; y += 0.37) for (let x = 0.21; x < before.cols; x += 0.41) expect(floorAtPoint(q, before.rows - y, x)).toBe(floorAtPoint(before, x, y));
      expect(derivePlan(q).walls.filter((w) => w.kind === 'door')).toHaveLength(2);
    }
    const sorted = (p: MapPlan) => ({ ...plain(p), lines: p.lines, cuts: Object.entries(p.cuts).sort() });
    expect(sorted(q)).toEqual(sorted(piece));
  });

  it('Hebel, Fallen und Notizen kommen mit und schalten danach dasselbe', () => {
    let p = addThing(addThing(addThing(addThing(rich(), 'lever', 4, 3), 'torch', 7, 5), 'lever', 11, 10), 'torch', 12, 1);
    p = setEdges(addRoom(p, 10, 8, 3, 3, 's'), ['h11,8'], 'gate');
    const [inner, outer] = p.things.filter((t) => t.type === 'lever').map((t) => t.id);
    const all = leverTargets(p).map((x) => x.id);
    expect(all).toHaveLength(5);
    for (const id of all) p = toggleTarget(toggleTarget(p, inner, id), outer, id);
    const trap = { id: 'tr1', x: 5.5, y: 4.5, radius: 1, label: 'Grube', note: '', armed: false, once: true, ability: null, dc: null };
    p = { ...p, traps: [trap, { ...trap, id: 'tr2', x: 0.5 }], notes: [{ id: 'no1', x: 3.2, y: 3.4, title: 'Wache', text: 'schläft' }] };
    const r = { i: 2, j: 2, w: 7, h: 5 }, piece = cutPiece(p, r);
    const spots = (q: MapPlan, id: string) => leverTargets(q).filter((x) => q.things.find((t) => t.id === id)!.lever!.targets.includes(x.id));
    // im Stück nur, was mitkommt: zwei Türen und ein Licht, auch gedreht
    let turned = piece;
    for (let n = 0; n < 4; n++) {
      expect(spots(turned, inner).map((x) => x.kind).sort()).toEqual(['door', 'door', 'light']);
      turned = rotatePiece(turned);
    }
    expect([piece.traps?.map((m) => [m.id, m.x, m.y]), piece.notes?.length]).toEqual([[['tr1', 3.5, 2.5]], 1]);
    expect(planPieceSchema.safeParse(piece).success).toBe(true);
    // Kopie: eigene Kennungen, eigene Türen und Lichter, Falle wieder scharf
    const copy = pastePiece(p, piece, 0, 7);
    const twin = copy.things.filter((t) => t.type === 'lever').pop()!;
    expect(spots(copy, twin.id).every((x) => x.y >= 6.9 && x.x <= 7)).toBe(true);
    expect(spots(copy, twin.id)).toHaveLength(3);
    expect(spots(copy, inner)).toHaveLength(5);
    expect(copy.traps?.map((m) => [m.x, m.y, m.armed])).toEqual([[5.5, 4.5, false], [0.5, 4.5, false], [3.5, 9.5, true]]);
    expect(new Set(copy.traps?.map((m) => m.id)).size).toBe(3);
    // Verschieben: beide Hebel schalten weiter alles, auch über den Rand hinweg
    for (const turn of [false, true]) {
      const moved = movePiece(p, r, { i: 0, j: 0 }, turn);
      expect(moved.things.map((t) => t.id).sort()).toEqual(p.things.map((t) => t.id).sort());
      for (const id of [inner, outer]) expect(spots(moved, id), `${turn}`).toHaveLength(5);
      expect(moved.traps?.map((m) => m.id).sort()).toEqual(['tr1', 'tr2']);
      expect(mapPlanSchema.safeParse(moved).success).toBe(true);
    }
    expect(clearPiece(p, r).traps?.map((m) => m.id)).toEqual(['tr2']);
  });

  it('leerer Fels ist durchsichtig, Türen in gemeinsamen Mauern bleiben', () => {
    let p = addRoom(emptyPlan(16, 10, 'g'), 1, 1, 4, 4, 's');
    p = setEdges(p, ['v5,2'], 'door');
    p = addThing(addThing(p, 'tree', 7, 2), 'bush', 12, 8);
    const piece = cutPiece(addRoom(emptyPlan(10, 10), 0, 0, 3, 4, 'w'), { i: 0, j: 0, w: 5, h: 5 });
    const out = pastePiece(p, piece, 5, 1);
    expect([floorAt(out, 5, 1), floorAt(out, 8, 1), floorAt(out, 5, 5)]).toEqual(['w', 'g', 'g']);
    expect(out.edges['v5,2']).toBe('door');
    // der Baum steht im neuen Raum im Weg, der Busch nicht
    expect(out.things.map((t) => t.type)).toEqual(['bush']);
    expect(clampPiece(p, piece, { i: 30, j: -4 })).toEqual({ i: 11, j: 0 });
  });

  it('Leeren füllt mit der Umgebung und lässt Mauern der Nachbarräume stehen', () => {
    let p = addRoom(emptyPlan(16, 10, 'g'), 1, 1, 4, 4, 's');
    p = addRoom(p, 5, 1, 4, 4, 'w');
    const out = clearPiece(p, { i: 5, j: 1, w: 4, h: 4 });
    expect(floorAt(out, 6, 2)).toBe('g');
    expect([out.edges['v5,2'], out.edges['v9,2'], out.edges['h6,1']]).toEqual(['wall', undefined, undefined]);
    const none = clearPiece(rich(), { i: 0, j: 0, w: 14, h: 12 });
    expect([none.floor, none.edges, none.lines, none.cuts, none.things, none.heights, none.ramps]).toEqual(['.'.repeat(168), {}, [], {}, [], '', {}]);
  });

  it('mitgelieferte Vorlagen sind gültig und begehbar, nichts steht übereinander oder in der Tür', () => {
    for (const [name, make] of Object.entries(BUILT_IN_ROOMS)) {
      const p = planPieceSchema.parse(make());
      expect(p.things.length, name).toBeGreaterThan(2);
      const used = new Set<string>();
      const spots = p.things.map((t) => ({ t, s: sizeOf(p, t) }));
      for (const { t, s } of spots) {
        const cells = Array.from({ length: s.w * s.h }, (_, n) => `${t.i + (n % s.w)},${t.j + Math.floor(n / s.w)}`);
        for (const c of cells) expect(floorAt(p, ...(c.split(',').map(Number) as [number, number])), `${name} ${t.type}`).not.toBe('.');
        expect(new Set(cells.map((c) => levelOf(p, ...(c.split(',').map(Number) as [number, number])))).size, `${name} ${t.type} auf einer Kante`).toBe(1);
        if (thingInfo(p, t.type).flat) continue;
        for (const c of cells) {
          expect(used.has(c), `${name} ${t.type} ${c}`).toBe(false);
          used.add(c);
        }
      }
      for (const [k, kind] of Object.entries(p.edges)) {
        if (kind !== 'door' && kind !== 'gate') continue;
        const e = parseEdge(k);
        for (const c of [`${e.i},${e.j}`, e.dir === 'h' ? `${e.i},${e.j - 1}` : `${e.i - 1},${e.j}`]) expect(used.has(c), `${name} ${k}`).toBe(false);
      }
      expect(unreached(p), name).toBe(0);
    }
    // die Hebel öffnen die drei Zellen im Kerker und alle Tore von Torhaus und Burg
    const targets = (k: 'jail' | 'gatehouse' | 'castle') => BUILT_IN_ROOMS[k]().things.find((t) => t.type === 'lever')?.lever?.targets.length;
    expect([targets('jail'), targets('gatehouse'), targets('castle')]).toEqual([3, 4, 4]);
  });
});

/** Felder, die eine Figur vom ersten freien Feld aus erreicht, wenn alle Türen offen sind */
function unreached(p: MapPlan): number {
  const d = derivePlan(p);
  const walls = d.walls.map((w) => (w.kind === 'door' ? { ...w, open: true } : w));
  const blocked = new Set(p.things.filter((t) => thingInfo(p, t.type).blocks).flatMap((t) => {
    const s = sizeOf(p, t);
    return Array.from({ length: s.w * s.h }, (_, n) => (t.j + Math.floor(n / s.w)) * p.cols + t.i + (n % s.w));
  }));
  const cells = Array.from(p.floor, (f, n) => (f !== '.' && !blocked.has(n) && !p.cuts[`${n % p.cols},${Math.floor(n / p.cols)}`] ? n : -1)).filter((n) => n >= 0);
  const c = cells[0];
  const seen = reachableCells(planGrid(p), stepWalls(planGrid(p), walls, planRelief(p)), { x: ((c % p.cols) + 0.5) / p.cols, y: (Math.floor(c / p.cols) + 0.5) / p.rows }, 5000);
  return cells.filter((n) => !seen.has(n)).length;
}

describe('Dungeon auswürfeln', () => {
  it('jeder Raum ist erreichbar, der Plan gültig und in den Grenzen', () => {
    for (const style of DUNGEON_STYLES)
      for (const [cols, rows] of [[16, 12], [24, 17], [36, 26], [50, 36]])
        for (let seed = 1; seed <= 12; seed++) {
          const p = generateDungeon({ cols, rows, style, seed });
          const label = `${style} ${cols}×${rows} #${seed}`;
          expect(mapPlanSchema.safeParse(p).success, label).toBe(true);
          expect(unreached(p), label).toBe(0);
          const d = derivePlan(p);
          expect(d.walls.length < PLAN_MAX_WALLS / 2 && d.lights.length < PLAN_MAX_LIGHTS, label).toBe(true);
          expect(p.things.some((t) => t.type === 'stairs' || t.type === 'ladder'), label).toBe(true);
        }
  });

  it('gleicher Startwert, gleicher Dungeon', () => {
    const o = { cols: 24, rows: 17, style: 'crypt' as const, seed: 7 };
    expect(plain(generateDungeon(o))).toEqual(plain(generateDungeon(o)));
    expect(generateDungeon({ ...o, seed: 8 }).floor).not.toBe(generateDungeon(o).floor);
  });

  it('baut eigene Raumvorlagen ein und schließt sie an', () => {
    // Lava kommt in keinem Stil vor, daran ist die Vorlage zu erkennen
    const room = cutPiece(setEdges(paintFloor(addRoom(emptyPlan(8, 8), 0, 0, 5, 4, 'k'), 2, 1, 1, 1, 'l'), ['h2,4'], 'door'), { i: 0, j: 0, w: 5, h: 4 });
    for (const style of DUNGEON_STYLES)
      for (let seed = 1; seed <= 10; seed++) {
        const p = generateDungeon({ cols: 24, rows: 17, style, seed, rooms: [room] });
        expect(p.floor.split('l').length, `${style} ${seed}`).toBeGreaterThan(1);
        expect(unreached(p), `${style} ${seed}`).toBe(0);
      }
    // mit Höhen oder zu groß: wird übergangen
    expect(generateDungeon({ cols: 24, rows: 17, style: 'crypt', seed: 1, rooms: [cutPiece(samplePlans.pass(), { i: 0, j: 0, w: 24, h: 17 })] }).heights).toBe('');
  });
});

describe('Raumvorlagen', () => {
  beforeEach(resetDb);
  it('speichern, umbenennen, löschen; gemeinsam für alle DMs, nicht für Spieler', async () => {
    const dm = await createUser('gandalf'), other = await createUser('elrond'), frodo = await createUser('frodo');
    const story = await prisma.story.create({ data: { name: 'Ring', members: { create: [{ userId: dm.user.id, role: 'dm' }, { userId: frodo.user.id, role: 'player' }] } } });
    const second = await prisma.story.create({ data: { name: 'Bruchtal', members: { create: [{ userId: other.user.id, role: 'dm' }] } } });
    const url = `/api/map-rooms?storyId=${story.id}`;
    const plan = cutPiece(rich(), { i: 2, j: 2, w: 7, h: 5 });
    expect((await frodo.agent.get(url)).status).toBe(403);
    expect((await frodo.agent.post(url).set(CSRF).send({ name: 'A', plan })).status).toBe(403);
    const made = await dm.agent.post(url).set(CSRF).send({ name: 'Wachraum', plan });
    expect(made.status).toBe(201);
    expect(made.body.room).toMatchObject({ name: 'Wachraum', plan });
    for (const bad of [{ name: ' ', plan }, { name: 'A' }, { name: 'A', plan: { ...plan, cols: 3 } }, { name: 'A', plan: { ...plan, own: {} } }]) expect((await dm.agent.post(url).set(CSRF).send(bad)).status).toBe(400);
    expect((await other.agent.get(`/api/map-rooms?storyId=${second.id}`)).body.rooms).toHaveLength(1);
    const one = `/api/map-rooms/${made.body.room.id}?storyId=${story.id}`;
    expect((await dm.agent.put(one).set(CSRF).send({ name: 'Wachstube' })).body.room).toMatchObject({ name: 'Wachstube', plan });
    expect((await frodo.agent.delete(one).set(CSRF)).status).toBe(403);
    expect((await dm.agent.delete(one).set(CSRF)).status).toBe(204);
    expect((await dm.agent.delete(one).set(CSRF)).status).toBe(404);
  });
});
