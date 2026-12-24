import { z } from 'zod';
import { patchSchema } from './patch';

/**
 * Spielabend-Serien: feste Termine wie „jeden 2. Freitag um 19 Uhr“ mit Zu-/Absage je Termin und Erinnerung am Vortag.
 * Datumsangaben als Kalendertag (YYYY-MM-DD) und Uhrzeit (HH:MM) in der Ortszeit der Gruppe.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const RSVP_STATUSES = ['yes', 'maybe', 'no'] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const seriesInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  /** erster Termin; der Wochentag ergibt sich daraus */
  startDate: day,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  intervalWeeks: z.number().int().min(1).max(8).default(1),
  location: z.string().trim().max(120).default(''),
  active: z.boolean().default(true),
});
export const seriesUpdateSchema = patchSchema(seriesInputSchema);
export const seriesRsvpSchema = z.object({ date: day, status: z.enum(RSVP_STATUSES), note: z.string().trim().max(120).default('') });
export const seriesSkipSchema = z.object({ date: day, skipped: z.boolean() });

export interface SeriesOccurrenceDto {
  date: string;
  skipped: boolean;
  rsvps: { userId: string; username: string; status: RsvpStatus; note: string }[];
  mine: RsvpStatus | null;
}
export interface SeriesDto {
  id: string;
  title: string;
  startDate: string;
  time: string;
  intervalWeeks: number;
  location: string;
  active: boolean;
  next: SeriesOccurrenceDto[];
  /** Mitglieder der Geschichte (für „noch offen“) */
  members: { userId: string; username: string }[];
}

const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** die nächsten `count` Termine ab `from` (einschließlich heute) */
export function seriesDates(startDate: string, intervalWeeks: number, count: number, from: Date = new Date()): string[] {
  const start = fromDay(startDate);
  const today = fromDay(toDay(from));
  const step = intervalWeeks * 7;
  const diffDays = Math.round((today.getTime() - start.getTime()) / 86_400_000);
  let k = diffDays <= 0 ? 0 : Math.ceil(diffDays / step);
  const out: string[] = [];
  while (out.length < count) {
    const d = new Date(start);
    d.setDate(start.getDate() + k * step);
    out.push(toDay(d));
    k++;
  }
  return out;
}
