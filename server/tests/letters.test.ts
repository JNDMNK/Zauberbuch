import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addRoom, addThing, cutPiece, dragThing, emptyPlan, mapPlanSchema, movePiece, pastePiece, roomTemplateSchema, setBoard, setEdges, splitMarks, withMarks, type LetterInput, type MapPlan } from '@zauberbuch/shared';
import { CSRF, app, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** Raum mit Tisch auf 2,2 und schwarzem Brett auf 8,3; Kante v5,* = Mauer dazwischen */
const room = (): MapPlan => addThing(addThing(setEdges(addRoom(emptyPlan(12, 8), 1, 1, 10, 6, 's'), ['v5,1', 'v5,2', 'v5,3', 'v5,4', 'v5,5', 'v5,6'], 'wall'), 'table', 2, 2), 'notice', 8, 3);
const at = (i: number, j: number) => ({ x: (i + 0.5) / 12, y: (j + 0.5) / 8 });
const spot = (id: string, x: number, y: number, letterId = 'brief1') => ({ id, x, y, letterId });

describe('Briefe im Bauplan', () => {
  it('liegen auf der Karte, wandern mit Tisch und Bereich mit, Raumvorlagen enthalten sie nicht', () => {
    const p: MapPlan = { ...room(), letters: [spot('a', 2.5, 2.5), spot('b', 8.5, 3.5)] };
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
    const { plan, letters } = splitMarks(p);
    expect(plan).not.toHaveProperty('letters');
    expect(letters![0]).toEqual({ id: 'a', letterId: 'brief1', x: expect.closeTo(2.5 / 12, 9), y: expect.closeTo(2.5 / 8, 9) });
    expect(withMarks(plan, { traps: [], notes: [], letters }).letters).toMatchObject([{ id: 'a', x: 2.5 }, { id: 'b' }]);
    const table = p.things.find((t) => t.type === 'table')!.id;
    expect(dragThing(p, table, { i: 3, j: 4 }).letters).toMatchObject([{ id: 'a', x: 3.5, y: 4.5 }, { id: 'b', x: 8.5, y: 3.5 }]);
    const r = { i: 1, j: 1, w: 4, h: 3 };
    expect(movePiece(p, r, { i: 1, j: 3 }).letters).toEqual([spot('b', 8.5, 3.5), spot('a', 2.5, 4.5)]);
    const cut = cutPiece(p, r);
    const copy = pastePiece(p, cut, 1, 3).letters!;
    expect(copy).toHaveLength(3);
    expect(new Set(copy.map((l) => l.id)).size).toBe(3);
    expect(roomTemplateSchema.parse({ name: 'Ecke', plan: cut }).plan).not.toHaveProperty('letters');
  });
});

describe('Briefe am Spieltisch', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    type Who = typeof dm;
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const char = async (who: Who, name: string) => (await who.agent.post('/api/characters').set(CSRF).send({ name, storyId: story.id })).body.character;
    const fc = await char(frodo, 'Frodo'), sc = await char(sam, 'Sam');
    const write = async (input: LetterInput) => {
      const r = await dm.agent.post(`/api/letters/stories/${story.id}`).set(CSRF).send(input);
      expect(r.status).toBe(201);
      return r.body.letter;
    };
    const secret = await write({ title: 'Gandalfs Brief', body: 'Flieh nach **Bruchtal**!', sender: 'Gandalf', note: 'vergessen' });
    const poster = await write({ title: 'Steckbrief', body: 'Gesucht: Streicher', kind: 'note', stays: true });
    const board = (await dm.agent.post(`/api/quests/stories/${story.id}/boards`).set(CSRF).send({ name: 'Zum Pony' })).body.board;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const plain = room(), thing = plain.things.find((t) => t.type === 'notice')!.id;
    const plan: MapPlan = { ...setBoard(plain, thing, { id: board.id, players: true }), letters: [spot('a', 2.5, 2.5, secret.id), spot('b', 8.5, 3.5, poster.id)] };
    const built = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Schenke', plan, imageUrl: url });
    expect(built.status).toBe(201);
    const map = built.body.map;
    const place = (f: [number, number], s: [number, number], more = {}) => dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: false, tokens: [{ id: 'f', ...at(...f), label: 'Frodo', characterId: fc.id }, { id: 's', ...at(...s), label: 'Sam', characterId: sc.id }], ...more });
    const read = (who: Who, mark: string) => who.agent.get(`/api/letters/maps/${map.id}/${mark}`);
    const take = (who: Who, mark: string, characterId: string) => who.agent.post(`/api/letters/maps/${map.id}/${mark}/take`).set(CSRF).send({ characterId });
    const seen = async (who: Who) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    const bag = async (who: Who, id: string) => (await who.agent.get(`/api/characters/${id}`)).body.character.data.inventory;
    const open = (who: Who, id: string) => who.agent.get(`/api/letters/${id}`);
    const admin = async () => (await dm.agent.get(`/api/letters/stories/${story.id}`)).body.letters as { id: string; maps: { name: string }[]; holders: { name: string }[] }[];
    return { dm, frodo, sam, story, fc, sc, secret, poster, thing, map, plan, url, place, read, take, seen, bag, open, admin };
  }

  it('Brief auf dem Tisch: aus der Nähe lesen, mitnehmen, wieder öffnen; für andere ist er weg', async () => {
    const { frodo, sam, fc, sc, secret, map, place, read, take, seen, bag, open, admin } = await setup();
    expect(map.letters).toMatchObject([{ id: 'a', title: 'Gandalfs Brief', letterId: secret.id }, { id: 'b', kind: 'note' }]);
    expect((await read(frodo, 'a')).status).toBe(404); // Karte nicht freigegeben
    await place([4, 5], [6, 2]);
    // Spieler sehen nur, dass dort etwas liegt
    expect((await seen(frodo)).letters[0]).toMatchObject({ id: 'a', title: '', letterId: '', kind: 'letter', board: null });
    expect(JSON.stringify(await seen(frodo))).not.toContain('Gandalf');
    expect((await read(frodo, 'a')).body.error.code).toBe('letter_too_far');
    await place([4, 4], [6, 2]);
    // Sam steht nah, aber hinter der Mauer
    expect((await read(sam, 'a')).body.error.code).toBe('letter_too_far');
    const r = (await read(frodo, 'a')).body;
    expect(r).toMatchObject({ letter: { title: 'Gandalfs Brief', sender: 'Gandalf' }, stays: false, characters: [{ id: fc.id, has: false }] });
    expect(r.letter).not.toHaveProperty('note');
    expect((await open(frodo, secret.id)).status).toBe(404); // noch nicht mitgenommen
    expect((await take(frodo, 'a', sc.id)).status).toBe(403);
    expect((await take(frodo, 'a', fc.id)).status).toBe(200);
    expect(await bag(frodo, fc.id)).toMatchObject([{ name: 'Gandalfs Brief', qty: 1, weight: 0, ref: null, letterId: secret.id }]);
    expect((await seen(frodo)).letters.map((l: { id: string }) => l.id)).toEqual(['b']);
    expect((await take(frodo, 'a', fc.id)).status).toBe(404);
    expect((await open(frodo, secret.id)).body.letter.body).toContain('Bruchtal');
    expect((await open(sam, secret.id)).status).toBe(404);
    expect((await admin()).find((l) => l.id === secret.id)).toMatchObject({ maps: [], holders: [{ name: 'Frodo' }] });
  });

  it('gleichzeitiges Zugreifen: nur einer bekommt den Brief', async () => {
    const { frodo, sam, fc, sc, place, take, bag } = await setup();
    await place([3, 4], [2, 4]);
    const r = await Promise.all([take(frodo, 'a', fc.id), take(sam, 'a', sc.id)]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 404]);
    expect((await bag(frodo, fc.id)).length + (await bag(sam, sc.id)).length).toBe(1);
  });

  it('Aushang am schwarzen Brett bleibt hängen, jeder Charakter bekommt höchstens eine Abschrift', async () => {
    const { frodo, sam, fc, sc, poster, thing, map, place, take, seen, bag } = await setup();
    await place([8, 5], [10, 3]);
    expect((await seen(frodo)).letters.find((l: { id: string }) => l.id === 'b').board).toBe(thing);
    const b = (await frodo.agent.get(`/api/quests/maps/${map.id}/boards/${thing}`)).body;
    expect(b.letters).toEqual([{ id: 'b', title: 'Steckbrief', kind: 'note', sender: '' }]);
    expect((await take(frodo, 'b', fc.id)).status).toBe(200);
    expect((await take(frodo, 'b', fc.id)).body.error.code).toBe('letter_have');
    expect((await take(sam, 'b', sc.id)).status).toBe(200);
    expect(await bag(sam, sc.id)).toMatchObject([{ letterId: poster.id }]);
    expect((await seen(frodo)).letters).toHaveLength(2);
  });

  it('Tisch-Anzeige: am gezeigten Brett hängen auch die Briefe, mit Bild und nur solange es gezeigt wird', async () => {
    const { dm, frodo, fc, story, map, url, poster, plan, place, take } = await setup();
    const boardId = plan.things.find((t) => t.board)!.board!.id;
    const path = `/api/display/t/${(await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop()}`;
    const show = (state: object) => dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send(state);
    const tv = async () => (await request(app).get(path)).body.board.letters;
    await dm.agent.put(`/api/letters/${poster.id}`).set(CSRF).send({ title: 'Steckbrief', body: 'Gesucht ![x](/api/dm-notes/images/abc)', kind: 'note', imageUrl: url, note: 'geheim' });
    // ohne Karte: nur von freigegebenen Karten
    await show({ kind: 'board', id: boardId });
    expect(await tv()).toEqual([]);
    // von der Karte aus: auch im Nebel und wenn Spieler das Brett nicht selbst öffnen dürfen; der Brief auf dem Tisch nicht
    await show({ kind: 'board', id: boardId, back: { kind: 'map', id: map.id } });
    const [l, ...rest] = await tv();
    expect(rest).toEqual([]);
    expect(l).toEqual({ id: poster.id, title: 'Steckbrief', body: 'Gesucht ', kind: 'note', sender: '', imageUrl: expect.stringContaining(`${path}/letters/${poster.id}/image`) });
    expect((await request(app).get(l.imageUrl)).status).toBe(200);
    await show({ kind: 'idle' });
    expect((await request(app).get(l.imageUrl)).status).toBe(404);
    // mitgenommen (hier ohne „bleibt hängen“): weg
    await place([8, 5], [10, 3]);
    await show({ kind: 'board', id: boardId });
    expect(await tv()).toHaveLength(1);
    expect((await take(frodo, 'b', fc.id)).status).toBe(200);
    expect(await tv()).toEqual([]);
  });

  it('Nebel verbirgt Briefe, die Tisch-Anzeige zeigt nur das Symbol', async () => {
    const { dm, story, frodo, map, place, read, seen } = await setup();
    await place([3, 3], [6, 2], { fogEnabled: true });
    expect((await seen(frodo)).letters).toEqual([]);
    expect((await read(frodo, 'a')).status).toBe(404);
    await place([3, 3], [6, 2]);
    const token = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'map', id: map.id });
    const tv = (await request(app).get(`/api/display/t/${token}`)).body;
    expect(tv.map.letters).toHaveLength(2);
    expect(JSON.stringify(tv.map)).not.toMatch(/Gandalf|Steckbrief/);
  });

  it('DM übergibt: Inventar, Benachrichtigung, weitergeben, Gruppenkasse, ändern und löschen', async () => {
    const { dm, frodo, sam, story, fc, sc, secret, bag, open, admin } = await setup();
    const give = (who: typeof dm, characterIds: string[]) => who.agent.post(`/api/letters/${secret.id}/give`).set(CSRF).send({ characterIds, from: 'Butterblume' });
    expect((await give(frodo, [fc.id])).status).toBe(403);
    expect((await give(dm, ['fremd'])).body.error.code).toBe('party_character_invalid');
    expect((await give(dm, [fc.id])).body.letter.holders).toMatchObject([{ name: 'Frodo' }]);
    await give(dm, [fc.id]); // noch einmal zeigen, ohne zweite Abschrift
    expect(await bag(frodo, fc.id)).toHaveLength(1);
    const note = await prisma.notification.findFirstOrThrow({ where: { userId: frodo.user.id, type: 'letter_given' } });
    expect(JSON.parse(note.data)).toMatchObject({ character: 'Frodo', link: `/characters/${fc.id}?letter=${secret.id}` });
    // geheim: nichts davon im Verlauf der Gruppe
    expect(JSON.stringify((await sam.agent.get(`/api/party/stories/${story.id}`)).body)).not.toContain('Gandalf');

    // ein gleichnamiger Gegenstand wird nicht mit dem Brief zusammengelegt
    await sam.agent.put(`/api/characters/${sc.id}`).set(CSRF).send({ data: { ...(await sam.agent.get(`/api/characters/${sc.id}`)).body.character.data, inventory: [{ name: 'Gandalfs Brief', qty: 1, weight: 0, ref: null }] } });
    expect((await frodo.agent.post(`/api/characters/${fc.id}/give`).set(CSRF).send({ index: 0, qty: 1, toCharacterId: sc.id })).status).toBe(200);
    expect((await open(frodo, secret.id)).status).toBe(404);
    expect((await bag(sam, sc.id)).map((i: { letterId?: string }) => i.letterId)).toEqual([undefined, secret.id]);
    // in der Gruppenkasse lesen ihn alle, beim Herausnehmen bleibt er ein Brief
    expect((await sam.agent.post(`/api/party/stories/${story.id}/items`).set(CSRF).send({ characterId: sc.id, index: 1, qty: 1 })).status).toBe(201);
    expect((await open(frodo, secret.id)).status).toBe(200);
    const [item] = (await frodo.agent.get(`/api/party/stories/${story.id}`)).body.items;
    expect(item.letterId).toBe(secret.id);
    await frodo.agent.post(`/api/party/items/${item.id}/take`).set(CSRF).send({ characterId: fc.id, qty: 1 });
    expect((await bag(frodo, fc.id))[0].letterId).toBe(secret.id);
    expect((await open(sam, secret.id)).status).toBe(404);

    expect((await dm.agent.put(`/api/letters/${secret.id}`).set(CSRF).send({ title: 'Gandalfs Brief', body: '' })).status).toBe(400);
    await dm.agent.put(`/api/letters/${secret.id}`).set(CSRF).send({ title: 'Gandalfs Brief', body: 'Neuer Text' });
    expect((await open(frodo, secret.id)).body.letter.body).toBe('Neuer Text');
    expect((await dm.agent.delete(`/api/letters/${secret.id}`).set(CSRF)).status).toBe(204);
    expect((await open(frodo, secret.id)).status).toBe(404);
    expect((await admin()).map((l) => l.id)).not.toContain(secret.id);
  });

  it('Bild im Brief sehen Spieler erst, wenn sie ihn lesen dürfen', async () => {
    const { dm, frodo, fc, story } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const l = (await dm.agent.post(`/api/letters/stories/${story.id}`).set(CSRF).send({ title: 'Karte', imageUrl: url })).body.letter;
    expect((await frodo.agent.get(url)).status).not.toBe(200);
    await dm.agent.post(`/api/letters/${l.id}/give`).set(CSRF).send({ characterIds: [fc.id] });
    expect((await frodo.agent.get(url)).status).toBe(200);
  });

  it('Weiterbauen: ohne Angabe bleiben Briefe liegen; Export und Import nehmen sie mit', async () => {
    const { dm, story, map, plan, url } = await setup();
    const { letters: _l, ...old } = plan;
    const save = async (p: object) => (await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: p, imageUrl: url })).body.map;
    expect((await save(old)).letters).toHaveLength(2);
    const file = (await dm.agent.get(`/api/story-tools/stories/${story.id}/export`)).body;
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Neu' })).body.story;
    const r = await dm.agent.post(`/api/story-tools/stories/${other.id}/import`).set(CSRF).send(file);
    expect(r.status).toBe(201);
    expect(r.body.imported.letters).toBe(2);
    const m = (await dm.agent.get(`/api/maps/stories/${other.id}`)).body.maps[0];
    expect(m.letters.map((l: { title: string }) => l.title)).toEqual(['Gandalfs Brief', 'Steckbrief']);
    expect(m.letters[0].letterId).not.toBe(map.letters[0].letterId);
    expect((await save({ ...plan, letters: [] })).letters).toEqual([]);
  });
});
