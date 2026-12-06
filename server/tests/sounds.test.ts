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
});
