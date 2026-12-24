import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { loginSecondFactorSchema, totpDisableSchema, totpEnableSchema, avatarSchema, changeEmailSchema, changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema, updateMeSchema } from '@zauberbuch/shared';
import { createHash, randomBytes } from 'node:crypto';
import { mailEnabled, publicBaseUrl, sendMail } from '../lib/mailer';
import { newRecoveryCodes, newTotpSecret, recoveryCodesLeft, signLoginTicket, totpSetupData, useRecoveryCode, verifyLoginTicket, verifyTotp } from '../lib/twoFactor';
import { logger } from '../lib/logger';
import { config } from '../config';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { clearAuthCookie, hashPassword, verifyPassword } from '../lib/auth';
import { closeClients } from '../lib/events';
import { endSessions, pruneSessions, readRevokeToken, startSession, toSessionDto } from '../lib/sessions';
import { badRequest, conflict, HttpError, notFound, unauthorized } from '../lib/errors';
import { toUserDto } from '../lib/users';
import { requireAuth } from '../middleware/auth';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: config.authRateLimitWindowMs,
  limit: config.authRateLimitMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new HttpError(429, 'too_many_requests', 'Too many attempts, please try again later')),
});

// Dummy-Hash, damit Login-Antwortzeiten nicht verraten, ob ein Benutzer existiert
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword('zauberbuch-dummy-password'));

authRouter.post('/login', authLimiter, async (req, res) => {
  const input = validate(loginSchema, req.body);
  const identifier = input.identifier;
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: identifier }, { email: identifier.toLowerCase() }] },
  });
  const valid = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
  if (!user || !valid) throw unauthorized('invalid_credentials', 'Invalid username or password');
  // Zwei-Faktor-Anmeldung: erst nach dem Code anmelden
  if (user.totpEnabled) return void res.json({ twoFactor: true, ticket: signLoginTicket(user.id, user.tokenVersion) });
  await startSession(req, res, user, { login: true });
  res.json({ user: toUserDto(user) });
});

/** Zweiter Schritt: Code der App oder Wiederherstellungscode */
authRouter.post('/login/2fa', authLimiter, async (req, res) => {
  const { ticket, code } = validate(loginSecondFactorSchema, req.body);
  const t = verifyLoginTicket(ticket);
  const user = t ? await prisma.user.findUnique({ where: { id: t.sub } }) : null;
  if (!t || !user || user.tokenVersion !== t.tv || !user.totpEnabled || !user.totpSecret) throw unauthorized('login_expired', 'Please sign in again');
  if (!verifyTotp(user.id, user.username, user.totpSecret, code)) {
    const rest = useRecoveryCode(user.recoveryCodes, code);
    if (rest === null) throw unauthorized('invalid_code', 'Invalid code');
    await prisma.user.update({ where: { id: user.id }, data: { recoveryCodes: rest } });
  }
  await startSession(req, res, user, { login: true });
  res.json({ user: toUserDto(user) });
});

authRouter.post('/logout', async (req, res) => {
  if (req.sessionId) await prisma.authSession.deleteMany({ where: { id: req.sessionId } });
  clearAuthCookie(req, res);
  res.status(204).end();
});

authRouter.get('/me', (req, res) => {
  res.json({ user: req.user ? toUserDto(req.user) : null });
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const input = validate(updateMeSchema, req.body);
  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data: { language: input.language },
  });
  res.json({ user: toUserDto(user) });
});

/** Eigenes Profilbild setzen bzw. entfernen (avatar: null) */
authRouter.put('/me/avatar', requireAuth, async (req, res) => {
  const { avatar } = validate(avatarSchema, req.body);
  const me = req.user!.id;
  const user = avatar
    ? await prisma.user.update({ where: { id: me }, data: { avatarUpdatedAt: new Date(), avatar: { upsert: { create: { data: avatar }, update: { data: avatar } } } } })
    : await prisma.user.update({ where: { id: me }, data: { avatarUpdatedAt: null, avatar: { delete: (await prisma.userAvatar.count({ where: { userId: me } })) > 0 } } });
  res.json({ user: toUserDto(user) });
});

authRouter.post('/password', requireAuth, authLimiter, async (req, res) => {
  const input = validate(changePasswordSchema, req.body);
  const current = req.user!;
  if (!(await verifyPassword(input.currentPassword, current.passwordHash))) {
    throw badRequest('wrong_password', 'Current password is incorrect');
  }
  const user = await prisma.user.update({
    where: { id: current.id },
    data: { passwordHash: await hashPassword(input.newPassword), tokenVersion: { increment: 1 } },
  });
  // Neues Token ausstellen – alle anderen Geräte werden abgemeldet
  await endSessions(user.id);
  await startSession(req, res, user);
  res.json({ user: toUserDto(user) });
});

