import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Secret, TOTP } from 'otpauth';
import QRCode from 'qrcode';
import { config } from '../config';

/**
 * Zwei-Faktor-Anmeldung mit Authenticator-App (TOTP, RFC 6238: 6 Ziffern, 30 Sekunden) und Wiederherstellungscodes.
 */
const totpFor = (username: string, secret: string) => new TOTP({ issuer: 'Zauberbuch', label: username, algorithm: 'SHA1', digits: 6, period: 30, secret: Secret.fromBase32(secret) });

export const newTotpSecret = () => new Secret({ size: 20 }).base32;

export async function totpSetupData(username: string, secret: string) {
  const uri = totpFor(username, secret).toString();
  return { uri, secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }) };
}

// Bereits benutzte Codes (je Benutzer) kurz merken: derselbe Code darf nicht zweimal anmelden
const used = new Map<string, number>();

/** Code der App prüfen (±1 Zeitfenster für ungenaue Uhren) */
export function verifyTotp(userId: string, username: string, secret: string, code: string): boolean {
  const token = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(token)) return false;
  const delta = totpFor(username, secret).validate({ token, window: 1 });
  if (delta === null) return false;
  const key = `${userId}:${token}`;
  const now = Date.now();
  for (const [k, until] of used) if (until < now) used.delete(k);
  if (used.has(key)) return false;
  used.set(key, now + 120_000);
  return true;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** 10 Wiederherstellungscodes („abcd-efgh“); gespeichert werden nur ihre Hashes */
export function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const bytes = randomBytes(8);
    const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
  return { codes, stored: JSON.stringify(codes.map((c) => sha256(c))) };
}

/** Wiederherstellungscode prüfen; liefert die verbleibenden Hashes (ohne den benutzten) oder null */
export function useRecoveryCode(stored: string, code: string): string | null {
  const normalized = code.trim().toLowerCase().replace(/\s+/g, '');
  const withDash = /^[a-z0-9]{8}$/.test(normalized) ? `${normalized.slice(0, 4)}-${normalized.slice(4)}` : normalized;
  let list: string[] = [];
  try {
    list = JSON.parse(stored);
  } catch {
    return null;
  }
  const h = Buffer.from(sha256(withDash));
  const idx = list.findIndex((x) => x.length === h.length && timingSafeEqual(Buffer.from(x), h));
  if (idx === -1) return null;
  list.splice(idx, 1);
  return JSON.stringify(list);
}

export const recoveryCodesLeft = (stored: string) => {
  try {
    return (JSON.parse(stored) as unknown[]).length;
  } catch {
    return 0;
  }
};

// Ticket zwischen Passwort und Code: eigener Schlüssel, damit es nie als Anmelde-Token gilt
const ticketSecret = () => createHash('sha256').update(`${config.jwtSecret}:second-factor`).digest('hex');

export const signLoginTicket = (userId: string, tokenVersion: number) => jwt.sign({ sub: userId, tv: tokenVersion }, ticketSecret(), { expiresIn: '5m', algorithm: 'HS256' });

export function verifyLoginTicket(ticket: string): { sub: string; tv: number } | null {
  try {
    const p = jwt.verify(ticket, ticketSecret(), { algorithms: ['HS256'] });
    return typeof p === 'object' && typeof p.sub === 'string' && typeof p.tv === 'number' ? { sub: p.sub, tv: p.tv } : null;
  } catch {
    return null;
  }
}
