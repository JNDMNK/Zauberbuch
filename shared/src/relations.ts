import { z } from 'zod';

/** Beziehungsnetz: Verbindungen zwischen NPCs, Fraktionen und Spielercharakteren */
export const RELATION_NODE_KINDS = ['npc', 'faction', 'pc'] as const;
export type RelationNodeKind = (typeof RELATION_NODE_KINDS)[number];
export const RELATION_TONES = ['ally', 'friend', 'family', 'neutral', 'rival', 'enemy'] as const;
export type RelationTone = (typeof RELATION_TONES)[number];

export const relationInputSchema = z
  .object({
    fromKind: z.enum(RELATION_NODE_KINDS),
    fromId: z.string().min(1).max(64),
    toKind: z.enum(RELATION_NODE_KINDS),
    toId: z.string().min(1).max(64),
    label: z.string().trim().max(80).default(''),
    tone: z.enum(RELATION_TONES).default('neutral'),
    /** für Spieler sichtbar (wenn beide Enden für sie sichtbar sind) */
    public: z.boolean().default(false),
  })
  .refine((v) => v.fromKind !== v.toKind || v.fromId !== v.toId, { message: 'same_node', path: ['toId'] });
export type RelationInput = z.input<typeof relationInputSchema>;

export interface RelationNodeDto {
  kind: RelationNodeKind;
  id: string;
  name: string;
  /** NPC: Haltung; Fraktion: Ruf */
  attitude?: string;
  reputation?: number;
}
export interface RelationDto {
  id: string;
  fromKind: RelationNodeKind;
  fromId: string;
  toKind: RelationNodeKind;
  toId: string;
  label: string;
  tone: RelationTone;
  public: boolean;
}
export interface RelationGraphDto {
  nodes: RelationNodeDto[];
  relations: RelationDto[];
  canManage: boolean;
}
