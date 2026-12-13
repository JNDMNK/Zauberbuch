import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildIcs } from '@zauberbuch/shared';
import { CSRF, app, createUser, prisma, resetDb } from './helpers';

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('iCal', () => {
  it('maskiert Text, faltet lange Zeilen und schreibt Ortszeit ohne Zeitzone', () => {
    const ics = buildIcs('Moria', [{ uid: 'a@z', title: 'Spielabend; mit, Komma', localDate: '2026-12-18', localTime: '22:30', durationMinutes: 240, description: 'x'.repeat(200) }], new Date(Date.UTC(2026, 0, 1)));
    expect(ics).toContain('SUMMARY:Spielabend\\; mit\\, Komma');
    expect(ics).toContain('DTSTART:20261218T223000\r\n');
    expect(ics).toContain('DTEND:20261219T023000\r\n');
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});

describe('Kalender-Abo', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Link anlegen, Spielabende und festgelegte Termine abrufen, neu erzeugen, Zugriff nur für Mitglieder', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const start = day(new Date(Date.now() + 3 * 86_400_000));
    const s = (await dm.agent.post(`/api/series/stories/${story.id}`).set(CSRF).send({ title: 'Spielabend', startDate: start, time: '19:00', intervalWeeks: 1, location: 'Bei Anna' })).body.series;
    await dm.agent.post(`/api/series/${s.id}/skip`).set(CSRF).send({ date: s.next[1].date, skipped: true });
    const when = new Date(Date.now() + 5 * 86_400_000);
    when.setUTCMinutes(0, 0, 0);
    const poll = (await dm.agent.post(`/api/polls/stories/${story.id}`).set(CSRF).send({ title: 'Sondertermin', options: [when.toISOString()] })).body.poll;
    await dm.agent.post(`/api/polls/${poll.id}/decide`).set(CSRF).send({ optionId: poll.options[0].id });

    expect((await fremd.agent.get(`/api/calendar-feed/stories/${story.id}`)).status).toBe(404);
    expect((await frodo.agent.get(`/api/calendar-feed/stories/${story.id}`)).body).toEqual({ path: null });
    const { path } = (await frodo.agent.post(`/api/calendar-feed/stories/${story.id}`).set(CSRF)).body;
    expect(path).toMatch(/^\/api\/calendar-feed\/[A-Za-z0-9_-]{32}\.ics$/);

    const r = await request(app).get(path);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/calendar');
    expect(r.text).toContain('X-WR-CALNAME:Moria');
    expect(r.text).toContain(`DTSTART:${start.replace(/-/g, '')}T190000`);
    expect(r.text).toContain('LOCATION:Bei Anna');
    expect(r.text).toContain('STATUS:CANCELLED');
    expect(r.text).toContain('SUMMARY:Sondertermin');
    const stamp = when.toISOString().replace(/[-:]/g, '').replace('.000', '');
    expect(r.text).toContain(`DTSTART:${stamp}`);

    // neu erzeugen: alter Link ungültig
    const again = (await frodo.agent.post(`/api/calendar-feed/stories/${story.id}`).set(CSRF)).body.path;
    expect(again).not.toBe(path);
    expect((await request(app).get(path)).status).toBe(404);
    expect((await request(app).get(again)).status).toBe(200);
    expect((await request(app).get('/api/calendar-feed/nicht-gueltig.ics')).status).toBe(404);
    // nicht mehr Mitglied → Link tot
    await prisma.storyMember.deleteMany({ where: { storyId: story.id, userId: frodo.user.id } });
    expect((await request(app).get(again)).status).toBe(404);
  });
});
