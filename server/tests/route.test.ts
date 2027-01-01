import { beforeEach, describe, expect, it } from 'vitest';
import { emptyPlan, mapJourney, routeAt, routeLength, simplifyRoute, splitRoute, type JourneyDto, type StoryMapDto } from '@zauberbuch/shared';
import { prisma } from '../src/lib/prisma';
import { CSRF, app, createUser, resetDb } from './helpers';
import request from 'supertest';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Weg rechnen', () => {
  const l = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }];
  it('misst im Seitenverhältnis des Bildes und teilt an der richtigen Stelle', () => {
    expect(routeLength(l, 0.5)).toBe(1);
    expect(splitRoute(l, 0.5, 0.75)).toEqual({ done: [l[0], l[1], { x: 0.5, y: 0.5 }], ahead: [{ x: 0.5, y: 0.5 }, l[2]] });
    expect(splitRoute(l, 0.5, 0)).toEqual({ done: [l[0]], ahead: l });
    expect(splitRoute(l, 0.5, 5)).toEqual({ done: l, ahead: [] });
    expect(routeAt(l, 0.5, 0.25)).toEqual({ x: 0.25, y: 0 });
  });
  it('kommt mit doppelten Punkten zurecht', () => {
    const same = [{ x: 0.2, y: 0.2 }, { x: 0.2, y: 0.2 }];
    expect(splitRoute(same, 1, 0)).toEqual({ done: same, ahead: [] });
    expect(routeAt(same, 1, 0.5)).toEqual(same[0]);
  });
  it('dünnt Freihandlinien aus, ohne Ecken zu verlieren', () => {
    const free = [...Array.from({ length: 50 }, (_, i) => ({ x: i / 100, y: 0 })), ...Array.from({ length: 51 }, (_, i) => ({ x: 0.5, y: i / 50 }))];
    expect(simplifyRoute(free, 1, 0.004)).toHaveLength(3);
  });
  it('steht am Ziel genau auf dem letzten Punkt', () => {
    const j = mapJourney({ id: 'j', name: 'n', from: '', to: '', distance: 80, travelled: 80, kmPerDay: [36, 36, 8], route: l }, 0.5, true)!;
    expect(j.done.at(-1)).toEqual(l[2]);
    expect(j.ahead).toEqual([]);
    expect(j.camps).toHaveLength(2);
  });
});

