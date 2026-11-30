import type { Request, Response } from 'express';
import type { AuthSession, User } from '@prisma/client';
import type { AuthSessionDto } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { setAuthCookie, signToken } from './auth';
import { config } from '../config';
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

/** Neues angemeldetes Gerät anlegen und das Anmelde-Cookie setzen */
export async function startSession(req: Request, res: Response, user: Pick<User, 'id' | 'tokenVersion'>) {
  const session = await prisma.authSession.create({ data: { userId: user.id, userAgent: (req.get('user-agent') ?? '').slice(0, 400), ip: (req.ip ?? '').slice(0, 64) } });
  setAuthCookie(req, res, signToken(user.id, user.tokenVersion, session.id));
  req.sessionId = session.id;
  return session;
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
