import { beforeEach, describe, expect, it } from 'vitest';
import { addRoom, addThing, addWall, canReach, changeThing, computeDaylight, computeVisibility, coverBetween, derivePlan, emptyPlan, leverTargets, mapPlanSchema, mergeMarks, planGrid, planLevers, pullLever, reachableCells, samplePlans, setEdges, setLever, splitMarks, tidyPlan, toggleHole, toggleTarget, withMarks, type MapPlan, type MapTrap } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** zwei Räume nebeneinander, dazwischen (Kante v5,3) eine Öffnung; im linken Raum Hebel und Fackel */
function twoRooms(kind: 'gate' | 'secret' | 'door' = 'gate'): MapPlan {
  let p = addRoom(addRoom(emptyPlan(12, 8), 1, 1, 4, 5, 's'), 5, 1, 4, 5, 's');
  p = setEdges(p, ['v5,3'], kind);
  return addThing(addThing(p, 'lever', 1, 1), 'torch', 3, 1);
}
const lever = (p: MapPlan) => p.things.find((t) => t.type === 'lever')!;
const torch = (p: MapPlan) => `plan-${p.things.find((t) => t.type === 'torch')!.id}`;
const at = (i: number, j: number) => ({ x: (i + 0.5) / 12, y: (j + 0.5) / 8 });
const trap = (o: Partial<MapTrap> = {}): MapTrap => ({ id: 't1', x: 0.5, y: 0.5, radius: 0, label: 'Grube', note: '', armed: true, once: true, ability: null, dc: null, ...o });