// ---------------------------------------------------------------- Angemeldete Geräte

authRouter.get('/sessions', requireAuth, async (req, res) => {
  await pruneSessions(req.user!.id);
  const sessions = await prisma.authSession.findMany({ where: { userId: req.user!.id }, orderBy: { lastSeenAt: 'desc' } });
  res.json({ sessions: sessions.map((s) => toSessionDto(s, req.sessionId)) });
});

/** Einzelnes Gerät abmelden (auch das eigene) */
authRouter.delete('/sessions/:id', requireAuth, async (req, res) => {
  const { count } = await prisma.authSession.deleteMany({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!count) throw notFound();
  closeClients(req.user!.id, { sessionId: String(req.params.id) });
  if (req.params.id === req.sessionId) clearAuthCookie(req, res);
  res.status(204).end();
});

/** Abmelde-Link aus der E-Mail „Neue Anmeldung“: meldet genau dieses Gerät ab (ohne Anmeldung) */
authRouter.post('/sessions/revoke-link', authLimiter, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const t = readRevokeToken(token);
  if (!t) throw badRequest('revoke_invalid', 'This link is invalid or has expired');
  const { count } = await prisma.authSession.deleteMany({ where: { id: t.sid, userId: t.uid } });
  if (count) {
    closeClients(t.uid, { sessionId: t.sid });
    logger.info(`Gerät über Abmelde-Link abgemeldet (Benutzer ${t.uid})`);
  }
  res.json({ ended: count > 0 });
});

/** Überall abmelden – außer auf diesem Gerät */
authRouter.post('/sessions/revoke-others', requireAuth, async (req, res) => {
  const { count } = await endSessions(req.user!.id, req.sessionId);
  res.json({ ended: count });
});

// ---------------------------------------------------------------- Passwort vergessen (E-Mail)

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const RESET_TTL_MS = 60 * 60 * 1000;

/**
 * Link zum Zurücksetzen per E-Mail anfordern. Antwortet immer gleich (204), damit nicht erkennbar ist, ob es den
 * Benutzer gibt oder ob eine E-Mail-Adresse hinterlegt ist.
 */
authRouter.post('/forgot', authLimiter, async (req, res) => {
  if (!mailEnabled()) throw badRequest('mail_disabled', 'E-mail is not configured on this server');
  const { identifier } = validate(forgotPasswordSchema, req.body);
  const user = await prisma.user.findFirst({ where: { OR: [{ username: identifier }, { email: identifier.toLowerCase() }] } });
  if (user?.email) {
    const token = randomBytes(32).toString('base64url');
    await prisma.passwordReset.deleteMany({ where: { userId: user.id, OR: [{ usedAt: { not: null } }, { expiresAt: { lt: new Date() } }] } });
    await prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
    const link = `${publicBaseUrl(req)}/reset-password?token=${token}`;
    const en = user.language === 'en';
    const text = en
      ? `Hello ${user.username},\n\nsomeone (hopefully you) asked to reset your Zauberbuch password. Use this link within one hour:\n\n${link}\n\nIf you didn't ask for this, just ignore this e-mail – your password stays the same.`
      : `Hallo ${user.username},\n\njemand (hoffentlich du) möchte dein Zauberbuch-Passwort zurücksetzen. Der Link ist eine Stunde gültig:\n\n${link}\n\nWenn du das nicht warst, ignoriere diese E-Mail einfach – dein Passwort bleibt unverändert.`;
    // Versand im Hintergrund: gleiche Antwortzeit, egal ob es den Benutzer gibt
    void sendMail(user.email, en ? 'Reset your Zauberbuch password' : 'Zauberbuch-Passwort zurücksetzen', text).catch((err) => logger.error(`E-Mail konnte nicht verschickt werden: ${(err as Error).message}`));
  }
  res.status(204).end();
});

/** Link prüfen: Art (Zurücksetzen/Einladung) und Benutzername für die Begrüßung */
authRouter.get('/reset-info', authLimiter, async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const reset = token ? await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { select: { username: true } } } }) : null;
  if (!reset || reset.usedAt || reset.expiresAt < new Date()) throw badRequest('reset_invalid', 'This link is invalid or has expired');
  res.json({ kind: reset.kind, username: reset.user.username });
});

