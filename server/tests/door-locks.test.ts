import { beforeEach, describe, expect, it } from 'vitest';
import { addRoom, addWall, atDoor, characterSheetSchema, cutPiece, emptyPlan, gridOf, lockpicking, mapPlanSchema, mergeLive, pastePiece, placeOpening, resizePlan, setEdges, setLock, splitMarks, tidyLocks, toggleLock, withMarks, derivePlan, type MapPlan, type MapWall, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const D = 'plan-h3,1';
/** Raum (1,1 bis 7,5) mit verschlossener Tür oben an h3,1 */
const house = (): MapPlan => toggleLock(setEdges(addRoom(emptyPlan(12, 8, 'g'), 1, 1, 6, 4, 's'), ['h3,1'], 'door'), D);
const lock = { keyId: 'k', dc: 15, retry: false };

describe('Schlösser im Bauplan', () => {
  it('wandern mit der Tür und verschwinden mit ihr', () => {
    const p = setLock(house(), D, lock);
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
    expect(resizePlan(p, { left: 2, top: 1, right: 0, bottom: 0 }).locks).toEqual({ 'plan-h5,2': lock });
    const piece = cutPiece(p, { i: 1, j: 1, w: 6, h: 4 });
    expect(pastePiece(emptyPlan(20, 20), piece, 4, 4).locks).toEqual({ 'plan-h6,4': lock });
    // ein Stück ohne Schloss an derselben Stelle räumt es weg
    expect(pastePiece(p, { ...piece, locks: undefined, locked: [] }, 1, 1).locks).toEqual({});
    // breiter: gleiche Tür, gleiches Schloss
    const wide = placeOpening(p, { key: 'h3,1', at: 0 }, { x: 3.5, y: 1 }, 'door', 2);
    expect(Object.values(wide.locks!)).toEqual([lock]);
    expect(Object.keys(wide.locks!)).toEqual(wide.locked);
    expect(tidyLocks(setEdges(p, ['h3,1'], 'wall')).locks).toEqual({});
    expect(splitMarks(p).plan).not.toHaveProperty('locks');
  });

  it('beim Speichern gilt, was im Editor geändert wurde, sonst der Stand der Karte', () => {
    const before = setLock(house(), D, lock), live = setLock(before, D, { ...lock, dc: 20 });
    expect(mergeLive(before, before, live).locks).toEqual({ [D]: { ...lock, dc: 20 } });
    expect(mergeLive(before, setLock(before, D, { ...lock, dc: 10 }), live).locks).toEqual({ [D]: { ...lock, dc: 10 } });
  });

  it('an der Tür steht, wer davor oder schräg daneben steht, nicht hinter einer Mauer', () => {
    // Zwischenwand rechts neben der Tür: Feld 4 gehört zum Nachbarraum
    const p = addWall(house(), { x: 4, y: 1 }, { x: 4, y: 5 });
    const { walls } = derivePlan(p);
    const door = walls.find((w) => w.id === D)!;
    const g = gridOf({ cols: 12, rows: 8, gridX0: 0, gridY0: 0, cell: 1 / 12, aspect: 8 / 12 } as never);
    const at = (x: number, y: number, size = 1) => atDoor(g, walls, { x: x / 12, y: y / 8, size }, door);
    expect([at(3.5, 0.5), at(3.5, 1.5), at(2.5, 1.5), at(4.5, 0.5)]).toEqual([true, true, true, true]);
    expect([at(4.5, 1.5), at(3.5, 2.5), at(1.5, 1.5)]).toEqual([false, false, false]);
    expect(at(3, 3, 2)).toBe(false);
    expect(at(3, 2, 2)).toBe(true);
  });

  it('Bonus aus Geschicklichkeit und Übung', () => {
    const sheet = (tools: string, inventory: { name: string }[] = []) => characterSheetSchema.parse({ identity: { level: 5 }, abilities: { dex: 16 }, proficiencies: { tools }, inventory });
    expect(lockpicking(sheet(''))).toEqual({ tool: false, bonus: 3 });
    expect(lockpicking(sheet('', [{ name: 'Diebeswerkzeug' }]))).toEqual({ tool: true, bonus: 3 });
    expect(lockpicking(sheet('Kochutensilien, Diebeswerkzeug'))).toEqual({ tool: true, bonus: 6 });
    expect(lockpicking(sheet('Thieves’ tools (Expertise)'))).toEqual({ tool: true, bonus: 9 });
  });
});

describe('Schlüssel und Schlösser am Spieltisch', () => {
  beforeEach(resetDb);

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const key = (await dm.agent.post(`/api/keys/stories/${story.id}`).set(CSRF).send({ name: 'Kellerschlüssel' })).body.key;
    const imageUrl = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const plan = setLock(house(), D, { keyId: key.id, dc: 15, retry: false });
    const map: StoryMapDto = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Haus', plan, imageUrl })).body.map;
    const c = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const url = `/api/maps/${map.id}`, door = `${url}/doors/${encodeURIComponent(D)}`;
    const stand = (x: number, y: number) => dm.agent.put(url).set(CSRF).send({ shown: true, fogEnabled: false, tokens: [{ id: 'f', x: x / 12, y: y / 8, label: 'Frodo', characterId: c.id }] });
    await stand(3.5, 0.5);
    const unlock = (body: object) => frodo.agent.post(`${door}/unlock`).set(CSRF).send({ characterId: c.id, ...body });
    const sheet = async () => (await frodo.agent.get(`/api/characters/${c.id}`)).body.character.data;
    const edit = async (p: object) => frodo.agent.put(`/api/characters/${c.id}`).set(CSRF).send({ data: { ...(await sheet()), ...p } });
    const state = async (): Promise<MapWall> => (await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: StoryMapDto) => m.id === map.id).walls.find((w: MapWall) => w.id === D);
    return { dm, frodo, story, key, imageUrl, map, c, url, door, stand, unlock, sheet, edit, state };
  }

  it('nur der eigens gegebene Schlüssel passt; Spieler erfahren weder SG noch Schlüssel', async () => {
    const s = await setup();
    const seen = (await s.frodo.agent.get(`/api/maps/stories/${s.story.id}`)).body.maps[0].walls.find((w: MapWall) => w.id === D);
    expect(seen).toMatchObject({ locked: true });
    expect(seen).not.toHaveProperty('lock');
    // gleicher Name genügt nicht
    await s.edit({ inventory: [{ name: 'Kellerschlüssel', qty: 1 }] });
    expect((await s.frodo.agent.get(`${s.door}/lock`)).body).toEqual({ pickable: true, characters: [{ id: s.c.id, name: 'Frodo', near: true, key: false, tool: false, bonus: 0, tried: false }] });
    expect((await s.unlock({ how: 'key' })).body.error.code).toBe('door_no_key');
    expect((await s.frodo.agent.post(`/api/keys/${s.key.id}/give`).set(CSRF).send({ characterIds: [s.c.id] })).status).toBe(403);
    expect((await s.frodo.agent.get(`/api/keys/stories/${s.story.id}`)).status).toBe(403);
    const given = await s.dm.agent.post(`/api/keys/${s.key.id}/give`).set(CSRF).send({ characterIds: [s.c.id] });
    expect(given.body.key).toMatchObject({ doors: [{ map: 'Haus', count: 1 }], holders: [{ name: 'Frodo' }], inStash: false });
    // zweimal geben legt keinen zweiten hinein, umbenennen im Bogen schadet nicht
    await s.dm.agent.post(`/api/keys/${s.key.id}/give`).set(CSRF).send({ characterIds: [s.c.id] });
    const inv = (await s.sheet()).inventory;
    expect(inv.filter((i: { keyId?: string }) => i.keyId === s.key.id)).toHaveLength(1);
    await s.edit({ inventory: inv.map((i: object) => ({ ...i, name: 'Rostiges Ding' })) });
    await s.stand(3.5, 6.5);
    expect((await s.unlock({ how: 'key' })).body.error.code).toBe('door_too_far');
    await s.stand(3.5, 1.5);
    const r = await s.unlock({ how: 'key' });
    expect(r.body.result).toMatchObject({ success: true, total: null });
    expect(r.body.map.walls.find((w: MapWall) => w.id === D)).toMatchObject({ open: true, locked: false });
    expect((await s.unlock({ how: 'key' })).body.error.code).toBe('door_unlocked');
  });

  it('knacken: ein Versuch je Charakter, bis der DM neue erlaubt oder Wiederholen einschaltet', async () => {
    const s = await setup();
    expect((await s.unlock({ how: 'pick', total: 30 })).body.error.code).toBe('lock_no_tool');
    await s.edit({ proficiencies: { ...(await s.sheet()).proficiencies, tools: 'Diebeswerkzeug' } });
    expect((await s.unlock({ how: 'pick', total: 14 })).body.result).toMatchObject({ success: false, total: 14 });
    expect((await s.unlock({ how: 'pick', total: 30 })).body.error.code).toBe('lock_tried');
    expect((await s.state()).lock).toMatchObject({ tried: [s.c.id] });
    // Weiterbauen im Editor vergisst den Versuch nicht, auch nicht von einer Seite, die Schlösser nicht kennt
    const now: StoryMapDto = (await s.dm.agent.get(`/api/maps/stories/${s.story.id}`)).body.maps[0];
    const { locks, ...older } = withMarks(now.plan!, now);
    expect(locks).toEqual({ [D]: { keyId: s.key.id, dc: 15, retry: false } });
    for (const plan of [{ ...older, locks }, older]) {
      expect((await s.dm.agent.put(`${s.url}/plan`).set(CSRF).send({ plan, imageUrl: s.imageUrl })).status).toBe(200);
      expect((await s.state()).lock).toEqual({ keyId: s.key.id, dc: 15, retry: false, tried: [s.c.id] });
    }
    expect((await s.frodo.agent.put(`${s.door}/lock`).set(CSRF).send({ reset: true })).status).toBe(403);
    await s.dm.agent.put(`${s.door}/lock`).set(CSRF).send({ reset: true });
    expect((await s.unlock({ how: 'pick', total: 3 })).body.result.success).toBe(false);
    await s.dm.agent.put(`${s.door}/lock`).set(CSRF).send({ retry: true });
    const rolled = (await s.unlock({ how: 'pick' })).body.result;
    expect(rolled).toMatchObject({ bonus: 2, total: rolled.roll + 2, success: rolled.total >= 15 });
    if (!rolled.success) expect((await s.unlock({ how: 'pick', total: 15 })).body.result.success).toBe(true);
    expect(await s.state()).toMatchObject({ open: true, locked: false });
  });

  it('ohne SG nicht zu knacken; fremde Schlüssel weist der Server ab', async () => {
    const s = await setup();
    await s.edit({ proficiencies: { ...(await s.sheet()).proficiencies, tools: 'Diebeswerkzeug' } });
    await s.dm.agent.put(`${s.door}/lock`).set(CSRF).send({ dc: null });
    expect((await s.unlock({ how: 'pick', total: 30 })).body.error.code).toBe('lock_unpickable');
    expect((await s.dm.agent.put(`${s.door}/lock`).set(CSRF).send({ keyId: 'gibtsnicht' })).body.error.code).toBe('key_not_found');
  });

  it('Schlüssel bleibt einer auf dem Weg durch Truhe, Gruppenkasse und fremde Hände', async () => {
    const s = await setup();
    const box = (await s.dm.agent.put(`/api/containers/maps/${s.map.id}`).set(CSRF).send({ x: 0.5, y: 0.5, name: 'Truhe', items: [{ name: 'Kellerschlüssel', keyId: s.key.id }] })).body.container;
    const keys = async () => (await s.dm.agent.get(`/api/keys/stories/${s.story.id}`)).body.keys[0];
    expect((await keys()).chests).toEqual([{ map: 'Haus', name: 'Truhe' }]);
    await s.dm.agent.post(`/api/containers/${box.id}/open`).set(CSRF).send({ characterIds: [s.c.id] });
    expect((await s.frodo.agent.get(`/api/containers/${box.id}`)).body.container.items[0].keyId).toBe('key');
    await s.frodo.agent.post(`/api/containers/${box.id}/take`).set(CSRF).send({ target: s.c.id, items: [{ id: box.items[0].id, qty: 1 }] });
    expect((await keys()).holders).toMatchObject([{ name: 'Frodo' }]);
    await s.frodo.agent.post(`/api/party/stories/${s.story.id}/items`).set(CSRF).send({ characterId: s.c.id, index: 0, qty: 1 });
    expect(await keys()).toMatchObject({ holders: [], inStash: true });
    const item = (await s.frodo.agent.get(`/api/party/stories/${s.story.id}`)).body.items[0];
    expect(item.isKey).toBe(true);
    await s.frodo.agent.post(`/api/party/items/${item.id}/take`).set(CSRF).send({ characterId: s.c.id, qty: 1 });
    const sam = (await s.frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: s.story.id })).body.character;
    await s.frodo.agent.post(`/api/characters/${s.c.id}/give`).set(CSRF).send({ index: 0, qty: 1, toCharacterId: sam.id });
    expect((await keys()).holders).toMatchObject([{ name: 'Sam' }]);
    // gelöscht: Tür bleibt zu, der Gegenstand bleibt liegen
    expect((await s.dm.agent.delete(`/api/keys/${s.key.id}`).set(CSRF)).status).toBe(204);
    expect(await s.state()).toMatchObject({ locked: true, lock: { keyId: null, dc: 15 } });
  });

  it('Export und Import: Schlüssel, Türen und Truhen gehören danach wieder zusammen; Raumvorlagen ohne Schlüssel', async () => {
    const s = await setup();
    await s.dm.agent.put(`/api/containers/maps/${s.map.id}`).set(CSRF).send({ x: 0.5, y: 0.5, name: 'Truhe', items: [{ name: 'Kellerschlüssel', keyId: s.key.id }] });
    await prisma.storyMap.updateMany({ data: { walls: (await prisma.storyMap.findFirstOrThrow()).walls.replace('"tried":[]', `"tried":["${s.c.id}"]`) } });
    const file = (await s.dm.agent.get(`/api/story-tools/stories/${s.story.id}/export`)).body;
    expect(JSON.stringify(file)).not.toContain(s.c.id);
    const other = (await s.dm.agent.post('/api/stories').set(CSRF).send({ name: 'Zweite Runde' })).body.story;
    expect((await s.dm.agent.post(`/api/story-tools/stories/${other.id}/import`).set(CSRF).send(file)).body.imported.keys).toBe(1);
    const [k] = (await s.dm.agent.get(`/api/keys/stories/${other.id}`)).body.keys;
    expect(k.id).not.toBe(s.key.id);
    expect(k).toMatchObject({ name: 'Kellerschlüssel', doors: [{ count: 1 }], chests: [{ name: 'Truhe' }] });
    const room = await s.dm.agent.post(`/api/map-rooms?storyId=${s.story.id}`).set(CSRF).send({ name: 'Haus', plan: cutPiece(setLock(house(), D, { keyId: s.key.id, dc: 12, retry: true }), { i: 1, j: 1, w: 6, h: 4 }) });
    expect(Object.values(room.body.room.plan.locks)).toEqual([{ keyId: null, dc: 12, retry: true }]);
  });
});
