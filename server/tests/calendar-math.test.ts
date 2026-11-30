import { describe, expect, it } from 'vitest';
import { CALENDAR_PRESETS, addHours, dayNumber, formatGameDate, fromDayNumber, nextOccurrence, weekdayOf } from '@zauberbuch/shared';

const c = { ...CALENDAR_PRESETS.simple, yearSuffix: 'NR' };

describe('Kalender-Rechnung', () => {
  it('Stunden über Tages-, Monats- und Jahresgrenzen', () => {
    expect(addHours(c, { year: 1492, month: 0, day: 30, hour: 20 }, 8)).toEqual({ year: 1492, month: 1, day: 1, hour: 4 });
    expect(addHours(c, { year: 1492, month: 11, day: 30, hour: 23 }, 1)).toEqual({ year: 1493, month: 0, day: 1, hour: 0 });
    expect(addHours(c, { year: 1492, month: 2, day: 5, hour: 10 }, 24 * 7)).toEqual({ year: 1492, month: 2, day: 12, hour: 10 });
    expect(addHours(c, { year: 1492, month: 0, day: 1, hour: 2 }, -3)).toEqual({ year: 1491, month: 11, day: 30, hour: 23 });
  });
  it('Tageszahl, Wochentag, Formatierung, nächstes Vorkommen', () => {
    const d = { year: 1492, month: 4, day: 17, hour: 0 };
    expect(fromDayNumber(c, dayNumber(c, d))).toEqual(d);
    expect(weekdayOf(c, d)).toBe(c.weekdays[dayNumber(c, d) % 7]);
    expect(formatGameDate(c, d)).toBe('17. 5. Monat 1492 NR');
    const now = { year: 1492, month: 4, day: 17, hour: 9 };
    expect(nextOccurrence(c, { year: 1492, month: 4, day: 20, yearly: false }, now)! - dayNumber(c, now)).toBe(3);
    expect(nextOccurrence(c, { year: 1492, month: 4, day: 10, yearly: false }, now)).toBeNull();
    expect(nextOccurrence(c, { year: 1300, month: 4, day: 10, yearly: true }, now)! - dayNumber(c, now)).toBe(360 - 7);
  });
});
