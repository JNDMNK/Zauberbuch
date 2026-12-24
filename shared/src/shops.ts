import { z } from 'zod';
import { patchSchema } from './patch';
import { COIN_KEYS, type Coins } from './party';

/**
 * Händler und Läden je Geschichte: Der DM richtet einen Laden mit Waren und Preisen ein (auch aus der
 * Gegenstands-Datenbank) und öffnet ihn für die Spieler. Gekauft wird aus der eigenen Börse oder der Gruppenkasse,
 * die Ware landet im Inventar des Charakters (bzw. im gemeinsamen Inventar). Verkaufen bringt den Ankaufspreis.
 */

/** Wert einer Münze in Kupfer */
export const COIN_CP: Record<(typeof COIN_KEYS)[number], number> = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

const PRICE_UNITS: Record<string, keyof Coins> = { pm: 'pp', pp: 'pp', gm: 'gp', gp: 'gp', em: 'ep', ep: 'ep', sm: 'sp', sp: 'sp', km: 'cp', cp: 'cp' };

/** Preis wie „15 GM“, „5 sp“, „1.500 GM“ oder „2 GM 5 SM“ in Kupfer; null, wenn nicht lesbar */
export function parsePrice(value: string): number | null {
  const re = /(\d[\d.,]*)\s*(pm|pp|gm|gp|em|ep|sm|sp|km|cp)\b/gi;
  let total = 0;
  let found = false;
  for (const m of value.matchAll(re)) {
    const raw = m[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.');
    const n = Number.parseFloat(raw);
    if (!Number.isFinite(n)) continue;
    total += Math.round(n * COIN_CP[PRICE_UNITS[m[2].toLowerCase()]]);
    found = true;
  }
  return found ? total : null;
}

/** Kupfer als Münzen (größte zuerst, ohne Elektrum/Platin) */
export function cpToCoins(cp: number): Coins {
  const gp = Math.floor(cp / 100);
  const sp = Math.floor((cp % 100) / 10);
  return { pp: 0, gp, ep: 0, sp, cp: cp % 10 };
}

/** Preis lesbar: „12 GM 5 SM“ bzw. „12 gp 5 sp“ */
export function formatPrice(cp: number, lang: string): string {
  const en = lang.startsWith('en');
  const c = cpToCoins(Math.max(0, Math.round(cp)));
  const label = { gp: en ? 'gp' : 'GM', sp: en ? 'sp' : 'SM', cp: en ? 'cp' : 'KM' } as const;
  const parts = (['gp', 'sp', 'cp'] as const).filter((k) => c[k] > 0).map((k) => `${c[k].toLocaleString(lang)} ${label[k]}`);
  return parts.length ? parts.join(' ') : `0 ${label.cp}`;
}

export const coinsTotalCp = (c: Coins) => COIN_KEYS.reduce((s, k) => s + c[k] * COIN_CP[k], 0);

/**
 * Bezahlen aus einer Börse: zuerst die kleinen Münzen, Wechselgeld in Gold/Silber/Kupfer zurück.
 * Gibt die neue Börse zurück oder null, wenn das Geld nicht reicht.
 */
export function payFromCoins(purse: Coins, priceCp: number): Coins | null {
  if (priceCp <= 0) return { ...purse };
  if (coinsTotalCp(purse) < priceCp) return null;
  const next = { ...purse };
  let rest = priceCp;
  for (const k of ['cp', 'sp', 'ep', 'gp', 'pp'] as const) {
    if (rest <= 0) break;
    const v = COIN_CP[k];
    const n = Math.min(next[k], Math.ceil(rest / v));
    next[k] -= n;
    rest -= n * v;
  }
  if (rest < 0) {
    const change = cpToCoins(-rest);
    for (const k of COIN_KEYS) next[k] += change[k];
  }
  return next;
}

/** Endpreis eines Artikels mit dem Preisfaktor des Ladens (in Prozent), mindestens 1 KM bei Preis > 0 */
export const shopPrice = (priceCp: number, factor: number) => (priceCp > 0 ? Math.max(1, Math.round((priceCp * factor) / 100)) : 0);

export const SHOP_PAY_FROM = ['character', 'party'] as const;
export type ShopPayFrom = (typeof SHOP_PAY_FROM)[number];

export const shopInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).optional().default(''),
  /** für Spieler sichtbar und kaufbar */
  open: z.boolean().optional().default(false),
  /** Preisfaktor in Prozent (z. B. 120 = teurer Händler) */
  priceFactor: z.number().int().min(10).max(1000).optional().default(100),
  /** Ankauf in Prozent des Grundpreises (0 = kauft nichts an) */
  buyback: z.number().int().min(0).max(100).optional().default(50),
});
export type ShopInput = z.input<typeof shopInputSchema>;
export const shopUpdateSchema = patchSchema(shopInputSchema).refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export const shopItemInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  /** Grundpreis in Kupfer */
  priceCp: z.number().int().min(0).max(100_000_000),
  /** Vorrat (null = unbegrenzt) */
  stock: z.number().int().min(0).max(100000).nullable().optional().default(null),
  weight: z.number().min(0).max(100000).optional().default(0),
  note: z.string().trim().max(300).optional().default(''),
  /** Eintrag der Gegenstands-Datenbank */
  ref: z.string().max(64).nullable().optional().default(null),
});
export type ShopItemInput = z.input<typeof shopItemInputSchema>;
export const shopItemUpdateSchema = patchSchema(shopItemInputSchema).refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
/** mehrere Artikel auf einmal (z. B. aus der Gegenstands-Datenbank) */
export const shopItemsBulkSchema = z.object({ items: z.array(shopItemInputSchema).min(1).max(200) });

