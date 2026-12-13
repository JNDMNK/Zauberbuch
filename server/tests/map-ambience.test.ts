import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Geräusche je Karte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('startet Geräuschkulisse und Wetter der Karte, wenn sie auf die Tisch-Anzeige kommt', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const snd = (await dm.agent.post(`/api/sounds/stories/${story.id}?name=Höhle`).set(CSRF).set('Content-Type', 'audio/mpeg').send(Buffer.alloc(4000, 7))).body.sound;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Mine', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const plain = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Wiese', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const saved = (await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ soundId: snd.id, weather: 'fog', shown: true })).body.map;
    expect(saved).toMatchObject({ soundId: snd.id, weather: 'fog' });
    // Spieler sehen die Einstellungen nicht
    const pm = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: { id: string }) => m.id === map.id);
    expect(pm).toMatchObject({ soundId: null, weather: 'keep' });

    const base = `/api/display/stories/${story.id}`;
    let st = (await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: map.id })).body;
    expect(st.ambience).toMatchObject({ soundId: snd.id, playing: true, weather: 'fog' });
    // DM stoppt die Musik; gleiche Karte erneut zeigen startet sie nicht neu
    await dm.agent.put(`${base}/ambience`).set(CSRF).send({ playing: false });
    st = (await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: map.id })).body;
    expect(st.ambience.playing).toBe(false);
    // Karte ohne eigene Kulisse ändert nichts
    st = (await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: plain.id })).body;
    expect(st.ambience).toMatchObject({ soundId: snd.id, playing: false, weather: 'fog' });
  });
});
