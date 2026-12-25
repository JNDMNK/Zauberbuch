import { beforeEach, describe, expect, it } from 'vitest';
import { areaMask, FOG_SUB, addWall, cliffNear, computeSightArea, computeVisibility, coverBetween, derivePlan, emptyPlan, encodeFog, lightAt, mapPlanSchema, planGrid, planRelief, reachableCells, samplePlans, setHeight, setRamp, type MapPlan, type RampKind } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** 12 × 6: Tal (Spalten 0–3), Hang Stufe 1 (4–7), Gipfel Stufe 2 (8–11) */
const steps = () => setHeight(setHeight(emptyPlan(12, 6, 'g'), 4, 0, 4, 6, 1), 8, 0, 4, 6, 2);
const pt = (p: MapPlan, i: number, j: number, size = 1) => ({ x: (i + size / 2) / p.cols, y: (j + size / 2) / p.rows, size });
const look = (p: MapPlan, i: number, j: number, size = 1) => {
  const args: Parameters<typeof computeVisibility> = [planGrid(p), derivePlan(p).walls, 'bright', [{ ...pt(p, i, j, size), darkvision: 0 }], [], null, planRelief(p)];
  const cells = computeVisibility(...args), mask = areaMask(planGrid(p), computeSightArea(...args));
  return (a: number, b: number) => {
    // Bild und Regeln müssen dasselbe sagen
    expect(mask[(b * FOG_SUB + 4) * p.cols * FOG_SUB + a * FOG_SUB + 4], `Bild ${a},${b}`).toBe(cells[b * p.cols + a] ? 1 : 0);
    return cells[b * p.cols + a];
  };
};

describe('Höhenstufen', () => {
  it('oben sieht hinunter, unten sieht nichts von oben, die Mitte nur bis zu ihrer Stufe', () => {
    const p = steps();
    const row = (i: number) => [1, 5, 10].map((a) => look(p, i, 2)(a, 3));
    expect(row(1)).toEqual([true, false, false]);
    expect(row(5)).toEqual([true, true, false]);
    expect(row(10)).toEqual([true, true, true]);
    // ohne Höhen ändert sich nichts
    expect(look(emptyPlan(12, 6), 1, 2)(10, 3)).toBe(true);
  });

  it('ein Berg verdeckt, was dahinter liegt, außer für Figuren, die mindestens so hoch stehen', () => {
    const p = setHeight(setHeight(emptyPlan(12, 6, 'g'), 5, 0, 2, 6, 2), 0, 0, 2, 6, 2);
    expect(look(p, 3, 2)(9, 2)).toBe(false);
    expect(look(p, 0, 2)(9, 2)).toBe(true);
  });

  it('große Figur auf der Kreuzung zählt mit ihrer höchsten Stufe; Mauern gelten weiter', () => {
    expect(look(steps(), 4, 2, 2)(1, 2)).toBe(true);
    expect(look(steps(), 2, 2, 2)(5, 2)).toBe(false);
    expect(look(addWall(steps(), { x: 6, y: 0 }, { x: 6, y: 6 }), 10, 2)(1, 2)).toBe(false);
  });

  it('Licht aus dem Tal erreicht den Berg nicht, vom Berg fällt es ins Tal', () => {
    const p = steps(), at = (from: number, to: number) => lightAt(planGrid(p), [], 'dark', [{ ...pt(p, from, 2), bright: 6 }], pt(p, to, 2), null, planRelief(p));
    expect([at(3, 4), at(4, 3)]).toEqual(['dark', 'bright']);
  });

  it('Sichtlinie: Ziel weiter oben hat volle Deckung, nach unten ist frei', () => {
    const p = steps(), low = { id: 'a', ...pt(p, 2, 2) }, top = { id: 'b', ...pt(p, 9, 2) };
    expect(coverBetween(planGrid(p), [], low, top, [], planRelief(p))).toMatchObject({ cover: 'total', reason: 'cliff' });
    expect(coverBetween(planGrid(p), [], top, low, [], planRelief(p))).toMatchObject({ cover: 'none' });
  });

  it('Bewegung: Kliff sperrt in beide Richtungen, Aufgänge öffnen es, Klettern kostet doppelt', () => {
    const reach = (p: MapPlan, i: number, size = 1) => reachableCells(planGrid(p), [], pt(p, i, 2, size), 9, undefined, undefined, planRelief(p));
    const id = (i: number, j = 2) => j * 12 + i;
    expect([reach(steps(), 3).has(id(4)), reach(steps(), 4).has(id(3))]).toEqual([false, false]);
    const via = (kind: RampKind) => setRamp(steps(), 'v4,2', kind);
    expect([reach(via('ramp'), 3).get(id(4)), reach(via('stairs'), 4).get(id(3)), reach(via('climb'), 3).get(id(4)), reach(via('climb'), 4).get(id(3))]).toEqual([1, 1, 2, 2]);
    // der Aufgang ist ein Feld breit: große Figuren passen nicht, zwei Felder nebeneinander reichen ihnen
    expect(reach(via('ramp'), 2, 2).has(id(4))).toBe(false);
    expect(reach(setRamp(via('ramp'), 'v4,3', 'ramp'), 2, 2).has(id(5))).toBe(true);
  });

  it('Aufgänge nur an Kliffkanten, sie verschwinden mit dem Höhenunterschied', () => {
    let p = steps();
    expect(cliffNear(p, 3.9, 2.5)).toBe('v4,2');
    expect(cliffNear(p, 1.5, 2.5)).toBeNull();
    expect(setRamp(p, 'v2,2', 'ramp')).toBe(p);
    p = setRamp(setRamp(p, 'v4,2', 'stairs'), 'v8,1', 'climb');
    p = setHeight(p, 3, 2, 1, 1, 1);
    expect(p.ramps).toEqual({ 'v8,1': 'climb' });
    expect(setHeight(p, 0, 0, 12, 6, 0)).toMatchObject({ heights: '', ramps: {} });
  });

  it('Pläne von früher sind flach, falsche Längen werden abgelehnt, das Beispiel ist gültig', () => {
    const { heights: _h, ramps: _r, ...old } = emptyPlan(12, 6);
    expect(mapPlanSchema.parse(old)).toMatchObject({ heights: '', ramps: {} });
    expect(planRelief(mapPlanSchema.parse(old))).toBeNull();
    expect(mapPlanSchema.safeParse({ ...old, heights: '12' }).success).toBe(false);
    expect(mapPlanSchema.safeParse({ ...old, heights: '9'.repeat(72) }).success).toBe(false);
    const pass = samplePlans.pass();
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(pass)))).toEqual(pass);
    expect(Object.keys(pass.ramps)).toHaveLength(9);
  });
});

