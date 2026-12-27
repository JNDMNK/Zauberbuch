import { beforeEach, describe, expect, it } from 'vitest';
import type { CharacterItemsDto, MagicItemDto, MapContainerDto, PartyStateDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const RING = { name: 'Ring des Schutzes', nameEn: 'Ring of Protection', description: '+1 auf RK', value: '3500 GM', attunement: true, weight: 0.5 };
const SEEN = { unknownName: 'verzierter Ring', unknownNameEn: 'ornate ring', unknownDescription: 'Er fühlt sich warm an.' };
/** nichts, was Spieler zu sehen bekommen, darf das verraten */
// 3500 nur als ganze Zahl: zufällige ids können die Ziffern enthalten (z. B. cmy6dch35002v…)
const SECRET = /Schutzes|Protection|RK|\b3500\b/;

async function setup() {
  const dm = await createUser('meister');
  const dm2 = await createUser('zweitdm');
  const frodo = await createUser('frodo');
  const sam = await createUser('sam');
  const admin = await createUser('chef', 'admin');
  const mkStory = async (name: string, dmId: string) => (await admin.agent.post('/api/stories').set(CSRF).send({ name, memberIds: [frodo.user.id, sam.user.id], dmIds: [dmId] })).body.story.id as string;
  const story = await mkStory('Moria', dm.user.id);
  const other = await mkStory('Strahd', dm2.user.id);
  const mk = async (who: typeof frodo, name: string, storyId: string) => (await who.agent.post('/api/characters').set(CSRF).send({ name, storyId })).body.character.id as string;
  const cf = await mk(frodo, 'Frodo', story);
  const cs = await mk(sam, 'Sam', story);
  const create = async (body: object = {}, storyId: string | null = story) => (await dm.agent.post('/api/items').set(CSRF).send({ ...RING, ...SEEN, storyId, ...body })).body.item as MagicItemDto;
  const items = async (who: typeof frodo, id: string) => (await who.agent.get(`/api/items/character/${id}`)).body as CharacterItemsDto;
  const reveal = (id: string, revealed = true, storyId = story, who = dm) => who.agent.put(`/api/items/${id}/reveal`).set(CSRF).send({ storyId, revealed });
  const party = async (who: typeof frodo) => (await who.agent.get(`/api/party/stories/${story}`)).body as PartyStateDto;
  const sheet = async (who: typeof frodo, id: string) => (await who.agent.get(`/api/characters/${id}`)).body.character.data as { inventory: { name: string; qty: number }[] };
  const inbox = async (who: typeof frodo) => JSON.stringify((await prisma.notification.findMany({ where: { userId: who.user.id } })).map((n) => [n.type, n.data]));
  const loot = async (list: object[]) => {
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story, name: 'Balrog' })).body.encounter;
    expect((await dm.agent.post(`/api/combat/encounters/${enc.id}/loot`).set(CSRF).send({ items: list })).status).toBe(200);
    return enc.id as string;
  };
  return { dm, dm2, frodo, sam, admin, story, other, cf, cs, mk, create, items, reveal, party, sheet, inbox, loot };
}

