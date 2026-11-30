import { beforeEach, describe, expect, it } from 'vitest';
import { resetMailer, sentMails } from '../src/lib/mailer';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { config } from '../src/config';
import { prisma } from '../src/lib/prisma';
import { app, CSRF, createUser, resetDb } from './helpers';

const loginAgent = async (username: string, password: string, ua: string) => {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').set(CSRF).set('User-Agent', ua).send({ identifier: username, password });
  expect(r.status).toBe(200);
  return agent;
};

describe('Angemeldete Geräte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('listet Geräte, meldet einzelne und alle anderen ab', async () => {
    await createUser('frodo', 'user', 'password123');
    const pc = await loginAgent('frodo', 'password123', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36');
    const phone = await loginAgent('frodo', 'password123', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
    const tablet = await loginAgent('frodo', 'password123', 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0');
    const list = (await pc.get('/api/auth/sessions')).body.sessions;
    expect(list).toHaveLength(4); // + Anmeldung aus createUser
    expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(list.find((s: { current: boolean }) => s.current)).toMatchObject({ browser: 'Chrome', os: 'Windows', mobile: false });
    const iphone = list.find((s: { os: string }) => s.os === 'iPhone');
    expect(iphone).toMatchObject({ browser: 'Safari', mobile: true });
    // einzelnes Gerät abmelden
    expect((await pc.delete(`/api/auth/sessions/${iphone.id}`).set(CSRF)).status).toBe(204);
    expect((await phone.get('/api/auth/me')).body.user).toBeNull();
    // fremdes Gerät nicht löschbar
    const sam = await createUser('sam');
    const samSession = (await sam.agent.get('/api/auth/sessions')).body.sessions[0];
    expect((await pc.delete(`/api/auth/sessions/${samSession.id}`).set(CSRF)).status).toBe(404);
    // überall sonst abmelden
    expect((await pc.post('/api/auth/sessions/revoke-others').set(CSRF)).body.ended).toBe(2);
    expect((await tablet.get('/api/auth/me')).body.user).toBeNull();
    expect((await pc.get('/api/auth/me')).body.user.username).toBe('frodo');
    // Abmelden löscht den Eintrag
    await pc.post('/api/auth/logout').set(CSRF);
    expect(await prisma.authSession.count({ where: { user: { username: 'frodo' } } })).toBe(0);
  });

  it('übernimmt alte Tokens ohne Geräte-Eintrag; Passwortänderung meldet andere Geräte ab', async () => {
    const { user } = await createUser('frodo', 'user', 'password123');
    const legacy = jwt.sign({ sub: user.id, tv: 0 }, config.jwtSecret, { algorithm: 'HS256' });
    const old = request.agent(app);
    const me = await old.get('/api/auth/me').set('Cookie', `zb_token=${legacy}`);
    expect(me.body.user.username).toBe('frodo');
    expect(me.headers['set-cookie']?.[0]).toMatch(/zb_token=/);
    const other = await loginAgent('frodo', 'password123', 'Firefox/132.0');
    const before = await prisma.authSession.count({ where: { userId: user.id } });
    expect(before).toBeGreaterThanOrEqual(3);
    await other.post('/api/auth/password').set(CSRF).send({ currentPassword: 'password123', newPassword: 'password456' });
    expect(await prisma.authSession.count({ where: { userId: user.id } })).toBe(1);
    expect((await other.get('/api/auth/me')).body.user.username).toBe('frodo');
  });

  it('Hinweis bei Anmeldung von neuem Gerät mit Abmelde-Link', async () => {
    config.smtp.host = 'json';
    config.appUrl = 'https://zauberbuch.example';
    resetMailer();
    try {
      await createUser('pippin', 'user', 'password123'); // erste Anmeldung (Testumgebung): nur gemerkt
      await prisma.user.update({ where: { username: 'pippin' }, data: { email: 'pippin@auenland.example' } });
      const n0 = await prisma.notification.count({ where: { type: 'new_login' } });
      // gleiches Gerät: kein Hinweis
      await loginAgent('pippin', 'password123', '');
      expect(await prisma.notification.count({ where: { type: 'new_login' } })).toBe(n0);
      // neues Gerät: Benachrichtigung + Mail
      const phone = await loginAgent('pippin', 'password123', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      expect(await prisma.notification.count({ where: { type: 'new_login' } })).toBe(n0 + 1);
      await new Promise((r) => setTimeout(r, 100));
      const mail = sentMails.find((m) => m.subject === 'Neue Anmeldung bei Zauberbuch');
      expect(mail?.text).toContain('Safari auf iPhone');
      const token = /revoke-session\?token=([\w.-]+)/.exec(mail!.text)![1];
      expect((await request(app).post('/api/auth/sessions/revoke-link').set(CSRF).send({ token: token + 'x' })).status).toBe(400);
      expect((await request(app).post('/api/auth/sessions/revoke-link').set(CSRF).send({ token })).body.ended).toBe(true);
      expect((await phone.get('/api/auth/me')).body.user).toBeNull();
      // zweites Mal mit demselben Gerät: bekannt, kein neuer Hinweis
      await loginAgent('pippin', 'password123', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      expect(await prisma.notification.count({ where: { type: 'new_login' } })).toBe(n0 + 1);
    } finally {
      config.smtp.host = '';
      config.appUrl = '';
      resetMailer();
    }
  });
});
