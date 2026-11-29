import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { resetMailer, sentMails } from '../src/lib/mailer';
import { CSRF, app, createUser, prisma, request, resetDb } from './helpers';

describe('Passwort vergessen', () => {
  beforeAll(() => {
    config.smtp.host = 'json';
    config.appUrl = 'https://zauberbuch.example';
  });
  afterAll(() => {
    config.smtp.host = '';
    config.appUrl = '';
    resetMailer();
  });
  beforeEach(async () => {
    await resetDb();
    resetMailer();
  });
  const wait = () => new Promise((r) => setTimeout(r, 150));

  it('Link per E-Mail, einmal nutzbar, alte Sitzungen ungültig; keine Auskunft über Benutzer', async () => {
    const frodo = await createUser('frodo');
    // E-Mail selbst eintragen (mit Passwort)
    expect((await frodo.agent.put('/api/auth/me/email').set(CSRF).send({ email: 'frodo@auenland.example', currentPassword: 'falsch' })).status).toBe(400);
    expect((await frodo.agent.put('/api/auth/me/email').set(CSRF).send({ email: 'Frodo@Auenland.example', currentPassword: 'password123' })).body.user.email).toBe('frodo@auenland.example');
    expect((await request(app).get('/api/config')).body.mailEnabled).toBe(true);

    // unbekannter Benutzer: gleiche Antwort, keine Mail
    expect((await request(app).post('/api/auth/forgot').set(CSRF).send({ identifier: 'niemand' })).status).toBe(204);
    expect((await request(app).post('/api/auth/forgot').set(CSRF).send({ identifier: 'frodo@auenland.example' })).status).toBe(204);
    await wait();
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]).toMatchObject({ to: 'frodo@auenland.example', subject: 'Zauberbuch-Passwort zurücksetzen' });
    const token = /reset-password\?token=([\w-]+)/.exec(sentMails[0].text)![1];
    expect(sentMails[0].text).toContain('https://zauberbuch.example/reset-password?token=');

    expect((await request(app).post('/api/auth/reset').set(CSRF).send({ token, password: 'kurz' })).status).toBe(400);
    expect((await request(app).post('/api/auth/reset').set(CSRF).send({ token, password: 'neues-passwort-42' })).status).toBe(204);
    // erneut → ungültig
    expect((await request(app).post('/api/auth/reset').set(CSRF).send({ token, password: 'noch-ein-passwort' })).body.error.code).toBe('reset_invalid');
    // alte Sitzung abgemeldet, neues Passwort funktioniert
    expect((await frodo.agent.get('/api/auth/me')).body.user).toBeNull();
    expect((await request(app).post('/api/auth/login').set(CSRF).send({ identifier: 'frodo', password: 'neues-passwort-42' })).status).toBe(200);
  });

  it('ohne E-Mail-Adresse keine Mail; ohne SMTP abgeschaltet', async () => {
    const sam = await createUser('sam');
    await prisma.user.update({ where: { id: sam.user.id }, data: { email: null } });
    expect((await request(app).post('/api/auth/forgot').set(CSRF).send({ identifier: 'sam' })).status).toBe(204);
    await wait();
    expect(sentMails).toHaveLength(0);
    config.smtp.host = '';
    expect((await request(app).post('/api/auth/forgot').set(CSRF).send({ identifier: 'sam' })).body.error.code).toBe('mail_disabled');
    config.smtp.host = 'json';
  });
});
