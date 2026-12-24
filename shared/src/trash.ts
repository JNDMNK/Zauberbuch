import { z } from 'zod';
import { BOARD_RESTORE_DAYS } from './board';

/** Papierkorb: gelöschte Charaktere, Karten und Geschichten lassen sich so lange wiederherstellen */
export const TRASH_DAYS = BOARD_RESTORE_DAYS;
export const TRASH_KINDS = ['character', 'map', 'story'] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];

export interface TrashItemDto {
  id: string;
  kind: TrashKind;
  name: string;
  storyName: string;
  /** Besitzer eines Charakters */
  ownerName: string;
  deletedBy: string;
  deletedAt: string;
  purgeAt: string;
  /** Besitzer gibt es nicht mehr: der Admin wählt einen neuen */
  needsOwner: boolean;
  /** Geschichte der Karte gibt es nicht (mehr): zuerst die Geschichte wiederherstellen */
  storyGone: boolean;
}

/** ownerId: neuer Besitzer (nur Admin, wenn der bisherige gelöscht wurde) */
export const trashRestoreSchema = z.object({ ownerId: z.string().min(1).max(64).optional() });
