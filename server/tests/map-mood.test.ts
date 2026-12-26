import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { LIGHT_PX, addRoom, addThing, buildingsOf, decodeFog, derivePlan, emptyPlan, encodeFog, paintFloor, planRoofed, samplePlans, setEdges, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

/** 14 × 10 Felder Wiese; Haus von (6,2) bis (11,7) mit Tür (West) und Kamin; Teich und Baum draußen */
function hut(): MapPlan {
  let p = addRoom(emptyPlan(14, 10, 'g'), 6, 2, 5, 5, 'w', false, 'wood');
  p = setEdges(p, ['v6,4'], 'door');
  p = paintFloor(p, 1, 7, 3, 2, 'o');
  p = paintFloor(p, 9, 5, 1, 1, 'o');
  p = addThing(p, 'tree', 2, 1);
  return addThing(p, 'torch', 9, 3);
}
const at = (i: number, j: number) => ({ x: (i + 0.5) / 14, y: (j + 0.5) / 10 });
const bits = (s: string) => decodeFog(s, 140);

describe('Gebäude', () => {
  it('ein Haus auf der Wiese trägt ein Dach, ein Verlies im Fels nicht', () => {
    const of = (p: MapPlan) => buildingsOf(p, planRoofed(p, derivePlan(p).walls, []));
    expect(of(hut()).map((b) => b.cells.length)).toEqual([25]);
    expect(of(samplePlans.crypt())).toHaveLength(0);
    expect(of(samplePlans.tavern()).length).toBeGreaterThan(0);
  });
});

describe('Stimmung auf Karten', () => {
  beforeEach(async () => {
    await resetDb();
  });
  async function setup() {
    const white = `data:image/png;base64,${(await sharp({ create: { width: 560, height: 400, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')}`;
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: white })).body;
    const built = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Hütte', plan: hut(), imageUrl: url })).body.map as StoryMapDto;
    const put = async (body: object) => (await dm.agent.put(`/api/maps/${built.id}`).set(CSRF).send(body)).body.map as StoryMapDto;
    const mine = async () => (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0] as StoryMapDto;
    const raw = async (u: string) => sharp((await frodo.agent.get(u)).body).removeAlpha().raw().toBuffer();
    /** Farbe in der Feldmitte des Spielerbilds bzw. des Lichts */
    const pixel = async (u: string, i: number, j: number, k: number) => { const d = await raw(u), o = ((j * k + k / 2) * 14 * k + i * k + k / 2) * 3; return [d[o], d[o + 1], d[o + 2]]; };
    const place = (i: number, j: number) => put({ tokens: [{ id: 'f', ...at(i, j), label: 'Frodo', characterId: ch.id }] });
    return { dm, frodo, story, built, put, mine, raw, pixel, place };
  }

  it('Dach: von draußen zu, innen offen; Bekanntes darunter ist verdeckt', async () => {
    const { built, put, mine, pixel, place } = await setup();
    expect(built.roofs).toBe(true);
    await put({ shown: true, markers: [{ id: 'm', ...at(9, 5), label: 'Schatz', note: '', color: 'red', visible: true }] });
    // drinnen: alles zu sehen, die Fackel brennt
    await place(8, 4);
    let m = await mine();
    expect(m.markers).toHaveLength(1);
    expect([m.covered, m.glows.map((l) => l.type)]).toEqual(['', ['torch']]);
    expect(await pixel(m.imageUrl, 9, 5, 40)).toEqual([255, 255, 255]);
    expect(bits(m.dry)[4 * 14 + 8]).toBe(true);
    // draußen: Dach drauf, Fackel, Marke, Wasser und Gelände darunter sind weg
    await place(3, 4);
    m = await mine();
    expect([m.markers.length, m.glows.length, m.dry]).toEqual([0, 0, '']);
    expect(bits(m.covered)[5 * 14 + 9]).toBe(true);
    expect([m.liquids[5 * 14 + 9], bits(m.terrain)[5 * 14 + 9], bits(m.terrain)[7 * 14 + 2]]).toEqual(['.', false, true]);
    const [r, g, b] = await pixel(m.imageUrl, 9, 5, 40);
    expect(r).toBeLessThan(200);
    expect(r).toBeGreaterThan(b);
    expect(g).toBeGreaterThan(20);
    expect(await pixel(m.imageUrl, 4, 4, 40)).toEqual([255, 255, 255]);
    // abgeschaltet: der bekannte Raum ist wieder abgedunkelt zu sehen
    await put({ roofs: false });
    expect(await mine()).toMatchObject({ covered: '', roofs: false });
    expect((await mine()).markers).toHaveLength(1);
  });

  it('Licht verrät nichts: Lampen im Nebel ändern weder das Bild noch die Liste', async () => {
    const { frodo, story, built, put, mine, raw, pixel, place, dm } = await setup();
    await put({ shown: true, lighting: 'dark', roofs: false, lights: built.lights.map((l) => ({ ...l, on: false })) });
    await place(3, 4);
    const before = await mine(), dark = await raw(before.lightUrl);
    // im Raum selbst; am Mauerrand zeigt schon das Kartenbild einen schmalen beleuchteten Saum
    const room = (d: Buffer) => Array.from({ length: 48 }, (_, y) => d.subarray(((30 + y) * 168 + 78) * 3, ((30 + y) * 168 + 126) * 3).toString('hex'));
    await put({ lights: built.lights.map((l) => ({ ...l, on: true })) });
    const after = await mine();
    expect(after.glows).toEqual([]);
    expect(room(await raw(after.lightUrl))).toEqual(room(dark));
    // der DM sieht den Schein, und wer im Raum steht, auch
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].glows).toHaveLength(1);
    await place(8, 4);
    const inside = await mine();
    expect(inside.glows).toHaveLength(1);
    const [r, , b] = await pixel(inside.lightUrl, 8, 3, LIGHT_PX);
    expect(r).toBeGreaterThan(200);
    expect(r).toBeGreaterThan(b + 30);
    // nicht freigegeben: kein Licht für Spieler
    await put({ shown: false });
    expect((await frodo.agent.get(inside.lightUrl)).status).toBe(404);
  });

  it('Schraffur nur, wo der Boden es nicht zeigt; Natur nur, was bekannt ist', async () => {
    const { built, put, mine, place } = await setup();
    expect(bits(built.roughFloor)).toEqual(bits(built.terrain));
    // von Hand auf die Wiese gemalt: bleibt schraffiert
    const painted = bits(built.terrain).map((v, n) => v || n === 0);
    const m = await put({ shown: true, terrain: encodeFog(painted) });
    expect([bits(m.terrain)[0], bits(m.roughFloor)[0], bits(m.roughFloor)[7 * 14 + 1]]).toEqual([true, false, true]);
    expect(m.nature?.trees).toHaveLength(1);
    expect(bits(m.nature!.sky)[4 * 14 + 8]).toBe(false);
    await put({ roofs: false });
    await place(8, 4);
    expect((await mine()).nature?.trees).toEqual([]);
  });

  it('Tisch-Anzeige: Licht über den geheimen Link; Export und Import behalten den Schalter', async () => {
    const { dm, story, built, put, place } = await setup();
    await put({ shown: true });
    await place(8, 4);
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'map', id: built.id });
    const { path } = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body;
    const token = path.split('/').pop();
    const shown = (await dm.agent.get(`/api/display/t/${token}`)).body.map as StoryMapDto;
    expect(shown.lightUrl).toMatch(new RegExp(`^/api/display/t/${token}/maps/${built.id}/light`));
    expect((await dm.agent.get(shown.lightUrl)).headers['content-type']).toBe('image/png');
    const file = (await dm.agent.get(`/api/story-tools/stories/${story.id}/export`)).body;
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Kopie', memberIds: [] })).body.story;
    await dm.agent.post(`/api/story-tools/stories/${other.id}/import`).set(CSRF).send(file);
    expect((await dm.agent.get(`/api/maps/stories/${other.id}`)).body.maps[0].roofs).toBe(true);
    // alte Dateien ohne den Schalter bleiben gültig, Dächer sind dann aus
    delete file.maps[0].roofs;
    const third = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Alt', memberIds: [] })).body.story;
    await dm.agent.post(`/api/story-tools/stories/${third.id}/import`).set(CSRF).send(file);
    expect((await dm.agent.get(`/api/maps/stories/${third.id}`)).body.maps[0].roofs).toBe(false);
  });
});
