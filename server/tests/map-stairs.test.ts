import { beforeEach, describe, expect, it } from 'vitest';
import { addRoom, addThing, changeThing, clearPiece, cutPiece, emptyPlan, mapPlanSchema, mergeLive, mergeMarks, movePiece, pastePiece, planPassages, removeThing, resizePlan, roomTemplateSchema, setLink, splitMarks, withMarks, type MapLink, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** Raum mit einer Treppe (1 × 2 Felder) bei i, j */
const floor = (i: number, j: number, type = 'stairs'): MapPlan => addThing(addRoom(emptyPlan(12, 8), 1, 1, 9, 6, 's'), type, i, j);
const stairs = (p: MapPlan) => planPassages(p)[0];
const to = (targetMapId: string, tx = 0.5, ty = 0.5, label = '') => ({ targetMapId, tx, ty, label });

describe('Treppen im Bauplan', () => {
  it('Übergang liegt auf der Treppe, geht durch Speichern und Öffnen und verschwindet mit ihr', () => {
    const p = setLink(floor(2, 2), stairs(floor(2, 2)).id, null), q = setLink(p, stairs(p).id, to('keller', 0.1, 0.2, 'hinab'));
    expect(mapPlanSchema.safeParse(q).success).toBe(true);
    const s = splitMarks(q);
    expect(s.links).toEqual([{ id: `plan-${stairs(p).id}`, x: 2.5 / 12, y: 3 / 8, ...to('keller', 0.1, 0.2, 'hinab') }]);
    expect('links' in s.plan).toBe(false);
    expect(withMarks(s.plan, { traps: [], notes: [], links: s.links }).links).toEqual(q.links);
    expect(splitMarks(removeThing(q, stairs(p).id)).links).toEqual([]);
    // Objekte, die nirgends hinführen können, tragen keinen Übergang
    const t = addThing(q, 'table', 6, 2);
    expect(splitMarks(setLink(t, t.things[1].id, to('keller'))).links).toHaveLength(1);
    expect(splitMarks(floor(2, 2))).not.toHaveProperty('links');
  });

  it('ein von Hand auf die Treppe gesetzter Übergang gehört zu ihr, einer daneben nicht', () => {
    const p = floor(2, 2), link = (id: string, x: number, y: number): MapLink => ({ id, x: x / 12, y: y / 8, ...to('keller') });
    expect(withMarks(p, { traps: [], notes: [], links: [link('daneben', 4.5, 2.5), link('drauf', 2.2, 3.8)] }).links).toEqual([{ id: stairs(p).id, ...to('keller') }]);
  });

  it('Verschieben nimmt das Ziel mit, Kopien und Vorlagen haben keins', () => {
    const p = setLink(floor(2, 2), '', null), q = setLink(p, stairs(p).id, to('keller')), r = { i: 1, j: 1, w: 3, h: 3 };
    expect(cutPiece(q, r)).not.toHaveProperty('links');
    expect(splitMarks(movePiece(q, r, { i: 5, j: 3 })).links).toMatchObject([{ x: 6.5 / 12, y: 5 / 8, targetMapId: 'keller' }]);
    const twice = pastePiece(q, cutPiece(q, r), 5, 3);
    expect(planPassages(twice)).toHaveLength(2);
    expect(splitMarks(twice).links).toHaveLength(1);
  });

  it('freie Übergänge: speichern und öffnen, mit dem Bereich verschieben und löschen, Kopien und Vorlagen ohne Ziel', () => {
    const way = { id: 'tor', x: 2.5, y: 2.5, ...to('stadt', 0.1, 0.9, 'Zur Stadt') }, r = { i: 1, j: 1, w: 3, h: 3 };
    const p: MapPlan = { ...addRoom(emptyPlan(16, 8), 1, 1, 9, 6, 's'), ways: [way] };
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
    const s = splitMarks(p);
    expect(s.ways).toEqual([{ ...way, x: 2.5 / 16, y: 2.5 / 8 }]);
    expect('ways' in s.plan).toBe(false);
    expect(withMarks(s.plan, { traps: [], notes: [], links: s.ways }).ways).toEqual([way]);
    expect(movePiece(p, r, { i: 5, j: 3 }).ways).toEqual([{ ...way, x: 6.5, y: 4.5 }]);
    expect(clearPiece(p, r).ways).toEqual([]);
    expect(pastePiece(p, cutPiece(p, r), 5, 3).ways).toEqual([way]);
    expect(roomTemplateSchema.parse({ name: 'Tor', plan: cutPiece(p, r) }).plan).not.toHaveProperty('ways');
    const wide = resizePlan(p, { left: 2, top: 1, right: 0, bottom: 0 });
    expect(wide.ways).toEqual([{ ...way, x: 4.5, y: 3.5 }]);
    // am Spieltisch inzwischen gesetzt: kommt dazu und rückt mit
    expect(mergeLive(p, wide, { ...p, ways: [way, { ...way, id: 'neu', x: 5.5 }] }).ways).toMatchObject([{ id: 'tor', x: 4.5 }, { id: 'neu', x: 7.5, y: 3.5 }]);
  });

  it('am Spieltisch Gelöschtes bleibt gelöscht', () => {
    const a = { id: 'a', ...to('keller') };
    expect(mergeMarks([a], [a], [])).toEqual([]);
    expect(mergeMarks([a], [{ ...a, targetMapId: 'turm' }], [a])).toEqual([{ ...a, targetMapId: 'turm' }]);
  });
});

describe('Treppen verbinden Karten', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url: imageUrl } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const build = async (name: string, plan: MapPlan): Promise<StoryMapDto> => {
      const r = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name, plan, imageUrl });
      expect(r.status).toBe(201);
      return r.body.map;
    };
    const rebuild = (id: string, plan: MapPlan) => dm.agent.put(`/api/maps/${id}/plan`).set(CSRF).send({ plan, imageUrl });
    const put = (id: string, body: object) => dm.agent.put(`/api/maps/${id}`).set(CSRF).send(body);
    const get = async (id: string): Promise<StoryMapDto> => (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: StoryMapDto) => m.id === id);
    const open = async (id: string) => get(id).then((m) => withMarks(m.plan!, m));
    return { dm, story, fc, build, rebuild, put, get, open };
  }

  it('neue Karte mit Rückweg, der ganze Kampf geht hinüber und zurück', async () => {
    const { dm, story, fc, build, get, open } = await setup();
    const low = floor(7, 3, 'ladder'), cellar = await build('Keller', low), up = floor(2, 2);
    const ground = await build('Schenke', setLink(up, stairs(up).id, { ...to(cellar.id, stairs(low).x, stairs(low).y), back: true }));
    expect(ground.links).toEqual([{ id: `plan-${stairs(up).id}`, x: 2.5 / 12, y: 3 / 8, ...to(cellar.id, stairs(low).x, stairs(low).y), targetName: 'Keller' }]);
    const back = (await get(cellar.id)).links;
    expect(back).toMatchObject([{ x: stairs(low).x, y: stairs(low).y, label: 'Schenke', targetMapId: ground.id, tx: 2.5 / 12, ty: 3 / 8 }]);
    // im Editor des Kellers hängt der Rückweg an der Leiter
    expect((await open(cellar.id)).links).toMatchObject([{ id: stairs(low).id, targetMapId: ground.id }]);

    await dm.agent.put(`/api/maps/${ground.id}`).set(CSRF).send({ tokens: [{ id: 'f', x: 0.5, y: 0.5, label: 'Frodo', characterId: fc.id }] });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Überfall' })).body.encounter;
    await prisma.encounter.update({ where: { id: enc.id }, data: { mapId: ground.id } });
    const go = await dm.agent.post(`/api/maps/${ground.id}/links/${ground.links[0].id}/travel`).set(CSRF).send({ party: true, encounterId: enc.id });
    expect([go.status, go.body.moved, (await prisma.encounter.findUniqueOrThrow({ where: { id: enc.id } })).mapId]).toEqual([200, 1, cellar.id]);
    expect((await dm.agent.post(`/api/maps/${cellar.id}/links/${back[0].id}/travel`).set(CSRF).send({ party: true, encounterId: enc.id })).body.map.id).toBe(ground.id);
  });

  it('Weiterbauen: Treppe verschieben zieht den Rückweg nach, noch ein Speichern legt keinen zweiten an', async () => {
    const { build, rebuild, get, open } = await setup();
    const cellar = await build('Keller', floor(7, 3)), up = floor(2, 2), id = stairs(up).id;
    const ground = await build('Schenke', up);
    expect((await rebuild(ground.id, setLink(await open(ground.id), id, { ...to(cellar.id, 0.2, 0.2), back: true }))).status).toBe(200);
    const moved = changeThing(await open(ground.id), id, { i: 6, j: 4 });
    const r = await rebuild(ground.id, { ...moved, links: moved.links!.map((l) => ({ ...l, back: true })) });
    expect(r.body.map.links).toMatchObject([{ x: 6.5 / 12, y: 5 / 8, tx: 0.2, ty: 0.2 }]);
    expect((await get(cellar.id)).links).toMatchObject([{ x: 0.2, y: 0.2, tx: 6.5 / 12, ty: 5 / 8 }]);
    // Treppe weg: ihr Übergang auch
    expect((await rebuild(ground.id, removeThing(await open(ground.id), id))).body.map.links).toEqual([]);
  });

  it('von Hand Gesetztes und Verschobenes bleibt, ältere Seiten ohne Angabe ändern nichts', async () => {
    const { build, rebuild, put, open } = await setup();
    const cellar = await build('Keller', floor(7, 3)), up = floor(2, 2), id = stairs(up).id, ground = await build('Schenke', up);
    const hand = { id: 'tor', x: 0.9, y: 0.9, ...to(cellar.id) };
    await put(ground.id, { links: [{ id: `plan-${id}`, x: 0.3, y: 0.3, ...to(cellar.id) }, hand] });
    const { links: _l, ...old } = await open(ground.id);
    expect((await rebuild(ground.id, old)).body.map.links).toHaveLength(2);
    expect((await rebuild(ground.id, await open(ground.id))).body.map.links).toMatchObject([{ id: `plan-${id}`, x: 0.3, y: 0.3 }, { id: 'tor' }]);
    expect((await rebuild(ground.id, setLink(await open(ground.id), id, null))).body.map.links).toMatchObject([{ id: 'tor' }]);
  });

  it('Ziele: nicht die Karte selbst, nichts Fremdes; im Papierkorb ruht der Übergang; höchstens 50', async () => {
    const { dm, build, rebuild, put, get, open } = await setup();
    const cellar = await build('Keller', floor(7, 3)), up = floor(2, 2), id = stairs(up).id, ground = await build('Schenke', up);
    for (const target of [ground.id, 'fremd']) expect((await rebuild(ground.id, setLink(up, id, { ...to(target), back: true }))).body.map.links).toEqual([]);
    await rebuild(ground.id, setLink(up, id, to(cellar.id)));
    await dm.agent.delete(`/api/maps/${cellar.id}`).set(CSRF);
    expect((await open(ground.id)).links).toEqual([]);
    expect((await rebuild(ground.id, await open(ground.id))).status).toBe(200);
    expect(JSON.parse((await prisma.storyMap.findUniqueOrThrow({ where: { id: ground.id } })).links)).toMatchObject([{ targetMapId: cellar.id }]);
    const attic = await build('Dach', floor(7, 3));
    await put(ground.id, { links: Array.from({ length: 50 }, (_, n) => ({ id: `h${n}`, x: 0.95, y: n / 50, ...to(attic.id) })) });
    expect((await rebuild(ground.id, setLink(await open(ground.id), id, to(attic.id)))).body.error.code).toBe('map_links_full');
    expect((await get(ground.id)).links).toHaveLength(50);
  });

  it('freier Übergang: Rückweg anlegen, verschieben, vergrößern, löschen', async () => {
    const { dm, build, rebuild, get, open } = await setup();
    const town = await build('Stadt', emptyPlan(16, 8)), way = { id: 'tor', x: 11.5, y: 4.5, ...to(town.id, 0.25, 0.75, 'Zur Stadt'), back: true };
    const road = await build('Weg', { ...emptyPlan(16, 8), ways: [way] });
    expect(road.links).toMatchObject([{ id: 'tor', x: 11.5 / 16, y: 4.5 / 8, targetMapId: town.id, targetName: 'Stadt' }]);
    expect((await get(town.id)).links).toMatchObject([{ x: 0.25, y: 0.75, label: 'Weg', targetMapId: road.id, tx: 11.5 / 16, ty: 4.5 / 8 }]);
    expect((await open(town.id)).ways).toMatchObject([{ x: 4, y: 6, targetMapId: road.id }]);
    // verschieben zieht den Rückweg nach, ohne einen zweiten anzulegen
    const p = await open(road.id);
    expect((await rebuild(road.id, { ...p, ways: p.ways!.map((w) => ({ ...w, x: 0.5, back: true })) })).body.map.links).toMatchObject([{ id: 'tor', x: 0.5 / 16 }]);
    expect((await get(town.id)).links).toHaveLength(1);
    expect((await get(town.id)).links[0]).toMatchObject({ tx: 0.5 / 16, ty: 4.5 / 8 });
    // links zwei Felder dazu
    const q = await open(road.id), { shift, ...wide } = resizePlan(q, { left: 2, top: 0, right: 0, bottom: 0 });
    const imageUrl = (await get(road.id)).imageUrl;
    const r = await dm.agent.put(`/api/maps/${road.id}/plan`).set(CSRF).send({ plan: wide, imageUrl, resize: { ...shift, cols: 16, rows: 8 } });
    expect(r.body.map.links[0].x).toBeCloseTo(2.5 / 18, 9);
    expect((await get(town.id)).links[0].tx).toBeCloseTo(2.5 / 18, 9);
    // eine ältere Seite kennt freie Übergänge nicht und lässt sie stehen
    const { ways: _w, ...old } = await open(road.id);
    expect((await rebuild(road.id, old)).body.map.links).toHaveLength(1);
    expect((await rebuild(road.id, { ...(await open(road.id)), ways: [] })).body.map.links).toEqual([]);
  });

  it('freier Übergang: keine fremden Ziele, ruht mit der Zielkarte im Papierkorb, zählt zur Grenze', async () => {
    const { dm, story, build, rebuild, open } = await setup();
    const town = await build('Stadt', emptyPlan(12, 8)), road = await build('Weg', emptyPlan(12, 8));
    const way = (id: string, target: string) => ({ id, x: 3.5, y: 3.5, ...to(target) });
    expect((await rebuild(road.id, { ...emptyPlan(12, 8), ways: [way('a', road.id), way('b', 'fremd'), way('c', town.id)] })).body.map.links).toMatchObject([{ id: 'c' }]);
    await dm.agent.delete(`/api/maps/${town.id}`).set(CSRF);
    const p = await open(road.id);
    expect(p.ways).toEqual([]);
    await rebuild(road.id, p);
    expect(JSON.parse((await prisma.storyMap.findUniqueOrThrow({ where: { id: road.id } })).links)).toMatchObject([{ id: 'c', targetMapId: town.id }]);
    const hall = await build('Halle', emptyPlan(12, 8)), f = floor(2, 2);
    const full = { ...setLink(f, stairs(f).id, to(hall.id)), ways: Array.from({ length: 50 }, (_, n) => way(`w${n}`, hall.id)) };
    const { url: imageUrl } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    expect((await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Voll', plan: full, imageUrl })).body.error.code).toBe('map_links_full');
  });
});
