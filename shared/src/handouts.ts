import { z } from 'zod';

/**
 * Handouts: Der DM zeigt den Spielern einer Geschichte ein Bild (Karte, Brief …) und/oder einen Text. Es öffnet sich
 * bei allen Empfängern sofort groß und bleibt danach unter Infotafel → Handouts abrufbar.
 */
export const HANDOUT_IMAGE_URL = /^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/;

export const handoutInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().max(20000).optional().default(''),
    imageUrl: z.string().regex(HANDOUT_IMAGE_URL).nullable().optional().default(null),
    /** leer = alle Mitglieder der Geschichte */
    recipientIds: z.array(z.string().min(1).max(64)).max(50).optional().default([]),
  })
  .refine((v) => v.body.trim() !== '' || v.imageUrl !== null || v.title.trim() !== '', { message: 'handout_empty' });
export type HandoutInput = z.input<typeof handoutInputSchema>;

export interface HandoutDto {
  id: string;
  storyId: string;
  title: string;
  body: string;
  imageUrl: string | null;
  /** Benutzernamen der Empfänger; leer = alle */
  recipients: string[];
  createdBy: string | null;
  createdAt: string;
  shownAt: string;
  /** vom Benutzer gemerkt */
  pinned?: boolean;
}
