import { z } from 'zod';
import { HANDOUT_IMAGE_URL } from './handouts';

/**
 * Briefe und Zettel: Der DM schreibt sie, legt sie auf Karten (Tisch, Boden, schwarzes Brett) oder übergibt sie
 * Charakteren. Im Bogen ist ein Brief ein Gegenstand mit `letterId`, darüber lässt er sich jederzeit wieder öffnen.
 */
export const LETTER_KINDS = ['letter', 'note'] as const;
export type LetterKind = (typeof LETTER_KINDS)[number];

export const letterInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().max(20000).default(''),
    imageUrl: z.string().regex(HANDOUT_IMAGE_URL).nullable().default(null),
    kind: z.enum(LETTER_KINDS).default('letter'),
    /** Absender, wie ihn die Spieler lesen */
    sender: z.string().trim().max(120).default(''),
    /** bleibt beim Mitnehmen hängen (Aushang), jeder Charakter bekommt eine Abschrift */
    stays: z.boolean().default(false),
    /** nur für den DM */
    note: z.string().trim().max(1000).default(''),
  })
  .refine((v) => v.body.trim() !== '' || v.imageUrl !== null, { message: 'letter_empty' });
export type LetterInput = z.input<typeof letterInputSchema>;

/** Übergeben: an diese Charaktere, optional mit dem NSC, der ihn überbringt */
export const letterGiveSchema = z.object({ characterIds: z.array(z.string().min(1).max(64)).min(1).max(50), from: z.string().trim().max(120).default('') });
export const letterTakeSchema = z.object({ characterId: z.string().min(1).max(64) });

/** was Leser sehen */
export interface LetterDto {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  kind: LetterKind;
  sender: string;
}
/** Verwaltung durch den DM */
export interface LetterAdminDto extends LetterDto {
  stays: boolean;
  note: string;
  /** Karten, auf denen er liegt */
  maps: { id: string; name: string }[];
  /** Charaktere, die ihn haben */
  holders: { id: string; name: string }[];
  updatedAt: string;
}
/** Brief auf einer Karte, den ein Spieler aus der Nähe liest */
export interface MapLetterViewDto {
  letter: LetterDto;
  stays: boolean;
  /** eigene Charaktere, die nah genug stehen; has = hat ihn schon */
  characters: { id: string; name: string; has: boolean }[];
}
