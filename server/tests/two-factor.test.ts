import { beforeEach, describe, expect, it } from 'vitest';
import { Secret, TOTP } from 'otpauth';
import { CSRF, app, createUser, loginAs, request, resetDb } from './helpers';

const code = (secret: string, offset = 0) => new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({ timestamp: Date.now() + offset * 30_000 });

describe('Zwei-Faktor-Anmeldung', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('einrichten, anmelden mit Code bzw. Wiederherstellungscode, ausschalten; Admin setzt zurück', async () => {
    const frodo = await createUser('frodo');
    const setup = (await frodo.agent.post('/api/auth/2fa/setup').set(CSRF)).body;
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/Zauberbuch:frodo\?/);
    expect(setup.qr).toMatch(/^data:image\/png;base64,/);
    expect((await frodo.agent.post('/api/auth/2fa/enable').set(CSRF).send({ code: '000000' })).body.error.code).toBe('invalid_code');
    const en = await frodo.agent.post('/api/auth/2fa/enable').set(CSRF).send({ code: code(setup.secret) });
    expect(en.body.user.twoFactorEnabled).toBe(true);
    expect(en.body.recoveryCodes).toHaveLength(10);
    const recovery: string[] = en.body.recoveryCodes;

    // Anmeldung: Passwort allein meldet nicht an
    const anon = request.agent(app);
    const step1 = await anon.post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'password123' });
    expect(step1.body).toMatchObject({ twoFactor: true, ticket: expect.any(String) });
    expect(step1.headers['set-cookie']).toBeUndefined();
    expect((await anon.get('/api/auth/me')).body.user).toBeNull();
    // Ticket ist kein Anmelde-Token
    expect((await request(app).get('/api/auth/me').set('Cookie', `zb_token=${step1.body.ticket}`)).body.user).toBeNull();
    expect((await anon.post('/api/auth/login/2fa').set(CSRF).send({ ticket: step1.body.ticket, code: '123456' })).body.error.code).toBe('invalid_code');
    const ok = await anon.post('/api/auth/login/2fa').set(CSRF).send({ ticket: step1.body.ticket, code: code(setup.secret, 1) });
    expect(ok.body.user.username).toBe('frodo');
    expect((await anon.get('/api/auth/me')).body.user.username).toBe('frodo');
    // derselbe Code ein zweites Mal → abgelehnt
    const again = await request(app).post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'password123' });
    expect((await request(app).post('/api/auth/login/2fa').set(CSRF).send({ ticket: again.body.ticket, code: code(setup.secret, 1) })).status).toBe(401);

    // Wiederherstellungscode, nur einmal
    const t2 = (await request(app).post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'password123' })).body.ticket;
    expect((await request(app).post('/api/auth/login/2fa').set(CSRF).send({ ticket: t2, code: recovery[0].toUpperCase().replace('-', '') })).status).toBe(200);
    const t3 = (await request(app).post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'password123' })).body.ticket;
    expect((await request(app).post('/api/auth/login/2fa').set(CSRF).send({ ticket: t3, code: recovery[0] })).status).toBe(401);
    expect((await frodo.agent.get('/api/auth/2fa')).body).toEqual({ enabled: true, recoveryCodesLeft: 9 });

    // ausschalten nur mit Passwort + Code
    expect((await frodo.agent.post('/api/auth/2fa/disable').set(CSRF).send({ currentPassword: 'falsch', code: recovery[1] })).body.error.code).toBe('wrong_password');
    expect((await frodo.agent.post('/api/auth/2fa/disable').set(CSRF).send({ currentPassword: 'password123', code: recovery[1] })).body.user.twoFactorEnabled).toBe(false);
    expect((await request(app).post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'password123' })).body.user.username).toBe('frodo');

    // Admin setzt zurück
    const s2 = (await frodo.agent.post('/api/auth/2fa/setup').set(CSRF)).body;
    await frodo.agent.post('/api/auth/2fa/enable').set(CSRF).send({ code: code(s2.secret) });
    const admin = await loginAs('admin', 'admin-password');
    expect((await admin.patch(`/api/users/${frodo.user.id}`).set(CSRF).send({ resetTwoFactor: true })).body.user.twoFactorEnabled).toBe(false);
  });
});
