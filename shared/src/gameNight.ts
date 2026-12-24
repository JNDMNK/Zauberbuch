import { z } from 'zod';
import type { RsvpStatus } from './series';

/**
 * Spielabend: Der DM startet ihn mit einem Knopf – Anwesenheit abhaken, letzter Rückblick auf die Tisch-Anzeige, erster
 * offener Schritt im Ablauf. Beginn, Ende und Anwesende sind die Grundlage für den Sitzungsbericht.
 */
const userIds = z.array(z.string().min(1).max(64)).max(1000);
export const gameNightStartSchema = z.object({
  title: z.string().trim().max(120).default(''),
  present: userIds.default([]),
  /** letzten Sitzungsbericht auf der Tisch-Anzeige zeigen */
  showRecap: z.boolean().default(false),
  /** Ablauf, der auf den ersten offenen Schritt gestellt wird */
  planId: z.string().min(1).max(64).nullable().default(null),
});
export type GameNightStartInput = z.input<typeof gameNightStartSchema>;
export const gameNightUpdateSchema = z.object({ present: userIds });

/** So lange gilt ein vergessener (nicht beendeter) Spielabend als laufend */
export const GAME_NIGHT_MAX_HOURS = 16;

export interface GameNightDto {
  id: string;
  storyId: string;
  title: string;
  startedAt: string;
  endedAt: string | null;
  present: { userId: string; username: string }[];
}

/** Vorschlag für den Start: Titel und Zusagen aus dem heutigen Termin, letzter Bericht, Abläufe */
export interface GameNightPrepareDto {
  title: string;
  members: { userId: string; username: string; role: 'player' | 'dm'; characters: string[]; rsvp: RsvpStatus | null; present: boolean }[];
  recap: { id: string; title: string; date: string; text: string } | null;
  plans: { id: string; title: string; open: number; total: number }[];
}

/** Überschrift des Erzählteils im Sitzungsbericht (deutsch und englisch) */
const STORY_HEADING = /^##\s+(Was geschah|What happened)\s*$/i;

/**
 * Rückblick für die Tisch-Anzeige: aus einem Sitzungsbericht nur den Erzählteil („Was geschah“), sonst den ganzen Text.
 * Bilder fallen weg – sie sind ohne Anmeldung nicht abrufbar.
 */
export function recapForDisplay(body: string): string {
  const clean = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
  const lines = body.split('\n');
  const start = lines.findIndex((l) => STORY_HEADING.test(l.trim()));
  if (start < 0) return clean(body);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##?\s/.test(l));
  const text = clean((end < 0 ? rest : rest.slice(0, end)).join('\n'));
  // nur der unausgefüllte Platzhalter (_Hier …_): dann lieber die Fakten zeigen
  return !text || /^_[^_]*…_$/.test(text) ? clean([...lines.slice(0, start), ...(end < 0 ? [] : rest.slice(end))].join('\n')) : text;
}
