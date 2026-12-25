import { z } from 'zod';
import type { LetterKind } from './letters';
import { patchSchema } from './patch';
import { lootSchema } from './party';

/** Quest-Übersicht (Infotafel → Quests) */
export const QUEST_STATUSES = ['open', 'active', 'done', 'failed'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

const due = z
  .object({ year: z.number().int().min(-100000).max(100000), month: z.number().int().min(0).max(23), day: z.number().int().min(1).max(100) })
  .nullable();

export const questInputSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().max(20000).default(''),
  /** Auftraggeber: NPC aus dem Verzeichnis oder freier Text */
  giverNpcId: z.string().min(1).max(64).nullable().default(null),
  giver: z.string().trim().max(120).default(''),
  reward: z.string().trim().max(300).default(''),
  status: z.enum(QUEST_STATUSES).default('open'),
  /** Frist als Datum der Spielwelt (Kampagnenkalender) */
  due: due.default(null),
  /** für Spieler sichtbar */
  public: z.boolean().default(true),
  /** Entwurf: nur der DM sieht die Quest */
  draft: z.boolean().default(false),
  /** an ein schwarzes Brett geheftet */
  boardId: z.string().min(1).max(64).nullable().default(null),
  /** Teilziele (Checkliste) */
  objectives: z.array(z.object({ id: z.string().min(1).max(40), text: z.string().trim().min(1).max(200), done: z.boolean().default(false) })).max(30).default([]),
  /** Folgequest: beim Abschluss angeboten bzw. ans Brett gehängt */
  nextQuestId: z.string().min(1).max(64).nullable().default(null),
  /** Ruf-Änderungen beim Abschluss */
  reputation: z.array(z.object({ factionId: z.string().min(1).max(64), delta: z.number().int().min(-3).max(3) })).max(10).default([]),
});
export type QuestInput = z.input<typeof questInputSchema>;
export const questUpdateSchema = patchSchema(questInputSchema);

/** Angebot: an alle Spieler (characterId leer) oder geheim an einen Charakter; optional mit Frist (Spielwelt-Datum) */
export const questOfferSchema = z.object({
  characterId: z.string().min(1).max(64).nullable().default(null),
  until: due.default(null),
});
export type QuestOfferInput = z.input<typeof questOfferSchema>;

/** Antwort eines Spielers: annehmen oder ablehnen (mit Begründung, nur für den DM) */
export const questRespondSchema = z.object({
  accept: z.boolean(),
  reason: z.string().trim().max(300).default(''),
});

export const questBoardInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(''),
});
export const questBoardUpdateSchema = patchSchema(questBoardInputSchema).extend({ open: z.boolean().optional() });

/** Belohnung beim Abschluss: Beute (wie nach Kämpfen) und EP je Charakter; schließt die Quest ab */
export const questRewardSchema = z.object({
  loot: lootSchema.nullable().default(null),
  xp: z.array(z.object({ characterId: z.string().min(1).max(64), xp: z.number().int().min(0).max(1_000_000) })).max(30).default([]),
});

export interface QuestBoardDto {
  id: string;
  name: string;
  description: string;
  open: boolean;
}

/** Brett, das ein Spieler auf der Karte öffnet, mit seinen Zetteln */
export interface MapBoardViewDto {
  board: QuestBoardDto;
  quests: QuestDto[];
  /** Briefe und Zettel, die der DM an dieses Brett gehängt hat (id = Stelle auf der Karte) */
  letters: { id: string; title: string; kind: LetterKind; sender: string }[];
}

export interface QuestResponseDto {
  /** Charakter- bzw. Benutzername */
  name: string;
  accepted: boolean;
  /** nur für den DM */
  reason: string;
  at: string;
}

export interface QuestDto {
  id: string;
  title: string;
  description: string;
  giverNpcId: string | null;
  /** Name des NPC (wenn verknüpft und für den Betrachter sichtbar) bzw. freier Text */
  giver: string;
  reward: string;
  status: QuestStatus;
  due: { year: number; month: number; day: number } | null;
  public: boolean;
  draft: boolean;
  boardId: string | null;
  /** laufendes Angebot (direkt oder über ein offenes Brett) */
  offer: { kind: 'direct' | 'board'; open: boolean; until: { year: number; month: number; day: number } | null } | null;
  /** geheimer Auftrag an diesen Charakter (Name), sonst null */
  secretFor: string | null;
  /** eigene Antwort (Spieler) */
  myResponse: 'accepted' | 'declined' | null;
  /** wer angenommen hat */
  participants: string[];
  /** alle Antworten – nur für den DM */
  responses: QuestResponseDto[];
  /** Charaktere der Teilnehmer – nur für den DM (Belohnung) */
  participantCharacterIds: string[];
  objectives: { id: string; text: string; done: boolean }[];
  /** Folgequest und Ruf-Änderungen – nur für den DM */
  nextQuestId: string | null;
  reputation: { factionId: string; delta: number }[];
  /** Abschluss in der Spielwelt */
  doneOn: { year: number; month: number; day: number } | null;
  createdAt: string;
  updatedAt: string;
}
