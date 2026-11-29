import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { loadMailSettings, resetMailer, sentMails } from '../src/lib/mailer';
import { CSRF, app, createUser, loginAs, prisma, request, resetDb } from './helpers';

describe('E-Mail-Einstellungen in der Verwaltung', () => {
  beforeEach(async () => {
    await resetDb();
    await loadMailSettings();
    resetMailer();
  });
  afterAll(async () => {
    await prisma.appSetting.deleteMany({ where: { key: 'mail' } });
    await loadMailSettings();
  });

  it('nur Admin; speichern ohne Passwort im Klartext; Vorrang vor Umgebungsvariablen; Testmail', async () => {
    const frodo = await createUser('frodo');
    expect((await frodo.agent.get('/api/mail-settings')).status).toBe(403);
    const admin = await loginAs('admin', 'admin-password');
    expect((await admin.get('/api/mail-settings')).body).toMatchObject({ source: 'none', enabled: false });
    expect((await request(app).get('/api/config')).body.mailEnabled).toBe(false);

    const base = { host: 'smtp.example.org', port: 465, secure: true, user: 'zauber@example.org', from: 'zauber@example.org', appUrl: 'https://zb.example.org/' };
    expect((await admin.put('/api/mail-settings').set(CSRF).send({ ...base, appUrl: 'kein-link' })).status).toBe(400);
    let r = await admin.put('/api/mail-settings').set(CSRF).send({ ...base, pass: 'geheim-123' });
    expect(r.body).toMatchObject({ source: 'admin', enabled: true, settings: { host: 'smtp.example.org', port: 465, secure: true, hasPassword: true, appUrl: 'https://zb.example.org' } });
    expect(JSON.stringify(r.body)).not.toContain('geheim-123');
    const row = await prisma.appSetting.findUnique({ where: { key: 'mail' } });
    expect(row!.value).not.toContain('geheim-123');
    expect((await request(app).get('/api/config')).body.mailEnabled).toBe(true);
    // ohne pass: Passwort bleibt erhalten
    r = await admin.put('/api/mail-settings').set(CSRF).send({ ...base, port: 587, secure: false });
    expect(r.body.settings).toMatchObject({ port: 587, hasPassword: true });
    // nach Neustart (neu laden) weiterhin entschlüsselbar
    await loadMailSettings();
    expect((await admin.get('/api/mail-settings')).body.settings.hasPassword).toBe(true);

    // Testmail (Testmodus-Server „json“)
    await admin.put('/api/mail-settings').set(CSRF).send({ ...base, host: 'json', pass: '' });
    // Admin ohne eigene E-Mail-Adresse → Hinweis; mit Adresse → verschickt
    expect((await admin.post('/api/mail-settings/test').set(CSRF).send({})).body.error.code).toBe('smtp_no_recipient');
    expect((await admin.post('/api/mail-settings/test').set(CSRF).send({ to: 'dm@example.org' })).body.sent).toBe('dm@example.org');
    expect(sentMails[0]).toMatchObject({ to: 'dm@example.org', subject: 'Zauberbuch-Testmail' });
    // Server leer → aus (keine Umgebungsvariablen gesetzt)
    r = await admin.put('/api/mail-settings').set(CSRF).send({ ...base, host: '' });
    expect(r.body).toMatchObject({ source: 'none', enabled: false });
    expect((await admin.post('/api/mail-settings/test').set(CSRF).send({ to: 'x@example.org' })).body.error.code).toBe('mail_disabled');
  });
});