export const shopBuySchema = z.object({
  /** Empfänger (Charakter); bei Zahlung aus der Gruppenkasse auch null = ins gemeinsame Inventar */
  characterId: z.string().min(1).max(64).nullable(),
  qty: z.number().int().min(1).max(1000).default(1),
  payFrom: z.enum(SHOP_PAY_FROM).default('character'),
});
export type ShopBuyInput = z.input<typeof shopBuySchema>;

export const shopSellSchema = z.object({
  characterId: z.string().min(1).max(64),
  /** Index im Inventar des Charakters */
  index: z.number().int().min(0).max(299),
  qty: z.number().int().min(1).max(100000).default(1),
});
export type ShopSellInput = z.input<typeof shopSellSchema>;

export interface ShopItemDto {
  id: string;
  name: string;
  priceCp: number;
  /** Endpreis mit Preisfaktor */
  finalCp: number;
  stock: number | null;
  weight: number;
  note: string;
  ref: string | null;
}

export interface ShopDto {
  id: string;
  name: string;
  description: string;
  open: boolean;
  priceFactor: number;
  buyback: number;
  items: ShopItemDto[];
}

export interface ShopsStateDto {
  shops: ShopDto[];
  isDm: boolean;
  canEdit: boolean;
  /** eigene Charaktere mit Börse und Inventar (Kaufen/Verkaufen) */
  myCharacters: { id: string; name: string; coins: Coins; inventory: { name: string; qty: number; ref: string | null }[] }[];
  partyCoins: Coins;
}

/** Ankaufspreis je Stück: Artikel gleichen Namens bzw. gleicher Verknüpfung im Laden, sonst null */
export function sellPrice(shop: Pick<ShopDto, 'items' | 'buyback'>, item: { name: string; ref: string | null }): number | null {
  if (shop.buyback <= 0) return null;
  const match = shop.items.find((i) => (item.ref && i.ref === item.ref) || i.name.toLowerCase() === item.name.toLowerCase());
  if (!match || match.priceCp <= 0) return null;
  return Math.max(1, Math.floor((match.priceCp * shop.buyback) / 100));
}
