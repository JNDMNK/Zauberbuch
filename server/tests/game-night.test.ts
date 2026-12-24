import { beforeEach, describe, expect, it } from 'vitest';
import { recapForDisplay } from '@zauberbuch/shared';
import { CSRF, app, createUser, prisma, request, resetDb } from './helpers';

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('Spielabend starten', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    return { dm, frodo, sam, story, base: `/api/game-nights/stories/${story.id}` };
  }

  it('Erzählteil des Berichts für die Anzeige', () => {
    expect(recapForDisplay('## Was geschah\n\nDie Gruppe floh. ![x](/api/a)\n\n## Teilnehmer\n\nFrodo')).toBe('Die Gruppe floh.');
    expect(recapForDisplay('Freier Text')).toBe('Freier Text');
    // Platzhalter nicht ausgefüllt: Fakten statt leerem Text
    expect(recapForDisplay('## Was geschah\n\n_Hier die Ereignisse des Abends beschreiben …_\n\n## Teilnehmer\n\nFrodo')).toBe('## Teilnehmer\n\nFrodo');
  });

  it('Vorschlag aus dem Termin, Start mit Rückblick und erstem offenen Schritt, Ende', async () => {
    const { dm, frodo, sam, story, base } = await setup();
    const series = (await dm.agent.post(`/api/series/stories/${story.id}`).set(CSRF).send({ title: 'Freitagsrunde', startDate: localDay(), time: '19:00' })).body.series;
    await sam.agent.post(`/api/series/${series.id}/rsvp`).set(CSRF).send({ date: localDay(), status: 'no' });
    await dm.agent.post(`/api/board/stories/${story.id}/posts`).set(CSRF).send({ title: 'Sitzung 4', body: '## Was geschah\n\nFlucht aus dem Auenland.\n\n## Würfel\n\n12 Würfe', category: 'sessions' });
    const plan = (await dm.agent.post(`/api/story-tools/stories/${story.id}/plans`).set(CSRF).send({ title: 'Abend 5', steps: [{ id: '1', kind: 'note', text: 'alt', done: true }, { id: '2', kind: 'note', text: 'neu' }] })).body.plan;

    expect((await frodo.agent.get(`${base}/prepare`)).status).toBe(403);
    const prep = (await dm.agent.get(`${base}/prepare`)).body;
    expect(prep.title).toBe('Freitagsrunde');
    expect(prep.members.find((m: { username: string }) => m.username === 'sam')).toMatchObject({ rsvp: 'no', present: false });
    expect(prep.members.find((m: { username: string }) => m.username === 'frodo')).toMatchObject({ rsvp: null, present: true });
    expect(prep.recap.text).toBe('Flucht aus dem Auenland.');
    expect(prep.plans).toEqual([{ id: plan.id, title: 'Abend 5', open: 1, total: 2 }]);

    const link = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    expect((await frodo.agent.post(`${base}/start`).set(CSRF).send({ present: [] })).status).toBe(403);
    const outsider = await createUser('gast');
    const start = await dm.agent.post(`${base}/start`).set(CSRF).send({ title: 'Freitagsrunde', present: [frodo.user.id, outsider.user.id], showRecap: true, planId: plan.id });
    expect(start.status).toBe(201);
    expect(start.body.night.present.map((p: { username: string }) => p.username)).toEqual(['frodo']);
    expect(start.body.plan.current).toBe(1);
    const tv = (await request(app).get(`/api/display/t/${link}`)).body;
    expect(tv.state.kind).toBe('recap');
    expect(tv.recap).toMatchObject({ title: 'Sitzung 4', body: 'Flucht aus dem Auenland.' });

    expect((await dm.agent.post(`${base}/start`).set(CSRF).send({})).body.error.code).toBe('game_night_running');
    expect((await frodo.agent.get(base)).body).toMatchObject({ canManage: false, night: { title: 'Freitagsrunde' } });
    const id = start.body.night.id;
    expect((await dm.agent.put(`/api/game-nights/${id}`).set(CSRF).send({ present: [frodo.user.id, sam.user.id] })).body.night.present).toHaveLength(2);
    expect((await frodo.agent.post(`/api/game-nights/${id}/end`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.post(`/api/game-nights/${id}/end`).set(CSRF)).body.night.endedAt).toBeTruthy();
    expect((await dm.agent.get(base)).body.night).toBeNull();
  });

  it('vergessener Abend blockiert den nächsten nicht', async () => {
    const { dm, story, base } = await setup();
    const old = await prisma.gameNight.create({ data: { storyId: story.id, startedAt: new Date(Date.now() - 48 * 3600_000) } });
    expect((await dm.agent.get(base)).body.night).toBeNull();
    expect((await dm.agent.post(`${base}/start`).set(CSRF).send({})).status).toBe(201);
    expect((await prisma.gameNight.findUniqueOrThrow({ where: { id: old.id } })).endedAt).toBeTruthy();
  });
});
