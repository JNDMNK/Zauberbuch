import { beforeEach, describe, expect, it } from 'vitest';
import { FLOORS, WALL_STYLE_KEYS, seeThrough, styleOf, addRoom, addThing, addWall, changeThing, planContainers, setOwn, swapOwn, ownThingSchema, tidyPlan, computeVisibility, decodeFog, derivePlan, edgeNear, emptyPlan, encodeFog, floorAtPoint, lineNear, mapPlanSchema, paintAt, paintFloor, planGrid, planLiquids, reachableCells, removeLine, samplePlans, splitMarks, setEdges, toggleHole, type MapPlan, type MapWall } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const see = (p: MapPlan, x: number, y: number, open: (w: MapWall) => boolean = () => false) => {
  const v = computeVisibility(planGrid(p), derivePlan(p).walls.map((w) => (open(w) ? { ...w, open: true } : w)), 'bright', [{ x: x / p.cols, y: y / p.rows, darkvision: 0 }], []);
  return (i: number, j: number) => v[j * p.cols + i];
};

describe('Bauplan', () => {
  it('Räume teilen sich Mauern, vorhandene Türen bleiben', () => {
    let p = addRoom(emptyPlan(12, 8), 1, 1, 4, 4, 's');
    p = setEdges(p, ['v5,2'], 'door');
    p = addRoom(p, 5, 1, 3, 4, 'w');
    expect(p.edges['v5,2']).toBe('door');
    expect(p.edges['v5,1']).toBe('wall');
    expect(edgeNear(p, 5.1, 2.5)).toBe('v5,2');
    expect(derivePlan(p).walls.filter((w) => w.kind === 'door')).toHaveLength(1);
    expect(see(p, 2.5, 2.5)(6, 2)).toBe(false);
    expect(see(p, 2.5, 2.5, (w) => w.kind === 'door')(6, 2)).toBe(true);
  });

  it('Mauerarten: jede Art versperrt den Weg, durchsichtige lassen die Sicht frei', () => {
    for (const style of WALL_STYLE_KEYS)
      for (const b of [{ x: 5, y: 10 }, { x: 8, y: 10 }]) {
        const p = addWall(emptyPlan(10, 10, 's'), { x: 5, y: 0 }, b, style);
        expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
        expect(see(p, 1.5, 5.5)(8, 5), style).toBe(seeThrough(style));
        const reach = reachableCells(planGrid(p), derivePlan(p).walls, { x: 0.15, y: 0.55 }, 60);
        expect([reach.has(52), reach.has(58)], style).toEqual([true, false]);
      }
  });

  it('Mauerart bleibt bei Türen, lässt sich ändern und verschwindet mit der Mauer', () => {
    let p = addRoom(emptyPlan(12, 8), 1, 1, 4, 4, 'b', false, 'brick');
    p = addRoom(p, 5, 1, 3, 4, 'w', false, 'hedge');
    expect([styleOf(p, 'v5,2'), styleOf(p, 'v8,2')]).toEqual(['brick', 'hedge']);
    p = setEdges(p, ['v5,2'], 'secret');
    expect(styleOf(p, 'v5,2')).toBe('brick');
    p = addWall(p, { x: 8, y: 1 }, { x: 8, y: 5 }, 'bars');
    expect(styleOf(p, 'v8,2')).toBe('bars');
    expect(derivePlan(p).walls.filter((w) => w.kind === 'window')).toHaveLength(1);
    p = addWall(p, { x: 8, y: 1 }, { x: 8, y: 5 });
    expect(p.styles['v8,2']).toBeUndefined();
    p = setEdges(p, ['v5,2'], null);
    expect(p.styles['v5,2']).toBeUndefined();
    p = addWall(addWall(p, { x: 1, y: 1 }, { x: 3, y: 4 }), { x: 3, y: 4 }, { x: 1, y: 1 }, 'cave');
    expect(p.lines.map((l) => l.style)).toEqual(['cave']);
  });

  it('Karten ohne Mauerarten bleiben gültig und aus Stein, alle Böden sind speicherbar', () => {
    const { styles: _s, ...old } = addWall(samplePlans.tavern(), { x: 0, y: 0 }, { x: 2, y: 1 });
    const p = mapPlanSchema.parse({ ...old, lines: old.lines.map(({ style: _x, ...l }) => l) });
    expect(p.styles).toEqual({});
    expect(p.lines.every((l) => l.style === 'stone')).toBe(true);
    const all = Object.keys(FLOORS).join('');
    expect(mapPlanSchema.parse({ ...emptyPlan(all.length, 5), floor: all.repeat(5) }).floor).toHaveLength(all.length * 5);
    expect(mapPlanSchema.safeParse({ ...emptyPlan(5, 5), floor: '!'.repeat(25) }).success).toBe(false);
  });

  it('schräge Mauer versperrt Sicht und Weg, auch wenn sie genau durch Feldmitten läuft', () => {
    const p = addWall(emptyPlan(10, 10, 's'), { x: 0, y: 10 }, { x: 10, y: 0 });
    const from = see(p, 2.5, 2.5);
    expect(from(1, 1)).toBe(true);
    expect(from(8, 8)).toBe(false);
    // geteilte Felder sind von beiden Seiten zu sehen
    expect(from(4, 5)).toBe(true);
    expect(see(p, 7.5, 7.5)(4, 5)).toBe(true);
    // eine Figur auf der Schräge sieht nur nach einer Seite
    const on = see(p, 4.5, 5.5);
    expect([on(1, 1), on(8, 8)].filter(Boolean)).toHaveLength(1);
    const reach = reachableCells(planGrid(p), derivePlan(p).walls, { x: 0.25, y: 0.25 }, 60);
    expect(reach.has(11)).toBe(true);
    expect(reach.has(88)).toBe(false);
  });

  it('beliebige Winkel: keine Lücke an den Enden und neben Türen', () => {
    for (const [x, y] of [[10, 3], [10, 7], [4, 10], [9, 10]] as const) {
      let p = addWall(emptyPlan(10, 10, 's'), { x: 0, y: 0 }, { x, y });
      p = toggleHole(p, p.lines[0], 3, 'door');
      const m = { x: x * 0.5, y: y * 0.5 }, l = Math.hypot(x, y);
      const a = { x: m.x + (y / l) * 1.6, y: m.y - (x / l) * 1.6 }, b = { x: Math.floor(m.x - (y / l) * 1.8), y: Math.floor(m.y + (x / l) * 1.8) };
      expect(see(p, a.x, a.y)(b.x, b.y), `${x},${y}`).toBe(false);
    }
  });

  it('Tür in der Schräge: öffnen gibt die Sicht frei, nochmal setzen entfernt sie', () => {
    let p = addWall(emptyPlan(10, 10, 's'), { x: 0, y: 10 }, { x: 10, y: 0 });
    const near = lineNear(p, 5.1, 5.1)!;
    p = toggleHole(p, near.line, near.at, 'secret');
    const doors = derivePlan(p).walls.filter((w) => w.kind === 'door');
    expect(doors).toHaveLength(1);
    expect(doors[0].secret).toBe(true);
    expect(see(p, 3.5, 3.5)(7, 7)).toBe(false);
    expect(see(p, 3.5, 3.5, (w) => w.kind === 'door')(7, 7)).toBe(true);
    p = toggleHole(p, p.lines[0], near.at, 'secret');
    expect(p.lines[0].holes).toEqual([]);
  });

  it('Boden an der Schräge: jede Seite für sich, Raum mit schrägen Ecken lässt außen den alten Boden', () => {
    let p = addWall(emptyPlan(6, 6, 'g'), { x: 0, y: 6 }, { x: 6, y: 0 });
    p = paintAt(p, 2.2, 3.2, 's');
    expect([floorAtPoint(p, 2.2, 3.2), floorAtPoint(p, 2.8, 3.8)]).toEqual(['s', 'g']);
    p = removeLine(p, p.lines[0]);
    expect(p.lines).toHaveLength(0);
    expect(Object.keys(p.cuts)).toEqual(['2,3']);
    const r = addRoom(emptyPlan(12, 12, 'g'), 2, 2, 8, 8, 's', true);
    expect(r.lines).toHaveLength(4);
    for (const [x, y] of [[2.5, 2.5], [9.5, 2.5], [2.5, 9.5], [9.5, 9.5], [2.2, 3.2], [3.2, 2.2], [9.8, 8.8]]) expect(floorAtPoint(r, x, y), `${x},${y}`).toBe('g');
    for (const [x, y] of [[4.5, 2.5], [2.8, 3.8], [6, 6], [9.2, 8.2]]) expect(floorAtPoint(r, x, y), `${x},${y}`).toBe('s');
    const from = see(r, 6.5, 6.5);
    expect(from(0, 0) || from(11, 11) || from(0, 11) || from(11, 0) || from(6, 0)).toBe(false);
    // noch ein Raum darüber räumt die Schrägen weg
    expect(addRoom(r, 1, 1, 10, 10, 'w').lines).toHaveLength(0);
  });

  it('Lichter, Säulen, Gelände; Beispiele und Pläne ohne Schrägen sind gültig', () => {
    let p = paintFloor(emptyPlan(8, 8, 's'), 0, 0, 2, 1, 'o');
    p = addThing(addThing(p, 'torch', 4, 4), 'pillar', 6, 6);
    const d = derivePlan(p);
    expect(d.lights).toMatchObject([{ bright: 6, x: 4.5 / 8, y: 4.5 / 8 }]);
    expect(d.walls).toHaveLength(4);
    expect(decodeFog(d.terrain, 64).filter(Boolean)).toHaveLength(2);
    for (const s of Object.values(samplePlans)) expect(mapPlanSchema.safeParse(s()).success).toBe(true);
    const { lines, cuts, ...bare } = p;
    expect(mapPlanSchema.parse(bare)).toMatchObject({ lines, cuts });
    expect(mapPlanSchema.safeParse({ ...p, floor: 's' }).success).toBe(false);
  });
});

