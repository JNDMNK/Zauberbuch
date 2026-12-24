import { beforeEach, describe, expect, it } from 'vitest';
import { CALENDAR_PRESETS, durationHours } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

type E = { id: string; name: string; remaining: number | null; hidden: boolean; canEnd: boolean };

describe('Laufende Effekte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const c = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const url = `/api/effects/characters/${c.id}`;
    const list = async (who: typeof dm) => (await who.agent.get(url)).body.effects as E[];
    const add = (who: typeof dm, body: object) => who.agent.post(url).set(CSRF).send(body);
    const advance = (hours: number, rest?: string) => dm.agent.post(`/api/calendar/stories/${story.id}/advance`).set(CSRF).send({ hours, rest });
    const setDate = (year: number) => dm.agent.put(`/api/calendar/stories/${story.id}/date`).set(CSRF).send({ year, month: 2, day: 9, hour: 8 });
    return { dm, frodo, sam, story, c, url, list, add, advance, setDate };
  }

  it('Zauberdauer in Stunden', () => {
    expect(durationHours('8 Stunden')).toBe(8);
    expect(durationHours(null, '1 hour')).toBe(1);
    expect(durationHours('10 Tage')).toBe(240);
    expect(durationHours('1 Tag')).toBe(24);
    expect(durationHours('10 Minuten', '10 minutes')).toBeNull();
    expect(durationHours('Unmittelbar')).toBeNull();
  });

  it('Zeit im Kalender beendet Effekte, Zurückstellen belebt sie wieder; erstes Datum und Umbau lassen die Restdauer', async () => {
    const { dm, frodo, story, list, add, advance, setDate } = await setup();
    expect((await add(frodo, { name: 'Magierrüstung', hours: 8 })).status).toBe(201);
    await setDate(1418); // erstmals eingestellt: keine 1417 Jahre vergangen
    expect(await list(frodo)).toMatchObject([{ name: 'Magierrüstung', remaining: 8, canEnd: true }]);
    expect((await advance(5)).body.endedEffects).toEqual([]);
    expect((await list(frodo))[0].remaining).toBe(3);
    await dm.agent.put(`/api/calendar/stories/${story.id}/config`).set(CSRF).send(CALENDAR_PRESETS.gregorian);
    expect((await list(frodo))[0].remaining).toBe(3);
    expect((await advance(3)).body.endedEffects).toEqual([{ character: 'Frodo', name: 'Magierrüstung', hidden: false }]);
    expect(await list(frodo)).toEqual([]);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'effect_ended' } })).toBe(1);
    await advance(-2);
    expect((await list(frodo))[0].remaining).toBe(2);
    // Datum weit nach vorn: abgelaufen
    await setDate(1500);
    expect(await list(frodo)).toEqual([]);
  });

  it('Rast im Bogen und Rast der Gruppe', async () => {
    const { frodo, sam, url, list, add, advance } = await setup();
    await add(frodo, { name: 'Kurz', rest: 'short' });
    await add(frodo, { name: 'Lang', rest: 'long' });
    await add(frodo, { name: 'Bleibt' });
    expect((await sam.agent.post(`${url}/rest`).set(CSRF).send({ kind: 'short' })).status).toBe(404);
    expect((await frodo.agent.post(`${url}/rest`).set(CSRF).send({ kind: 'short' })).body.ended).toEqual(['Kurz']);
    expect((await list(frodo)).map((e) => e.name)).toEqual(['Lang', 'Bleibt']);
    expect((await advance(8, 'long')).body.endedEffects.map((e: { name: string }) => e.name)).toEqual(['Lang']);
    expect((await list(frodo)).map((e) => e.name)).toEqual(['Bleibt']);
    // Zeit zurückstellen belebt durch Rast Beendetes nicht
    await advance(-8);
    expect((await list(frodo)).map((e) => e.name)).toEqual(['Bleibt']);
  });

  it('Rechte: verdeckte Flüche nur beim DM, vom DM Eingetragenes beendet nur der DM', async () => {
    const { dm, frodo, sam, story, url, list, add, advance } = await setup();
    expect((await sam.agent.get(url)).status).toBe(404);
    expect((await add(sam, { name: 'x' })).status).toBe(404);
    expect((await add(frodo, { name: 'x', hidden: true })).status).toBe(403);
    await add(dm, { name: 'Fluch', hidden: true, hours: 24, rest: 'long' });
    expect(await list(frodo)).toEqual([]);
    const [curse] = await list(dm);
    expect(curse).toMatchObject({ name: 'Fluch', hidden: true, canEnd: true });
    expect((await frodo.agent.delete(`/api/effects/${curse.id}`).set(CSRF)).status).toBe(404);
    expect((await dm.agent.get(`/api/dm-screen/stories/${story.id}`)).body.characters[0].effects).toMatchObject([{ name: 'Fluch', remaining: 24, hidden: true }]);
    // Aufdecken: jetzt sichtbar, aber nicht vom Spieler zu beenden
    expect((await dm.agent.put(`/api/effects/${curse.id}`).set(CSRF).send({ hidden: false })).status).toBe(200);
    expect(await list(frodo)).toMatchObject([{ name: 'Fluch', canEnd: false }]);
    expect((await frodo.agent.delete(`/api/effects/${curse.id}`).set(CSRF)).status).toBe(403);
    expect((await frodo.agent.put(`/api/effects/${curse.id}`).set(CSRF).send({ hidden: true })).status).toBe(403);
    // verdeckt beendet: Spieler erfährt nichts
    await dm.agent.put(`/api/effects/${curse.id}`).set(CSRF).send({ hidden: true });
    expect((await frodo.agent.post(`${url}/rest`).set(CSRF).send({ kind: 'long' })).body.ended).toEqual([]);
    expect(await list(dm)).toEqual([]);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'effect_ended' } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: dm.user.id, type: 'effect_ended' } })).toBe(1);
    await add(dm, { name: 'Segen', hours: 1 });
    expect((await advance(1)).body.endedEffects).toHaveLength(1);
  });
});
