import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
type AuthenticatorTransportFuture = 'ble' | 'cable' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb';
import { z } from 'zod';
import { passkeyNameSchema, type PasskeyDto } from '@zauberbuch/shared';
import { config } from '../config';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, HttpError, notFound, unauthorized } from '../lib/errors';
import { setAuthCookie, signToken } from '../lib/auth';
import { toUserDto } from '../lib/users';
import { publicBaseUrl } from '../lib/mailer';
import { requireAuth } from '../middleware/auth';

/**
 * Passkeys (WebAuthn): Anmeldung ohne Passwort mit Fingerabdruck, Gesichtserkennung, Geräte-PIN oder Sicherheitsschlüssel.
 * Ein Passkey ersetzt Passwort und Zwei-Faktor-Code. Benötigt HTTPS (oder localhost); die Domain ergibt sich aus APP_URL
 * bzw. der aufgerufenen Adresse.
 */
export const passkeysRouter = Router();

const limiter = rateLimit({
  windowMs: config.authRateLimitWindowMs,
  limit: config.authRateLimitMax * 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new HttpError(429, 'too_many_requests', 'Too many attempts, please try again later')),
});

/** Herausforderungen nur kurz im Speicher (einmal verwendbar) */
const challenges = new Map<string, { challenge: string; expires: number }>();
function remember(key: string, challenge: string) {
  const now = Date.now();
  for (const [k, v] of challenges) if (v.expires < now) challenges.delete(k);
  challenges.set(key, { challenge, expires: now + 5 * 60_000 });
}
function take(key: string) {
  const c = challenges.get(key);
  challenges.delete(key);
  return c && c.expires > Date.now() ? c.challenge : null;
}

function relyingParty(req: Request) {
  const origin = publicBaseUrl(req);
  return { origin, rpID: new URL(origin).hostname };
}

const transportsOf = (raw: string): AuthenticatorTransportFuture[] => {
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
};
const toDto = (p: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null }): PasskeyDto => ({ id: p.id, name: p.name, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null });

// ---------------------------------------------------------------- eigene Passkeys verwalten

passkeysRouter.get('/', requireAuth, async (req, res) => {
  const list = await prisma.passkey.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
  res.json({ passkeys: list.map(toDto) });
});

/** Registrierung beginnen */
passkeysRouter.post('/register/options', requireAuth, async (req, res) => {
  const me = req.user!;
  const { rpID } = relyingParty(req);
  const existing = await prisma.passkey.findMany({ where: { userId: me.id }, select: { id: true, transports: true } });
  if (existing.length >= 20) throw badRequest('passkey_limit', 'At most 20 passkeys');
  const options = await generateRegistrationOptions({
    rpName: 'Zauberbuch',
    rpID,
    userName: me.username,
    userDisplayName: me.username,
    userID: new TextEncoder().encode(me.id),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: transportsOf(p.transports) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  remember(`reg:${me.id}`, options.challenge);
  res.json(options);
});

/** Registrierung abschließen */
passkeysRouter.post('/register', requireAuth, limiter, async (req, res) => {
  const me = req.user!;
  const { response, name } = validate(z.object({ response: z.record(z.unknown()), name: z.string().trim().max(60).optional().default('') }), req.body);
  const expectedChallenge = take(`reg:${me.id}`);
  if (!expectedChallenge) throw badRequest('passkey_expired', 'Please try again');
  const { origin, rpID } = relyingParty(req);
  let verification;
  try {
    verification = await verifyRegistrationResponse({ response: response as never, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false });
  } catch {
    throw badRequest('passkey_failed', 'Passkey could not be verified');
  }
  if (!verification.verified || !verification.registrationInfo) throw badRequest('passkey_failed', 'Passkey could not be verified');
  const c = verification.registrationInfo.credential;
  const count = await prisma.passkey.count({ where: { userId: me.id } });
  const p = await prisma.passkey.create({
    data: { id: c.id, userId: me.id, publicKey: Buffer.from(c.publicKey), counter: c.counter, transports: JSON.stringify(c.transports ?? []), name: name || `Passkey ${count + 1}` },
  });
  res.status(201).json({ passkey: toDto(p) });
});

passkeysRouter.patch('/:id', requireAuth, async (req, res) => {
  const p = await prisma.passkey.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.userId !== req.user!.id) throw notFound();
  const { name } = validate(passkeyNameSchema, req.body);
  res.json({ passkey: toDto(await prisma.passkey.update({ where: { id: p.id }, data: { name } })) });
});

passkeysRouter.delete('/:id', requireAuth, async (req, res) => {
  const p = await prisma.passkey.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.userId !== req.user!.id) throw notFound();
  await prisma.passkey.delete({ where: { id: p.id } });
  res.status(204).end();
});

// ---------------------------------------------------------------- Anmeldung mit Passkey

passkeysRouter.post('/login/options', limiter, async (req, res) => {
  const { rpID } = relyingParty(req);
  // leere Liste: der Browser bietet alle Passkeys für diese Seite an (auffindbare Anmeldedaten)
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred', allowCredentials: [] });
  const flowId = randomBytes(16).toString('base64url');
  remember(`auth:${flowId}`, options.challenge);
  res.json({ options, flowId });
});

passkeysRouter.post('/login', limiter, async (req, res) => {
  const { flowId, response } = validate(z.object({ flowId: z.string().min(10).max(100), response: z.object({ id: z.string().min(1).max(1500) }).passthrough() }), req.body);
  const expectedChallenge = take(`auth:${flowId}`);
  if (!expectedChallenge) throw unauthorized('passkey_expired', 'Please try again');
  const passkey = await prisma.passkey.findUnique({ where: { id: response.id }, include: { user: true } });
  if (!passkey) throw unauthorized('passkey_unknown', 'This passkey is not registered');
  const { origin, rpID } = relyingParty(req);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: response as never,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: { id: passkey.id, publicKey: new Uint8Array(passkey.publicKey), counter: passkey.counter, transports: transportsOf(passkey.transports) },
      requireUserVerification: false,
    });
  } catch {
    throw unauthorized('passkey_failed', 'Passkey could not be verified');
  }
  if (!verification.verified) throw unauthorized('passkey_failed', 'Passkey could not be verified');
  await prisma.passkey.update({ where: { id: passkey.id }, data: { counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() } });
  setAuthCookie(req, res, signToken(passkey.user.id, passkey.user.tokenVersion));
  res.json({ user: toUserDto(passkey.user) });
});