describe('Selbst gebaute Karten speichern', () => {
  beforeEach(resetDb);
  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const image = async () => (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url as string;
    return { dm, frodo, story, image };
  }

  it('anlegen: nur DM, Mauern und Raster aus dem Plan, Spieler sehen den Plan nicht', async () => {
    const { dm, frodo, story, image } = await setup();
    // Startplätze stehen nach dem Speichern neben dem Plan
    const sample = samplePlans.crypt();
    const { plan, starts } = splitMarks(sample);
    const body = { name: 'Gruft', plan: sample, imageUrl: await image() };
    expect((await frodo.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send(body)).status).toBe(403);
    const r = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send(body);
    expect(r.status).toBe(201);
    expect(r.body.map).toMatchObject({ cols: 24, rows: 17, calibrated: true, plan });
    expect(r.body.map.starts).toHaveLength(starts!.length);
    expect(r.body.map.walls).toHaveLength(derivePlan(plan).walls.length);
    await dm.agent.put(`/api/maps/${r.body.map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    const pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(pm.plan).toBeNull();
    expect(pm.walls.some((w: MapWall) => w.secret)).toBe(false);
    expect((await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ ...body, imageUrl: '/api/dm-notes/images/abcdefghijklmnop' })).status).toBe(400);
  });

  it('ändern: Handarbeit, Türzustand und Nebel bleiben, altes Bild wird entfernt', async () => {
    const { dm, story, image } = await setup();
    let plan = setEdges(addRoom(emptyPlan(10, 10), 1, 1, 4, 4, 'o'), ['v5,2'], 'door');
    const first = await image();
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'A', plan, imageUrl: first })).body.map;
    const hand = { id: 'hand', x1: 0.7, y1: 0.7, x2: 0.9, y2: 0.7, kind: 'wall', open: false, locked: false, secret: false };
    const terrain = decodeFog(map.terrain, 100);
    terrain[99] = true;
    const fog = encodeFog(Array.from({ length: 100 }, (_, i) => i < 30));
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ walls: [...map.walls, hand], terrain: encodeFog(terrain), fog });
    await dm.agent.put(`/api/maps/${map.id}/doors/plan-v5,2`).set(CSRF).send({ open: true }).expect(200);
    plan = addRoom(plan, 5, 1, 3, 4, 's');
    plan = paintFloor(plan, 1, 1, 4, 4, 's');
    const r = await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan, imageUrl: await image() });
    expect(r.status).toBe(200);
    expect(r.body.map.walls.find((w: MapWall) => w.id === 'hand')).toBeTruthy();
    expect(r.body.map.walls.find((w: MapWall) => w.id === 'plan-v5,2').open).toBe(true);
    expect(decodeFog(r.body.map.terrain, 100).map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([99]);
    expect(r.body.map.fog).toBe(fog);
    expect(await prisma.dmNoteImage.count()).toBe(1);
    expect((await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: emptyPlan(12, 10), imageUrl: r.body.map.imageUrl })).status).toBe(400);
    expect((await dm.agent.put(`/api/maps/${map.id}/grid`).set(CSRF).send({ cell: 0.1, offsetX: 0, offsetY: 0, aspect: 1 })).status).toBe(409);
  });

  it('Flüssigkeiten: Spieler bekommen sie nur aus erkundeten Feldern', async () => {
    let p = paintFloor(paintFloor(emptyPlan(4, 4, 's'), 0, 0, 2, 1, 'o'), 3, 3, 1, 1, 'l');
    expect(planLiquids(p)).toBe('oo.............l');
    expect(planLiquids(emptyPlan(4, 4, 'u'))).toBe('');
    // schräg geteiltes Feld: die flüssige Seite zählt
    p = addWall(p, { x: 2, y: 2 }, { x: 3, y: 1 });
    expect(planLiquids(paintAt(p, 2.1, 1.1, 'f'))[6]).toBe('f');
    expect(planLiquids(paintAt(p, 2.9, 1.9, 'O'))[6]).toBe('O');

    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const imageUrl = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const { map } = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Schmiede', plan: p, imageUrl })).body;
    expect(map.liquids).toBe('oo.............l');
    const seen = async () => (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].liquids;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: true, fog: encodeFog(Array.from({ length: 16 }, (_, i) => i === 1)) });
    expect(await seen()).toBe('.o..............');
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ fogEnabled: false });
    expect(await seen()).toBe('oo.............l');
  });

  it('hochgeladene Karten bleiben, wie sie sind', async () => {
    const { dm, story, image } = await setup();
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Bild', imageUrl: await image(), cols: 10, rows: 10 })).body.map;
    expect(map.plan).toBeNull();
    expect((await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: emptyPlan(10, 10), imageUrl: map.imageUrl })).status).toBe(409);
  });
});

describe('Behälter im Bauplan', () => {
  it('planContainers liefert eingebaute und eigene Behälter mit fester id', () => {
    const def = { name: 'Runentruhe', w: 2, h: 1, light: 0, blocks: false, flat: false, container: true, lever: false, passage: false, board: false, parts: [{ shape: 'rect' as const, mat: 'wood' as const, x: 1, y: 0.5, w: 1.6, h: 0.7, a: 0 }] };
    let p = setOwn(emptyPlan(10, 10, 's'), 'abc', def);
    p = addThing(addThing(addThing(p, 'chest', 1, 1), 'table', 3, 3), 'own-abc', 4, 6, 1);
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
    const [chest, own] = planContainers(p);
    expect(chest).toMatchObject({ type: 'chest', name: '', x: 0.15, y: 0.15, w: 1, h: 1 });
    expect(own).toMatchObject({ type: 'own-abc', name: 'Runentruhe', w: 1, h: 2 });
    p = changeThing(p, own.id, { i: 0, j: 0, rot: 0 });
    expect(planContainers(p)[1]).toMatchObject({ id: own.id, x: 0.1, y: 0.05, w: 2, h: 1 });
    // unbekannte Objekte werden abgelehnt, alte Pläne ohne eigene Objekte bleiben gültig
    expect(mapPlanSchema.safeParse({ ...p, own: {} }).success).toBe(false);
    const { own: _own, ...old } = addThing(emptyPlan(5, 5), 'chair', 1, 1);
    expect(mapPlanSchema.parse(old).own).toEqual({});
    expect(tidyPlan(p).own).toHaveProperty('abc');
    expect(tidyPlan({ ...p, things: [] }).own).toEqual({});
  });
});

describe('Eigene Objekte (Sammlung)', () => {
  beforeEach(resetDb);
  const def = { name: 'Runentruhe', w: 2, h: 1, light: 3, blocks: true, flat: false, container: true, lever: false, parts: [{ shape: 'rect', mat: 'gold', x: 1, y: 0.5, w: 1.6, h: 0.7, a: 15 }, { shape: 'thing', thing: 'candles', mat: 'wood', x: 1, y: 0.5, w: 0.5, h: 0.5, a: 0 }] };

  it('anlegen, ändern, löschen: nur DM, für alle DMs gemeinsam, Karte behält ihre Kopie', async () => {
    const dm = await createUser('gandalf'), other = await createUser('elrond'), frodo = await createUser('frodo');
    const story = await prisma.story.create({ data: { name: 'Ring', members: { create: [{ userId: dm.user.id, role: 'dm' }, { userId: frodo.user.id, role: 'player' }] } } });
    const second = await prisma.story.create({ data: { name: 'Bruchtal', members: { create: [{ userId: other.user.id, role: 'dm' }] } } });
    const url = `/api/map-objects?storyId=${story.id}`;
    expect((await frodo.agent.get(url)).status).toBe(403);
    expect((await frodo.agent.post(url).set(CSRF).send(def)).status).toBe(403);
    const made = await dm.agent.post(url).set(CSRF).send(def);
    expect(made.status).toBe(201);
    expect(made.body.object).toMatchObject(def);
    const { id, ...copy } = made.body.object;
    expect((await other.agent.get(`/api/map-objects?storyId=${second.id}`)).body.objects).toHaveLength(1);
    for (const bad of [{ ...def, parts: [] }, { ...def, w: 9 }, { ...def, name: ' ' }, { ...def, parts: [{ ...def.parts[1], thing: 'drache' }] }]) expect((await dm.agent.post(url).set(CSRF).send(bad)).status).toBe(400);

    const imageUrl = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const plan = addThing(setOwn(emptyPlan(10, 10, 's'), id, copy), `own-${id}`, 4, 4);
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'A', plan, imageUrl })).body.map;
    expect(map.lights).toMatchObject([{ bright: 3, x: 0.5, y: 0.45 }]);
    expect(map.walls).toHaveLength(4);

    expect((await dm.agent.put(`/api/map-objects/${id}?storyId=${story.id}`).set(CSRF).send({ ...def, name: 'Alte Truhe' })).body.object.name).toBe('Alte Truhe');
    expect((await dm.agent.delete(`/api/map-objects/${id}?storyId=${story.id}`).set(CSRF)).status).toBe(204);
    expect((await dm.agent.delete(`/api/map-objects/${id}?storyId=${story.id}`).set(CSRF)).status).toBe(404);
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].plan.own[id].name).toBe('Runentruhe');
  });

  it('swapOwn tauscht aufgestellte Exemplare aus', () => {
    const d = ownThingSchema.parse(def);
    let p = addThing(setOwn(emptyPlan(6, 6, 's'), 'alt', d), 'own-alt', 4, 5);
    p = swapOwn(p, 'alt', 'neu', { ...d, w: 3 });
    expect(Object.keys(p.own)).toEqual(['neu']);
    // größer geworden: das Objekt bleibt auf der Karte
    expect(p.things[0]).toMatchObject({ type: 'own-neu', i: 3, j: 5 });
  });
});
