import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { config } from '../config';
import { prisma } from './prisma';
import { logger } from './logger';
import { isUserConnected } from './events';

/**
 * Web-Push für die installierte App (PWA). Die VAPID-Schlüssel werden beim ersten Start erzeugt und in
 * /data/vapid.json gespeichert. Gesendet wird nur an Benutzer, die die App gerade nicht geöffnet haben
 * (sonst erscheint die Nachricht ohnehin live in der App).
 */
let publicKey = '';
let ready = false;

export function initPush() {
  const file = path.join(config.dataDir, 'vapid.json');
  let keys: { publicKey: string; privateKey: string } | null = null;
  try {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    else if (fs.existsSync(file)) keys = JSON.parse(fs.readFileSync(file, 'utf8')) as { publicKey: string; privateKey: string };
    else {
      keys = webpush.generateVAPIDKeys();
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
      logger.info('Schlüssel für Push-Benachrichtigungen erzeugt (vapid.json).');
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', keys.publicKey, keys.privateKey);
    publicKey = keys.publicKey;
    ready = true;
  } catch (err) {
    logger.warn(`Push-Benachrichtigungen nicht verfügbar: ${(err as Error).message}`);
  }
}

export const pushPublicKey = () => (ready ? publicKey : null);

export interface PushPayload {
  title: string;
  body: string;
  /** Seite, die beim Antippen geöffnet wird */
  url?: string;
  /** gleiche Kennung ersetzt eine ältere Meldung (z. B. je Chat) */
  tag?: string;
}

/** An Benutzer senden; force = auch wenn die App gerade offen ist (Testnachricht) */
export async function sendPush(userIds: Iterable<string>, payload: PushPayload | ((lang: string) => PushPayload), force = false) {
  if (!ready) return 0;
  const ids = [...new Set(userIds)].filter((id) => force || !isUserConnected(id));
  if (ids.length === 0) return 0;
  const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: ids } }, include: { user: { select: { language: true } } } });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      const p = typeof payload === 'function' ? payload(s.user.language) : payload;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 24 * 3600 });
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        // Abo abgelaufen oder vom Gerät entfernt
        if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        else logger.warn(`Push fehlgeschlagen (${code ?? '–'}): ${(err as Error).message}`);
      }
    }),
  );
  return sent;
}
