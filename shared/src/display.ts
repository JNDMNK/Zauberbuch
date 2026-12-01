import { z } from 'zod';
import type { EncounterDto } from './combat';
import type { StoryMapDto } from './maps';

/**
 * Tisch-Anzeige: ein Bildschirm am Spieltisch (z. B. TV), der über einen geheimen Link ohne Anmeldung zeigt, was der
 * DM dorthin schickt – Karte (Sicht der Gruppe), Kampf, Handout oder ein Wartebild.
 */
export const DISPLAY_KINDS = ['idle', 'map', 'combat', 'handout', 'board'] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];

export const displayStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idle') }),
  z.object({ kind: z.literal('map'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('combat'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('handout'), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('board'), id: z.string().min(1).max(64) }),
]);
export type DisplayState = z.infer<typeof displayStateSchema>;

/** Einstellungen für den DM */
export interface DisplaySettingsDto {
  /** Pfad der Tisch-Anzeige (null = kein Link) */
  path: string | null;
  state: DisplayState;
}

/** Was die Tisch-Anzeige lädt */
export interface DisplayDto {
  storyName: string;
  state: DisplayState;
  map: StoryMapDto | null;
  encounter: EncounterDto | null;
  handout: { id: string; title: string; body: string; imageUrl: string | null } | null;
  /** schwarzes Brett mit seinen Zetteln (wie Spieler es sehen) */
  board: { id: string; name: string; description: string; open: boolean; quests: { id: string; title: string; description: string; giver: string; reward: string; participants: string[] }[] } | null;
}
