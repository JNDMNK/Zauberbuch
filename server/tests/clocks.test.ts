import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { CSRF, app, createUser, prisma, resetDb } from './helpers';

describe('Fortschrittsuhren', () => {
  beforeEach(async () => {
    await resetDb();
  });

  const setup = async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const make = async (input: object) => (await dm.agent.post(`/api/clocks/stories/${story.id}`).set(CSRF).send(input)).body.clock;
    const patch = (id: string, input: object) => dm.agent.patch(`/api/clocks/${id}`).set(CSRF).send(input);
    const tick = (id: string, delta: number) => dm.agent.post(`/api/clocks/${id}/tick`).set(CSRF).send({ delta });
    const seen = async () => (await frodo.agent.get(`/api/clocks/stories/${story.id}`)).body;
    return { dm, frodo, story, make, patch, tick, seen };
  };

  it('verborgen angelegt, stellen, begrenzen, freigeben ohne Notiz', async () => {
    const { dm, frodo, story, make, patch, tick, seen } = await setup();
    const c = await make({ name: 'Ritual', note: 'Dämon erscheint' });
    expect(c).toMatchObject({ name: 'Ritual', segments: 6, filled: 0, tone: 'danger', visible: false, tv: 'off', note: 'Dämon erscheint' });
    expect(await seen()).toEqual({ clocks: [], canManage: false });

    // zwei gleichzeitige Klicks gelten beide
    await Promise.all([tick(c.id, 1), tick(c.id, 1)]);
    expect((await tick(c.id, 1)).body.clock.filled).toBe(3);
    expect((await tick(c.id, 12)).body.clock.filled).toBe(6);
    expect((await tick(c.id, -12)).body.clock.filled).toBe(0);
    expect((await patch(c.id, { filled: 5 })).body.clock.filled).toBe(5);
    // Umbenennen lässt den Stand, weniger Abschnitte kürzen ihn
    expect((await patch(c.id, { name: 'Beschwörung' })).body.clock).toMatchObject({ name: 'Beschwörung', filled: 5, segments: 6, note: 'Dämon erscheint' });
    expect((await patch(c.id, { segments: 4 })).body.clock).toMatchObject({ filled: 4, segments: 4 });

    await patch(c.id, { visible: true });
    expect((await seen()).clocks).toEqual([{ id: c.id, name: 'Beschwörung', segments: 4, filled: 4, tone: 'danger', tv: 'off', visible: true, note: null }]);

    // nur der DM ändert
    expect((await frodo.agent.post(`/api/clocks/stories/${story.id}`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    expect((await frodo.agent.post(`/api/clocks/${c.id}/tick`).set(CSRF).send({ delta: 1 })).status).toBe(403);
    expect((await frodo.agent.patch(`/api/clocks/${c.id}`).set(CSRF).send({ filled: 0 })).status).toBe(403);
    expect((await frodo.agent.delete(`/api/clocks/${c.id}`).set(CSRF)).status).toBe(403);
    const fremd = await createUser('fremd');
    expect((await fremd.agent.get(`/api/clocks/stories/${story.id}`)).status).toBe(404);
    for (const bad of [{ name: '' }, { name: 'x', segments: 1 }, { name: 'x', segments: 13 }, { name: 'x', tone: 'blau' }]) expect((await dm.agent.post(`/api/clocks/stories/${story.id}`).set(CSRF).send(bad)).status).toBe(400);
    expect((await dm.agent.delete(`/api/clocks/${c.id}`).set(CSRF)).status).toBe(204);
    expect((await seen()).clocks).toEqual([]);
  });

  it('Tisch-Anzeige: am Rand oder groß, neuer Inhalt rückt große Uhren an den Rand', async () => {
    const { dm, story, make, patch, seen } = await setup();
    const { path } = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body;
    const tv = async () => (await request(app).get(`/api/display/t/${path.split('/').pop()}`)).body.clocks;
    const c = await make({ name: 'Flucht', tone: 'progress', note: 'geheim' });
    await make({ name: 'Verborgen' });
    expect(await tv()).toEqual([]);
    // auf den Fernseher heißt: auch für die Spieler
    expect((await patch(c.id, { tv: 'large' })).body.clock).toMatchObject({ tv: 'large', visible: true });
    expect(await tv()).toEqual([{ id: c.id, name: 'Flucht', segments: 6, filled: 0, tone: 'progress', tv: 'large' }]);
    expect((await seen()).clocks).toHaveLength(1);
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'stats' });
    expect((await tv())[0].tv).toBe('edge');
    // verbergen nimmt sie auch vom Fernseher
    expect((await patch(c.id, { visible: false })).body.clock).toMatchObject({ tv: 'off', visible: false });
    expect(await tv()).toEqual([]);
  });

  it('Export und Import: Uhren kommen leer und verborgen an, alte Dateien bleiben gültig', async () => {
    const { dm, story, make } = await setup();
    await make({ name: 'Ritual', segments: 8, filled: 3, note: 'Portal', visible: true });
    const b = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Neue Runde' })).body.story;
    const file = (await dm.agent.get(`/api/story-tools/stories/${story.id}/export`)).body;
    const send = (body: object) => dm.agent.post(`/api/story-tools/stories/${b.id}/import`).set(CSRF).send(body);
    expect((await send(file)).body.imported.clocks).toBe(1);
    expect(await prisma.storyClock.findFirst({ where: { storyId: b.id } })).toMatchObject({ name: 'Ritual', segments: 8, filled: 0, note: 'Portal', visible: false, tv: 'off' });
    delete file.clocks;
    expect((await send(file)).status).toBe(201);
  });
});
