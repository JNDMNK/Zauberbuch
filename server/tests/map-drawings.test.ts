import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_STROKE_POINTS, emptyPlan, thinStroke, type MapStrokeDto } from '@zauberbuch/shared';
import { prisma } from '../src/lib/prisma';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const stroke = (id: string, more: object = {}) => ({ id, color: 'red', points: [0.1, 0.1, 0.5, 0.5], ...more });

async function setup(shown = true) {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const sam = await createUser('sam');
  const fremd = await createUser('saruman');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
  const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
  const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Minen', imageUrl: url, cols: 10, rows: 8 })).body.map;
  if (shown) await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
  const base = `/api/map-drawings/${map.id}`;
  const list = async (who: typeof dm) => ((await who.agent.get(base)).body.strokes as MapStrokeDto[]).map((s) => s.id);
  return { dm, frodo, sam, fremd, story, map, base, list };
}

describe('Zeichnungen auf Karten', () => {
  beforeEach(resetDb);

  it('alle Mitglieder zeichnen; jeder entfernt eigene Striche, der DM alles', async () => {
    const { dm, frodo, sam, fremd, map, base, list } = await setup();
    const before = (await prisma.storyMap.findUniqueOrThrow({ where: { id: map.id } })).updatedAt;
    const r = await frodo.agent.post(base).set(CSRF).send(stroke('frodo001', { arrow: true }));
    expect(r.status).toBe(201);
    expect(r.body.stroke).toMatchObject({ id: 'frodo001', by: 'frodo', userId: frodo.user.id, arrow: true, thick: false, points: [0.1, 0.1, 0.5, 0.5] });
    expect((await sam.agent.post(base).set(CSRF).send(stroke('sam00001'))).status).toBe(201);
    expect((await sam.agent.post(base).set(CSRF).send(stroke('sam00002'))).status).toBe(201);
    expect((await dm.agent.post(base).set(CSRF).send(stroke('meister1'))).status).toBe(201);
    expect((await sam.agent.post(base).set(CSRF).send(stroke('frodo001'))).status).toBe(409);
    expect(await list(frodo)).toEqual(['frodo001', 'sam00001', 'sam00002', 'meister1']);
    // das Kartenbild der Spieler hängt am Stand der Karte: Zeichnen ändert ihn nicht
    expect((await prisma.storyMap.findUniqueOrThrow({ where: { id: map.id } })).updatedAt).toEqual(before);

    expect((await sam.agent.delete(`${base}/strokes/frodo001`).set(CSRF)).status).toBe(403);
    expect((await sam.agent.delete(`${base}/strokes/sam00002`).set(CSRF)).status).toBe(204);
    expect((await sam.agent.delete(`${base}?who=all`).set(CSRF)).status).toBe(403);
    expect((await sam.agent.delete(`${base}?who=mine`).set(CSRF)).status).toBe(204);
    expect(await list(dm)).toEqual(['frodo001', 'meister1']);
    expect((await dm.agent.delete(base).set(CSRF)).status).toBe(400);
    expect((await dm.agent.delete(`${base}?who=all`).set(CSRF)).status).toBe(204);
    expect(await list(frodo)).toEqual([]);

    expect((await fremd.agent.get(base)).status).toBe(404);
    expect((await fremd.agent.post(base).set(CSRF).send(stroke('fremd001'))).status).toBe(404);
  });

  it('nicht freigegebene Karte nur für DMs; ungültige Striche; live speichert nichts', async () => {
    const { dm, frodo, base, list } = await setup(false);
    expect((await frodo.agent.get(base)).status).toBe(404);
    expect((await frodo.agent.post(`${base}/live`).set(CSRF).send(stroke('frodo001'))).status).toBe(404);
    expect((await dm.agent.post(`${base}/live`).set(CSRF).send(stroke('meister1'))).status).toBe(204);
    expect(await list(dm)).toEqual([]);
    for (const bad of [{ points: [0.1, 0.1] }, { points: [0.1, 0.1, 0.2] }, { points: [0.1, 0.1, 2, 0.2] }, { color: 'pink' }, { id: 'x' }, { points: Array(MAX_STROKE_POINTS * 2 + 2).fill(0.5) }])
      expect((await dm.agent.post(base).set(CSRF).send(stroke('meister1', bad))).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
  });

  it('Tisch-Anzeige: nur die gezeigte Karte, ohne Benutzerkennung', async () => {
    const { dm, story, map, base } = await setup(false);
    await dm.agent.post(base).set(CSRF).send(stroke('meister1'));
    const { path } = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body;
    const url = `/api/display/t/${path.split('/').pop()}/maps/${map.id}/drawings`;
    expect((await dm.agent.get(url)).status).toBe(404);
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'map', id: map.id });
    expect((await dm.agent.get(url)).body.strokes).toEqual([expect.objectContaining({ id: 'meister1', by: 'meister', userId: '' })]);
  });

  it('Papierkorb bringt die Zeichnung zurück, eine Kopie beginnt leer', async () => {
    const { dm, map, base, list } = await setup();
    await dm.agent.post(base).set(CSRF).send(stroke('meister1'));
    const copy = (await dm.agent.post(`/api/maps/${map.id}/duplicate`).set(CSRF).send({ name: 'Kopie', loot: false })).body.map;
    expect((await dm.agent.get(`/api/map-drawings/${copy.id}`)).body.strokes).toEqual([]);
    expect((await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF)).status).toBeLessThan(300);
    expect(await prisma.mapStroke.count()).toBe(0);
    const item = await prisma.trashItem.findFirstOrThrow({ where: { entityId: map.id } });
    expect((await dm.agent.post(`/api/trash/${item.id}/restore`).set(CSRF).send({})).status).toBeLessThan(300);
    expect(await list(dm)).toEqual(['meister1']);
  });

  it('andere Kartengröße: Striche rücken mit', async () => {
    const { dm, story } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const plan = emptyPlan(20, 16, 'g');
    const made = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Gebaut', imageUrl: url, plan });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.map.id;
    await dm.agent.post(`/api/map-drawings/${id}`).set(CSRF).send(stroke('meister1', { points: [0.5, 0.5, 0.25, 0.25] }));
    // links und oben kommen 20 bzw. 16 Felder dazu: alles liegt in der rechten unteren Hälfte
    const r = await dm.agent.put(`/api/maps/${id}/plan`).set(CSRF).send({ plan: emptyPlan(40, 32, 'g'), imageUrl: url, resize: { cols: 20, rows: 16, x: 20, y: 16 } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const [s] = (await dm.agent.get(`/api/map-drawings/${id}`)).body.strokes as MapStrokeDto[];
    [0.75, 0.75, 0.625, 0.625].forEach((v, n) => expect(s.points[n]).toBeCloseTo(v));
  });

  it('lange Striche werden ausgedünnt, Anfang und Ende bleiben', () => {
    const p = Array.from({ length: 2002 * 2 }, (_, n) => (n >> 1) / 2001);
    const q = thinStroke(p);
    expect(q.length).toBeLessThanOrEqual(MAX_STROKE_POINTS * 2);
    expect(q.length % 2).toBe(0);
    expect([q[0], q[1], q.at(-2), q.at(-1)]).toEqual([0, 0, 1, 1]);
    expect(thinStroke([0, 0, 1, 1])).toEqual([0, 0, 1, 1]);
  });
});
