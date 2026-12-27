import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { addRoom, buildingsOf, cutPiece, decodeFog, derivePlan, emptyPlan, keepSkies, movePiece, pastePiece, planRooms, planRoofed, rotatePiece, setEdges, splitMarks, toggleRoof, withMarks, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

/** 20 × 12 Felder Wiese: Haus aus zwei Räumen (2,2)–(9,6), daneben ein einzelnes Haus (12,2)–(16,6) */
const village = () => addRoom(addRoom(addRoom(emptyPlan(20, 12, 'g'), 2, 2, 4, 4, 'w'), 6, 2, 3, 4, 'w'), 12, 2, 4, 4, 'w');
const tap = (p: MapPlan, x: number, y: number, whole = true) => toggleRoof(p, planRooms(p), { x, y }, whole);
/** Räume ohne Dach, benannt nach je einem Feld darin */
const open = (p: MapPlan, ...at: [number, number][]) => { const r = planRooms(p); return at.map(([i, j]) => r.open.has(r.rooms.cells[j * p.cols + i])); };
const ROOMS: [number, number][] = [[2, 2], [8, 5], [15, 5]];

describe('Dach im Karten-Editor', () => {
  it('ein Tipp nimmt dem ganzen Gebäude das Dach, dem Nachbarhaus nicht; noch einer setzt es wieder drauf', () => {
    const off = tap(village(), 3.5, 3.5)!;
    expect(open(off, ...ROOMS)).toEqual([true, true, false]);
    expect(off.skies).toHaveLength(2);
    const s = splitMarks(off);
    expect(buildingsOf(off, planRoofed(off, derivePlan(off).walls, s.skies!)).map((b) => b.cells.length)).toEqual([16]);
    expect(tap(off, 7.5, 3.5)!.skies).toEqual([]);
    expect(tap(village(), 10.5, 3.5)).toBeNull();
  });

  it('nur ein Raum: der Rest des Gebäudes behält sein Dach', () => {
    const off = tap(village(), 7.5, 3.5, false)!;
    expect(open(off, ...ROOMS)).toEqual([false, true, false]);
    // ganzes Gebäude heißt: alles Angrenzende, das gerade genauso ist
    expect(open(tap(off, 3.5, 3.5)!, ...ROOMS)).toEqual([true, true, false]);
    expect(open(tap(off, 7.5, 3.5)!, ...ROOMS)).toEqual([false, false, false]);
  });

  it('Umbauen: ein Schuppen auf dem Punkt übernimmt das offene Dach nicht, geteilt bleibt das größte Stück offen', () => {
    const yard = tap(addRoom(emptyPlan(20, 12, 'g'), 2, 2, 9, 9, 'w'), 5, 5)!;
    const shed = keepSkies(yard, addRoom(yard, 5, 5, 3, 3, 'w'));
    expect(open(shed, [6, 6], [2, 2])).toEqual([false, true]);
    const wall = keepSkies(yard, setEdges(yard, Array.from({ length: 9 }, (_, n) => `v7,${n + 2}`), 'wall'));
    expect(open(wall, [3, 5], [9, 5])).toEqual([true, false]);
  });

  it('Kopieren, Drehen und Verschieben nehmen es mit, ein Stück Boden aus dem Raum nicht', () => {
    const off = tap(village(), 13.5, 3.5)!, house = { i: 12, j: 2, w: 4, h: 4 };
    const copy = pastePiece(off, rotatePiece(cutPiece(off, house)), 3, 7);
    expect(open(copy, [4, 8], [15, 5], [2, 2])).toEqual([true, true, false]);
    const moved = movePiece(off, house, { i: 12, j: 7 });
    expect([open(moved, [13, 8]), moved.skies!.length]).toEqual([[true], 1]);
    const inner = movePiece(off, { i: 13, j: 3, w: 2, h: 2 }, { i: 13, j: 8 });
    expect(open(inner, [12, 2])).toEqual([true]);
    // ein Haus mit Dach genau darüber: der überbaute Raum ist weg
    expect(open(pastePiece(off, cutPiece(village(), house), 12, 2), [15, 5])).toEqual([false]);
  });
});

describe('Dach auf der gespeicherten Karte', () => {
  beforeEach(async () => {
    await resetDb();
  });
  it('Spieler sehen kein Dach, es regnet hinein und ist taghell; ältere Seiten ohne die Angabe ändern nichts', async () => {
    const white = `data:image/png;base64,${(await sharp({ create: { width: 800, height: 480, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')}`;
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Auenland', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: white })).body;
    const off = tap(village(), 3.5, 3.5)!;
    const res = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Dorf', plan: off, imageUrl: url });
    expect(res.status).toBe(201);
    const map = res.body.map as StoryMapDto;
    expect(map.skies).toHaveLength(2);
    expect(map.plan!.skies).toBeUndefined();
    expect(open(withMarks(map.plan!, map), ...ROOMS)).toEqual([true, true, false]);

    const put = async (body: object) => (await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send(body)).body.map as StoryMapDto;
    await put({ shown: true, tokens: [{ id: 't', x: 10.5 / 20, y: 9.5 / 12, label: 'Frodo', characterId: ch.id, color: 'blue', visible: true, size: 1 }] });
    const mine = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0] as StoryMapDto;
    const covered = decodeFog(mine.covered, 240), cell = ([i, j]: [number, number]) => j * 20 + i;
    expect(ROOMS.map((r) => covered[cell(r)])).toEqual([false, false, true]);
    // was die Gruppe nicht sieht, bleibt auch ohne Dach verborgen
    expect(ROOMS.map((r) => decodeFog(mine.fog, 240)[cell(r)])[0]).toBe(false);
    await put({ fogEnabled: false });
    const dry = decodeFog(((await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0] as StoryMapDto).dry, 240);
    expect(ROOMS.map((r) => dry[cell(r)])).toEqual([false, false, true]);
    // Tageslicht: Das Lichtbild ist im offenen Haus so hell wie draußen, im anderen nicht
    const light = await sharp((await dm.agent.get(map.lightUrl)).body as Buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = ([i, j]: [number, number]) => light.data[((j * 12 + 6) * light.info.width + i * 12 + 6) * 3];
    expect(ROOMS.map((r) => lum(r) > 240)).toEqual([true, true, false]);

    const { skies: _s, ...older } = withMarks(map.plan!, map);
    const kept = await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: older, imageUrl: url });
    expect(kept.body.map.skies).toEqual(map.skies);
    const back = await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: { ...older, skies: [] }, imageUrl: url });
    expect(back.body.map.skies).toEqual([]);
  });
});
