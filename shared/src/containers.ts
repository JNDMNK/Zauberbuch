import { z } from 'zod';
import type { MapGrid } from './maps';
import { COIN_KEYS, type Coins } from './party';

/**
 * Behälter auf Karten (Truhe, Fass, Schrank …): Der DM legt Münzen und Gegenstände hinein und öffnet sie für einzelne
 * Charaktere; deren Spieler sehen den Inhalt und nehmen ihn in den Bogen oder in die Gruppenkasse.
 */
export const MAX_CONTAINERS = 200;
export const MAX_CONTAINER_ITEMS = 50;

const id = z.string().min(1).max(64);
const unit = z.number().min(0).max(1);
const coin = z.number().int().min(0).max(1_000_000).default(0);

export const containerItemInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  qty: z.number().int().min(1).max(100000).default(1),
  /** Verknüpfung: magischer Gegenstand bzw. Eintrag der Wiki-Ausrüstung */
  magicItemId: id.nullable().default(null),
  catalogId: id.nullable().default(null),
  /** Schlüssel des DMs */
  keyId: id.nullable().default(null),
});

export const containerSaveSchema = z.object({
  /** vorhandener Behälter; ohne: neuer (an einem Objekt des Bauplans oder frei auf der Karte) */
  id: id.nullable().default(null),
  thingId: id.nullable().default(null),
  x: unit,
  y: unit,
  name: z.string().trim().min(1).max(60),
  /** nur für den DM, z. B. „verschlossen, SG 15“ */
  note: z.string().trim().max(500).default(''),
  coins: z.object({ pp: coin, gp: coin, ep: coin, sp: coin, cp: coin }).prefault({}),
  items: z.array(containerItemInputSchema).max(MAX_CONTAINER_ITEMS).default([]),
  /** Stand, auf dem die Änderung beruht: hat inzwischen jemand etwas genommen, wird nicht überschrieben */
  rev: z.string().max(40).nullable().default(null),
});
export type ContainerSaveInput = z.input<typeof containerSaveSchema>;

export const containerMoveSchema = z.object({ x: unit, y: unit });
/** für diese Charaktere geöffnet; leer = geschlossen */
export const containerOpenSchema = z.object({ characterIds: z.array(id).max(30) });

export const containerTakeSchema = z
  .object({
    /** eigener Charakter oder 'party' (Gruppenkasse) */
    target: id,
    items: z.array(z.object({ id, qty: z.number().int().min(1).max(100000) })).max(MAX_CONTAINER_ITEMS).default([]),
    /** Münzen: liegen lassen, alle an das Ziel oder gleichmäßig auf alle Charaktere, für die geöffnet ist */
    coins: z.enum(['none', 'all', 'split']).default('none'),
  })
  .refine((v) => v.items.length > 0 || v.coins !== 'none', { message: 'loot_empty' })
  .refine((v) => new Set(v.items.map((i) => i.id)).size === v.items.length, { message: 'Duplicate items' });
export type ContainerTakeInput = z.input<typeof containerTakeSchema>;

/** Entnommenes: Gegenstand oder Münzen; to = Name(n) oder 'party' (Gruppenkasse) */
export type ContainerTaken = { name?: string; qty?: number; coins?: Partial<Coins>; to: string };

export interface MapContainerDto {
  id: string;
  mapId: string;
  storyId: string;
  /** Objekt des Bauplans, zu dem der Behälter gehört (null = frei gesetzt) */
  thingId: string | null;
  name: string;
  x: number;
  y: number;
  coins: Coins;
  items: { id: string; name: string; qty: number; magicItemId: string | null; catalogId: string | null; /** Schlüssel (Spieler: nur, dass es einer ist) */ keyId: string | null }[];
  /** was schon herausgenommen wurde */
  taken: ContainerTaken[];
  open: boolean;
  /** Charaktere, für die geöffnet ist (Spieler: nur die eigenen) */
  openFor: { id: string; name: string }[];
  /** Anzahl aller Charaktere, für die geöffnet ist */
  openCount: number;
  /** nur für den DM */
  note: string;
  rev: string;
}

export const containerEmpty = (c: { coins: Coins; items: unknown[] }) => c.items.length === 0 && COIN_KEYS.every((k) => !c.coins[k]);

/** Steht eine Figur auf dem Behälter oder auf einem Nachbarfeld? (w × h des Behälters in Feldern) */
export function standsAt(g: MapGrid, box: { x: number; y: number; w?: number; h?: number }, token: { x: number; y: number; size?: number }): boolean {
  const s = token.size ?? 1;
  const dx = Math.abs(token.x - box.x) / g.cell - (s + (box.w ?? 1)) / 2;
  const dy = (Math.abs(token.y - box.y) * g.aspect) / g.cell - (s + (box.h ?? 1)) / 2;
  return dx < 0.5 && dy < 0.5;
}
