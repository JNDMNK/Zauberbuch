import { Router, type Request } from 'express';
import type { Shop, ShopItem } from '@prisma/client';
import {
  COIN_KEYS,
  formatPrice,
  payFromCoins,
  sellPrice,
  shopBuySchema,
  shopInputSchema,
  shopItemInputSchema,
  shopItemsBulkSchema,
  shopItemUpdateSchema,
  shopPrice,
  shopSellSchema,
  shopUpdateSchema,
  type Coins,
  type ShopDto,
  type ShopsStateDto,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';
import { editableCharacter, log, parseSheet, saveSheet, stash } from './party';

/**
 * Händler und Läden je Geschichte (Infotafel → Gruppenkasse → Läden). DMs richten Läden ein und öffnen sie;
 * Spieler sehen offene Läden, kaufen aus der eigenen Börse oder der Gruppenkasse und verkaufen zum Ankaufspreis.
 */
export const shopsRouter = Router();
shopsRouter.use(requireAuth);

type ShopFull = Shop & { items: ShopItem[] };
const MAX_SHOPS = 50;
const MAX_ITEMS = 300;

async function access(req: Request, storyId: string, write = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (write && story.archived) throw conflict('story_archived', 'Story is archived');
  return { story, isDm: role === 'dm' };
}

/** Laden laden; DMs dürfen alles, Spieler nur offene Läden sehen */
async function shopAccess(req: Request, id: string, opts: { write?: boolean; dm?: boolean } = {}) {
  const shop = await prisma.shop.findUnique({ where: { id }, include: { items: { orderBy: { name: 'asc' } } } });
  if (!shop) throw notFound('shop_not_found', 'Shop not found');
  const { story, isDm } = await access(req, shop.storyId, opts.write);
  if (!isDm && (opts.dm || !shop.open)) throw isDm || shop.open ? forbidden('forbidden', 'DM only') : notFound('shop_not_found', 'Shop not found');
  return { shop, story, isDm };
}

const toDto = (s: ShopFull): ShopDto => ({
  id: s.id,
  name: s.name,
  description: s.description,
  open: s.open,
  priceFactor: s.priceFactor,
  buyback: s.buyback,
  items: s.items.map((i) => ({ id: i.id, name: i.name, priceCp: i.priceCp, finalCp: shopPrice(i.priceCp, s.priceFactor), stock: i.stock, weight: i.weight, note: i.note, ref: i.ref })),
});

async function state(req: Request, storyId: string, isDm: boolean, archived: boolean): Promise<ShopsStateDto> {
  const me = req.user!.id;
  const [shops, chars, partyCoins] = await Promise.all([
    prisma.shop.findMany({ where: { storyId, ...(isDm ? {} : { open: true }) }, include: { items: { orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } }),
    prisma.character.findMany({ where: { storyId, OR: [{ userId: me }, { editors: { some: { userId: me } } }] }, orderBy: { name: 'asc' } }),
    stash(storyId),
  ]);
  return {
    shops: shops.map(toDto),
    isDm,
    canEdit: !archived,
    myCharacters: chars.map((c) => {
      const s = parseSheet(c.data);
      return { id: c.id, name: s.identity.name || c.name || '—', coins: Object.fromEntries(COIN_KEYS.map((k) => [k, s.coins[k]])) as Coins, inventory: s.inventory.map((i) => ({ name: i.name, qty: i.qty, ref: i.ref ?? null })) };
    }),
    partyCoins,
  };
}

const changed = (storyId: string) => publishToStory(storyId, { type: 'shop', storyId });

shopsRouter.get('/stories/:storyId', async (req, res) => {
  const { story, isDm } = await access(req, String(req.params.storyId));
  res.json(await state(req, story.id, isDm, story.archived));
});

shopsRouter.post('/stories/:storyId', async (req, res) => {
  const { story, isDm } = await access(req, String(req.params.storyId), true);
  if (!isDm) throw forbidden('forbidden', 'DM only');
  const input = validate(shopInputSchema, req.body);
  if ((await prisma.shop.count({ where: { storyId: story.id } })) >= MAX_SHOPS) throw badRequest('shop_limit', 'Too many shops');
  const shop = await prisma.shop.create({ data: { storyId: story.id, ...input } });
  changed(story.id);
  res.status(201).json({ id: shop.id, state: await state(req, story.id, true, false) });
});

shopsRouter.patch('/:id', async (req, res) => {
  const { shop } = await shopAccess(req, String(req.params.id), { write: true, dm: true });
  const input = validate(shopUpdateSchema, req.body);
  await prisma.shop.update({ where: { id: shop.id }, data: input });
  changed(shop.storyId);
  res.json(await state(req, shop.storyId, true, false));
});

shopsRouter.delete('/:id', async (req, res) => {
  const { shop } = await shopAccess(req, String(req.params.id), { write: true, dm: true });
  await prisma.shop.delete({ where: { id: shop.id } });
  changed(shop.storyId);
  res.json(await state(req, shop.storyId, true, false));
});

/** Artikel hinzufügen (einzeln oder mehrere, z. B. aus der Gegenstands-Datenbank) */
shopsRouter.post('/:id/items', async (req, res) => {
  const { shop } = await shopAccess(req, String(req.params.id), { write: true, dm: true });
  const items = Array.isArray(req.body?.items) ? validate(shopItemsBulkSchema, req.body).items : [validate(shopItemInputSchema, req.body)];
  if (shop.items.length + items.length > MAX_ITEMS) throw badRequest('shop_item_limit', 'Too many items in this shop');
  await prisma.shopItem.createMany({ data: items.map((i) => ({ shopId: shop.id, ...i })) });
  changed(shop.storyId);
  res.json(await state(req, shop.storyId, true, false));
});

async function itemAccess(req: Request, id: string) {
  const item = await prisma.shopItem.findUnique({ where: { id } });
  if (!item) throw notFound('shop_item_not_found', 'Item not found');
  return item;
}

shopsRouter.patch('/items/:id', async (req, res) => {
  const item = await itemAccess(req, String(req.params.id));
  const { shop } = await shopAccess(req, item.shopId, { write: true, dm: true });
  await prisma.shopItem.update({ where: { id: item.id }, data: validate(shopItemUpdateSchema, req.body) });
  changed(shop.storyId);
  res.json(await state(req, shop.storyId, true, false));
});

shopsRouter.delete('/items/:id', async (req, res) => {
  const item = await itemAccess(req, String(req.params.id));
  const { shop } = await shopAccess(req, item.shopId, { write: true, dm: true });
  await prisma.shopItem.delete({ where: { id: item.id } });
  changed(shop.storyId);
  res.json(await state(req, shop.storyId, true, false));
});

/** Kaufen: aus der Börse des Charakters oder der Gruppenkasse; Ware ins Inventar (bzw. gemeinsame Inventar) */
shopsRouter.post('/items/:id/buy', async (req, res) => {
  const item = await itemAccess(req, String(req.params.id));
  const { shop, isDm } = await shopAccess(req, item.shopId, { write: true });
  if (!shop.open && !isDm) throw notFound('shop_not_found', 'Shop not found');
  const input = validate(shopBuySchema, req.body);
  if (item.stock !== null && item.stock < input.qty) throw badRequest('shop_out_of_stock', 'Not enough in stock');
  const total = shopPrice(item.priceCp, shop.priceFactor) * input.qty;
  if (input.payFrom === 'character' && !input.characterId) throw badRequest('party_character_invalid', 'Character required');
  const c = input.characterId ? await editableCharacter(req, shop.storyId, input.characterId) : null;
  const sheet = c ? parseSheet(c.data) : null;
  const charName = c && sheet ? sheet.identity.name || c.name || '—' : undefined;

  let partyNext: Coins | null = null;
  if (input.payFrom === 'party') {
    partyNext = payFromCoins(await stash(shop.storyId), total);
    if (!partyNext) throw badRequest('party_not_enough', 'Not enough coins in the party stash');
  } else {
    const next = payFromCoins(sheet!.coins, total);
    if (!next) throw badRequest('party_character_not_enough', 'The character does not have enough coins');
    for (const k of COIN_KEYS) sheet!.coins[k] = next[k];
  }
  // Ware ausliefern
  if (c && sheet) {
    const same = sheet.inventory.find((x) => x.name === item.name && !x.letterId && !x.magicItemId && !x.keyId && (x.ref ?? null) === item.ref);
    if (same) same.qty = Math.min(100000, same.qty + input.qty);
    else {
      if (sheet.inventory.length >= 300) throw badRequest('inventory_full', 'Inventory is full');
      sheet.inventory.push({ name: item.name, qty: input.qty, weight: item.weight, ref: item.ref });
    }
  } else {
    const same = await prisma.partyItem.findFirst({ where: { storyId: shop.storyId, name: item.name, ref: item.ref, letterId: null, magicItemId: null, keyId: null } });
    if (same) await prisma.partyItem.update({ where: { id: same.id }, data: { qty: Math.min(100000, same.qty + input.qty) } });
    else await prisma.partyItem.create({ data: { storyId: shop.storyId, name: item.name, qty: input.qty, weight: item.weight, ref: item.ref } });
  }
  if (item.stock !== null) await prisma.shopItem.update({ where: { id: item.id }, data: { stock: item.stock - input.qty } });
  if (c && sheet) await saveSheet(c, sheet);
  if (partyNext) {
    await prisma.partyStash.upsert({ where: { storyId: shop.storyId }, create: { storyId: shop.storyId, ...partyNext }, update: partyNext });
    const paid = { gp: -Math.floor(total / 100), sp: -Math.floor((total % 100) / 10), cp: -(total % 10) };
    await log(shop.storyId, req.user!.id, 'shop_buy', { item: item.name, qty: input.qty, character: charName, coins: Object.fromEntries(Object.entries(paid).filter(([, v]) => v)), note: shop.name });
  }
  changed(shop.storyId);
  res.json({ total, price: formatPrice(total, 'de'), state: await state(req, shop.storyId, isDm, false) });
});

/** Verkaufen an den Laden: nur Waren, die der Laden führt, zum Ankaufspreis in die Börse des Charakters */
shopsRouter.post('/:id/sell', async (req, res) => {
  const { shop, isDm } = await shopAccess(req, String(req.params.id), { write: true });
  const input = validate(shopSellSchema, req.body);
  const c = await editableCharacter(req, shop.storyId, input.characterId);
  const sheet = parseSheet(c.data);
  const inv = sheet.inventory[input.index];
  if (!inv || inv.qty < input.qty) throw badRequest('shop_sell_invalid', 'Item not in inventory');
  const each = sellPrice(toDto(shop), { name: inv.name, ref: inv.ref ?? null });
  if (each === null) throw badRequest('shop_does_not_buy', 'The shop does not buy this item');
  const total = each * input.qty;
  sheet.coins.gp = Math.min(10_000_000, sheet.coins.gp + Math.floor(total / 100));
  sheet.coins.sp = Math.min(10_000_000, sheet.coins.sp + Math.floor((total % 100) / 10));
  sheet.coins.cp = Math.min(10_000_000, sheet.coins.cp + (total % 10));
  if (inv.qty === input.qty) sheet.inventory.splice(input.index, 1);
  else inv.qty -= input.qty;
  await saveSheet(c, sheet);
  const match = shop.items.find((i) => (inv.ref && i.ref === inv.ref) || i.name.toLowerCase() === inv.name.toLowerCase());
  if (match && match.stock !== null) await prisma.shopItem.update({ where: { id: match.id }, data: { stock: Math.min(100000, match.stock + input.qty) } });
  changed(shop.storyId);
  res.json({ total, state: await state(req, shop.storyId, isDm, false) });
});
