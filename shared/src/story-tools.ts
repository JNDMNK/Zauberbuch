import { z } from 'zod';
import { patchSchema } from './patch';

/** Fraktionen mit Ansehen der Gruppe (−3 feindlich … +3 verbündet) */
export const factionInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(2000).default(''),
  reputation: z.number().int().min(-3).max(3).default(0),
  public: z.boolean().default(true),
});
export const factionUpdateSchema = patchSchema(factionInputSchema);
export interface FactionDto {
  id: string;
  name: string;
  description: string;
  reputation: number;
  public: boolean;
}

/** Sitzungsplan: Schritte zum Durchschalten am Spielabend */
export const PLAN_STEP_KINDS = ['note', 'scene', 'map', 'combat', 'handout', 'board'] as const;
export type PlanStepKind = (typeof PLAN_STEP_KINDS)[number];
export const planStepSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(PLAN_STEP_KINDS),
  refId: z.string().min(1).max(64).nullable().default(null),
  text: z.string().trim().max(500).default(''),
  done: z.boolean().default(false),
  /** Szene: schaltet auf einen Klick Anzeige (Karte oder Stimmungsbild), Musik und Wetter um */
  scene: z
    .object({
      mapId: z.string().min(1).max(64).nullable().default(null),
      imageUrl: z.string().regex(/^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/).nullable().default(null),
      title: z.string().trim().max(120).default(''),
      soundId: z.string().min(1).max(64).nullable().default(null),
      weather: z.enum(['keep', 'none', 'rain', 'storm', 'snow', 'fog', 'flicker', 'embers']).default('keep'),
    })
    .nullable()
    .default(null),
  /**
   * Kampf: Gegner aus einer Begegnungsvorlage (sonst der vorbereitete Kampf in refId), Karte und ob beim Start die
   * Initiative angefordert wird. Der beim Start angelegte Kampf steht danach in refId.
   */
  combat: z
    .object({
      templateId: z.string().min(1).max(64).nullable().default(null),
      mapId: z.string().min(1).max(64).nullable().default(null),
      initiative: z.boolean().default(true),
    })
    .nullable()
    .default(null),
});
export type PlanStep = z.infer<typeof planStepSchema>;
export const sessionPlanInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  steps: z.array(planStepSchema).max(60).default([]),
  current: z.number().int().min(0).max(59).default(0),
});
export const sessionPlanUpdateSchema = patchSchema(sessionPlanInputSchema);
export interface SessionPlanDto {
  id: string;
  title: string;
  steps: PlanStep[];
  current: number;
  updatedAt: string;
}

/** Antwort auf den Start eines Kampf-Schritts */
export interface PlanCombatStartDto {
  plan: SessionPlanDto;
  encounterId: string;
  /** Kampf wurde gerade erst angelegt */
  created: boolean;
  /** Spieler, die noch Initiative würfeln müssen (0 = nicht angefordert) */
  requested: number;
}

/** Chronik: Ereignisse der Kampagne aus Sitzungsberichten, Quests, Kämpfen und dem Kalender */
export interface ChronicleEntryDto {
  id: string;
  kind: 'session' | 'quest' | 'encounter' | 'event';
  title: string;
  text: string;
  /** reales Datum (Sortierung) */
  at: string;
  /** Datum der Spielwelt, falls bekannt */
  gameDate: { year: number; month: number; day: number } | null;
  link: string | null;
}

/**
 * Vorbereitungs-Check (nur DM): was für den nächsten Spielabend noch fehlt.
 * missing = der Schritt lässt sich so nicht starten, warn = Hinweis, ok = erledigt
 */
export type PrepLevel = 'missing' | 'warn' | 'ok';
export const PREP_CODES = [
  'noPlan', 'noSteps', 'allDone', 'planReady', 'noteEmpty', 'noRef', 'refGone', 'combatNothing', 'templateGone', 'templateEmpty', 'fightEmpty', 'fightEnded', 'combatNoMap', 'mapGone',
  'sceneEmpty', 'soundGone', 'noDate', 'pollOpen', 'date', 'rsvpOpen', 'rsvpNo', 'rsvpAll', 'noCharacter', 'levelUps', 'recapMissing', 'openFights',
] as const;
export type PrepCode = (typeof PREP_CODES)[number];
export interface PrepItemDto {
  level: PrepLevel;
  code: PrepCode;
  /** Schritt im Ablauf (ab 1) */
  step: number | null;
  stepKind: PlanStepKind | null;
  /** Namen oder Titel zum Hinweis */
  names: string[];
  /** Termin (ISO) */
  at: string | null;
  count: number | null;
  link: string | null;
}
export interface PrepCheckDto {
  plan: { id: string; title: string } | null;
  items: PrepItemDto[];
}
