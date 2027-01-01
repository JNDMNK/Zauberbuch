import { z } from 'zod';
import { CHARGE_RESETS, MAX_CHARGES, chargesRegainSchema, healDiceSchema, type ChargeReset, type PotionRef } from './charges';

/**
 * Magische Gegenstände je Geschichte: Admin, Moderator und die Dungeon Master der Geschichte legen sie an und geben
 * sie Charakterbögen (auch mehreren). Spieler sehen sie im Bogen und können sie weitergeben oder zurückgeben.
 */
export const MAX_ITEM_DESCRIPTION = 5000;

export const magicItemSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(MAX_ITEM_DESCRIPTION).optional().default(''),
  /** Englische Fassung (optional) */
  nameEn: z.string().trim().max(100).optional().default(''),
  descriptionEn: z.string().trim().max(MAX_ITEM_DESCRIPTION).optional().default(''),
  /** Gewicht in lb (zählt zur Last der Besitzer) */
  weight: z.number().min(0).max(9999).optional().default(0),
  /** Wert als Freitext, z. B. „200 GM“ */
  value: z.string().trim().max(40).optional().default(''),
  /** Einstimmung benötigt (nur dann im Bogen bei „Einstimmung“ wählbar) */
  attunement: z.boolean().optional().default(false),
  /** Ladungen, z. B. 7 bei einem Zauberstab (0 = hat keine) */
  charges: z.number().int().min(0).max(MAX_CHARGES).optional().default(0),
  /** So viele kommen bei der Rast zurück: „1W6+1“, „1“ oder leer = alle */
  chargesRegain: chargesRegainSchema.optional().default(''),
  chargesReset: z.enum(CHARGE_RESETS).optional().default('long'),
  /** Heiltrank: Würfel der Heilung, z. B. „8W4+8“ (leer = lässt sich nicht trinken) */
  healDice: healDiceSchema.optional().default(''),
  /** Quelle (Buch) */
  sourceId: z.string().min(1).max(64).nullable().optional().default(null),
  /** Was Spieler sehen, bis der DM den Gegenstand aufdeckt, z. B. „verzierter Ring“ (leer = von Anfang an bekannt) */
  unknownName: z.string().trim().max(100).optional().default(''),
  unknownNameEn: z.string().trim().max(100).optional().default(''),
  unknownDescription: z.string().trim().max(MAX_ITEM_DESCRIPTION).optional().default(''),
  unknownDescriptionEn: z.string().trim().max(MAX_ITEM_DESCRIPTION).optional().default(''),
  /** Beim Anlegen: Besitzer aus dieser Geschichte (optional) */
  storyId: z.string().min(1).max(64).nullable().optional().default(null),
  holderIds: z.array(z.string().min(1).max(64)).max(50).optional().default([]),
});

/** Heiltrank trinken: verschwindet aus dem Bogen */
export const itemConsumeSchema = z.object({ characterId: z.string().min(1).max(64) });

/** Besitzer eines Gegenstands innerhalb einer Geschichte neu setzen */
export const itemHoldersSchema = z.object({
  storyId: z.string().min(1).max(64),
  holderIds: z.array(z.string().min(1).max(64)).max(50),
});
/** Für die Spieler einer Geschichte aufdecken oder wieder verbergen */
export const itemRevealSchema = z.object({ storyId: z.string().min(1).max(64), revealed: z.boolean() });
export type MagicItemInput = z.input<typeof magicItemSchema>;

/** Weitergeben: an einen anderen Charakterbogen der Geschichte oder (null) an den DM zurück */
export const itemTransferSchema = z.object({
  fromCharacterId: z.string().min(1).max(64),
  toCharacterId: z.string().min(1).max(64).nullable(),
});

export interface ItemCharacterRef {
  id: string;
  name: string;
  owner: string;
  /** Geschichte des Bogens */
  storyId?: string | null;
}

export interface MagicItemDto {
  id: string;
  name: string;
  description: string;
  /** Englische Fassung ('' = nicht hinterlegt) */
  nameEn: string;
  descriptionEn: string;
  /** Gewicht in lb */
  weight: number;
  /** Wert, z. B. „200 GM“ (leer = unbekannt) */
  value: string;
  /** Einstimmung benötigt */
  attunement: boolean;
  /** Ladungen (0 = keine); verbrauchte stehen im Bogen (itemCharges) */
  charges: number;
  chargesRegain: string;
  chargesReset: ChargeReset;
  /** Würfel der Heilung beim Trinken ('' = kein Heiltrank) */
  healDice: string;
  /** Quelle (Buch) */
  sourceId: string | null;
  /** Den Spielern der betrachteten Geschichte noch unbekannt */
  unknown: boolean;
  /** Was Spieler bis zum Aufdecken sehen; nur für den DM, bei Spielern steht es schon in name und description */
  unknownName: string;
  unknownNameEn: string;
  unknownDescription: string;
  unknownDescriptionEn: string;
  /** Besitzer in den Geschichten, die der Betrachter sieht */
  holders: ItemCharacterRef[];
  /** Anzahl weiterer Besitzer in Geschichten, die der Betrachter nicht verwaltet */
  otherHolders: number;
  createdAt: string;
  updatedAt: string;
}

/** Gegenstände eines Charakterbogens inkl. möglicher Empfänger zum Weitergeben */
export interface CharacterItemsDto {
  items: MagicItemDto[];
  /** Heiltränke aus der Datenbank, die dem Namen nach im Inventar dieses Bogens liegen */
  potions: PotionRef[];
  /** Betrachter darf die Gegenstände dieses Bogens weitergeben (Besitzer oder Mitbearbeiter) */
  canTransfer: boolean;
  /** Geschichte, in der der Betrachter unbekannte Gegenstände aufdecken darf (DM), sonst null */
  revealStoryId: string | null;
  /** Andere Charakterbögen der Geschichte (für „Weitergeben“) */
  targets: ItemCharacterRef[];
}

/** Geschichten, in denen der Benutzer Besitzer vergeben darf */
export interface ItemStoryDto {
  id: string;
  name: string;
  archived: boolean;
  /** Gegenstände, die Charakteren dieser Geschichte gehören */
  itemCount: number;
}
