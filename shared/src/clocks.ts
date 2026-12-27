import { z } from 'zod';

/** Fortschrittsuhren: Kreis mit 2 bis 12 Abschnitten, z. B. „Ritual: 3 von 6“ oder zwei Uhren für eine Verfolgungsjagd */
export const CLOCK_MIN = 2;
export const CLOCK_MAX = 12;
export const MAX_CLOCKS = 30;
/** Bedeutung (Farbe): Gefahr rot, Fortschritt der Gruppe grün, neutral gelb */
export const CLOCK_TONES = ['danger', 'progress', 'neutral'] as const;
export type ClockTone = (typeof CLOCK_TONES)[number];
/** auf der Tisch-Anzeige: aus, klein am Rand oder groß über dem ganzen Bild */
export const CLOCK_TV = ['off', 'edge', 'large'] as const;
export type ClockTv = (typeof CLOCK_TV)[number];

export const clockInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  segments: z.number().int().min(CLOCK_MIN).max(CLOCK_MAX).default(6),
  filled: z.number().int().min(0).max(CLOCK_MAX).default(0),
  tone: z.enum(CLOCK_TONES).default('danger'),
  /** nur für den DM, z. B. was passiert, wenn die Uhr voll ist */
  note: z.string().trim().max(500).default(''),
  visible: z.boolean().default(false),
  tv: z.enum(CLOCK_TV).default('off'),
});
export type ClockInput = z.input<typeof clockInputSchema>;

/** weiter- oder zurückstellen; zählt vom gespeicherten Stand aus, damit zwei schnelle Klicks beide gelten */
export const clockTickSchema = z.object({ delta: z.number().int().min(-CLOCK_MAX).max(CLOCK_MAX) });

/** was auf dem Fernseher erscheint, sehen auch die Spieler; was für sie verborgen wird, verschwindet dort */
export function clockVisibility(now: { visible: boolean; tv: ClockTv }, patch: { visible?: boolean; tv?: ClockTv }): { visible: boolean; tv: ClockTv } {
  if (patch.tv && patch.tv !== 'off') return { visible: true, tv: patch.tv };
  if (patch.visible === false) return { visible: false, tv: 'off' };
  return { visible: patch.visible ?? now.visible, tv: patch.tv ?? now.tv };
}

/** Uhr, wie Spieler und Tisch-Anzeige sie sehen */
export interface ClockFaceDto {
  id: string;
  name: string;
  segments: number;
  filled: number;
  tone: ClockTone;
  tv: ClockTv;
}
export interface ClockDto extends ClockFaceDto {
  visible: boolean;
  /** null für Spieler */
  note: string | null;
}
