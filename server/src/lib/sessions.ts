import type { Request, Response } from 'express';
import type { AuthSession, User } from '@prisma/client';
import type { AuthSessionDto } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { setAuthCookie, signToken } from './auth';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { logger } from './logger';
import { notifyUsers } from './notifications';
import { mailEnabled, publicBaseUrl, sendMail } from './mailer';
import { closeClients } from './events';

/** Letzten Zugriff höchstens alle 5 Minuten speichern */
const TOUCH_MS = 5 * 60_000;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** angemeldetes Gerät dieser Anfrage */
      sessionId?: string;
    }
  }
}

/** Neues angemeldetes Gerät anlegen und das Anmelde-Cookie setzen; bei echter Anmeldung ggf. Hinweis auf neues Gerät */
export async function startSession(req: Request, res: Response, user: Pick<User, 'id' | 'tokenVersion'>, opts: { login?: boolean } = {}) {
  const session = await prisma.authSession.create({ data: { userId: user.id, userAgent: (req.get('user-agent') ?? '').slice(0, 400), ip: (req.ip ?? '').slice(0, 64) } });
  setAuthCookie(req, res, signToken(user.id, user.tokenVersion, session.id));
  req.sessionId = session.id;
  if (opts.login) await checkNewDevice(req, user.id, session).catch((err) => logger.warn(`Geräte-Hinweis fehlgeschlagen: ${(err as Error).message}`));
  return session;
}

// ---------------------------------------------------------------- Hinweis bei neuem Gerät

const MAX_KNOWN = 30;
const REVOKE_TTL_MS = 7 * 24 * 3600_000;
const sign = (payload: string) => createHmac('sha256', `${config.jwtSecret}:revoke-session`).update(payload).digest('base64url');

/** Link-Token zum Abmelden genau dieses Geräts (ohne Anmeldung nutzbar, 7 Tage gültig) */
export function revokeToken(sessionId: string, userId: string) {
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, uid: userId, exp: Date.now() + REVOKE_TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function readRevokeToken(token: string): { sid: string; uid: string } | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (expected.length !== sig.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const v = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sid: string; uid: string; exp: number };
    return v.exp > Date.now() ? { sid: v.sid, uid: v.uid } : null;
  } catch {
    return null;
  }
}

/** Unbekanntes Gerät (Browser + System)? → Benachrichtigung und, wenn möglich, E-Mail mit Abmelde-Link */
async function checkNewDevice(req: Request, userId: string, session: AuthSession) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, email: true, language: true, knownDevices: true } });
  if (!user) return;
  const d = describeAgent(session.userAgent);
  const fp = `${d.browser}|${d.os}`;
  let known: string[] = [];
  try {
    known = JSON.parse(user.knownDevices) as string[];
  } catch {
    known = [];
  }
  if (known.includes(fp)) return;
  await prisma.user.update({ where: { id: userId }, data: { knownDevices: JSON.stringify([fp, ...known].slice(0, MAX_KNOWN)) } });
  // allererste Anmeldung: nur merken
  if (known.length === 0) return;
  const en = user.language === 'en';
  const device = [d.browser, d.os].filter(Boolean).join(en ? ' on ' : ' auf ') || (en ? 'unknown device' : 'unbekanntes Gerät');
  const time = new Date().toLocaleString(en ? 'en-GB' : 'de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: process.env.TZ || 'Europe/Berlin' });
  await notifyUsers([userId], 'new_login', { device, ip: session.ip, time, link: '/account' });
  if (user.email && mailEnabled()) {
    const link = `${publicBaseUrl(req)}/revoke-session?token=${revokeToken(session.id, userId)}`;
    const text = en
      ? `Hello ${user.username},\n\nyour Zauberbuch account was just signed in on a new device:\n\n${device}\n${time}\nIP address: ${session.ip}\n\nIf that was you, there is nothing to do.\n\nIf it wasn't you, sign out this device right away and then change your password:\n\n${link}\n\n(The link works for 7 days.)`
      : `Hallo ${user.username},\n\ndein Zauberbuch-Konto wurde gerade auf einem neuen Gerät angemeldet:\n\n${device}\n${time}\nIP-Adresse: ${session.ip}\n\nWenn du das warst, ist nichts zu tun.\n\nWarst du es nicht, melde das Gerät sofort ab und ändere danach dein Passwort:\n\n${link}\n\n(Der Link ist 7 Tage gültig.)`;
    void sendMail(user.email, en ? 'New sign-in to Zauberbuch' : 'Neue Anmeldung bei Zauberbuch', text).catch((err) => logger.error(`Geräte-Hinweis per E-Mail fehlgeschlagen: ${(err as Error).message}`));
  }
}

/** Zugriff vermerken (gedrosselt) */
export function touchSession(req: Request, s: Pick<AuthSession, 'id' | 'lastSeenAt' | 'ip'>) {
  const ip = (req.ip ?? '').slice(0, 64);
  if (Date.now() - s.lastSeenAt.getTime() < TOUCH_MS && ip === s.ip) return;
  prisma.authSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date(), ip } }).catch(() => undefined);
}

/** Alle Geräte eines Benutzers abmelden (z. B. nach Passwortänderung), optional bis auf eines */
export async function endSessions(userId: string, exceptId?: string) {
  const r = await prisma.authSession.deleteMany({ where: { userId, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  closeClients(userId, { keep: exceptId });
  return r;
}

/** Abgelaufene Einträge entfernen (älter als die Cookie-Laufzeit) */
export const pruneSessions = (userId: string) => prisma.authSession.deleteMany({ where: { userId, lastSeenAt: { lt: new Date(Date.now() - config.cookieMaxAgeMs) } } });

/** Browser und Betriebssystem grob aus dem User-Agent */
export function describeAgent(ua: string): { browser: string; os: string; mobile: boolean } {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS/.test(ua)
        ? 'Firefox'
        : /SamsungBrowser/.test(ua)
          ? 'Samsung Internet'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : '';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { browser, os, mobile: /Mobile|iPhone|Android/.test(ua) };
}

export const toSessionDto = (s: AuthSession, currentId: string | undefined): AuthSessionDto => ({
  id: s.id,
  ...describeAgent(s.userAgent),
  ip: s.ip,
  createdAt: s.createdAt.toISOString(),
  lastSeenAt: s.lastSeenAt.toISOString(),
  current: s.id === currentId,
});
