import { beforeEach, describe, expect, it } from 'vitest';
import { formatPrice, parsePrice, payFromCoins } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

describe('Preise', () => {
  it('liest Preise und zahlt mit Wechselgeld', () => {
    expect(parsePrice('15 GM')).toBe(1500);
    expect(parsePrice('5 sp')).toBe(50);
    expect(parsePrice('1.500 GM')).toBe(150000);
    expect(parsePrice('2 GM 5 SM')).toBe(250);
    expect(parsePrice('—')).toBeNull();
    expect(formatPrice(1234, 'de')).toBe('12 GM 3 SM 4 KM');
    // 5 SM bezahlen mit 1 GM: 5 SM Wechselgeld
    expect(payFromCoins({ pp: 0, gp: 1, ep: 0, sp: 0, cp: 0 }, 50)).toEqual({ pp: 0, gp: 0, ep: 0, sp: 5, cp: 0 });
    expect(payFromCoins({ pp: 0, gp: 0, ep: 0, sp: 3, cp: 0 }, 50)).toBeNull();
  });
});

describe('Läden', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM richtet ein, Spieler kauft aus Börse und Gruppenkasse und verkauft', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...full.data, coins: { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 } } });

    const created = await dm.agent.post(`/api/shops/stories/${story.id}`).set(CSRF).send({ name: 'Zum tänzelnden Pony', priceFactor: 120 });
    expect(created.status).toBe(201);
    const shopId = created.body.id;
    await dm.agent.post(`/api/shops/${shopId}/items`).set(CSRF).send({ items: [{ name: 'Seil', priceCp: 100, stock: 2, weight: 5 }, { name: 'Fackel', priceCp: 1 }] });
    // geschlossen: Spieler sieht nichts und darf nicht anlegen
    expect((await frodo.agent.get(`/api/shops/stories/${story.id}`)).body.shops).toHaveLength(0);
    expect((await frodo.agent.post(`/api/shops/stories/${story.id}`).set(CSRF).send({ name: 'X' })).status).toBe(403);
    await dm.agent.patch(`/api/shops/${shopId}`).set(CSRF).send({ open: true });

    const st = (await frodo.agent.get(`/api/shops/stories/${story.id}`)).body;
    const rope = st.shops[0].items.find((i: { name: string }) => i.name === 'Seil');
    expect(rope.finalCp).toBe(120);
    // Kauf aus der Börse: 2 × 1 GM 2 SM
    const buy = await frodo.agent.post(`/api/shops/items/${rope.id}/buy`).set(CSRF).send({ characterId: ch.id, qty: 2 });
    expect(buy.status).toBe(200);
    expect(buy.body.total).toBe(240);
    const me = buy.body.state.myCharacters[0];
    expect(me.coins).toMatchObject({ gp: 7, sp: 6 });
    expect(me.inventory).toContainEqual({ name: 'Seil', qty: 2, ref: null });
    // ausverkauft
    expect((await frodo.agent.post(`/api/shops/items/${rope.id}/buy`).set(CSRF).send({ characterId: ch.id })).body.error.code).toBe('shop_out_of_stock');
    // Gruppenkasse leer → abgelehnt; nach Einzahlung ins gemeinsame Inventar
    const torch = st.shops[0].items.find((i: { name: string }) => i.name === 'Fackel');
    expect((await frodo.agent.post(`/api/shops/items/${torch.id}/buy`).set(CSRF).send({ characterId: null, payFrom: 'party', qty: 5 })).body.error.code).toBe('party_not_enough');
    await dm.agent.post(`/api/party/stories/${story.id}/coins`).set(CSRF).send({ delta: { sp: 1 } });
    const pb = await frodo.agent.post(`/api/shops/items/${torch.id}/buy`).set(CSRF).send({ characterId: null, payFrom: 'party', qty: 5 });
    expect(pb.status).toBe(200);
    expect(pb.body.state.partyCoins).toMatchObject({ sp: 0, cp: 5 });
    const party = (await frodo.agent.get(`/api/party/stories/${story.id}`)).body;
    expect(party.items).toContainEqual(expect.objectContaining({ name: 'Fackel', qty: 5 }));
    expect(party.log[0]).toMatchObject({ action: 'shop_buy', data: { item: 'Fackel', qty: 5, note: 'Zum tänzelnden Pony' } });
    // Verkaufen: Ankauf 50 % vom Grundpreis (1 GM) = 5 SM, Vorrat steigt
    const idx = me.inventory.findIndex((i: { name: string }) => i.name === 'Seil');
    const sell = await frodo.agent.post(`/api/shops/${shopId}/sell`).set(CSRF).send({ characterId: ch.id, index: idx, qty: 1 });
    expect(sell.status).toBe(200);
    expect(sell.body.total).toBe(50);
    expect(sell.body.state.myCharacters[0].coins).toMatchObject({ gp: 7, sp: 11 });
    expect(sell.body.state.shops[0].items.find((i: { name: string }) => i.name === 'Seil').stock).toBe(1);
    // Ware, die der Laden nicht führt
    const full2 = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...full2.data, inventory: [...full2.data.inventory, { name: 'Ring', qty: 1, weight: 0, ref: null }] } });
    const ringIdx = full2.data.inventory.length;
    expect((await frodo.agent.post(`/api/shops/${shopId}/sell`).set(CSRF).send({ characterId: ch.id, index: ringIdx })).body.error.code).toBe('shop_does_not_buy');
  });
});
