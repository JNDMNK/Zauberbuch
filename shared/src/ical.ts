/**
 * Kalender-Abo (iCal, RFC 5545): geheimer Link je Benutzer und Geschichte, den Kalender-Apps regelmäßig abrufen.
 * Enthält feste Spielabende (Ortszeit, „schwebend“), abgesagte Termine als CANCELLED und festgelegte Terminabstimmungen.
 */
export interface IcsEvent {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  /** feste Zeit (UTC) … */
  start?: Date;
  /** … oder Ortszeit ohne Zeitzone: YYYY-MM-DD und HH:MM */
  localDate?: string;
  localTime?: string;
  durationMinutes: number;
  cancelled?: boolean;
}

export interface CalendarFeedDto {
  /** Pfad des Abos (relativ, mit führendem /), null = noch keins angelegt */
  path: string | null;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Zeilen länger als 75 Oktette falten (Fortsetzung mit Leerzeichen) */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');
const utcStamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** Ortszeit + Minuten, ohne Zeitzone (für DTEND bei schwebenden Zeiten) */
function localStamp(date: string, time: string, addMinutes = 0): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hh || 0, (mm || 0) + addMinutes));
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00`;
}

export function buildIcs(calName: string, events: IcsEvent[], now: Date = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zauberbuch//Spielabende//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(calName)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${utcStamp(now)}`);
    if (e.start) {
      lines.push(`DTSTART:${utcStamp(e.start)}`, `DTEND:${utcStamp(new Date(e.start.getTime() + e.durationMinutes * 60_000))}`);
    } else if (e.localDate) {
      lines.push(`DTSTART:${localStamp(e.localDate, e.localTime ?? '00:00')}`, `DTEND:${localStamp(e.localDate, e.localTime ?? '00:00', e.durationMinutes)}`);
    }
    lines.push(`SUMMARY:${esc(e.cancelled ? `✗ ${e.title}` : e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    lines.push(`STATUS:${e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
