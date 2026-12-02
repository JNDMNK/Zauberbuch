import { z } from 'zod';
import { ABILITIES, SKILL_KEYS } from './character';

/**
 * Gruppenwurf: Der DM fordert von ausgewählten Charakteren eine Fertigkeitsprobe oder einen Rettungswurf an – im Kampf
 * oder außerhalb. Spieler würfeln in der App oder tragen ihr eigenes Ergebnis ein. Verdeckt sehen Spieler nur den
 * eigenen Wurf (kein SG, kein Erfolg), der DM alles.
 */
export const ROLL_REQUEST_KINDS = ['check', 'save'] as const;
export type RollRequestKind = (typeof ROLL_REQUEST_KINDS)[number];

export const rollRequestInputSchema = z
  .object({
    kind: z.enum(ROLL_REQUEST_KINDS),
    skill: z.enum(SKILL_KEYS as [string, ...string[]]).nullable().default(null),
    ability: z.enum(ABILITIES).nullable().default(null),
    dc: z.number().int().min(1).max(40).nullable().default(null),
    label: z.string().trim().max(80).default(''),
    hidden: z.boolean().default(false),
    characterIds: z.array(z.string().min(1).max(64)).min(1).max(30),
  })
  .refine((v) => (v.kind === 'check' ? !!v.skill || !!v.ability : !!v.ability), { message: 'skill or ability required' });
export type RollRequestInput = z.input<typeof rollRequestInputSchema>;

/** Wurf abgeben: ohne `total` würfelt der Server (W20 + Bonus), mit `total` gilt der selbst gewürfelte Wert */
export const rollRequestRollSchema = z.object({
  characterId: z.string().min(1).max(64),
  total: z.number().int().min(-20).max(99).optional(),
});

export interface RollRequestEntryDto {
  characterId: string;
  name: string;
  roll: number | null;
  bonus: number | null;
  total: number | null;
  /** selbst gewürfelt und eingetragen */
  manual: boolean;
  success: boolean | null;
  /** darf ich für diesen Charakter würfeln? */
  canRoll: boolean;
}

export interface RollRequestDto {
  id: string;
  storyId: string;
  kind: RollRequestKind;
  skill: string | null;
  ability: string | null;
  /** SG (für Spieler bei verdeckten Würfen null) */
  dc: number | null;
  label: string;
  hidden: boolean;
  open: boolean;
  entries: RollRequestEntryDto[];
  createdAt: string;
}

/** für den Dialog des DMs: Charaktere der Geschichte mit ihren Boni */
export interface RollCandidateDto {
  id: string;
  name: string;
  skills: Record<string, number>;
  saves: Record<string, number>;
  passivePerception: number;
}
