import { beforeEach, describe, expect, it } from 'vitest';
import { addThing, emptyPlan, planContainers, standsAt, type MapContainerDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function setup() {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const sam = await createUser('sam');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
  const cf = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character.id as string;
  const cs = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character.id as string;
  const image = async () => (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url as string;
  const plan = addThing(emptyPlan(12, 10, 's'), 'chest', 3, 4, 0);
  const map = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Keller', plan, imageUrl: await image() })).body.map;
  await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
  const base = `/api/containers/maps/${map.id}`;
  const save = async (body: object, status = 200) => {
    const r = await dm.agent.put(base).set(CSRF).send({ x: 0.5, y: 0.5, name: 'Truhe', ...body });
    expect(r.status, JSON.stringify(r.body)).toBe(status);
    return r.body.container as MapContainerDto;
  };
  const open = (id: string, characterIds: string[], agent = dm.agent) => agent.post(`/api/containers/${id}/open`).set(CSRF).send({ characterIds });
  const take = (who: typeof frodo, id: string, body: object) => who.agent.post(`/api/containers/${id}/take`).set(CSRF).send(body);
  const sheet = async (id: string) => JSON.parse((await prisma.character.findUniqueOrThrow({ where: { id } })).data);
  return { dm, frodo, sam, story, cf, cs, plan, map, image, base, save, open, take, sheet };
}

describe('Behälter auf Karten', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('nur wer ausgewählt ist, sieht den Inhalt; Entnommenes landet im Bogen', async () => {
    const { dm, frodo, sam, cf, cs, plan, base, save, open, take, sheet } = await setup();
    const thing = planContainers(plan)[0];
    const c = await save({ thingId: thing.id, x: 0, y: 0, note: 'SG 15', coins: { gp: 25 }, items: [{ name: 'Seil', qty: 3 }, { name: 'Karte' }] });
    expect(c).toMatchObject({ thingId: thing.id, x: thing.x, y: thing.y, open: false });
    // geschlossen: niemand außer dem DM weiß davon
    expect((await frodo.agent.get(base)).body.containers).toEqual([]);
    expect((await frodo.agent.get(`/api/containers/${c.id}`)).status).toBe(404);
    expect((await take(frodo, c.id, { target: cf, coins: 'all' })).status).toBe(404);
    expect((await open(c.id, [cf], frodo.agent)).status).toBe(403);
    expect((await frodo.agent.put(base).set(CSRF).send({ x: 0, y: 0, name: 'x' })).status).toBe(403);

    expect((await open(c.id, [cf])).status).toBe(200);
    const seen = (await frodo.agent.get(base)).body;
    expect(seen.containers).toHaveLength(1);
    expect(seen.containers[0]).toMatchObject({ note: '', thingId: null, coins: { gp: 25 }, openFor: [{ id: cf, name: 'Frodo' }] });
    expect(seen.characters).toEqual([]);
    expect((await sam.agent.get(base)).body.containers).toEqual([]);
    expect((await sam.agent.get(`/api/containers/${c.id}`)).status).toBe(404);
    expect(await prisma.notification.count({ where: { type: 'container_opened' } })).toBe(1);

    const rope = c.items[0].id;
    expect((await take(frodo, c.id, { target: cs, items: [{ id: rope, qty: 1 }] })).body.error.code).toBe('party_character_forbidden');
    expect((await take(frodo, c.id, { target: cf, items: [{ id: rope, qty: 4 }] })).body.error.code).toBe('container_item_gone');
    const after = (await take(frodo, c.id, { target: cf, items: [{ id: rope, qty: 2 }], coins: 'all' })).body.container as MapContainerDto;
    expect(after.items.map((i) => [i.name, i.qty])).toEqual([['Seil', 1], ['Karte', 1]]);
    expect(after.coins.gp).toBe(0);
    expect(after.taken).toEqual([{ coins: { gp: 25 }, to: 'Frodo' }, { name: 'Seil', qty: 2, to: 'Frodo' }]);
    const s = await sheet(cf);
    expect(s.coins.gp).toBe(25);
    expect(s.inventory).toEqual([expect.objectContaining({ name: 'Seil', qty: 2 })]);

    // der DM hatte den alten Stand offen: nichts Entnommenes kommt zurück
    const stale = await dm.agent.put(base).set(CSRF).send({ id: c.id, x: 0, y: 0, name: 'Truhe', coins: { gp: 25 }, items: [], rev: c.rev });
    expect(stale.body.error.code).toBe('container_changed');
    // schließen
    await open(c.id, []);
    expect((await take(frodo, c.id, { target: cf, items: [{ id: rope, qty: 1 }] })).status).toBe(404);
  });

  it('gleichzeitiges Zugreifen verdoppelt und verliert nichts', async () => {
    const { frodo, sam, cf, cs, save, open, take, sheet } = await setup();
    const c = await save({ items: [{ name: 'Ring' }, ...Array.from({ length: 6 }, (_, i) => ({ name: `Stein ${i}` }))] });
    await open(c.id, [cf, cs]);
    const [ring, ...stones] = c.items;
    const both = await Promise.all([take(frodo, c.id, { target: cf, items: [{ id: ring.id, qty: 1 }] }), take(sam, c.id, { target: cs, items: [{ id: ring.id, qty: 1 }] })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    await Promise.all(stones.map((i) => take(frodo, c.id, { target: cf, items: [{ id: i.id, qty: 1 }] })));
    const names = (await sheet(cf)).inventory.map((i: { name: string }) => i.name).filter((n: string) => n !== 'Ring');
    expect(names.sort()).toEqual(stones.map((i) => i.name));
    expect(await prisma.mapContainerItem.count()).toBe(0);
  });

  it('Münzen aufteilen, Gruppenkasse und mehrere Stück eines magischen Gegenstands', async () => {
    const { dm, frodo, story, cf, cs, save, open, take, sheet } = await setup();
    const potion = await prisma.magicItem.create({ data: { name: 'Heiltrank' } });
    const c = await save({ coins: { gp: 11 }, items: [{ name: 'Heiltrank', qty: 3, magicItemId: potion.id }, { name: 'Zelt' }] });
    await open(c.id, [cf, cs]);
    expect((await take(frodo, c.id, { target: cf, items: [{ id: c.items[0].id, qty: 3 }], coins: 'split' })).status).toBe(200);
    expect((await take(frodo, c.id, { target: 'party', items: [{ id: c.items[1].id, qty: 1 }] })).status).toBe(200);
    expect((await sheet(cf)).coins.gp).toBe(5);
    expect((await sheet(cs)).coins.gp).toBe(5);
    expect((await sheet(cf)).inventory).toEqual([expect.objectContaining({ name: 'Heiltrank', qty: 2 })]);
    expect(await prisma.magicItemHolder.count({ where: { characterId: cf } })).toBe(1);
    const party = (await dm.agent.get(`/api/party/stories/${story.id}`)).body;
    expect(party.coins.gp).toBe(1);
    expect(party.items).toEqual([expect.objectContaining({ name: 'Zelt', qty: 1 })]);
  });

  it('weiterbauen: Behälter rückt mit, befüllt bleibt er ohne Objekt stehen, leer verschwindet er', async () => {
    const { dm, plan, map, image, base, save } = await setup();
    const two = addThing(plan, 'barrel', 8, 8, 0);
    const put = async (p: typeof plan) => expect((await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: p, imageUrl: await image() })).status).toBe(200);
    await put(two);
    const [chest, barrel] = planContainers(two);
    const c = await save({ thingId: chest.id, items: [{ name: 'Krone' }] });
    await save({ thingId: barrel.id, name: 'Fass' });
    await save({ thingId: 'gibtsnicht' }, 400);
    await put({ ...two, things: two.things.map((t) => (t.id === chest.id ? { ...t, i: 6 } : t)) });
    const rows = async () => (await dm.agent.get(base)).body.containers as MapContainerDto[];
    expect((await rows())[0].x).toBeCloseTo(6.5 / 12);
    await put({ ...two, things: [] });
    expect(await rows()).toEqual([expect.objectContaining({ id: c.id, thingId: null, items: [expect.objectContaining({ name: 'Krone' })] })]);
    expect((await dm.agent.put(`/api/containers/${c.id}/position`).set(CSRF).send({ x: 0.1, y: 0.2 })).body.container).toMatchObject({ x: 0.1, y: 0.2 });
    expect((await dm.agent.delete(`/api/containers/${c.id}`).set(CSRF)).status).toBe(204);
    expect(await rows()).toEqual([]);
  });

  it('Inhalt übersteht Papierkorb und Geschichten-Export', async () => {
    const { dm, plan, map, story, cf, base, save, open } = await setup();
    const c = await save({ thingId: planContainers(plan)[0].id, note: 'Falle', coins: { sp: 7 }, items: [{ name: 'Krone', qty: 2 }] });
    await open(c.id, [cf]);
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Neue Runde' })).body.story;
    const file = (await dm.agent.get(`/api/story-tools/stories/${story.id}/export`)).body;
    expect((await dm.agent.post(`/api/story-tools/stories/${other.id}/import`).set(CSRF).send(file)).status).toBe(201);
    const copy = await prisma.storyMap.findFirstOrThrow({ where: { storyId: other.id } });
    const [k] = (await dm.agent.get(`/api/containers/maps/${copy.id}`)).body.containers;
    expect(k).toMatchObject({ name: 'Truhe', note: 'Falle', open: false, coins: { sp: 7 }, items: [{ name: 'Krone', qty: 2 }], thingId: c.thingId });

    await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF);
    expect(await prisma.mapContainer.count({ where: { mapId: map.id } })).toBe(0);
    const item = await prisma.trashItem.findFirstOrThrow({ where: { entityId: map.id } });
    expect((await dm.agent.post(`/api/trash/${item.id}/restore`).set(CSRF).send({})).status).toBeLessThan(300);
    expect((await dm.agent.get(base)).body.containers).toEqual([expect.objectContaining({ id: c.id, open: true, items: [expect.objectContaining({ name: 'Krone' })] })]);
  });

  it('erkennt, wer davor steht', () => {
    const g = { cols: 10, rows: 5, gridX0: 0, gridY0: 0, cell: 0.1, aspect: 0.5 };
    const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 5 });
    const box = { ...at(4, 2), w: 1, h: 1 };
    expect(standsAt(g, box, at(4, 2))).toBe(true);
    expect(standsAt(g, box, at(5, 3))).toBe(true);
    expect(standsAt(g, box, at(6, 2))).toBe(false);
    expect(standsAt(g, box, at(4, 4))).toBe(false);
    expect(standsAt(g, { x: 0.5, y: 0.5, w: 2, h: 1 }, at(6, 2))).toBe(true);
    expect(standsAt(g, box, { x: 0.7, y: 0.4, size: 2 })).toBe(false);
    expect(standsAt(g, box, { x: 0.6, y: 0.4, size: 2 })).toBe(true);
  });
});
