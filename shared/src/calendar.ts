import { z } from 'zod';

/**
 * Kampagnenkalender: Spielwelt-Datum je Geschichte mit eigenen Monaten und Wochentagen, Zeit vergehen lassen,
 * Ereignisse (einmalig oder jährlich). Monate und Tage werden ab 0 gezählt (month 0 = erster Monat, day 1 = erster Tag).
 */
export const calendarConfigSchema = z.object({
  months: z
    .array(z.object({ name: z.string().trim().min(1).max(40), days: z.number().int().min(1).max(100) }))
    .min(1)
    .max(24),
  weekdays: z.array(z.string().trim().min(1).max(30)).max(14).default([]),
  /** Zusatz hinter dem Jahr, z. B. „NR“ oder „nach dem Fall“ */
  yearSuffix: z.string().trim().max(40).default(''),
});
export type CalendarConfig = z.output<typeof calendarConfigSchema>;

export interface GameDate {
  year: number;
  month: number;
  day: number;
  hour: number;
}

export const gameDateSchema = z.object({
  year: z.number().int().min(-100000).max(100000),
  month: z.number().int().min(0).max(23),
  day: z.number().int().min(1).max(100),
  hour: z.number().int().min(0).max(23).default(8),
});

export const CALENDAR_PRESETS: Record<'simple' | 'gregorian', CalendarConfig> = {
  simple: {
    months: Array.from({ length: 12 }, (_, i) => ({ name: `${i + 1}. Monat`, days: 30 })),
    weekdays: ['Erstag', 'Zweitag', 'Drittag', 'Viertag', 'Fünftag', 'Sechstag', 'Ruhetag'],
    yearSuffix: '',
  },
  gregorian: {
    months: [
      ['Januar', 31], ['Februar', 28], ['März', 31], ['April', 30], ['Mai', 31], ['Juni', 30],
      ['Juli', 31], ['August', 31], ['September', 30], ['Oktober', 31], ['November', 30], ['Dezember', 31],
    ].map(([name, days]) => ({ name: name as string, days: days as number })),
    weekdays: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
    yearSuffix: '',
  },
};

export const daysInYear = (c: CalendarConfig) => c.months.reduce((n, m) => n + m.days, 0);

/** Datum gültig machen (Monat/Tag begrenzen, falls der Kalender geändert wurde) */
export function clampDate(c: CalendarConfig, d: GameDate): GameDate {
  const month = Math.min(Math.max(0, d.month), c.months.length - 1);
  return { year: d.year, month, day: Math.min(Math.max(1, d.day), c.months[month].days), hour: Math.min(23, Math.max(0, d.hour)) };
}

/** Fortlaufende Tageszahl (Jahr 0, erster Tag = 0) – für Wochentage und Abstände */
export function dayNumber(c: CalendarConfig, d: GameDate): number {
  const before = c.months.slice(0, d.month).reduce((n, m) => n + m.days, 0);
  return d.year * daysInYear(c) + before + (d.day - 1);
}

export function fromDayNumber(c: CalendarConfig, n: number, hour = 0): GameDate {
  const len = daysInYear(c);
  const year = Math.floor(n / len);
  let rest = n - year * len;
  let month = 0;
  while (rest >= c.months[month].days) {
    rest -= c.months[month].days;
    month++;
  }
  return { year, month, day: rest + 1, hour };
}

/** Stunden vergehen lassen (auch über Monats- und Jahresgrenzen) */
export function addHours(c: CalendarConfig, d: GameDate, hours: number): GameDate {
  const total = dayNumber(c, d) * 24 + d.hour + hours;
  const days = Math.floor(total / 24);
  return fromDayNumber(c, days, total - days * 24);
}

export const weekdayOf = (c: CalendarConfig, d: GameDate) => (c.weekdays.length ? c.weekdays[((dayNumber(c, d) % c.weekdays.length) + c.weekdays.length) % c.weekdays.length] : '');

/** „15. Nachtwind 1492 NR“ */
export const formatGameDate = (c: CalendarConfig, d: GameDate) => `${d.day}. ${c.months[d.month]?.name ?? '?'} ${d.year}${c.yearSuffix ? ` ${c.yearSuffix}` : ''}`;

export const calendarEventSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().max(5000).optional().default(''),
  year: z.number().int().min(-100000).max(100000),
  month: z.number().int().min(0).max(23),
  day: z.number().int().min(1).max(100),
  /** jedes Jahr am selben Tag (z. B. Feiertage) */
  yearly: z.boolean().optional().default(false),
  /** für Spieler sichtbar (sonst nur DM) */
  public: z.boolean().optional().default(true),
  kind: z.enum(['holiday', 'quest', 'deadline', 'other']).optional().default('other'),
});
export type CalendarEventInput = z.input<typeof calendarEventSchema>;

export interface CalendarEventDto {
  id: string;
  title: string;
  description: string;
  year: number;
  month: number;
  day: number;
  yearly: boolean;
  public: boolean;
  kind: 'holiday' | 'quest' | 'deadline' | 'other';
  /** Frist aus der Quest-Übersicht (nur lesbar, öffnet die Quest) */
  questId?: string;
}

export interface CalendarDto {
  config: CalendarConfig;
  now: GameDate;
  events: CalendarEventDto[];
  canManage: boolean;
  /** nach einer Zeitänderung (DM): dadurch beendete Effekte */
  endedEffects?: { character: string; name: string; hidden: boolean }[];
}

/** Nächstes Vorkommen eines Ereignisses ab heute (Tageszahl) oder null, wenn vorbei */
export function nextOccurrence(c: CalendarConfig, e: Pick<CalendarEventDto, 'year' | 'month' | 'day' | 'yearly'>, now: GameDate): number | null {
  const today = dayNumber(c, now);
  if (!e.yearly) {
    const n = dayNumber(c, clampDate(c, { ...e, hour: 0 }));
    return n >= today ? n : null;
  }
  for (const year of [now.year, now.year + 1]) {
    const n = dayNumber(c, clampDate(c, { year, month: e.month, day: e.day, hour: 0 }));
    if (n >= today) return n;
  }
  return null;
}

/** Fällt das Ereignis auf diesen Tag? */
export const eventOn = (e: Pick<CalendarEventDto, 'year' | 'month' | 'day' | 'yearly'>, d: Pick<GameDate, 'year' | 'month' | 'day'>) => e.month === d.month && e.day === d.day && (e.yearly || e.year === d.year);
