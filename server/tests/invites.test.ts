import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { resetMailer, sentMails } from '../src/lib/mailer';
import { CSRF, app, loginAs, request, resetDb } from './helpers';

const tokenOf = (text: string) => /token=([A-Za-z0-9_-]+)&invite=1/.exec(text)?.[1] ?? '';

describe('Einladung per E-Mail', () => {
  afterAll(() => {
    config.smtp.host = '';
    config.appUrl = '';
    resetMailer();
  });
  beforeAll(() => {
    config.appUrl = 'https://zauberbuch.example';
  });
  beforeEach(async () => {
    await resetDb();
    resetMailer();
  });

  it('ohne SMTP abgelehnt; mit SMTP: Mail mit Link, Passwort setzen meldet direkt an', async () => {
    const admin = await loginAs('admin', 'admin-password');
    config.smtp.host = '';
    resetMailer();
    expect((await admin.post('/api/users').set(CSRF).send({ username: 'sam', email: 'sam@auenland.example', invite: true })).body.error.code).toBe('mail_disabled');
    expect((await admin.post('/api/users').set(CSRF).send({ username: 'sam', invite: true })).status).toBe(400);
    expect((await admin.post('/api/users').set(CSRF).send({ username: 'sam' })).status).toBe(400);
    config.smtp.host = 'json';
    resetMailer();
    const r = await admin.post('/api/users').set(CSRF).send({ username: 'sam', email: 'sam@auenland.example', invite: true, language: 'de' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ inviteSent: true, user: { username: 'sam', invitePending: true } });
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]).toMatchObject({ to: 'sam@auenland.example', subject: 'Deine Einladung zu Zauberbuch' });
    expect(sentMails[0].text).toContain('https://zauberbuch.example/reset-password?token=');
    expect(sentMails[0].text).toContain('admin hat dich');
    // erneut senden: alter Link ungültig
    expect((await admin.post(`/api/users/${r.body.user.id}/invite`).set(CSRF)).status).toBe(204);
    const oldToken = tokenOf(sentMails[0].text);
    const token = tokenOf(sentMails[1].text);
    expect((await request(app).get(`/api/auth/reset-info?token=${oldToken}`)).status).toBe(400);
    expect((await request(app).get(`/api/auth/reset-info?token=${token}`)).body).toEqual({ kind: 'invite', username: 'sam' });
    // Passwort setzen → angemeldet, Einladung erledigt
    const agent = request.agent(app);
    const set = await agent.post('/api/auth/reset').set(CSRF).send({ token, password: 'kartoffel123' });
    expect(set.status).toBe(200);
    expect(set.body.user).toMatchObject({ username: 'sam', invitePending: false });
    expect((await agent.get('/api/auth/me')).body.user.username).toBe('sam');
    expect((await agent.post('/api/auth/reset').set(CSRF).send({ token, password: 'kartoffel456' })).status).toBe(400);
    const list = (await admin.get('/api/users')).body.users;
    expect(list.find((u: { username: string }) => u.username === 'sam').invitePending).toBe(false);
  });

  it('legt Benutzer gleich als Mitglied in Geschichten an und nennt sie in der Einladung', async () => {
    const admin = await loginAs('admin', 'admin-password');
    config.smtp.host = 'json';
    resetMailer();
    const a = (await admin.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const b = (await admin.post('/api/stories').set(CSRF).send({ name: 'Bree' })).body.story;
    expect((await admin.post('/api/users').set(CSRF).send({ username: 'merry', email: 'merry@auenland.example', invite: true, stories: [{ storyId: 'gibtsnicht', role: 'player' }] })).body.error.code).toBe('story_not_found');
    const r = await admin.post('/api/users').set(CSRF).send({ username: 'merry', email: 'merry@auenland.example', invite: true, language: 'de', stories: [{ storyId: a.id, role: 'player' }, { storyId: b.id, role: 'dm' }] });
    expect(r.status).toBe(201);
    expect(sentMails.at(-1)!.text).toContain('Du bist schon dabei in: „Moria“, „Bree“.');
    const stories = (await admin.get('/api/stories')).body.stories as { id: string; members: { username: string; role: string }[] }[];
    expect(stories.find((s) => s.id === a.id)!.members).toEqual(expect.arrayContaining([expect.objectContaining({ username: 'merry', role: 'player' })]));
    expect(stories.find((s) => s.id === b.id)!.members).toEqual(expect.arrayContaining([expect.objectContaining({ username: 'merry', role: 'dm' })]));
  });
});