describe('Unbekannte magische Gegenstände', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Spieler sehen bis zum Aufdecken nur den Namen für Unwissende, der DM alles', async () => {
    const { dm, frodo, sam, cf, cs, create, items, reveal, inbox } = await setup();
    const item = await create({ holderIds: [cf] });
    expect(item).toMatchObject({ unknown: true, name: RING.name, unknownName: SEEN.unknownName });
    const seen = await items(frodo, cf);
    expect(seen.items[0]).toMatchObject({ name: 'verzierter Ring', nameEn: 'ornate ring', description: 'Er fühlt sich warm an.', value: '', attunement: false, sourceId: null, weight: 0.5, unknown: true, unknownName: '' });
    expect(seen.revealStoryId).toBeNull();
    expect(JSON.stringify(seen)).not.toMatch(SECRET);
    expect(await inbox(frodo)).toContain('verzierter Ring');
    const forDm = await items(dm, cf);
    expect(forDm.items[0]).toMatchObject({ name: RING.name, unknown: true, unknownName: 'verzierter Ring' });
    expect(forDm.revealStoryId).toBeTruthy();
    // weitergeben ändert nichts am Wissen
    await frodo.agent.post(`/api/items/${item.id}/transfer`).set(CSRF).send({ fromCharacterId: cf, toCharacterId: cs });
    expect(JSON.stringify(await items(sam, cs)) + (await inbox(frodo)) + (await inbox(sam))).not.toMatch(SECRET);

    expect((await reveal(item.id, true, undefined, frodo)).status).toBe(403);
    expect((await reveal(item.id)).body.item).toMatchObject({ unknown: false });
    expect((await items(sam, cs)).items[0]).toMatchObject({ name: RING.name, description: '+1 auf RK', attunement: true, unknown: false });
    expect(await inbox(sam)).toMatch(/item_revealed.*Ring des Schutzes/);
    expect(await inbox(frodo)).not.toContain('item_revealed');
    // zweiter Klick: keine zweite Nachricht
    await reveal(item.id);
    expect((await inbox(sam)).match(/item_revealed/g)).toHaveLength(1);
    await reveal(item.id, false);
    expect(JSON.stringify(await items(sam, cs))).not.toMatch(SECRET);
  });

  it('auch wer DM-Rechte auf dem Server hat, sieht als Mitspieler nur den verdeckten Namen', async () => {
    const { admin, story, mk, create, items } = await setup();
    await prisma.storyMember.upsert({ where: { storyId_userId: { storyId: story, userId: admin.user.id } }, create: { storyId: story, userId: admin.user.id, role: 'player' }, update: { role: 'player' } });
    const c = await mk(admin, 'Gandalf', story);
    await create({ holderIds: [c] });
    expect(JSON.stringify(await items(admin, c))).not.toMatch(SECRET);
  });

  it('Beute: Gruppenkasse, Inventar, Protokoll und Nachrichten verraten nichts; Aufdecken ersetzt den Namen', async () => {
    const { dm, frodo, sam, cf, cs, story, create, items, reveal, party, sheet, inbox, loot } = await setup();
    const item = await create();
    const enc = await loot([
      { name: RING.name, qty: 1, target: 'party', magicItemId: item.id },
      { name: RING.nameEn, qty: 3, target: cf, magicItemId: item.id },
    ]);
    const all = async () => JSON.stringify([await party(frodo), await sheet(frodo, cf), await items(frodo, cf), await prisma.combatLog.findMany({ where: { encounterId: enc } }), await prisma.partyLog.findMany()]) + (await inbox(frodo));
    expect(await all()).toMatch(/verzierter Ring/);
    expect(await all()).not.toMatch(SECRET);
    // Name in der Sprache, die der DM gewählt hat; ein Stück ist Besitz, zwei liegen im Inventar
    expect((await sheet(frodo, cf)).inventory).toEqual([expect.objectContaining({ name: 'ornate ring', qty: 2 })]);
    expect((await party(frodo)).items[0]).toMatchObject({ name: 'verzierter Ring', unknown: null });
    expect((await party(dm)).items[0]).toMatchObject({ name: 'verzierter Ring', unknown: { itemId: item.id, name: RING.name } });
    // Sam nimmt ihn aus der Gruppenkasse: wird Besitzer, ohne mehr zu erfahren
    await sam.agent.post(`/api/party/items/${(await party(sam)).items[0].id}/take`).set(CSRF).send({ characterId: cs, qty: 1 });
    expect((await items(sam, cs)).items[0].name).toBe('verzierter Ring');
    expect((await sheet(sam, cs)).inventory).toEqual([]);
    // Frodo gibt eines aus dem Inventar an Sam und lagert eines ein
    await frodo.agent.post(`/api/characters/${cf}/give`).set(CSRF).send({ index: 0, name: 'ornate ring', qty: 1, toCharacterId: cs });
    await frodo.agent.post(`/api/party/stories/${story}/items`).set(CSRF).send({ characterId: cf, index: 0, qty: 1 });
    expect(await all()).not.toMatch(SECRET);

    await reveal(item.id);
    expect((await sheet(sam, cs)).inventory).toEqual([expect.objectContaining({ name: 'Ring of Protection', qty: 1 })]);
    expect((await party(dm)).items[0]).toMatchObject({ name: 'Ring of Protection', unknown: null });
  });

  it('Truhe: Spieler sehen nicht einmal, dass der Gegenstand magisch ist', async () => {
    const { dm, frodo, cf, story, create, items, reveal } = await setup();
    const item = await create();
    const imageUrl = (await dm.agent.post(`/api/dm-notes/stories/${story}/images`).set(CSRF).send({ image: PNG })).body.url;
    const map = (await dm.agent.post(`/api/maps/stories/${story}`).set(CSRF).send({ name: 'Keller', imageUrl, cols: 15, rows: 10 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
    const box = (await dm.agent.put(`/api/containers/maps/${map.id}`).set(CSRF).send({ x: 0.5, y: 0.5, name: 'Truhe', items: [{ name: RING.name, qty: 1, magicItemId: item.id }] })).body.container as MapContainerDto;
    expect(box.items[0].name).toBe(RING.name);
    await dm.agent.post(`/api/containers/${box.id}/open`).set(CSRF).send({ characterIds: [cf] });
    const view = async () => (await frodo.agent.get(`/api/containers/${box.id}`)).body.container as MapContainerDto;
    expect((await view()).items[0]).toMatchObject({ name: 'verzierter Ring', magicItemId: null });
    expect(JSON.stringify((await frodo.agent.get(`/api/containers/maps/${map.id}`)).body)).not.toMatch(SECRET);
    await reveal(item.id);
    expect((await view()).items[0]).toMatchObject({ name: RING.name, magicItemId: item.id });
    await reveal(item.id, false);
    const taken = (await frodo.agent.post(`/api/containers/${box.id}/take`).set(CSRF).send({ target: cf, items: [{ id: box.items[0].id, qty: 1 }] })).body;
    expect(JSON.stringify(taken)).not.toMatch(SECRET);
    expect((await items(frodo, cf)).items[0].name).toBe('verzierter Ring');
  });

  it('gilt je Geschichte: Aufdecken und nachträgliches Verbergen lassen andere Geschichten in Ruhe', async () => {
    const { dm, dm2, frodo, sam, cf, story, other, mk, create, items, reveal, loot, party } = await setup();
    const c2 = await mk(sam, 'Bruni', other);
    // bekannter Gegenstand in beiden Geschichten, in Moria auch in der Gruppenkasse
    const item = await create({ unknownName: '', unknownNameEn: '', unknownDescription: '', holderIds: [cf] });
    await dm2.agent.put(`/api/items/${item.id}/holders`).set(CSRF).send({ storyId: other, holderIds: [c2] });
    await loot([{ name: RING.name, qty: 1, target: 'party', magicItemId: item.id }]);
    expect((await reveal(item.id)).status).toBe(400);
    const save = (body: object) => dm.agent.put(`/api/items/${item.id}`).set(CSRF).send({ ...RING, storyId: story, holderIds: [cf], ...body });
    expect((await save(SEEN)).body.item.unknown).toBe(true);
    expect((await items(frodo, cf)).items[0].name).toBe('verzierter Ring');
    expect((await party(frodo)).items[0].name).toBe('verzierter Ring');
    expect((await items(sam, c2)).items[0]).toMatchObject({ name: RING.name, unknown: false });
    expect((await reveal(item.id, true, other)).status).toBe(403);
    // anderer Name für Unwissende, dann ganz bekannt
    await save({ ...SEEN, unknownName: 'alter Ring' });
    expect((await party(frodo)).items[0].name).toBe('alter Ring');
    await save({});
    expect((await party(frodo)).items[0].name).toBe(RING.name);
    expect((await items(frodo, cf)).items[0].name).toBe(RING.name);
    expect(await prisma.magicItemReveal.count()).toBe(0);
  });
});