describe('Karten mit Höhen', () => {
  beforeEach(resetDb);

  it('Spieler im Tal sehen Figuren auf dem Berg nicht und erfahren keine unerkundeten Höhen', async () => {
    const { agent: dm, user: dmUser } = await createUser('dora', 'dungeonmaster');
    const { agent: player, user } = await createUser('paul');
    const story = await prisma.story.create({ data: { name: 'S', members: { create: [{ userId: dmUser.id, role: 'dm' }, { userId: user.id, role: 'player' }] } } });
    const char = await prisma.character.create({ data: { userId: user.id, storyId: story.id, name: 'Vael', data: '{}' } });
    const image = async () => (await dm.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url as string;
    const plan = setRamp(steps(), 'v4,2', 'climb');
    const built = await dm.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Berg', plan, imageUrl: await image() });
    expect(built.status).toBe(201);
    expect(built.body.map).toMatchObject({ heights: plan.heights, ramps: { 'v4,2': 'climb' } });
    const id = built.body.map.id as string;
    const token = (tid: string, i: number, characterId: string | null) => ({ id: tid, ...pt(plan, i, 2), label: tid, color: 'red', size: 1, visible: true, characterId, combatantId: null });
    const put = (hero: number) => dm.put(`/api/maps/${id}`).set(CSRF).send({ shown: true, fogEnabled: true, autoFog: true, tokens: [token('hero', hero, char.id), token('ork', 10, null)] });
    expect((await put(2)).status).toBe(200);
    const seen = async () => (await player.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    let m = await seen();
    expect(m.tokens.map((t: { id: string }) => t.id)).toEqual(['hero']);
    expect(m.heights.slice(0, 12)).toBe('0000........');
    expect(m.ramps).toEqual({ 'v4,2': 'climb' });
    expect(m.plan).toBeNull();
    // oben angekommen
    await put(9);
    m = await seen();
    expect(m.tokens).toHaveLength(2);
    expect(m.heights).toBe(plan.heights);
    // Sichtlinie nennt den Grund
    await put(2);
    const s = await dm.get(`/api/maps/${id}/sight?from=hero&to=ork`);
    expect([s.body.sight.forth, s.body.sight.back]).toMatchObject([{ sees: false, reason: 'cliff' }, { sees: true, cover: 'none' }]);
  });

  it('ohne Automatik verrät der Nebel nichts; aufgedeckt kommt die Höhe mit', async () => {
    const { agent: dm, user: dmUser } = await createUser('dora', 'dungeonmaster');
    const { agent: player, user } = await createUser('paul');
    const story = await prisma.story.create({ data: { name: 'S', members: { create: [{ userId: dmUser.id, role: 'dm' }, { userId: user.id, role: 'player' }] } } });
    const url = (await dm.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url as string;
    const id = (await dm.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Berg', plan: setRamp(steps(), 'v8,2', 'ramp'), imageUrl: url })).body.map.id as string;
    const show = async (cells: number[]) => {
      await dm.put(`/api/maps/${id}`).set(CSRF).send({ shown: true, fogEnabled: true, fog: encodeFog(Array.from({ length: 72 }, (_, n) => cells.includes(n))) });
      return (await player.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    };
    expect(await show([])).toMatchObject({ heights: '.'.repeat(72), ramps: {} });
    expect(await show([31])).toMatchObject({ heights: `${'.'.repeat(31)}1${'.'.repeat(40)}`, ramps: { 'v8,2': 'ramp' } });
  });
});
