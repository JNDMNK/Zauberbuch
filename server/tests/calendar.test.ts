import { beforeEach, describe, expect, it } from 'vitest';
import { CALENDAR_PRESETS } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

describe('Kampagnenkalender', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM stellt Kalender, Datum und Ereignisse ein; Spieler sehen nur öffentliche', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const url = `/api/calendar/stories/${story.id}`;
    let r = await frodo.agent.get(url);
    expect(r.body).toMatchObject({ now: { year: 1, month: 0, day: 1, hour: 8 }, canManage: false });
    expect((await fremd.agent.get(url)).status).toBe(404);
    expect((await frodo.agent.put(`${url}/date`).set(CSRF).send({ year: 5, month: 0, day: 1 })).status).toBe(403);

    await dm.agent.put(`${url}/config`).set(CSRF).send({ ...CALENDAR_PRESETS.gregorian, yearSuffix: 'NR' });
    await dm.agent.put(`${url}/date`).set(CSRF).send({ year: 1492, month: 1, day: 27, hour: 20 });
    r = await dm.agent.post(`${url}/advance`).set(CSRF).send({ hours: 8 + 24 }); // lange Rast + 1 Tag
    expect(r.body.now).toEqual({ year: 1492, month: 2, day: 1, hour: 4 }); // Februar hat 28 Tage

    await dm.agent.post(`${url}/events`).set(CSRF).send({ title: 'Mittsommer', year: 1492, month: 5, day: 21, yearly: true, kind: 'holiday' });
    r = await dm.agent.post(`${url}/events`).set(CSRF).send({ title: 'Hinterhalt der Orks', year: 1492, month: 2, day: 3, public: false, kind: 'quest' });
    expect(r.body.events).toHaveLength(2);
    const pv = (await frodo.agent.get(url)).body;
    expect(pv.events.map((e: { title: string }) => e.title)).toEqual(['Mittsommer']);
    expect(pv.config.yearSuffix).toBe('NR');
    const ev = r.body.events.find((e: { title: string }) => e.title === 'Hinterhalt der Orks');
    r = await dm.agent.put(`/api/calendar/events/${ev.id}`).set(CSRF).send({ ...ev, public: true });
    expect((await frodo.agent.get(url)).body.events).toHaveLength(2);
    expect((await frodo.agent.delete(`/api/calendar/events/${ev.id}`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.delete(`/api/calendar/events/${ev.id}`).set(CSRF)).body.events).toHaveLength(1);
  });
});
