import type { Request } from 'express';
import type { User } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from './prisma';
import { publicBaseUrl, sendMail } from './mailer';

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/** Einladungslink (7 Tage) erzeugen und per E-Mail schicken; ältere Einladungen werden ungültig */
export async function sendInvite(req: Request, user: Pick<User, 'id' | 'username' | 'email' | 'language'>, by: string, storyNames: string[] = []) {
  if (!user.email) throw new Error('no_email');
  const token = randomBytes(32).toString('base64url');
  await prisma.passwordReset.deleteMany({ where: { userId: user.id, kind: 'invite' } });
  await prisma.passwordReset.create({ data: { userId: user.id, kind: 'invite', tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS) } });
  const base = publicBaseUrl(req);
  const link = `${base}/reset-password?token=${token}&invite=1`;
  const en = user.language === 'en';
  const list = storyNames.map((n) => `„${n}“`).join(', ');
  const storyLine = storyNames.length ? (en ? `You are already part of: ${list.replace(/„|“/g, '"')}.\n\n` : `Du bist schon dabei in: ${list}.\n\n`) : '';
  const text = en
    ? `Hello ${user.username},\n\n${by} has invited you to Zauberbuch, the D&D spell library and campaign board of your group.\n\n${storyLine}Choose your password with this link (valid for 7 days):\n\n${link}\n\nYour username: ${user.username}\nAfterwards you can sign in at ${base}.`
    : `Hallo ${user.username},\n\n${by} hat dich zu Zauberbuch eingeladen – der D&D-Zauberbibliothek und Infotafel eurer Runde.\n\n${storyLine}Lege mit diesem Link dein Passwort fest (7 Tage gültig):\n\n${link}\n\nDein Benutzername: ${user.username}\nDanach meldest du dich unter ${base} an.`;
  await sendMail(user.email, en ? 'Your invitation to Zauberbuch' : 'Deine Einladung zu Zauberbuch', text);
}
