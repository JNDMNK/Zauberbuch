import { beforeEach, describe, expect, it } from 'vitest';
import { coverBetween, gridOf, lightAt, sightBetween, type MapWall } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const N = 20;
const g = gridOf({ cols: N, rows: N });
let n = 0;
const at = (i: number, j: number, size = 1) => ({ id: `t${n++}`, x: (i + size / 2) / N, y: (j + size / 2) / N, size });
const wall = (x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'] = 'wall'): MapWall => ({ id: `w${n++}`, x1: x1 / N, y1: y1 / N, x2: x2 / N, y2: y2 / N, kind, open: false, locked: false, secret: false, gate: false });

describe('Deckung', () => {
  it('freie Fläche: keine Deckung; Mauer dazwischen: volle Deckung in beide Richtungen', () => {
    const a = at(2, 5);
    const b = at(10, 5);
    expect(coverBetween(g, [], a, b)).toEqual({ cover: 'none', reason: null, creatures: [] });
    const w = [wall(6, 0, 6, 20)];
    expect(coverBetween(g, w, a, b).cover).toBe('total');
    expect(coverBetween(g, w, b, a).cover).toBe('total');
  });

  it('Mauer genau an der Feldkante: Ecken auf der Mauer schauen nicht hindurch', () => {
    expect(coverBetween(g, [wall(6, 0, 6, 20)], at(5, 5), at(6, 5)).cover).toBe('total');
    // entlang der Mauer ist frei
    expect(coverBetween(g, [wall(6, 0, 6, 20)], at(5, 5), at(5, 9)).cover).toBe('none');
  });

  it('Mauerecke gibt Teildeckung, geschlossene Tür volle, offene keine', () => {
    // Mauer endet auf halber Höhe des Zielfelds (Zielspalte 10, Zeile 5): untere Hälfte frei
    expect(coverBetween(g, [wall(10, 0, 10, 5.5)], at(2, 5), at(10, 5))).toMatchObject({ cover: 'half', reason: 'wall' });
    const door = wall(6, 5, 6, 6, 'door');
    const hall = [wall(6, 0, 6, 5), wall(6, 6, 6, 20)];
    expect(coverBetween(g, [...hall, door], at(5, 5), at(8, 5)).cover).toBe('total');
    expect(coverBetween(g, [...hall, { ...door, open: true }], at(5, 5), at(8, 5)).cover).toBe('none');
  });

  it('Kreatur im Weg: halbe Deckung mit Namen; Fenster: Dreiviertel; Nachbar daneben zählt nicht', () => {
    const a = at(2, 5);
    const b = at(8, 5);
    const ork = at(5, 5);
    expect(coverBetween(g, [], a, b, [ork, a, b])).toEqual({ cover: 'half', reason: 'creature', creatures: [ork.id] });
    expect(coverBetween(g, [], a, b, [at(5, 7)]).cover).toBe('none');
    expect(coverBetween(g, [wall(6, 0, 6, 20, 'window')], a, b)).toMatchObject({ cover: 'threeQuarters', reason: 'window' });
    // großer Angreifer wählt das günstigste seiner Felder und schaut am Ork vorbei
    expect(coverBetween(g, [], at(1, 5, 2), b, [ork]).cover).toBe('none');
  });

  it('Licht: Dunkelheit braucht Dunkelsicht oder Lichtquelle', () => {
    const a = at(2, 5);
    const b = at(10, 5); // 8 Felder = 12 m
    expect(sightBetween(g, [], a, b, [], 'dark', 0)).toMatchObject({ sees: false, blockedBy: 'dark', cover: 'none' });
    expect(sightBetween(g, [], a, b, [], 'dark', 18)).toMatchObject({ sees: true });
    expect(sightBetween(g, [], a, b, [], 'dark', 9)).toMatchObject({ sees: false });
    expect(sightBetween(g, [], a, b, [], 'dark', null)).toMatchObject({ sees: null });
    const torch = { ...at(8, 5), bright: 6 };
    expect(lightAt(g, [], 'dark', [torch], b)).toBe('bright');
    expect(lightAt(g, [], 'dark', [{ ...torch, bright: 1.5 }], b)).toBe('dim');
    expect(lightAt(g, [wall(9, 0, 9, 20)], 'dark', [torch], b)).toBe('dark');
  });
});

describe('GET /api/maps/:id/sight', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM rechnet mit allem, Spieler nur mit sichtbaren Figuren und ohne fremde Dunkelsicht', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const m = await prisma.storyMap.create({
      data: {
        storyId: story.id,
        name: 'Halle',
        imageUrl: '/x.png',
        cols: N,
        rows: N,
        shown: false,
        lighting: 'dark',
        fogEnabled: false,
        walls: JSON.stringify([{ ...wall(12, 0, 12, 20, 'door'), secret: true }]),
        tokens: JSON.stringify([
          { ...at(2, 5), id: 'f', label: 'Frodo', characterId: fc.id },
          { ...at(5, 5), id: 'ork', label: 'Ork', darkvision: 18 },
          { ...at(4, 5), id: 'geist', label: 'Geist', visible: false },
          { ...at(15, 5), id: 'troll', label: 'Troll' },
        ]),
      },
    });
    const get = (who: typeof dm, from: string, to: string) => who.agent.get(`/api/maps/${m.id}/sight?from=${from}&to=${to}`);
    const d = await get(dm, 'f', 'ork');
    expect(d.status).toBe(200);
    expect(d.body.sight).toMatchObject({ distanceM: 4.5, forth: { sees: false, blockedBy: 'dark', cover: 'half', creatures: ['geist'] }, back: { sees: true } });
    expect((await get(frodo, 'f', 'ork')).status).toBe(404); // nicht freigegeben
    await prisma.storyMap.update({ where: { id: m.id }, data: { shown: true } });
    // Spieler: verborgene Figur verrät sich nicht, Dunkelsicht des Orks unbekannt
    expect((await get(frodo, 'f', 'ork')).body.sight).toMatchObject({ forth: { cover: 'none', creatures: [], sees: false }, back: { sees: null } });
    expect((await get(frodo, 'f', 'geist')).status).toBe(404);
    expect((await get(frodo, 'f', 'troll')).body.sight.forth).toMatchObject({ cover: 'total', reason: 'wall' });
    expect((await get(dm, 'f', 'f')).status).toBe(404);
    expect((await get(fremd, 'f', 'ork')).status).toBe(404);
  });
});