describe('Weg auf der Karte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id] })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Eriador', imageUrl: url, cols: 20, rows: 10, aspect: 0.5 })).body.map as StoryMapDto;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    const id = (await dm.agent.post(`/api/travel/stories/${story.id}`).set(CSRF).send({ name: 'Nach Bree', from: 'Hobbingen', to: 'Bree', distance: 72, encounterChance: 0 })).body.id as string;
    const patch = (body: object) => dm.agent.patch(`/api/travel/${id}`).set(CSRF).send(body);
    const mapOf = async (who: typeof dm) => ((await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps as StoryMapDto[]).find((m) => m.id === map.id);
    const journeyOf = async (who: typeof dm) => ((await who.agent.get(`/api/travel/stories/${story.id}`)).body.journeys as JourneyDto[])[0];
    return { dm, frodo, story, map, id, patch, mapOf, journeyOf };
  }
  const route = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }];

  it('rückt mit jedem Reisetag vor, für Spieler und auf der Tisch-Anzeige', async () => {
    const { dm, frodo, story, map, id, patch, mapOf } = await setup();
    expect((await mapOf(dm))!.journey).toBeNull();
    expect((await patch({ mapId: map.id, route })).status).toBe(200);
    expect((await mapOf(frodo))!.journey).toMatchObject({ name: 'Nach Bree', done: [route[0]], ahead: route, camps: [] });

    await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    const { path } = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body;
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'map', id: map.id });
    const tv = (await request(app).get(`/api/display/t/${path.split('/').pop()}`)).body.map as StoryMapDto;
    for (const m of [(await mapOf(frodo))!, tv]) {
      expect(m.journey!.done.at(-1)!.x).toBeCloseTo(0.5);
      expect(m.journey!.ahead).toHaveLength(2);
    }
    await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    const end = (await mapOf(frodo))!.journey!;
    expect(end.done).toEqual(route);
    expect(end.camps[0].x).toBeCloseTo(0.5);
    await dm.agent.delete(`/api/travel/${id}/day`).set(CSRF);
    expect((await mapOf(dm))!.journey!.done.at(-1)!.x).toBeCloseTo(0.5);
  });

  it('verrät Spielern nur, was der DM zeigen will', async () => {
    const { dm, frodo, story, map, id, patch, mapOf, journeyOf } = await setup();
    await patch({ mapId: map.id, route, routeAhead: false });
    await dm.agent.post(`/api/travel/${id}/day`).set(CSRF).send({});
    const seen = (await mapOf(frodo))!.journey!;
    expect(seen.ahead).toEqual([]);
    expect(Math.max(...seen.done.map((p) => p.x))).toBeCloseTo(0.5);
    expect((await mapOf(dm))!.journey!.ahead).toHaveLength(2);
    expect(await journeyOf(frodo)).toMatchObject({ mapId: map.id, route: [] });
    expect((await journeyOf(dm)).route).toEqual(route);

    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: false });
    expect((await journeyOf(frodo)).mapId).toBeNull();
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
    await patch({ public: false });
    expect((await mapOf(frodo))!.journey).toBeNull();
    expect((await mapOf(dm))!.journey).not.toBeNull();

    // neue Reise: die alte ist nicht mehr unterwegs
    await dm.agent.post(`/api/travel/stories/${story.id}`).set(CSRF).send({ name: 'Weiter', distance: 10 });
    expect((await mapOf(dm))!.journey).toBeNull();
  });

  it('prüft Karte und Punkte, lässt Spieler nicht zeichnen', async () => {
    const { dm, frodo, map, id, patch } = await setup();
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Mordor' })).body.story;
    const foreign = (await dm.agent.post(`/api/travel/stories/${other.id}`).set(CSRF).send({ name: 'X', distance: 5, mapId: map.id, route })).status;
    expect(foreign).toBe(404);
    expect(await prisma.journey.count({ where: { storyId: other.id } })).toBe(0);
    expect((await patch({ mapId: map.id, route: [route[0]] })).status).toBe(400);
    expect((await patch({ route: [route[0], { x: 1.2, y: 0 }] })).status).toBe(400);
    expect((await frodo.agent.patch(`/api/travel/${id}`).set(CSRF).send({ mapId: map.id, route })).status).toBe(403);
  });

  it('rückt beim Vergrößern einer gebauten Karte mit', async () => {
    const { dm, story, map, patch, mapOf } = await setup();
    const plan = emptyPlan(20, 10);
    const built = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Gebaut', plan, imageUrl: map.imageUrl })).body.map as StoryMapDto;
    expect((await patch({ mapId: built.id, route })).status).toBe(200);
    expect((await mapOf(dm))!.journey).toBeNull();
    const r = await dm.agent.put(`/api/maps/${built.id}/plan`).set(CSRF).send({ plan: emptyPlan(40, 10), imageUrl: map.imageUrl, resize: { x: 20, y: 0, cols: 20, rows: 10 } });
    expect(r.status).toBe(200);
    expect(r.body.map.journey.ahead.map((p: { x: number }) => p.x)).toEqual([0.55, 0.95]);
  });

  it('übersteht den Papierkorb: Karte weg, Reise bleibt, Karte zurück mit Weg', async () => {
    const { dm, map, patch, mapOf, journeyOf } = await setup();
    await patch({ mapId: map.id, route });
    expect((await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF)).status).toBeLessThan(300);
    expect((await journeyOf(dm)).mapId).toBeNull();
    const item = (await prisma.trashItem.findFirstOrThrow({ where: { entityId: map.id } })).id;
    const { restoreFromTrash } = await import('../src/lib/trash');
    await restoreFromTrash(item);
    expect((await mapOf(dm))!.journey).toMatchObject({ ahead: route });
  });
});
