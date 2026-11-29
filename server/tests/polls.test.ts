import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import { sendPollReminders } from '../src/routes/polls';

describe('Terminabstimmung', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM schlägt vor, Mitglieder stimmen ab, DM legt fest; Beitrag, Benachrichtigung, Erinnerung', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const dm = await createUser('meister');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const fremd = await createUser('saruman');
    const s = (await admin.post('/api/stories').set(CSRF).send({ name: 'Strahd', members: [{ userId: dm.user.id, role: 'dm' }, { userId: frodo.user.id, role: 'player' }, { userId: sam.user.id, role: 'player' }] })).body.story;
    const base = `/api/polls/stories/${s.id}`;
    const inTwoDays = new Date(Date.now() + 2 * 86400_000).toISOString();
    const inTenHours = new Date(Date.now() + 10 * 3600_000).toISOString();

    expect((await frodo.agent.post(base).set(CSRF).send({ title: 'X', options: [inTwoDays] })).status).toBe(403);
    expect((await dm.agent.post(base).set(CSRF).send({ title: 'X', options: [] })).status).toBe(400);
    const poll = (await dm.agent.post(base).set(CSRF).send({ title: 'Sitzung 5', note: 'Bei mir', options: [inTwoDays, inTenHours, inTenHours] })).body.poll;
    expect(poll.options).toHaveLength(2); // doppelte Zeit zusammengefasst, sortiert
    expect(poll.options[0].startsAt).toBe(inTenHours);
    expect((await frodo.agent.get('/api/notifications')).body.notifications[0].type).toBe('session_poll');
    expect((await fremd.agent.get(base)).status).toBe(404);

    // Abstimmen
    const [soon, later] = poll.options.map((o: { id: string }) => o.id);
    await frodo.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [soon]: 'yes', [later]: 'no', fremd: 'yes' } });
    await sam.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [soon]: 'maybe' } });
    await sam.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [soon]: 'yes' } });
    const list = (await frodo.agent.get(base)).body;
    expect(list.canManage).toBe(false);
    expect(list.polls[0].options[0].votes.map((v: { username: string; answer: string }) => `${v.username}:${v.answer}`).sort()).toEqual(['frodo:yes', 'sam:yes']);
    expect((await frodo.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [later]: null } })).body.poll.options[1].votes).toEqual([]);

    // Festlegen
    expect((await frodo.agent.post(`/api/polls/${poll.id}/decide`).set(CSRF).send({ optionId: soon })).status).toBe(403);
    const decided = (await dm.agent.post(`/api/polls/${poll.id}/decide`).set(CSRF).send({ optionId: soon })).body.poll;
    expect(decided).toMatchObject({ status: 'decided', decidedOptionId: soon });
    const post = (await frodo.agent.get(`/api/board/stories/${s.id}/posts`)).body.posts[0];
    expect(post).toMatchObject({ title: 'Termin: Sitzung 5', category: 'dates' });
    expect(post.body).toContain('Zugesagt: ');
    expect((await sam.agent.get('/api/notifications')).body.notifications[0].type).toBe('session_scheduled');
    expect((await frodo.agent.put(`/api/polls/${poll.id}/votes`).set(CSRF).send({ votes: { [soon]: 'no' } })).status).toBe(409);

    // Erinnerung: Termin in 10 Stunden → einmalig
    expect(await sendPollReminders()).toBe(1);
    expect(await sendPollReminders()).toBe(0);
    expect((await frodo.agent.get('/api/notifications')).body.notifications[0].type).toBe('session_reminder');

    // Wieder öffnen, löschen
    expect((await dm.agent.post(`/api/polls/${poll.id}/status`).set(CSRF).send({ status: 'open' })).body.poll.status).toBe('open');
    expect((await dm.agent.delete(`/api/polls/${poll.id}`).set(CSRF)).status).toBe(204);
    expect(await prisma.sessionPoll.count()).toBe(0);
  });
});
