import https from 'node:https';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createECDH, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import { initPush, sendPush } from '../src/lib/push';
import { pushText } from '../src/lib/pushTexts';

// Schlüssel wie bei einem echten Browser-Abo: öffentlicher P-256-Schlüssel und 16 Byte „auth“
const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const P256DH = ecdh.getPublicKey().toString('base64url');
const AUTH = randomBytes(16).toString('base64url');

let server: https.Server;
let hits: { status: number }[] = [];
let respond = 201;
let base = '';
beforeAll(async () => {
  initPush();
  // Push-Dienste werden immer per HTTPS angesprochen: selbst signiertes Zertifikat für den Test-Endpunkt
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`, '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  server = https.createServer({ key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) }, (req, res) => {
    hits.push({ status: respond });
    req.resume();
    res.statusCode = respond;
    res.end();
  });
  server.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe('Push-Benachrichtigungen', () => {
  beforeEach(async () => {
    await resetDb();
    await prisma.pushSubscription.deleteMany();
    hits = [];
    respond = 201;
  });

  it('Texte aus den Vorlagen', () => {
    expect(pushText('session_reminder', { title: 'Sitzung 5', story: 'Strahd', when: 'Freitag' }, 'de')).toBe('Erinnerung: Sitzung 5 („Strahd“) am Freitag');
    expect(pushText('session_reminder', { title: 'S5', story: 'Strahd', when: 'Friday' }, 'en')).toContain('Reminder: S5');
    expect(pushText('unbekannt', { title: 'X' }, 'de')).toBe('X');
  });

  it('Schlüssel, Abo anlegen/entfernen, senden, abgelaufene Abos löschen', async () => {
    const frodo = await createUser('frodo');
    const key = (await frodo.agent.get('/api/push/key')).body;
    expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(key.devices).toBe(0);
    expect((await frodo.agent.post('/api/push/subscribe').set(CSRF).send({ endpoint: 'kein-url', keys: { p256dh: 'x', auth: 'y' } })).status).toBe(400);
    const endpoint = `${base}/push/abc`;
    expect((await frodo.agent.post('/api/push/subscribe').set(CSRF).send({ endpoint, keys: { p256dh: P256DH, auth: AUTH } })).status).toBe(201);
    expect((await frodo.agent.get('/api/push/key')).body.devices).toBe(1);

    // Testnachricht erreicht den Push-Dienst
    expect((await frodo.agent.post('/api/push/test').set(CSRF)).body.sent).toBe(1);
    expect(hits).toHaveLength(1);

    // Gerät abgemeldet (410) → Abo wird entfernt
    respond = 410;
    expect(await sendPush([frodo.user.id], { title: 'T', body: 'B' })).toBe(0);
    expect(await prisma.pushSubscription.count()).toBe(0);

    // Abmelden per Endpunkt
    respond = 201;
    await frodo.agent.post('/api/push/subscribe').set(CSRF).send({ endpoint, keys: { p256dh: P256DH, auth: AUTH } });
    expect((await frodo.agent.post('/api/push/unsubscribe').set(CSRF).send({ endpoint })).status).toBe(204);
    expect(await prisma.pushSubscription.count()).toBe(0);
    void loginAs;
  });
});
