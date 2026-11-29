import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { pushPublicKey, sendPush } from '../lib/push';

/** Push-Benachrichtigungen: Abo eines Geräts anlegen/entfernen, Testnachricht */
export const pushRouter = Router();
pushRouter.use(requireAuth);

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

pushRouter.get('/key', async (req, res) => {
  const count = await prisma.pushSubscription.count({ where: { userId: req.user!.id } });
  res.json({ publicKey: pushPublicKey(), devices: count });
});

pushRouter.post('/subscribe', async (req, res) => {
  if (!pushPublicKey()) throw badRequest('push_unavailable', 'Push is not available');
  const sub = validate(subscriptionSchema, req.body);
  const userAgent = String(req.get('user-agent') ?? '').slice(0, 200);
  // ein Gerät gehört immer dem zuletzt angemeldeten Benutzer
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId: req.user!.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent },
    update: { userId: req.user!.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent },
  });
  res.status(201).json({ ok: true });
});

pushRouter.post('/unsubscribe', async (req, res) => {
  const { endpoint } = validate(z.object({ endpoint: z.string().max(1000) }), req.body);
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user!.id } });
  res.status(204).end();
});

pushRouter.post('/test', async (req, res) => {
  const sent = await sendPush([req.user!.id], (lang) => ({ title: 'Zauberbuch', body: lang === 'en' ? 'Push notifications are working 🎉' : 'Push-Benachrichtigungen funktionieren 🎉', url: '/account', tag: 'test' }), true);
  res.json({ sent });
});
