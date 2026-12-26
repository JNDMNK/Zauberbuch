import { beforeEach, describe, expect, it } from 'vitest';
import { addRoom, addThing, addWall, cutPiece, decodeFog, decodeFogDetail, emptyPlan, encodeFog, encodeFogDetail, leverTargets, mapPlanSchema, mergeLive, movePiece, pastePiece, planContainers, planDoors, planPassages, resizePlan, rotatePiece, setEdges, setHazardDice, setLink, setLoot, splitMarks, tidyLocks, toggleHole, toggleLock, toggleTarget, withMarks, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
/** Wiese mit einem Raum (1,1 bis 7,5), Tür an h3,1, Truhe, Hebel an der Tür und Treppe */
const house = (): MapPlan => {
  let p = setEdges(addRoom(emptyPlan(12, 8, 'g'), 1, 1, 6, 4, 's'), ['h3,1'], 'door');
  p = addThing(addThing(addThing(p, 'chest', 2, 2), 'lever', 4, 2), 'stairs', 5, 2);
  return toggleTarget(p, p.things[1].id, 'plan-h3,1');
};

describe('Größe des Bauplans ändern', () => {
  it('vergrößern: alles rückt mit und behält seine Kennung, der Rand wird wie die Umgebung', () => {
    const base = setHazardDice(setLink(toggleLock({ ...house(), notes: [{ id: 'n', x: 2.5, y: 2.5, title: 'Stube', text: '' }] }, 'plan-h3,1'), house().things[2].id, null), 'lava', '1d4');
    const p = resizePlan(base, { left: 2, top: 1, right: 3, bottom: 0 });
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
    expect([p.cols, p.rows, p.shift]).toEqual([17, 9, { x: 2, y: 1 }]);
    expect([p.floor[0], p.floor[2 * 17 + 3]]).toEqual(['g', 's']);
    expect(p.edges['h5,2']).toBe('door');
    expect(p.things.map((t) => [t.id, t.i, t.j])).toEqual(base.things.map((t) => [t.id, t.i + 2, t.j + 1]));
    expect(p.things[1].lever?.targets).toEqual(['plan-h5,2']);
    expect(p.locked).toEqual(['plan-h5,2']);
    expect(p.notes).toMatchObject([{ x: 4.5, y: 3.5 }]);
    expect(p.hazards).toEqual(base.hazards);
    // und wieder zurück
    const back = resizePlan(p, { left: -2, top: -1, right: -3, bottom: 0 });
    expect({ ...back, shift: undefined }).toEqual({ ...base, shift: undefined });
    expect(back.shift).toEqual({ x: 0, y: 0 });
  });

  it('zuschneiden: was nicht mehr ganz passt, fällt weg', () => {
    const p = resizePlan(toggleLock(house(), 'plan-h3,1'), { left: 0, top: -2, right: -7, bottom: 0 });
    expect([p.cols, p.rows, p.floor.length]).toEqual([5, 6, 30]);
    expect(p.things.map((t) => t.type)).toEqual(['chest', 'lever']);
    expect(p.things[1].lever?.targets).toEqual([]);
    expect(tidyLocks(p).locked).toEqual([]);
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
  });

  it('Schlösser wandern beim Verschieben, Drehen und Kopieren mit, Truheninhalt bleibt aus Vorlagen heraus', () => {
    const r = { i: 1, j: 1, w: 6, h: 4 };
    let p = toggleLock(house(), 'plan-h3,1');
    p = setLoot(p, { id: p.things[0].id, name: 'Truhe', note: '', coins, items: [], rev: null });
    expect(cutPiece(p, r)).not.toHaveProperty('loot');
    expect(tidyLocks(movePiece(p, r, { i: 5, j: 3 })).locked).toEqual(['plan-h7,3']);
    expect(movePiece(p, r, { i: 5, j: 3 }).loot).toHaveLength(1);
    expect(tidyLocks(pastePiece(emptyPlan(20, 20), rotatePiece(cutPiece(p, r)), 0, 0)).locked).toEqual(['plan-v4,2']);
    // eine offene Tür des Stücks ersetzt die abgeschlossene darunter
    const free = cutPiece({ ...p, locked: [] }, r);
    expect(pastePiece(p, free, 1, 1).locked).toEqual([]);
    // Türen in schrägen Mauern
    const slant = addWall(emptyPlan(10, 10, 's'), { x: 2, y: 6 }, { x: 6, y: 2 });
    const q = toggleHole(slant, slant.lines[0], 2, 'door'), id = planDoors(q)[0].id, s = resizePlan(toggleLock(q, id), { left: 1, top: 1, right: 0, bottom: 0 });
    expect(s.locked).toEqual([planDoors(s)[0].id]);
    // Tür entfernt: ihr Schloss auch
    expect(tidyLocks(setEdges(p, ['h3,1'], 'wall')).locked).toEqual([]);
    expect(splitMarks(p).plan).not.toHaveProperty('loot');
    expect(splitMarks(p).plan).not.toHaveProperty('locked');
  });

  it('Änderungen am Spieltisch kommen auch in die verschobene Karte', () => {
    const trap = { id: 'f', x: 3.5, y: 3.5, radius: 0, label: 'Grube', note: '', armed: true, once: true, ability: null, dc: null };
    const before: MapPlan = { ...house(), traps: [trap], notes: [], letters: [], starts: [], links: [], locked: ['plan-h3,1'] };
    const live: MapPlan = { ...before, traps: [{ ...trap, armed: false }], notes: [{ id: 'neu', x: 1, y: 1, title: 'x', text: '' }, { id: 'weg', x: 11.5, y: 7, title: 'y', text: '' }], starts: [{ id: 's', x: 2.5, y: 2.5, side: 'party' }, { id: 'weg', x: 11.5, y: 2.5, side: 'foe' }], locked: [] };
    const m = mergeLive(before, resizePlan(before, { left: 2, top: 0, right: -3, bottom: 0 }), live);
    expect(m.traps).toMatchObject([{ id: 'f', x: 5.5, armed: false }]);
    expect(m.notes).toMatchObject([{ id: 'neu', x: 3 }]);
    expect(m.starts).toEqual([{ id: 's', x: 4.5, y: 2.5, side: 'party' }]);
    expect(m.locked).toEqual([]);
  });
});

describe('Karten: Größe, Kopie, Schlösser', () => {
  beforeEach(async () => {
    await resetDb();
  });
  async function setup(plan = house()) {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const image = async () => (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url as string;
    const imageUrl = await image();
    const built = async (name: string, p: MapPlan): Promise<StoryMapDto> => (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name, plan: p, imageUrl })).body.map;
    const map = await built('Schenke', plan);
    const url = `/api/maps/${map.id}`;
    const put = (body: object) => dm.agent.put(url).set(CSRF).send(body);
    const save = (p: MapPlan, resize?: object, img = imageUrl) => dm.agent.put(`${url}/plan`).set(CSRF).send({ plan: p, imageUrl: img, resize });
    const get = async (id = map.id): Promise<StoryMapDto> => (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: StoryMapDto) => m.id === id);
    return { dm, frodo, story, image, built, map, url, put, save, get };
  }

  it('Nebel, Figuren, Türen und alles von Hand Gesetzte rücken mit', async () => {
    const s = await setup();
    const cellar = await s.built('Keller', addThing(emptyPlan(12, 8, 's'), 'stairs', 2, 2));
    const at = (x: number, y: number) => ({ x: x / 12, y: y / 8 });
    const fog = encodeFog(Array.from({ length: 96 }, (_, n) => n === 0 || n === 2 * 12 + 3));
    await s.put({
      autoFog: false, fog, lighting: 'dim',
      tokens: [{ id: 'a', ...at(3.5, 2.5), label: 'Frodo' }, { id: 'b', ...at(11, 7), label: 'Troll', size: 2 }],
      markers: [{ id: 'm', ...at(11.5, 7.5), label: 'Brunnen' }],
      walls: [...s.map.walls, { id: 'hand', x1: 0, y1: 7 / 8, x2: 1, y2: 7 / 8 }],
      lights: [{ id: 'l1', ...at(3, 3) }, { id: 'l2', ...at(11.9, 1) }],
    });
    await s.dm.agent.put(`${s.url}/doors/plan-h3,1`).set(CSRF).send({ open: true });
    await prisma.storyMap.update({ where: { id: s.map.id }, data: { fogDetail: encodeFogDetail(new Map([[1, new Uint8Array(8).fill(255)]])) } });
    await s.dm.agent.put(`/api/containers/maps/${s.map.id}`).set(CSRF).send({ x: 0, y: 0, thingId: s.map.plan!.things[0].id, name: 'Truhe', items: [{ name: 'Seil' }] });
    await s.dm.agent.put(`/api/containers/maps/${s.map.id}`).set(CSRF).send({ ...at(6, 4), name: 'Beutel' });
    const box = async () => (await s.dm.agent.get(`/api/containers/maps/${s.map.id}`)).body.containers;
    const revs = (await box()).map((c: { rev: string }) => c.rev);
    // ein Weg von Hand und einer zur Treppe
    const st = planPassages(s.map.plan!)[0];
    const link = { label: '', targetMapId: s.map.id };
    await s.dm.agent.put(`/api/maps/${cellar.id}`).set(CSRF).send({ links: [{ id: 'k1', x: 0.1, y: 0.1, ...link, tx: st.x, ty: st.y }, { id: 'k2', x: 0.2, y: 0.2, ...link, tx: 3 / 12, ty: 3 / 8 }] });

    // links zwei Spalten dazu, rechts vier weg, unten eine weg
    const now = await s.get();
    const plan = resizePlan(withMarks(now.plan!, now), { left: 2, top: 0, right: -4, bottom: -1 });
    expect((await s.save(plan)).body.error.code).toBe('map_plan_size');
    const r = await s.save(plan, { x: 2, y: 0, cols: 12, rows: 8 });
    expect(r.status).toBe(200);
    const m: StoryMapDto = r.body.map;
    const field = (p: { x: number; y: number }) => [Math.round(p.x * 100) / 10, Math.round(p.y * 70) / 10];
    expect([m.cols, m.rows, m.cell, m.aspect]).toEqual([10, 7, 0.1, 0.7]);
    expect(decodeFog(m.fog, 70).flatMap((v, n) => (v ? [n] : []))).toEqual([2, 25]);
    expect([...decodeFogDetail(m.fogDetail).keys()]).toEqual([3]);
    expect(m.tokens.map(field)).toEqual([[5.5, 2.5], [9, 6]]);
    expect(m.markers.map(field)).toEqual([[10, 7]]);
    expect(m.lights.filter((l) => !l.id.startsWith('plan-')).map((l) => [l.id, ...field(l)])).toEqual([['l1', 5, 3]]);
    expect(m.walls.find((w) => w.id === 'plan-h5,1')).toMatchObject({ kind: 'door', open: true });
    expect(m.walls.find((w) => w.id === 'hand')).toMatchObject({ x1: 0.2, x2: 1, y1: 1 });
    const after = await box();
    expect(after.map(field)).toEqual([[4.5, 2.5], [8, 4]]);
    expect(after.map((c: { rev: string }) => c.rev)).toEqual(revs);
    const [q] = planPassages(m.plan!);
    expect((await s.get(cellar.id)).links.map((l) => field({ x: l.tx, y: l.ty }))).toEqual([field(q), [5, 3]]);
    // ein zweiter Editor mit dem alten Stand überschreibt die neue Größe nicht
    expect((await s.save(plan, { x: 2, y: 0, cols: 12, rows: 8 })).status).toBe(400);
    expect((await s.save(withMarks(now.plan!, now))).status).toBe(400);
  });

  it('Startplätze wandern mit und kommen in die Kopie', async () => {
    const s = await setup();
    await s.put({ starts: [{ id: 'p', x: 2.5 / 12, y: 2.5 / 8, side: 'party' }, { id: 'g', x: 11.5 / 12, y: 2.5 / 8, side: 'foe' }] });
    const now = await s.get();
    const by = { x: 2, y: 0, cols: 12, rows: 8 };
    const { starts, ...older } = resizePlan(withMarks(now.plan!, now), { left: 2, top: 0, right: -4, bottom: 0 });
    expect(starts).toEqual([{ id: 'p', x: 4.5, y: 2.5, side: 'party' }]);
    // auch von einer Seite, die sie noch nicht mitschickt
    const { map } = (await s.save(older, by)).body;
    expect(map.starts).toMatchObject([{ id: 'p', side: 'party' }]);
    expect([map.starts[0].x, map.starts[0].y]).toEqual([expect.closeTo(0.45), expect.closeTo(2.5 / 8)]);
    expect((await s.dm.agent.post(`${s.url}/duplicate`).set(CSRF).send({ name: 'Kopie' })).body.map.starts).toEqual(map.starts);
  });

  it('Schlösser aus dem Editor; ohne Angabe bleiben die der Karte', async () => {
    const s = await setup(toggleLock(house(), 'plan-h3,1'));
    const door = (m: StoryMapDto) => m.walls.find((w) => w.id === 'plan-h3,1');
    expect(door(s.map)).toMatchObject({ locked: true, open: false });
    expect(s.map.plan).not.toHaveProperty('locked');
    const { locked, ...old } = withMarks(s.map.plan!, s.map);
    expect(locked).toEqual(['plan-h3,1']);
    expect(door((await s.save(old)).body.map)).toMatchObject({ locked: true });
    expect(door((await s.save({ ...old, locked: [] })).body.map)).toMatchObject({ locked: false });
    await s.dm.agent.put(`${s.url}/doors/plan-h3,1`).set(CSRF).send({ open: true });
    expect(door((await s.save(old)).body.map)).toMatchObject({ locked: false, open: true });
    expect(door((await s.save({ ...old, locked })).body.map)).toMatchObject({ locked: true, open: false });
  });

  it('Kopie: alles Vorbereitete, nichts vom Spielabend; das gemeinsame Bild bleibt', async () => {
    const s = await setup();
    const chest = planContainers(s.map.plan!)[0], door = leverTargets(s.map.plan!)[0].id;
    await s.dm.agent.put(`/api/containers/maps/${s.map.id}`).set(CSRF).send({ x: 0, y: 0, thingId: chest.id, name: 'Truhe', coins: { gp: 12 }, items: [{ name: 'Seil', qty: 2 }] });
    await s.put({ shown: true, building: 'Schenke', floor: 1, tokens: [{ id: 'a', x: 0.5, y: 0.5, label: 'Troll' }], notes: [{ id: 'n', x: 0.5, y: 0.5, title: 'Wirt' }] });
    await s.dm.agent.put(`${s.url}/doors/${door}`).set(CSRF).send({ open: false, locked: true });
    const dup = (body: object) => s.dm.agent.post(`${s.url}/duplicate`).set(CSRF).send(body);
    expect((await s.frodo.agent.post(`${s.url}/duplicate`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    const r = await dup({ name: 'Nach dem Brand' });
    expect(r.status).toBe(201);
    expect(r.body.map).toMatchObject({ name: 'Nach dem Brand', shown: false, tokens: [], building: '', notes: [{ title: 'Wirt' }], plan: { cols: 12 }, imageUrl: s.map.imageUrl });
    expect(r.body.map.walls.find((w: { id: string }) => w.id === door).locked).toBe(true);
    const boxes = async (id: string) => (await s.dm.agent.get(`/api/containers/maps/${id}`)).body.containers;
    expect(await boxes(r.body.map.id)).toMatchObject([{ thingId: chest.id, coins: { gp: 12 }, items: [{ name: 'Seil', qty: 2 }], open: false }]);
    expect(await boxes((await dup({ name: 'Leer', loot: false })).body.map.id)).toEqual([]);
    // Original im Papierkorb, Kopie mit neuem Bild gespeichert: das alte Bild wird zum Wiederherstellen noch gebraucht
    const id = s.map.imageUrl.split('/').pop()!, live = () => prisma.dmNoteImage.count({ where: { id } });
    const other = await prisma.storyMap.findFirstOrThrow({ where: { name: 'Leer' } });
    await s.dm.agent.delete(`/api/maps/${other.id}`).set(CSRF);
    await s.save(s.map.plan!, undefined, await s.image());
    await s.dm.agent.put(`/api/maps/${r.body.map.id}/plan`).set(CSRF).send({ plan: r.body.map.plan, imageUrl: await s.image() });
    expect(await live()).toBe(1);
  });
});
