import { z } from 'zod';
import { patchSchema } from './patch';

/** NPC-Verzeichnis (Infotafel → NPCs): DM-Einträge (freigegeben mit Bild) und eigene Einträge der Spieler */
export const NPC_ATTITUDES = ['unknown', 'friendly', 'neutral', 'hostile'] as const;
export type NpcAttitude = (typeof NPC_ATTITUDES)[number];

const imageUrl = z
  .string()
  .regex(/^\/api\/dm-notes\/images\/[a-z0-9]+$/)
  .nullable();

export const npcInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  /** z. B. „Wirt des Tänzelnden Ponys“ */
  role: z.string().trim().max(120).default(''),
  location: z.string().trim().max(120).default(''),
  attitude: z.enum(NPC_ATTITUDES).default('unknown'),
  description: z.string().trim().max(20000).default(''),
  imageUrl: imageUrl.default(null),
  /** nur DM-Einträge: für Spieler sichtbar */
  revealed: z.boolean().default(false),
});
export type NpcInput = z.input<typeof npcInputSchema>;
export const npcUpdateSchema = patchSchema(npcInputSchema);
export const npcNoteSchema = z.object({ body: z.string().max(10000) });

export interface NpcDto {
  id: string;
  name: string;
  role: string;
  location: string;
  attitude: NpcAttitude;
  description: string;
  imageUrl: string | null;
  revealed: boolean;
  /** true = eigener (privater) Eintrag eines Spielers */
  own: boolean;
  /** verknüpfter DM-Abschnitt (nur für DMs) */
  dmNoteId: string | null;
  /** eigene private Notiz des Betrachters */
  myNote: string;
  revealedAt: string | null;
  updatedAt: string;
}
