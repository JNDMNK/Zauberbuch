import { z } from 'zod';

/** Quest-Übersicht (Infotafel → Quests) */
export const QUEST_STATUSES = ['open', 'active', 'done', 'failed'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

const due = z
  .object({ year: z.number().int().min(-100000).max(100000), month: z.number().int().min(0).max(23), day: z.number().int().min(1).max(100) })
  .nullable();

export const questInputSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().max(20000).default(''),
  /** Auftraggeber: NSC aus dem Verzeichnis oder freier Text */
  giverNpcId: z.string().min(1).max(64).nullable().default(null),
  giver: z.string().trim().max(120).default(''),
  reward: z.string().trim().max(300).default(''),
  status: z.enum(QUEST_STATUSES).default('open'),
  /** Frist als Datum der Spielwelt (Kampagnenkalender) */
  due: due.default(null),
  /** für Spieler sichtbar */
  public: z.boolean().default(true),
});
export type QuestInput = z.input<typeof questInputSchema>;
export const questUpdateSchema = questInputSchema.partial();

export interface QuestDto {
  id: string;
  title: string;
  description: string;
  giverNpcId: string | null;
  /** Name des NSC (wenn verknüpft und für den Betrachter sichtbar) bzw. freier Text */
  giver: string;
  reward: string;
  status: QuestStatus;
  due: { year: number; month: number; day: number } | null;
  public: boolean;
  createdAt: string;
  updatedAt: string;
}
