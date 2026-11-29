import { z } from 'zod';

/** Terminabstimmung (Infotafel → Termine): DM schlägt Termine vor, Mitglieder stimmen ab, DM legt fest */
export const POLL_ANSWERS = ['yes', 'maybe', 'no'] as const;
export type PollAnswer = (typeof POLL_ANSWERS)[number];

export const pollInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  note: z.string().trim().max(2000).default(''),
  /** Zeitpunkte (ISO), 1–20 */
  options: z.array(z.string().datetime({ offset: true })).min(1).max(20),
});
export type PollInput = z.input<typeof pollInputSchema>;

export const pollVoteSchema = z.object({ votes: z.record(z.string().min(1).max(64), z.enum(POLL_ANSWERS).nullable()) });

export interface PollOptionDto {
  id: string;
  startsAt: string;
  votes: { userId: string; username: string; answer: PollAnswer }[];
}

export interface PollDto {
  id: string;
  storyId: string;
  title: string;
  note: string;
  status: 'open' | 'decided' | 'cancelled';
  decidedOptionId: string | null;
  createdBy: string | null;
  createdAt: string;
  options: PollOptionDto[];
}
