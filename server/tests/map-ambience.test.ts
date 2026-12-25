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

  it('wirkt im Kampf und bei Änderungen sofort', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const sound = async (name: string) => (await dm.agent.post(`/api/sounds/stories/${story.id}?name=${name}`).set(CSRF).set('Content-Type', 'audio/mpeg').send(Buffer.alloc(4000, 7))).body.sound;
    const [a, b] = [await sound('A'), await sound('B')];
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const newMap = async (name: string, set: object) => {
      const { map } = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name, imageUrl: url, cols: 10, rows: 10 })).body;
      await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send(set).expect(200);
      return map.id as string;
    };
    const put = (id: string, body: object) => dm.agent.put(`/api/maps/${id}`).set(CSRF).send(body).expect(200);
    const base = `/api/display/stories/${story.id}`;
    const now = async () => (await dm.agent.get(base)).body;
    const mine = await newMap('Mine', { soundId: a.id, weather: 'fog' });
    const pass = await newMap('Pass', { soundId: b.id, weather: 'snow' });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: mine }).expect(200);

    // nicht auf der Anzeige: nur gespeichert
    await put(mine, { weather: 'rain' });
    expect((await now()).ambience.weather).toBe('none');

    // Kampf zeigen startet Musik und Wetter seiner Karte
    await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'combat', id: enc.id }).expect(200);
    expect(await now()).toMatchObject({ mapId: mine, ambience: { soundId: a.id, playing: true, weather: 'rain' } });

    // Auswahl während des Kampfs wirkt sofort, eine andere Karte nicht
    await put(mine, { weather: 'embers' });
    await put(mine, { soundId: b.id });
    await put(pass, { weather: 'storm' });
    expect((await now()).ambience).toMatchObject({ soundId: b.id, playing: true, weather: 'embers' });
    await put(mine, { weather: 'keep' });
    expect((await now()).ambience.weather).toBe('embers');
    await put(mine, { soundId: null });
    expect((await now()).ambience.playing).toBe(false);

    // angehaltene Musik bleibt aus, wenn sich anderes an der Karte ändert oder statt des Kampfs die Karte selbst kommt
    await put(mine, { soundId: a.id });
    await dm.agent.put(`${base}/ambience`).set(CSRF).send({ playing: false });
    await put(mine, { name: 'Alte Mine' });
    await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'map', id: mine }).expect(200);
    expect((await now()).ambience.playing).toBe(false);

    // von Hand gestartete Musik läuft weiter, wenn die Karte keine mehr hat
    await dm.agent.put(`${base}/ambience`).set(CSRF).send({ soundId: b.id, playing: true });
    await put(mine, { soundId: null });
    expect((await now()).ambience).toMatchObject({ soundId: b.id, playing: true });

    // gezeigter Kampf bekommt eine andere Karte; gelöschte Musik verhindert deren Wetter nicht
    await dm.agent.put(`${base}/state`).set(CSRF).send({ kind: 'combat', id: enc.id }).expect(200);
    await dm.agent.delete(`/api/sounds/${b.id}`).set(CSRF).expect(204);
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: pass }).expect(200);
    expect(await now()).toMatchObject({ mapId: pass, ambience: { playing: false, weather: 'storm' } });
  });
});
