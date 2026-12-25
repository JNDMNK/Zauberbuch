import { beforeEach, describe, expect, it } from 'vitest';
import { computeVisibility, darkvisionFromText, decodeFog, gridOf, type MapWall } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

// 10 × 10 Felder, Bild quadratisch; Feld (i, j) Mitte bei ((i+0.5)/10, (j+0.5)/10)
const g = gridOf({ cols: 10, rows: 10 });
const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });
const idx = (i: number, j: number) => j * 10 + i;
const wall = (x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'] = 'wall', open = false): MapWall => ({ id: `${x1}${y1}${x2}${y2}${kind}`, x1: x1 / 10, y1: y1 / 10, x2: x2 / 10, y2: y2 / 10, kind, open, locked: false, secret: false, gate: false });

describe('Sicht', () => {
  it('Mauern blockieren, Fenster und offene Türen nicht', () => {
    const viewer = [{ ...at(1, 5), darkvision: 0 }];
    const blocked = computeVisibility(g, [wall(5, 0, 5, 10)], 'bright', viewer, []);
    expect(blocked[idx(3, 5)]).toBe(true);
    expect(blocked[idx(7, 5)]).toBe(false);
    expect(computeVisibility(g, [wall(5, 0, 5, 10, 'window')], 'bright', viewer, [])[idx(7, 5)]).toBe(true);
    expect(computeVisibility(g, [wall(5, 0, 5, 10, 'door', false)], 'bright', viewer, [])[idx(7, 5)]).toBe(false);
    expect(computeVisibility(g, [wall(5, 0, 5, 10, 'door', true)], 'bright', viewer, [])[idx(7, 5)]).toBe(true);
  });

  it('Dunkelheit: nur Dunkelsicht-Reichweite oder beleuchtete Felder', () => {
    const noDv = computeVisibility(g, [], 'dark', [{ ...at(0, 0), darkvision: 0 }], []);
    expect(noDv[idx(0, 0)]).toBe(true); // eigenes Feld
    expect(noDv[idx(3, 0)]).toBe(false);
    const dv = computeVisibility(g, [], 'dark', [{ ...at(0, 0), darkvision: 6 }], []); // 4 Felder
    expect(dv[idx(4, 0)]).toBe(true);
    expect(dv[idx(6, 0)]).toBe(false);
    // Fackel 6 m hell + 6 m dämmrig = 8 Felder Radius, bei Feld (8, 8)
    const torch = computeVisibility(g, [], 'dark', [{ ...at(0, 0), darkvision: 0 }], [{ ...at(8, 8), bright: 6 }]);
    expect(torch[idx(8, 8)]).toBe(true);
    expect(torch[idx(5, 5)]).toBe(true);
    expect(torch[idx(1, 0)]).toBe(false);
  });

  it('Dunkelsicht aus dem Bogen-Text', () => {
    expect(darkvisionFromText('Dunkelsicht 18 m')).toBe(18);
    expect(darkvisionFromText('', 'Superior Darkvision. 120 feet')).toBe(36);
    expect(darkvisionFromText('Dunkelsicht: Du siehst im Dämmerlicht …')).toBe(18);
    expect(darkvisionFromText('Passive Wahrnehmung 12')).toBe(0);
  });
});

describe('Automatischer Nebel', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('erkundet, was die Gruppe sieht; Spieler sehen fremde Figuren nur im sichtbaren Bereich', async () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const r = await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({
      shown: true,
      autoFog: true,
      walls: [wall(5, 0, 5, 10)],
      tokens: [
        { id: 'f', ...at(1, 5), label: 'Frodo', characterId: ch.id },
        { id: 'o', ...at(8, 5), label: 'Ork' },
        { id: 'g', ...at(3, 2), label: 'Goblin' },
      ],
    });
    // erkundet: linke Hälfte, rechts hinter der Mauer nicht
    const fog = decodeFog(r.body.map.fog, 100);
    expect(fog[idx(2, 5)]).toBe(true);
    expect(fog[idx(8, 5)]).toBe(false);
    const pv = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(pv.tokens.map((t: { label: string }) => t.label).sort()).toEqual(['Frodo', 'Goblin']);
    expect(decodeFog(pv.visible, 100)[idx(3, 2)]).toBe(true);
    // Licht aus: in Dunkelheit sieht Frodo (ohne Dunkelsicht) den Goblin nicht mehr, das Erkundete bleibt
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ lighting: 'dark' });
    const dark = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(dark.tokens.map((t: { label: string }) => t.label)).toEqual(['Frodo']);
    expect(decodeFog(dark.fog, 100)[idx(3, 2)]).toBe(true);
    // Fackel bei Frodo: Umgebung wieder sichtbar
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ tokens: [{ id: 'f', ...at(1, 5), label: 'Frodo', characterId: ch.id, light: 6 }, { id: 'g', ...at(3, 2), label: 'Goblin' }] });
    const lit = (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    expect(lit.tokens.map((t: { label: string }) => t.label).sort()).toEqual(['Frodo', 'Goblin']);
    const img = await frodo.agent.get(lit.imageUrl);
    expect(img.status).toBe(200);
  });
});
