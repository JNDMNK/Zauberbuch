import { z } from 'zod';

/** Würfel, die der Würfelbecher kennt */
export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;

/** Wurf auf dem Server (gemeinsamer Würfelverlauf einer Geschichte) */
export const serverRollSchema = z.object({
  /** Anzahl je Würfel, z. B. { "20": 1, "6": 2 } */
  pool: z.record(z.enum(['4', '6', '8', '10', '12', '20', '100']), z.number().int().min(0).max(20)),
  modifier: z.number().int().min(-30).max(30).default(0),
  mode: z.enum(['normal', 'advantage', 'disadvantage']).default('normal'),
  /** Bezeichnung, z. B. „Heimlichkeit (Ireena)“ */
  label: z.string().trim().max(120).default(''),
  characterName: z.string().trim().max(100).default(''),
  /** public = für alle der Geschichte, dm = verdeckt (nur DMs und wer würfelt) */
  visibility: z.enum(['public', 'dm']).default('public'),
});
export type ServerRollInput = z.input<typeof serverRollSchema>;

export interface DiceRollDto {
  id: string;
  storyId: string;
  user: { id: string; username: string };
  characterName: string;
  label: string;
  expression: string;
  mode: 'normal' | 'advantage' | 'disadvantage';
  modifier: number;
  dice: { sides: number; value: number; dropped?: number }[];
  total: number;
  visibility: 'public' | 'dm';
  createdAt: string;
}
