import { beforeEach, describe, expect, it } from 'vitest';
import { applyHealing, chargesLeft, emptyCharacterSheet, longRest, magicItemSchema, mergeSheets, potionDice, shortRest, takeOne, withChargesLeft, type CharacterItemsDto, type CharacterSheet, type ChargedItem, type MagicItemDto } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

const wand = (o: Partial<ChargedItem> = {}): ChargedItem => ({ id: 'w', name: 'Zauberstab', charges: 7, chargesRegain: '1d6+1', chargesReset: 'long', ...o });
const spent = (used: number) => ({ ...emptyCharacterSheet(), itemCharges: [{ rid: 'w', used }] });

describe('Ladungen und Heiltränke (Regeln)', () => {
  it('Rast füllt Ladungen nach Wurf, Zahl oder ganz auf, nie über das Maximum', () => {
    const rest = (used: number, item: ChargedItem, die = 3) => longRest(spent(used), { items: [item], die: () => die });
    expect(rest(6, wand()).recharged).toEqual([{ name: 'Zauberstab', gained: 4 }]);
    expect(chargesLeft(rest(6, wand()).sheet, wand())).toBe(5);
    expect(rest(2, wand(), 6).sheet.itemCharges).toEqual([]);
    expect(rest(6, wand({ chargesRegain: '1' })).recharged[0].gained).toBe(1);
    expect(rest(6, wand({ chargesRegain: '' })).sheet.itemCharges).toEqual([]);
    expect(rest(6, wand({ chargesReset: 'none' })).recharged).toEqual([]);
    expect(rest(0, wand()).recharged).toEqual([]);
    const short = (item: ChargedItem) => shortRest(spent(6), [], { items: [item], die: () => 1 }).recharged.length;
    expect([short(wand()), short(wand({ chargesReset: 'short' }))]).toEqual([0, 1]);
    // alte Bögen ohne das Feld sind voll geladen
    expect(chargesLeft(emptyCharacterSheet(), wand())).toBe(7);
  });

  it('gleichzeitig abgestrichene Ladungen verschiedener Gegenstände bleiben beide', () => {
    const base = emptyCharacterSheet();
    const mine = { ...base, itemCharges: withChargesLeft(base, wand(), 5) };
    const theirs = { ...base, itemCharges: withChargesLeft(base, wand({ id: 'x' }), 6) };
    expect(mergeSheets(base, mine, theirs).itemCharges).toEqual(expect.arrayContaining([{ rid: 'w', used: 2 }, { rid: 'x', used: 1 }]));
  });

  it('erkennt Heiltränke über Karte, Text oder Namen, unbekannte nicht', () => {
    const catalog = [
      { id: 'h', name: 'Heiltrank', nameEn: 'Potion of healing', damage: { dice: '2d4+2', type: 'healing' as const } },
      { id: 's', name: 'Säure', nameEn: 'Acid', damage: { dice: '2d6', type: 'acid' as const } },
    ];
    const potions = [{ name: 'Trank der Götter', nameEn: '', dice: '8d4+8' }];
    const dice = (o: object) => potionDice({ name: '', qty: 1, ref: null, ...o }, catalog, potions);
    expect(dice({ name: 'egal', ref: 'h' })).toBe('2d4+2');
    expect(dice({ name: 'heiltrank ' })).toBe('2d4+2');
    expect(dice({ name: 'Potion of healing' })).toBe('2d4+2');
    expect(dice({ name: 'Omas Trank · 1W8 + 1 Heilung · bitter' })).toBe('1d8+1');
    expect(dice({ name: 'Trank der Götter' })).toBe('8d4+8');
    expect(dice({ name: 'Säure', ref: 's' })).toBeNull();
    expect(dice({ name: 'Seil' })).toBeNull();
    expect(dice({ name: 'Heiltrank', qty: 0 })).toBeNull();
    // ein verborgener Gifttrank, der nur so heißt
    expect(dice({ name: 'Heiltrank', magicItemId: 'gift' })).toBeNull();
  });

  it('heilt bis zum Maximum, richtet Bewusstlose auf, trifft die Tiergestalt', () => {
    const s = (combat: object, wild: object = {}) => characterWith(combat, wild);
    expect(applyHealing(s({ hpCurrent: 10 }), 7)).toMatchObject({ gained: 7, sheet: { combat: { hpCurrent: 17 } } });
    expect(applyHealing(s({ hpCurrent: 18 }), 7)).toMatchObject({ gained: 2, sheet: { combat: { hpCurrent: 20 } } });
    expect(applyHealing(s({ hpCurrent: 25 }), 7).gained).toBe(0);
    expect(applyHealing(s({ hpCurrent: 0, deathFailures: 2, deathSuccesses: 1 }), 5).sheet.combat).toMatchObject({ hpCurrent: 5, deathFailures: 0, deathSuccesses: 0 });
    const bear = applyHealing(s({ hpCurrent: 4 }, { active: true, hpCurrent: 10, hpMax: 12 }), 5);
    expect([bear.gained, bear.sheet.wildShape.hpCurrent, bear.sheet.combat.hpCurrent]).toEqual([2, 12, 4]);
  });

  it('nimmt ein Stück aus dem Inventar, das letzte samt Zeile', () => {
    const s = { ...emptyCharacterSheet(), inventory: [{ rid: 'a', name: 'Heiltrank', qty: 2, weight: 0, ref: null }] };
    const one = takeOne(s, 'inventory', 'a')!;
    expect(one.inventory[0].qty).toBe(1);
    const none = takeOne(one, 'inventory', 'a')!;
    expect(none.inventory).toEqual([]);
    expect(takeOne(none, 'inventory', 'a')).toBeNull();
  });

  it('prüft die Eingaben, alte ohne Ladungen bleiben gültig', () => {
    expect(magicItemSchema.parse({ name: 'Alt' })).toMatchObject({ charges: 0, chargesRegain: '', chargesReset: 'long', healDice: '' });
    expect(magicItemSchema.parse({ name: 'x', charges: 7, chargesRegain: '1W6 + 1', healDice: '10W4+20' })).toMatchObject({ chargesRegain: '1d6+1', healDice: '10d4+20' });
    for (const bad of [{ chargesRegain: 'viele' }, { chargesRegain: '0' }, { healDice: '5' }, { healDice: '1d7' }, { healDice: '30d4' }, { healDice: '1d4+mod' }, { charges: 100 }]) expect(magicItemSchema.safeParse({ name: 'x', ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
});

function characterWith(combat: object, wild: object): CharacterSheet {
  const s = emptyCharacterSheet();
  return { ...s, combat: { ...s.combat, hpMax: 20, ...combat }, wildShape: { ...s.wildShape, ...wild } };
}

describe('Ladungen und Heiltränke (Server)', () => {
  beforeEach(resetDb);

  async function setup() {
    const [dm, frodo, sam, admin] = [await createUser('meister'), await createUser('frodo'), await createUser('sam'), await createUser('chef', 'admin')];
    const story = (await admin.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id], dmIds: [dm.user.id] })).body.story.id as string;
    const mk = async (who: typeof frodo, name: string) => (await who.agent.post('/api/characters').set(CSRF).send({ name, storyId: story })).body.character.id as string;
    const cf = await mk(frodo, 'Frodo');
    const cs = await mk(sam, 'Sam');
    const sheet = async (who: typeof frodo, id: string) => (await who.agent.get(`/api/characters/${id}`)).body.character.data as CharacterSheet;
    const save = async (who: typeof frodo, id: string, patch: object) => expect((await who.agent.put(`/api/characters/${id}`).set(CSRF).send({ data: { ...(await sheet(who, id)), ...patch } })).status).toBe(200);
    const create = async (body: object) => (await dm.agent.post('/api/items').set(CSRF).send({ name: 'Zauberstab', storyId: story, ...body })).body.item as MagicItemDto;
    const items = async (who: typeof frodo, id: string) => (await who.agent.get(`/api/items/character/${id}`)).body as CharacterItemsDto;
    return { dm, frodo, sam, story, cf, cs, sheet, save, create, items };
  }

  it('verbrauchte Ladungen wandern beim Weitergeben mit und entfallen beim Zurückgeben', async () => {
    const { dm, frodo, sam, story, cf, cs, sheet, save, create } = await setup();
    const w = await create({ charges: 7, chargesRegain: '1W6+1', holderIds: [cf] });
    expect(w).toMatchObject({ charges: 7, chargesRegain: '1d6+1', chargesReset: 'long' });
    await save(frodo, cf, { itemCharges: [{ rid: w.id, used: 3 }, { rid: 'anderer', used: 1 }] });
    expect((await frodo.agent.post(`/api/items/${w.id}/transfer`).set(CSRF).send({ fromCharacterId: cf, toCharacterId: cs })).status).toBe(204);
    expect((await sheet(frodo, cf)).itemCharges).toEqual([{ rid: 'anderer', used: 1 }]);
    expect((await sheet(sam, cs)).itemCharges).toEqual([{ rid: w.id, used: 3 }]);
    await sam.agent.post(`/api/items/${w.id}/transfer`).set(CSRF).send({ fromCharacterId: cs, toCharacterId: null });
    expect((await sheet(sam, cs)).itemCharges).toEqual([]);
    // auch wenn der DM ihn wegnimmt
    await dm.agent.put(`/api/items/${w.id}/holders`).set(CSRF).send({ storyId: story, holderIds: [cs] });
    await save(sam, cs, { itemCharges: [{ rid: w.id, used: 2 }] });
    await dm.agent.put(`/api/items/${w.id}/holders`).set(CSRF).send({ storyId: story, holderIds: [] });
    expect((await sheet(sam, cs)).itemCharges).toEqual([]);
  });

  it('die lange Rast für alle füllt auch Ladungen auf', async () => {
    const { dm, frodo, story, cf, sheet, save, create } = await setup();
    const a = await create({ charges: 7, chargesRegain: '1W6+1', holderIds: [cf] });
    const b = await create({ name: 'Einmalig', charges: 3, chargesReset: 'none', holderIds: [cf] });
    await save(frodo, cf, { itemCharges: [{ rid: a.id, used: 7 }, { rid: b.id, used: 1 }] });
    const url = `/api/calendar/stories/${story}`;
    expect((await dm.agent.get(`${url}/rest`)).body.characters.find((c: { id: string }) => c.id === cf).recharged).toEqual(['Zauberstab']);
    expect((await dm.agent.post(`${url}/advance`).set(CSRF).send({ hours: 8, rest: 'long', characterIds: [cf] })).status).toBe(200);
    const s = await sheet(frodo, cf);
    expect(chargesLeft(s, a)).toBeGreaterThanOrEqual(2);
    expect(chargesLeft(s, b)).toBe(2);
  });

  it('Trinken nimmt den Trank weg, einmal und nur für Bearbeiter; Unbekanntes verrät nichts', async () => {
    const { dm, frodo, sam, story, cf, save, create, items } = await setup();
    const p = await create({ name: 'Trank der Götter', healDice: '8W4+8', holderIds: [cf] });
    const secret = await create({ name: 'Echter Heiltrank', unknownName: 'trüber Trank', healDice: '2W4+2', charges: 4, holderIds: [cf] });
    await save(frodo, cf, { inventory: [{ name: 'Trank der Götter', qty: 2 }, { name: 'trüber Trank', qty: 1 }, { name: 'Echter Heiltrank', qty: 1 }] });
    const seen = await items(frodo, cf);
    expect(seen.potions).toEqual([{ name: 'Trank der Götter', nameEn: '', dice: '8d4+8' }]);
    expect(seen.items.find((i) => i.id === secret.id)).toMatchObject({ name: 'trüber Trank', healDice: '', charges: 0 });
    const drink = (who: typeof frodo, id: string) => who.agent.post(`/api/items/${id}/consume`).set(CSRF).send({ characterId: cf });
    expect((await drink(sam, p.id)).status).toBe(404);
    expect((await drink(dm, p.id)).status).toBe(403);
    expect((await drink(frodo, secret.id)).body.error.code).toBe('item_not_drinkable');
    expect((await drink(frodo, p.id)).status).toBe(204);
    expect((await drink(frodo, p.id)).body.error.code).toBe('not_holder');
    expect((await items(frodo, cf)).items.map((i) => i.id)).toEqual([secret.id]);
    await dm.agent.put(`/api/items/${secret.id}/reveal`).set(CSRF).send({ storyId: story, revealed: true });
    expect((await drink(frodo, secret.id)).status).toBe(204);
  });
});
