import { Router } from 'express';
import type { SetupStatusDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { config } from '../config';
import { verifyPassword } from '../lib/auth';
import { mailEnabled } from '../lib/mailer';
import { getAutoBackupSettings } from '../lib/autoBackup';
import { getRemoteSettings } from '../lib/remoteBackup';

/** Einrichtungs-Assistent nach der Installation (nur Admin) */
export const setupRouter = Router();
setupRouter.use(requireAuth, requireAdmin);

const DONE_KEY = 'setup.done';

setupRouter.get('/', async (req, res) => {
  const [done, me, users, stories, auto, remote] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: DONE_KEY } }),
    prisma.user.findUnique({ where: { id: req.user!.id }, select: { passwordHash: true } }),
    prisma.user.count({ where: { role: { not: 'admin' } } }),
    prisma.story.count(),
    getAutoBackupSettings(),
    getRemoteSettings(),
  ]);
  const initialPassword = !!config.adminPassword && !!me && (await verifyPassword(config.adminPassword, me.passwordHash));
  const status: SetupStatusDto = { done: done?.value === 'true', initialPassword, users, stories, mail: mailEnabled(), autoBackup: auto.enabled, remoteBackup: remote.enabled };
  res.json(status);
});

/** abschließen oder überspringen (done=false blendet den Assistenten wieder ein) */
setupRouter.put('/', async (req, res) => {
  const done = req.body?.done !== false;
  await prisma.appSetting.upsert({ where: { key: DONE_KEY }, create: { key: DONE_KEY, value: String(done) }, update: { value: String(done) } });
  res.json({ done });
});
