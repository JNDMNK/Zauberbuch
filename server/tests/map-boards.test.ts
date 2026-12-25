import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addRoom, addThing, cutPiece, emptyPlan, mapPlanSchema, movePiece, planBoards, roomTemplateSchema, setBoard, setEdges, type MapPlan } from '@zauberbuch/shared';
import { CSRF, app, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** Raum mit schwarzem Brett auf Feld 5,3; Kante v7,3 = Mauer zwei Felder rechts davon */
const room = (): MapPlan => setEdges(addThing(addRoom(emptyPlan(12, 8), 1, 1, 10, 6, 's'), 'notice', 5, 3), ['v7,3'], 'wall');
const notice = (p: MapPlan) => p.things.find((t) => t.type === 'notice')!.id;
const at = (i: number, j: number) => ({ x: (i + 0.5) / 12, y: (j + 0.5) / 8 });

describe('Schwarzes Brett im Bauplan', () => {
  it('verknüpfen, verschieben, lösen; Raumvorlagen enthalten die Verknüpfung nicht', () => {
    const p = setBoard(room(), notice(room()), null), q = setBoard(p, notice(p), { id: 'brett1', players: true });
    expect(planBoards(p)).toEqual([]);
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(q)))).toEqual(q);
    expect(planBoards(q)).toMatchObject([{ id: notice(p), boardId: 'brett1', players: true, ...at(5, 3) }]);
    const r = { i: 4, j: 2, w: 3, h: 3 };
    expect(planBoards(movePiece(q, r, { i: 1, j: 1 }))).toMatchObject([{ id: notice(p), boardId: 'brett1', ...at(2, 2) }]);
    expect(planBoards(cutPiece(q, r))).toHaveLength(1);
    expect(planBoards(roomTemplateSchema.parse({ name: 'Ecke', plan: cutPiece(q, r) }).plan)).toEqual([]);
    // nur Objekte, die ein Brett sein können
    const t = addThing(p, 'table', 1, 1);
    expect(planBoards(setBoard(t, t.things[1].id, { id: 'brett1', players: true }))).toEqual([]);
  });
});

