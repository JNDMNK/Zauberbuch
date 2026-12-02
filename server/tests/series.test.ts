import { beforeEach, describe, expect, it } from 'vitest';
import { seriesDates } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';
import { sendSeriesReminders } from '../src/routes/series';

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('Spielabend-Serien', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Termine berechnen', () => {
    expect(seriesDates('2026-12-04', 2, 3, new Date(2026, 11, 1))).toEqual(['2026-12-04', '2026-12-18', '2027-01-01']);
    expect(seriesDates('2026-11-06', 2, 2, new Date(2026, 11, 2))).toEqual(['2026-12-04', '2026-12-18']);
    expect(seriesDates('2026-12-02', 1, 1, new Date(2026, 11, 2))).toEqual(['2026-12-02']);
  });

  it('Serie anlegen, zu-/absagen, Termin absagen, Erinnerung am Vortag', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const tomorrow = new Date(Date.now() + 20 * 3600_000);
    const start = day(tomorrow);
    const time = `${String(tomorrow.getHours()).padStart(2, '0')}:${String(tomorrow.getMinutes()).padStart(2, '0')}`;
    expect((await frodo.agent.post(`/api/series/stories/${story.id}`).set(CSRF).send({ title: 'Spielabend', startDate: start, time })).status).toBe(403);
    const s = (await dm.agent.post(`/api/series/stories/${story.id}`).set(CSRF).send({ title: 'Spielabend', startDate: start, time, intervalWeeks: 2, location: 'Bei Anna' })).body.series;
    expect(s.next[0].date).toBe(start);
    expect(s.next).toHaveLength(6);
    const r = (await frodo.agent.post(`/api/series/${s.id}/rsvp`).set(CSRF).send({ date: start, status: 'yes', note: 'bringe Snacks' })).body.series;
    expect(r.next[0]).toMatchObject({ mine: 'yes', rsvps: [{ username: 'frodo', status: 'yes', note: 'bringe Snacks' }] });
    expect((await frodo.agent.post(`/api/series/${s.id}/rsvp`).set(CSRF).send({ date: '2020-01-01', status: 'yes' })).status).toBe(404);
    // Erinnerung (Termin liegt in < 24 h), nur einmal
    expect(await sendSeriesReminders()).toBe(1);
    expect(await sendSeriesReminders()).toBe(0);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'series_reminder' } })).toBe(1);
    // nächsten Termin absagen
    const sk = (await dm.agent.post(`/api/series/${s.id}/skip`).set(CSRF).send({ date: s.next[1].date, skipped: true })).body.series;
    expect(sk.next[1].skipped).toBe(true);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'series_cancelled' } })).toBe(1);
  });
});
