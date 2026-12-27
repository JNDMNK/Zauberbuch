import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { CSRF, app, createUser, resetDb } from './helpers';

describe('Geräuschkulisse und Wetter', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Audio hochladen, auf der Anzeige abspielen (mit Range), Wetter, löschen', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const audio = Buffer.alloc(4000, 7);
    expect((await frodo.agent.post(`/api/sounds/stories/${story.id}?name=Regen`).set(CSRF).set('Content-Type', 'audio/mpeg').send(audio)).status).toBe(403);
    expect((await dm.agent.post(`/api/sounds/stories/${story.id}`).set(CSRF).set('Content-Type', 'text/plain').send('x'.repeat(200))).status).toBe(400);
    const up = await dm.agent.post(`/api/sounds/stories/${story.id}?name=Taverne`).set(CSRF).set('Content-Type', 'audio/mpeg').send(audio);
    expect(up.status).toBe(201);
    const snd = up.body.sound;
    expect(snd).toMatchObject({ name: 'Taverne', size: 4000 });
    expect((await dm.agent.get(`/api/sounds/stories/${story.id}`)).body.sounds).toHaveLength(1);
    const token = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    const set = await dm.agent.put(`/api/display/stories/${story.id}/ambience`).set(CSRF).send({ soundId: snd.id, playing: true, volume: 0.4, weather: 'rain' });
    expect(set.body.ambience).toMatchObject({ soundId: snd.id, playing: true, volume: 0.4, weather: 'rain', loop: true });
    const d = (await request(app).get(`/api/display/t/${token}`)).body;
    expect(d.ambience).toMatchObject({ playing: true, weather: 'rain', soundName: 'Taverne' });
    const part = await request(app).get(d.ambience.soundUrl).set('Range', 'bytes=0-99');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe('bytes 0-99/4000');
    // nur das Wetter ändern
    expect((await dm.agent.put(`/api/display/stories/${story.id}/ambience`).set(CSRF).send({ weather: 'snow' })).body.ambience).toMatchObject({ soundId: snd.id, weather: 'snow' });
    // Timer und Zug-Uhr
    const endsAt = new Date(Date.now() + 600_000).toISOString();
    expect((await dm.agent.put(`/api/display/stories/${story.id}/ambience`).set(CSRF).send({ timer: { label: 'Pause', endsAt }, turnSeconds: 60 })).body.ambience).toMatchObject({ timer: { label: 'Pause', endsAt }, turnSeconds: 60 });
    expect((await request(app).get(`/api/display/t/${token}`)).body.ambience.timer.label).toBe('Pause');
    expect((await dm.agent.put(`/api/display/stories/${story.id}/ambience`).set(CSRF).send({ turnSeconds: 9999 })).status).toBe(400);
    await dm.agent.delete(`/api/sounds/${snd.id}`).set(CSRF);
    const after = (await request(app).get(`/api/display/t/${token}`)).body.ambience;
    expect(after).toMatchObject({ soundId: null, playing: false, soundUrl: null, weather: 'snow' });
  });

  it('kurze Geräusche: eigene Dateien getrennt von der Musik, nur DM, nur eigene Geschichte', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree' })).body.story;
    const upload = async (storyId: string, query: string, size = 4000) => dm.agent.post(`/api/sounds/stories/${storyId}?${query}`).set(CSRF).set('Content-Type', 'audio/mpeg').send(Buffer.alloc(size, 7));
    const music = (await upload(story.id, 'name=Taverne')).body.sound;
    const howl = (await upload(story.id, 'name=Heulen&kind=effect')).body.sound;
    const foreign = (await upload(other.id, 'name=Fremd&kind=effect')).body.sound;
    expect(music.kind).toBe('music');
    expect(howl.kind).toBe('effect');
    expect((await upload(story.id, 'name=Lang&kind=effect', 5 * 1024 * 1024 + 1)).status).toBe(400);

    const play = (agent: typeof dm.agent, body: object) => agent.post(`/api/display/stories/${story.id}/effects`).set(CSRF).send(body);
    for (const body of [{ effect: 'thunder' }, { soundId: howl.id }, { stop: true }]) expect((await play(dm.agent, body)).body).toEqual({ displays: 0 });
    expect((await play(dm.agent, { effect: 'furz' })).status).toBe(400);
    expect((await play(frodo.agent, { effect: 'thunder' })).status).toBe(403);
    for (const id of [music.id, foreign.id]) expect((await play(dm.agent, { soundId: id })).status).toBe(404);

    // ein Geräusch lässt sich nicht als Musik einstellen, die Lautstärken sind getrennt
    const amb = `/api/display/stories/${story.id}/ambience`;
    expect((await dm.agent.put(amb).set(CSRF).send({ soundId: howl.id, playing: true })).status).toBe(404);
    expect((await dm.agent.put(amb).set(CSRF).send({ effectVolume: 0.3 })).body.ambience).toMatchObject({ effectVolume: 0.3, volume: 0.6 });

    const base = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    const file = (id: string) => request(app).get(`/api/display/t/${base}/effects/${id}`);
    expect((await file(howl.id)).status).toBe(200);
    for (const id of [music.id, foreign.id]) expect((await file(id)).status).toBe(404);
  });
});