describe('Schwarzes Brett am Spieltisch', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup(players = true) {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const char = async (who: typeof dm, name: string) => (await who.agent.post('/api/characters').set(CSRF).send({ name, storyId: story.id })).body.character;
    const fc = await char(frodo, 'Frodo'), sc = await char(sam, 'Sam');
    const board = (await dm.agent.post(`/api/quests/stories/${story.id}/boards`).set(CSRF).send({ name: 'Zum Pony' })).body.board;
    const quest = async (title: string, more = {}) => (await dm.agent.post(`/api/quests/stories/${story.id}`).set(CSRF).send({ title, boardId: board.id, ...more })).body.quest;
    const wolves = await quest('Wölfe');
    await quest('Geheimer Plan', { draft: true });
    await quest('Altes', { status: 'done' });
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const plain = room(), plan = setBoard(plain, notice(plain), { id: board.id, players });
    const r = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Schenke', plan, imageUrl: url });
    expect(r.status).toBe(201);
    const map = r.body.map, thing = notice(plan);
    const place = (i: number, j: number) => dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: false, tokens: [{ id: 'f', ...at(i, j), label: 'Frodo', characterId: fc.id }, { id: 's', ...at(10, 6), label: 'Sam', characterId: sc.id }] });
    const read = (who: typeof dm) => who.agent.get(`/api/quests/maps/${map.id}/boards/${thing}`);
    const take = (who: typeof dm, accept = true) => who.agent.post(`/api/quests/${wolves.id}/respond`).set(CSRF).send({ accept });
    const seen = async (who: typeof dm) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    return { dm, frodo, sam, story, board, map, place, read, take, seen };
  }

  it('Spieler liest es bis zwei Felder Abstand, nicht durch Mauern, und nimmt nur dort Zettel an', async () => {
    const { dm, frodo, sam, board, map, place, read, take, seen } = await setup();
    expect(map.boards).toMatchObject([{ boardId: board.id, name: 'Zum Pony' }]);
    expect((await read(frodo)).status).toBe(404); // Karte nicht freigegeben
    await place(2, 3);
    expect((await seen(frodo)).boards).toMatchObject([{ name: 'Zum Pony' }]);
    expect((await read(frodo)).body.error.code).toBe('board_too_far');
    expect((await take(frodo)).body.error.code).toBe('offer_closed');
    await place(7, 3); // zwei Felder, aber hinter der Mauer
    expect((await read(frodo)).body.error.code).toBe('board_too_far');
    await place(3, 5);
    const r = await read(frodo);
    expect(r.status).toBe(200);
    expect(r.body.board).toMatchObject({ name: 'Zum Pony', open: false });
    expect(r.body.quests.map((q: { title: string }) => q.title)).toEqual(['Wölfe']);
    // für die anderen bleibt es zu
    expect((await read(sam)).body.error.code).toBe('board_too_far');
    expect((await take(sam)).body.error.code).toBe('offer_closed');
    expect((await take(frodo, false)).body.error.code).toBe('offer_closed');
    expect((await take(frodo)).body.quest).toMatchObject({ myResponse: 'accepted', status: 'active' });
    expect((await read(frodo)).body.quests).toMatchObject([{ participants: ['Frodo'], responses: [] }]);
    // umbenannt, dann gelöscht
    await dm.agent.put(`/api/quests/boards/${board.id}`).set(CSRF).send({ name: 'Pony' });
    expect((await seen(dm)).boards[0].name).toBe('Pony');
    await dm.agent.delete(`/api/quests/boards/${board.id}`).set(CSRF);
    expect((await seen(dm)).boards).toEqual([]);
    expect((await read(frodo)).status).toBe(404);
  });

  it('ohne Freigabe sehen Spieler kein Brett auf der Karte', async () => {
    const { frodo, place, read, take, seen } = await setup(false);
    await place(5, 4);
    expect((await seen(frodo)).boards).toEqual([]);
    expect((await read(frodo)).status).toBe(404);
    expect((await take(frodo)).body.error.code).toBe('offer_closed');
  });

  it('Tisch-Anzeige: Brett zeigen und zurück zu dem, was vorher lief; Musik der Karte läuft weiter', async () => {
    const { dm, story, board, map } = await setup();
    const base = `/api/display/stories/${story.id}`, token = (await dm.agent.post(`${base}/token`).set(CSRF)).body.path.split('/').pop();
    const show = (state: object) => dm.agent.put(`${base}/state`).set(CSRF).send(state);
    const onMap = { kind: 'map', id: map.id }, onBoard = { kind: 'board', id: board.id, back: onMap };
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ weather: 'rain' });
    expect((await show(onMap)).body.ambience.weather).toBe('rain');
    await dm.agent.put(`${base}/ambience`).set(CSRF).send({ weather: 'snow' });
    expect((await show(onBoard)).body).toMatchObject({ state: onBoard, mapId: map.id });
    const tv = (await request(app).get(`/api/display/t/${token}`)).body;
    expect(tv).toMatchObject({ map: null, board: { name: 'Zum Pony', quests: [{ title: 'Wölfe' }] } });
    // von Hand geändertes Wetter bleibt beim Zurückgehen
    expect((await show(onMap)).body).toMatchObject({ state: onMap, ambience: { weather: 'snow' } });

    // lief der Kampf auf dieser Karte, geht es zum Kampf zurück, auch nach einem zweiten Klick
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Rauferei' })).body.encounter;
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    await show({ kind: 'combat', id: enc.id });
    for (let n = 0; n < 2; n++) expect((await show(onBoard)).body.state.back).toEqual({ kind: 'combat', id: enc.id });
    expect((await show({ ...onBoard, back: { kind: 'map', id: 'fremd' } })).status).toBe(404);
    expect((await show({ kind: 'board', id: board.id })).body.state).toEqual({ kind: 'board', id: board.id });
  });
});
