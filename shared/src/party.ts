import { z } from 'zod';

/**
 * Gruppenkasse und gemeinsames Inventar je Geschichte. Alle Mitglieder zahlen ein und entnehmen (auch direkt aus dem
 * bzw. in den eigenen Charakterbogen); jede Änderung steht im Verlauf.
 */
export const COIN_KEYS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
export type CoinKey = (typeof COIN_KEYS)[number];
export type Coins = Record<CoinKey, number>;

const coinDelta = z.number().int().min(-10_000_000).max(10_000_000);
export const coinsDeltaSchema = z.object({ pp: coinDelta.default(0), gp: coinDelta.default(0), ep: coinDelta.default(0), sp: coinDelta.default(0), cp: coinDelta.default(0) });

export const partyCoinsSchema = z
  .object({
    /** positiv = in die Kasse, negativ = aus der Kasse */
    delta: coinsDeltaSchema,
    /** Charakter, aus dessen Bogen eingezahlt bzw. in dessen Bogen entnommen wird (null = Beute/Ausgabe) */
    characterId: z.string().min(1).max(64).nullable().optional().default(null),
    note: z.string().trim().max(200).optional().default(''),
  })
  .refine((v) => Object.values(v.delta).some((n) => n !== 0), { message: 'party_nothing' });
export type PartyCoinsInput = z.input<typeof partyCoinsSchema>;

export const partySplitSchema = z.object({ characterIds: z.array(z.string().min(1).max(64)).min(1).max(30) });

export const partyItemSchema = z.union([
  /** neuer Gegenstand (Beute) */
  z.object({
    name: z.string().trim().min(1).max(150),
    qty: z.number().int().min(1).max(100000).optional().default(1),
    weight: z.number().min(0).max(100000).optional().default(0),
    note: z.string().trim().max(300).optional().default(''),
    ref: z.string().max(64).nullable().optional().default(null),
  }),
  /** aus dem Inventar eines Charakters einlagern */
  z.object({ characterId: z.string().min(1).max(64), index: z.number().int().min(0).max(299), qty: z.number().int().min(1).max(100000) }),
]);
export type PartyItemInput = z.input<typeof partyItemSchema>;

export const partyItemUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    qty: z.number().int().min(1).max(100000).optional(),
    weight: z.number().min(0).max(100000).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export const partyTakeSchema = z.object({ characterId: z.string().min(1).max(64), qty: z.number().int().min(1).max(100000) });

export interface PartyItemDto {
  id: string;
  name: string;
  qty: number;
  weight: number;
  note: string;
  ref: string | null;
  /** Brief oder Zettel, den alle Mitglieder lesen können */
  letterId: string | null;
  /** nur für den DM: was der unbekannte magische Gegenstand wirklich ist */
  unknown: { itemId: string; name: string; nameEn: string } | null;
  /** Schlüssel des DMs */
  isKey: boolean;
  updatedAt: string;
}

export interface PartyLogDto {
  id: string;
  user: string | null;
  action: 'coins' | 'split' | 'item_add' | 'item_take' | 'item_deposit' | 'item_edit' | 'item_delete' | 'item_give' | 'shop_buy';
  /** Münzen (Vorzeichen wie bei der Einzahlung), Gegenstand, Anzahl, Charakter(e), Notiz */
  data: { coins?: Partial<Coins>; item?: string; qty?: number; character?: string; characters?: string[]; note?: string; to?: string };
  createdAt: string;
}

export interface PartyStateDto {
  coins: Coins;
  items: PartyItemDto[];
  log: PartyLogDto[];
  /** eigene (bzw. mitbearbeitete) Charaktere dieser Geschichte – für Ein- und Auszahlungen; mit Münzen und Inventar */
  myCharacters: { id: string; name: string; coins: Coins; inventory: { name: string; qty: number }[] }[];
  /** alle Charaktere der Geschichte (zum Aufteilen) */
  storyCharacters: { id: string; name: string; owner: string }[];
  canEdit: boolean;
}

/** Gesamtwert in Goldmünzen (1 PM = 10 GM, 1 EM = ½ GM, 1 SM = 1/10 GM, 1 KM = 1/100 GM) */
export const coinsInGold = (c: Partial<Coins>) => (c.pp ?? 0) * 10 + (c.gp ?? 0) + (c.ep ?? 0) / 2 + (c.sp ?? 0) / 10 + (c.cp ?? 0) / 100;

/** Gleichmäßig aufteilen je Münzart; der Rest bleibt in der Kasse */
export function splitCoins(coins: Coins, count: number): { each: Coins; rest: Coins } {
  const each = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 } as Coins;
  const rest = { ...each };
  for (const k of COIN_KEYS) {
    each[k] = count > 0 ? Math.floor(coins[k] / count) : 0;
    rest[k] = coins[k] - each[k] * count;
  }
  return { each, rest };
}

/** Beute aus einem Kampf: in die Gruppenkasse oder direkt an Charaktere */
const lootCoin = z.number().int().min(0).max(1_000_000).default(0);
/** Ziel: 'party' (Gruppenkasse), 'split' (nur Münzen: gleichmäßig auf die Charaktere) oder eine Charakter-ID */
const lootTarget = z.string().min(1).max(64).default('party');
export const lootSchema = z
  .object({
    coins: z.object({ pp: lootCoin, gp: lootCoin, ep: lootCoin, sp: lootCoin, cp: lootCoin }).prefault({}),
    coinsTarget: lootTarget,
    /** bei 'split': unter diesen Charakteren (leer = alle Spielercharaktere des Kampfs) */
    splitAmong: z.array(z.string().min(1).max(64)).max(30).default([]),
    items: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(150),
          qty: z.number().int().min(1).max(100000).default(1),
          target: lootTarget,
          /** Verknüpfung: magischer Gegenstand bzw. Eintrag der Wiki-Ausrüstung */
          magicItemId: z.string().min(1).max(64).nullable().default(null),
          catalogId: z.string().min(1).max(64).nullable().default(null),
          keyId: z.string().min(1).max(64).nullable().default(null),
        }),
      )
      .max(30)
      .default([]),
  })
  .refine((v) => v.items.length > 0 || Object.values(v.coins).some((n) => n > 0), { message: 'loot_empty' });
export type LootInput = z.input<typeof lootSchema>;
