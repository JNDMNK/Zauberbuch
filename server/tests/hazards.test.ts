import { beforeEach, describe, expect, it } from 'vitest';
import { addWall, emptyPlan, hazardDefense, hazardDice, mapPlanSchema, normalizeHazardDice, paintAt, paintFloor, planHazardAt, setHazardDice, type MapPlan } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

type Json = Record<string, any>;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const at = (i: number, j: number) => ({ x: (i + 0.5) / 10, y: (j + 0.5) / 10 });

describe('Gefährliche Böden: Bauplan', () => {
  it('Würfelangaben, Schaden je Karte, alte Baupläne', () => {
    expect(['10W10', ' 2d6 + 3', '007', '0', '41d6', '4d10+mod', 'viel', ''].map(normalizeHazardDice)).toEqual(['10d10', '2d6+3', '7', '0', null, null, null, null]);
    let p = emptyPlan(10, 10, 's');
    expect([hazardDice(p, 'lava'), hazardDice(p, 'acid')]).toEqual(['10d10', '4d10']);
    p = setHazardDice(p, 'lava', '2d10');
    expect(mapPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(setHazardDice(p, 'lava', '10d10').hazards).toEqual({});
    const { hazards: _h, ...old } = p;
    expect(mapPlanSchema.parse(old).hazards).toEqual({});
    expect(mapPlanSchema.safeParse({ ...p, hazards: { lava: 'x' } }).success).toBe(false);
  });

  it('schräg geteiltes Feld: die größere Seite zählt', () => {
    let p = addWall(emptyPlan(10, 10, 's'), { x: 0, y: 0 }, { x: 4, y: 2 });
    p = paintAt(p, 0.9, 0.1, 'l');
    const big = planHazardAt(p)(0);
    p = paintAt(paintAt(p, 0.9, 0.1, 's'), 0.1, 0.9, 'l');
    expect([big, planHazardAt(p)(0)].sort()).toEqual([null, 'lava'].sort());
  });

  it('Werteblock in beiden Sprachen', () => {
    expect(hazardDefense({ immunities: 'Feuer, Gift' }, 'fire')).toBe('immune');
    expect(hazardDefense({ resistances: 'acid, cold' }, 'acid')).toBe('resistant');
    expect(hazardDefense({ vulnerabilities: 'Feuer' }, 'fire')).toBe('vulnerable');
    expect(hazardDefense({ immunities: 'Gift' }, 'acid')).toBeNull();
  });
});

describe('Gefährliche Böden: Schadensvorschlag', () => {
  beforeEach(async () => {
    await resetDb();
  });

  /** Lava in Spalte 5 bis 7, Säure in Spalte 9; feste Zahlen, damit die Werte vorhersagbar sind */
  async function setup(change: (p: MapPlan) => MapPlan = (p) => p) {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Orodruin', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const setSheet = async (fn: (d: Json) => void) => {
      const d = JSON.parse((await prisma.character.findUniqueOrThrow({ where: { id: ch.id } })).data);
      fn(d);
      await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(d) } });
    };
    await setSheet((d) => ((d.identity.name = 'Frodo'), Object.assign(d.combat, { hpCurrent: 40, hpMax: 40, hpTemp: 5 })));
    const sheet = async () => JSON.parse((await prisma.character.findUniqueOrThrow({ where: { id: ch.id } })).data) as Json;
    let plan = paintFloor(paintFloor(emptyPlan(10, 10, 's'), 5, 0, 3, 10, 'l'), 9, 0, 1, 10, 'f');
    plan = change(setHazardDice(setHazardDice(plan, 'lava', '20'), 'acid', '9'));
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Kluft', plan, imageUrl: url })).body.map as Json;
    const base = `/api/maps/${map.id}`;
    const put = (b: object) => dm.agent.put(base).set(CSRF).send(b);
    await put({ shown: true, fogEnabled: false, tokens: [{ id: 'fr', ...at(3, 3), label: 'Frodo', characterId: ch.id }, { id: 'frei', ...at(3, 5), label: 'Statist' }] });
    const move = (id: string, i: number, j: number, who = dm) => who.agent.put(`${base}/tokens/${id}`).set(CSRF).send(at(i, j));
    const hazards = async (who = dm) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].hazards as Json[];
    const apply = (id: string, amount: number, who = dm) => who.agent.post(`${base}/hazards/${id}/apply`).set(CSRF).send({ amount });
    /** Kampf mit Frodo und einem Monster aus der Datenbank, verknüpft mit der Karte */
    const fight = async (stats: Json = {}) => {
      const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Kampf' })).body.encounter;
      const url = `/api/combat/encounters/${enc.id}`;
      await dm.agent.post(`${url}/characters`).set(CSRF).send({ characterIds: [ch.id] });
      const e = (await dm.agent.post(`${url}/monsters`).set(CSRF).send({ name: 'Ork', count: 1, hpMax: 50, ac: 13 })).body.encounter as Json;
      const id = (name: string) => e.combatants.find((c: Json) => c.name === name).id as string;
      const [f, o] = [id('Frodo'), id('Ork')];
      const tpl = await prisma.monsterTemplate.create({ data: { name: 'Ork', stats: JSON.stringify(stats) } as never });
      await prisma.combatant.update({ where: { id: f }, data: { initiative: 20 } });
      await prisma.combatant.update({ where: { id: o }, data: { initiative: 10, templateId: tpl.id } });
      await put({ tokens: [] });
      expect((await dm.agent.patch(url).set(CSRF).send({ mapId: map.id })).status).toBe(200);
      await move(`c${f}`, 1, 1);
      await move(`c${o}`, 1, 3);
      await prisma.storyMap.update({ where: { id: map.id }, data: { hazards: '[]' } });
      return { url, f, o, turn: (direction = 1) => dm.agent.post(`${url}/turn`).set(CSRF).send({ direction }), load: async () => (await dm.agent.get(url)).body.encounter as Json };
    };
    return { dm, frodo, base, map, move, hazards, apply, sheet, setSheet, fight };
  }

  it('Betreten außerhalb des Kampfs: nur der DM sieht den Vorschlag, angewendet wird im Bogen', async () => {
    const { dm, frodo, base, move, hazards, apply, sheet } = await setup();
    const r = await move('fr', 5, 3, frodo);
    expect(r.body.map.hazards).toEqual([]);
    expect(await hazards(frodo)).toEqual([]);
    const [h] = await hazards();
    expect(h).toMatchObject({ name: 'Frodo', kind: 'lava', reason: 'enter', dice: '20', total: 20, amount: 20, defense: null });
    expect((await sheet()).combat.hpCurrent).toBe(40);
    // innerhalb der Lava: kein neuer Vorschlag
    await move('fr', 6, 3);
    expect((await hazards()).map((x) => x.id)).toEqual([h.id]);
    expect((await apply(h.id, 20, frodo)).status).toBe(403);
    expect((await frodo.agent.delete(`${base}/hazards/${h.id}`).set(CSRF)).status).toBe(403);
    expect((await apply(h.id, -1)).status).toBe(400);
    const done = await apply(h.id, 12);
    expect(done.status).toBe(200);
    expect(done.body.map.hazards).toEqual([]);
    expect((await sheet()).combat).toMatchObject({ hpCurrent: 33, hpTemp: 0 });
    // Doppelklick
    expect((await apply(h.id, 12)).status).toBe(404);
    expect((await sheet()).combat.hpCurrent).toBe(33);
    // direkt in der Antwort an den DM, verwerfen ändert nichts
    const next = (await move('fr', 9, 3)).body.map.hazards as Json[];
    expect(next).toMatchObject([{ kind: 'acid', amount: 9 }]);
    expect((await dm.agent.delete(`${base}/hazards/${next[0].id}`).set(CSRF)).body.map.hazards).toEqual([]);
    expect((await sheet()).combat.hpCurrent).toBe(33);
  });

  it('Gleichzeitiges Anwenden trifft nur einmal', async () => {
    const { move, hazards, apply, sheet } = await setup();
    await move('fr', 5, 3);
    const [h] = await hazards();
    const codes = (await Promise.all([apply(h.id, 10), apply(h.id, 10)])).map((r) => r.status).sort();
    expect(codes).toEqual([200, 404]);
    expect((await sheet()).combat).toMatchObject({ hpCurrent: 35, hpTemp: 0 });
  });

  it('Freie Figuren und abgeschalteter Schaden lösen nichts aus; entfernte Figuren räumen auf', async () => {
    const { dm, base, move, hazards } = await setup((p) => setHazardDice(p, 'acid', '0'));
    await move('frei', 5, 5);
    await move('fr', 9, 3);
    expect(await hazards()).toEqual([]);
    await move('fr', 5, 3);
    expect(await hazards()).toHaveLength(1);
    await dm.agent.put(base).set(CSRF).send({ tokens: [] });
    expect(await hazards()).toEqual([]);
  });

  it('Bewusstlos außerhalb des Kampfs: Konzentration endet', async () => {
    const { move, hazards, apply, sheet, setSheet } = await setup();
    await setSheet((d) => (d.spellcasting.concentration = { name: 'Segen' }));
    await move('fr', 5, 3);
    const r = await apply((await hazards())[0].id, 99);
    expect(r.body.notices).toEqual([{ type: 'concentrationLost', name: 'Frodo', note: 'Segen' }]);
    expect((await sheet()).combat.hpCurrent).toBe(0);
    expect((await sheet()).spellcasting.concentration).toBeNull();
  });

  it('Im Kampf: Zugbeginn löst aus, Resistenz halbiert, Schaden steht im Protokoll und lässt sich zurücknehmen', async () => {
    const { dm, fight, move, hazards, apply } = await setup();
    const { url, o, turn, load } = await fight({ resistances: 'Feuer' });
    await move(`c${o}`, 6, 3);
    let [h] = await hazards();
    expect(h).toMatchObject({ name: 'Ork', reason: 'enter', total: 20, amount: 10, defense: 'resistant' });
    await turn();
    expect(await hazards()).toHaveLength(1);
    // der Ork ist dran: zweiter Vorschlag neben dem offenen, rückwärts kein weiterer
    await turn();
    expect((await hazards()).map((x) => x.reason)).toEqual(['enter', 'turn']);
    await turn(-1);
    expect(await hazards()).toHaveLength(2);
    h = (await hazards())[1];
    await apply(h.id, 10);
    const ork = async () => (await load()).combatants.find((c: Json) => c.id === o).hpCurrent;
    expect(await ork()).toBe(40);
    expect((await prisma.combatLog.findMany({ where: { kind: 'damage' } })).length).toBe(1);
    const u = (await load()).undo;
    expect((await dm.agent.post(`${url}/undo/${u.id}`).set(CSRF)).status).toBe(200);
    expect(await ork()).toBe(50);
  });

  it('Im Kampf: immune und besiegte Monster lösen nichts aus', async () => {
    const { fight, move, hazards } = await setup();
    const { o, turn } = await fight({ immunities: 'fire' });
    await move(`c${o}`, 6, 3);
    await turn();
    await turn();
    expect(await hazards()).toEqual([]);
    await prisma.combatant.update({ where: { id: o }, data: { hpCurrent: 0 } });
    await move(`c${o}`, 9, 3);
    expect(await hazards()).toEqual([]);
  });
});