describe('Gittertor', () => {
  it('geschlossen: Sicht frei, Weg versperrt, Deckung wie ein Fenster; offen geht man hindurch', () => {
    const p = twoRooms(), g = planGrid(p), walls = derivePlan(p).walls;
    const sees = (w: typeof walls) => computeVisibility(g, w, 'bright', [{ ...at(3, 3), darkvision: 0 }], [])[3 * 12 + 7];
    const goes = (w: typeof walls) => reachableCells(g, w, at(3, 3), 30).has(3 * 12 + 7);
    const open = walls.map((w) => (w.gate ? { ...w, open: true } : w));
    expect([sees(walls), goes(walls), sees(open), goes(open)]).toEqual([true, false, true, true]);
    expect(coverBetween(g, walls, { id: 'a', ...at(3, 3) }, { id: 'b', ...at(6, 3) }).reason).toBe('window');
    const door = derivePlan(twoRooms('door')).walls;
    expect([sees(door), goes(door)]).toEqual([false, false]);
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('lässt Tageslicht herein, auch in einer schrägen Mauer', () => {
    const out = setEdges(addRoom(emptyPlan(12, 8, 'g'), 3, 2, 5, 4, 's'), ['h5,2'], 'gate');
    const g = planGrid(out), lit = computeDaylight(g, derivePlan(out).walls, 'bright', [])!;
    const shut = computeDaylight(g, derivePlan(setEdges(out, ['h5,2'], 'door')).walls, 'bright', [])!;
    expect(JSON.stringify(lit)).not.toBe(JSON.stringify(shut));
    let p = addWall(emptyPlan(10, 10, 's'), { x: 0, y: 0 }, { x: 8, y: 5 });
    p = toggleHole(p, p.lines[0], 4, 'gate');
    expect(derivePlan(p).walls.filter((w) => w.gate)).toHaveLength(1);
    expect(leverTargets(p)).toMatchObject([{ id: 'plan-l0.0.8.5-h400', kind: 'gate' }]);
    expect(mapPlanSchema.safeParse(setLever(addThing(p, 'lever', 1, 8), 'x', {})).success).toBe(true);
  });
});

describe('Hebel im Bauplan', () => {
  it('verbinden, lösen, umlegen; tote Verbindungen verschwinden beim Speichern', () => {
    let p = twoRooms('secret');
    expect(planLevers(p)).toEqual([]);
    p = toggleTarget(toggleTarget(p, lever(p).id, 'plan-v5,3'), lever(p).id, torch(p));
    expect(planLevers(p)).toMatchObject([{ players: true, targets: ['plan-v5,3', torch(p)] }]);
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
    const d = derivePlan(p), once = pullLever(lever(p).lever!.targets, d.walls, d.lights);
    expect([once.walls.find((w) => w.secret)!.open, once.lights[0].on]).toEqual([true, false]);
    expect(pullLever(lever(p).lever!.targets, once.walls, once.lights)).toEqual({ walls: d.walls, lights: d.lights });
    // verschoben und gedreht bleibt er verbunden
    p = changeThing(p, lever(p).id, { i: 2, j: 4, rot: 1 });
    expect(lever(p).lever!.targets).toHaveLength(2);
    expect(lever(tidyPlan(setEdges(p, ['v5,3'], 'wall'))).lever!.targets).toEqual([torch(p)]);
    expect(lever(toggleTarget(p, lever(p).id, 'plan-v5,3')).lever!.targets).toEqual([torch(p)]);
    const crypt = samplePlans.crypt();
    expect(tidyPlan(crypt)).toEqual(crypt);
    expect(planLevers(crypt)[0].targets).toEqual(['plan-h14,4']);
  });

  it('erreichbar ist er nur von direkt daneben und nicht durch eine Mauer', () => {
    const p = changeThing(twoRooms(), lever(twoRooms()).id, {}), q = { ...p, things: p.things.map((t) => (t.type === 'lever' ? { ...t, i: 4, j: 1, lever: { targets: [], players: true } } : t)) };
    const [l] = planLevers(q), g = planGrid(q), walls = derivePlan(q).walls;
    const from = (i: number, j: number, size = 1) => canReach(g, walls, size === 2 ? { x: (i + 1) / 12, y: (j + 1) / 8, size } : { ...at(i, j), size }, l);
    expect([from(4, 1), from(3, 2), from(2, 1), from(5, 1), from(2, 2, 2)]).toEqual([true, true, false, false, true]);
  });
});

describe('Fallen und Notizen im Editor', () => {
  it('Umrechnen in Felder und zurück, der gespeicherte Bauplan enthält sie nicht', () => {
    const map = { traps: [trap({ x: 0.37, y: 0.91 })], notes: [{ id: 'n', x: 1, y: 0, title: 'Wache', text: '' }] };
    const p = withMarks(twoRooms(), map);
    expect(mapPlanSchema.safeParse(p).success).toBe(true);
    const s = splitMarks(p);
    expect(s.traps![0].x).toBeCloseTo(0.37, 10);
    expect(s.traps![0].y).toBeCloseTo(0.91, 10);
    expect(s.notes).toEqual(map.notes);
    expect('traps' in s.plan || 'notes' in s.plan).toBe(false);
    expect(splitMarks(twoRooms())).not.toHaveProperty('traps');
  });

  it('am Spieltisch Geändertes bleibt neben den eigenen Änderungen erhalten', () => {
    const before = [trap(), trap({ id: 't2' }), trap({ id: 't3' })];
    const mine = [trap({ label: 'Speere' }), trap({ id: 't3' }), trap({ id: 'neu' })];
    const live = [trap({ armed: false }), trap({ id: 't2', armed: false }), trap({ id: 'live' })];
    expect(mergeMarks(before, mine, live)).toEqual([trap({ label: 'Speere', armed: false }), trap({ id: 'neu' }), trap({ id: 'live' })]);
  });
});

describe('Hebel am Spieltisch', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup(edit: (p: MapPlan) => MapPlan) {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const plan = edit(twoRooms('secret'));
    const r = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Verlies', plan, imageUrl: url });
    expect(r.status).toBe(201);
    const place = (i: number, j: number) => dm.agent.put(`/api/maps/${r.body.map.id}`).set(CSRF).send({ shown: true, fogEnabled: false, tokens: [{ id: 'f', ...at(i, j), label: 'Frodo', characterId: fc.id }] });
    const seen = async () => (await frodo.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
    return { dm, frodo, story, plan, url, map: r.body.map, place, seen, pull: (who: typeof dm, id = lever(plan).id) => who.agent.post(`/api/maps/${r.body.map.id}/levers/${id}/pull`).set(CSRF) };
  }
  const wired = (players: boolean) => (p: MapPlan) => setLever(p, lever(p).id, { targets: ['plan-v5,3', torch(p)], players });

  it('Spieler legt ihn von nebenan um: Geheimtür offen, Fackel aus; Ziele bleiben verborgen', async () => {
    const { dm, frodo, place, pull, seen, map } = await setup(wired(true));
    expect((await pull(frodo)).status).toBe(404);
    await place(3, 3);
    expect((await seen()).levers).toMatchObject([{ type: 'lever', targets: [] }]);
    expect((await pull(frodo)).body.error.code).toBe('lever_too_far');
    await place(2, 2);
    const r = await pull(frodo);
    expect(r.status).toBe(200);
    expect(r.body.map.walls.find((w: { id: string }) => w.id === 'plan-v5,3')).toMatchObject({ kind: 'door', open: true });
    const row = await prisma.storyMap.findUniqueOrThrow({ where: { id: map.id } });
    expect(JSON.parse(row.lights)[0].on).toBe(false);
    // von Hand bewegen Spieler sie nicht, der DM schon
    expect((await frodo.agent.put(`/api/maps/${map.id}/doors/plan-v5,3`).set(CSRF).send({ open: false })).body.error.code).toBe('door_lever');
    expect((await dm.agent.put(`/api/maps/${map.id}/doors/plan-v5,3`).set(CSRF).send({ open: false })).status).toBe(200);
  });

  it('nur für den DM: Spieler sehen ihn nicht; ohne Verbindung bewirkt ein Hebel nichts', async () => {
    const { dm, frodo, place, pull, seen } = await setup(wired(false));
    await place(2, 2);
    expect((await seen()).levers).toEqual([]);
    expect((await pull(frodo)).status).toBe(404);
    expect((await pull(dm)).body.map.levers[0].targets).toHaveLength(2);
    const plain = await setupPlain();
    expect(plain.status).toBe(404);
    async function setupPlain() {
      await resetDb();
      const s = await setup((p) => p);
      return s.pull(s.dm);
    }
  });

  it('Fallen und Notizen aus dem Editor landen auf der Karte; ohne Angabe bleiben sie', async () => {
    const { dm, plan, url, map, seen, place } = await setup((p) => withMarks(p, { traps: [trap(at(2, 3))], notes: [{ id: 'n', ...at(6, 3), title: 'Wachstube', text: 'Kalt.' }] }));
    expect(map.traps).toMatchObject([{ label: 'Grube' }]);
    expect(map.traps[0].x).toBeCloseTo(at(2, 3).x, 10);
    expect(map.notes).toMatchObject([{ title: 'Wachstube' }]);
    expect(map.plan.traps).toBeUndefined();
    const { traps: _t, notes: _n, ...old } = plan;
    const save = async (p: object) => (await dm.agent.put(`/api/maps/${map.id}/plan`).set(CSRF).send({ plan: p, imageUrl: url })).body.map;
    expect((await save(old)).traps).toHaveLength(1);
    expect(await save({ ...old, traps: [], notes: plan.notes })).toMatchObject({ traps: [], notes: [{ title: 'Wachstube' }] });
    await place(1, 4);
    expect(await seen()).toMatchObject({ traps: [], notes: [], plan: null });
  });
});