/** Neues Passwort mit dem Link aus der E-Mail setzen; alle Sitzungen werden abgemeldet. Einladung: direkt angemeldet */
authRouter.post('/reset', authLimiter, async (req, res) => {
  const { token, password } = validate(resetPasswordSchema, req.body);
  const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) } });
  if (!reset || reset.usedAt || reset.expiresAt < new Date()) throw badRequest('reset_invalid', 'This link is invalid or has expired');
  const [user] = await prisma.$transaction([
    prisma.user.update({ where: { id: reset.userId }, data: { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 }, invitePending: false } }),
    prisma.authSession.deleteMany({ where: { userId: reset.userId } }),
    prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
    prisma.passwordReset.deleteMany({ where: { userId: reset.userId, id: { not: reset.id } } }),
  ]);
  closeClients(user.id);
  if (reset.kind === 'invite' && !user.totpEnabled) {
    await startSession(req, res, user);
    return void res.json({ user: toUserDto(user) });
  }
  res.status(204).end();
});

/** Eigene E-Mail-Adresse ändern (für „Passwort vergessen“); aktuelles Passwort zur Bestätigung */
authRouter.put('/me/email', requireAuth, authLimiter, async (req, res) => {
  const { email, currentPassword } = validate(changeEmailSchema, req.body);
  if (!(await verifyPassword(currentPassword, req.user!.passwordHash))) throw badRequest('wrong_password', 'Current password is incorrect');
  if (email && (await prisma.user.findFirst({ where: { email, id: { not: req.user!.id } } }))) throw conflict('email_taken', 'E-mail already in use');
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: { email: email || null } });
  res.json({ user: toUserDto(user) });
});

// ---------------------------------------------------------------- Zwei-Faktor-Anmeldung (Authenticator-App)

/** Einrichten beginnen: neues Geheimnis (noch nicht aktiv) mit QR-Code */
authRouter.post('/2fa/setup', requireAuth, async (req, res) => {
  if (req.user!.totpEnabled) throw conflict('two_factor_active', 'Two-factor authentication is already active');
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: req.user!.id }, data: { totpSecret: secret } });
  res.json(await totpSetupData(req.user!.username, secret));
});

/** Mit dem ersten Code bestätigen → aktiv; liefert einmalig die Wiederherstellungscodes */
authRouter.post('/2fa/enable', requireAuth, authLimiter, async (req, res) => {
  const me = req.user!;
  const { code } = validate(totpEnableSchema, req.body);
  if (me.totpEnabled) throw conflict('two_factor_active', 'Two-factor authentication is already active');
  if (!me.totpSecret || !verifyTotp(me.id, me.username, me.totpSecret, code)) throw badRequest('invalid_code', 'Invalid code');
  const { codes, stored } = newRecoveryCodes();
  const user = await prisma.user.update({ where: { id: me.id }, data: { totpEnabled: true, recoveryCodes: stored } });
  res.json({ user: toUserDto(user), recoveryCodes: codes });
});

/** Ausschalten: aktuelles Passwort und ein Code (App oder Wiederherstellung) */
authRouter.post('/2fa/disable', requireAuth, authLimiter, async (req, res) => {
  const me = req.user!;
  const { currentPassword, code } = validate(totpDisableSchema, req.body);
  if (!(await verifyPassword(currentPassword, me.passwordHash))) throw badRequest('wrong_password', 'Current password is incorrect');
  if (!me.totpEnabled || !me.totpSecret) throw badRequest('two_factor_inactive', 'Two-factor authentication is not active');
  if (!verifyTotp(me.id, me.username, me.totpSecret, code) && useRecoveryCode(me.recoveryCodes, code) === null) throw badRequest('invalid_code', 'Invalid code');
  const user = await prisma.user.update({ where: { id: me.id }, data: { totpEnabled: false, totpSecret: null, recoveryCodes: '[]' } });
  res.json({ user: toUserDto(user) });
});

/** Neue Wiederherstellungscodes (alte werden ungültig); aktuelles Passwort */
authRouter.post('/2fa/recovery-codes', requireAuth, authLimiter, async (req, res) => {
  const me = req.user!;
  const { currentPassword } = validate(z.object({ currentPassword: z.string().min(1).max(200) }), req.body);
  if (!(await verifyPassword(currentPassword, me.passwordHash))) throw badRequest('wrong_password', 'Current password is incorrect');
  if (!me.totpEnabled) throw badRequest('two_factor_inactive', 'Two-factor authentication is not active');
  const { codes, stored } = newRecoveryCodes();
  await prisma.user.update({ where: { id: me.id }, data: { recoveryCodes: stored } });
  res.json({ recoveryCodes: codes });
});

authRouter.get('/2fa', requireAuth, (req, res) => {
  res.json({ enabled: req.user!.totpEnabled, recoveryCodesLeft: req.user!.totpEnabled ? recoveryCodesLeft(req.user!.recoveryCodes) : 0 });
});
