import { beforeEach, describe, expect, it } from 'vitest';
import { daysLeft, kmPerDay, rollWeather, weatherEffect } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

describe('Reise-Hilfen', () => {
  it('rechnet Tempo, Gelände und Wetter', () => {
    expect(kmPerDay('normal', false)).toBe(36);
    expect(kmPerDay('fast', true)).toBe(22.5);
    expect(daysLeft({ distance: 100, travelled: 0, pace: 'normal', difficult: false })).toBe(3);
    expect(rollWeather('arctic', () => 0).temperature).toBe('freezing');
    expect(weatherEffect({ temperature: 'freezing', wind: 'calm', precipitation: 'light' })).toBe('snow');
    expect(weatherEffect({ temperature: 'warm', wind: 'strong', precipitation: 'heavy' })).toBe('storm');
    expect(weatherEffect({ temperature: 'mild', wind: 'calm', precipitation: 'none' })).toBe('none');
  });
});

describe('Reise-Modus', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('lässt Tage vergehen, verbraucht Rationen, stellt den Kalender weiter; Spieler sehen keine Begegnungen', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...full.data, inventory: [{ name: 'Rationen (1 Tag)', qty: 1, weight: 2, ref: null }] } });
    await dm.agent.post(`/api/party/stories/${story.id}/items`).set(CSRF).send({ name: 'Proviant', qty: 1 });
    await dm.agent.put(`/api/calendar/stories/${story.id}/date`).set(CSRF).send({ year: 1, month: 0, day: 1, hour: 8 });

    expect((await frodo.agent.post(`/api/travel/stories/${story.id}`).set(CSRF).send({ name: 'Nach Bree', distance: 80 })).status).toBe(403);
    const created = await dm.agent.post(`/api/travel/stories/${story.id}`).set(CSRF).send({ name: 'Nach Bree', from: 'Hobbingen', to: 'Bree', distance: 80, encounterChance: 100, terrain: 'forest' });
    expect(created.status).toBe(201);
    const id = created.body.id;

    const d1 = await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    expect(d1.status).toBe(200);
    expect(d1.body.day).toMatchObject({ day: 1, km: 36, fed: ['Frodo'], hungry: [] });
    expect(d1.body.day.date).toContain('2.');
    expect(d1.body.day.encounter?.groups.length).toBeGreaterThan(0);
    // Tag 2: eigene Ration aufgebraucht → aus dem gemeinsamen Inventar
    const d2 = await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    expect(d2.body.day.fromParty).toEqual(['Frodo']);
    expect(d2.body.state.partyRations).toBe(0);
    // Tag 3: nichts mehr, Rest der Strecke
    const d3 = await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    expect(d3.body.day).toMatchObject({ km: 8, hungry: ['Frodo'] });
    expect(d3.body.state.journeys[0].travelled).toBe(80);
    expect((await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({})).body.error.code).toBe('journey_arrived');

    const player = (await frodo.agent.get(`/api/travel/stories/${story.id}`)).body;
    expect(player.isDm).toBe(false);
    expect(player.journeys[0].days.every((d: { encounter: unknown }) => d.encounter === null)).toBe(true);
    expect(player.supplies).toEqual([{ name: 'Frodo', rations: 0 }]);
    const cal = (await frodo.agent.get(`/api/calendar/stories/${story.id}`)).body;
    expect(cal.now.day).toBe(4);

    // zurücknehmen
    const undo = await dm.agent.delete(`/api/travel/${id}/day`).set(CSRF);
    expect(undo.body.journeys[0]).toMatchObject({ travelled: 72 });
    expect(undo.body.journeys[0].days).toHaveLength(2);
  });
});
