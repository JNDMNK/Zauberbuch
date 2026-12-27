import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellAt, cutPiece, emptyPlan, floorAt, limitedAbilities, mergeMarks, monsterStatsSchema, paintFloor, pastePiece, planGrid, rotatePiece, samplePlans, addRoom, splitMarks, withMarks, type MapPlan, type MapToken } from '@zauberbuch/shared';
import * as events from '../src/lib/events';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function setup(plan?: MapPlan) {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
  const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
  const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
  const map = plan
    ? (await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Gruft', plan, imageUrl: url })).body.map
    : (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Brücke', imageUrl: url, cols: 20, rows: 12 })).body.map;
  const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Hinterhalt' })).body.encounter;
  const post = (path: string, body: object = {}) => dm.agent.post(`/api/combat${path}`).set(CSRF).send(body);
  const patch = (path: string, body: object) => dm.agent.patch(`/api/combat${path}`).set(CSRF).send(body);
  const maps = async (who = dm) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0];
  const fight = async (who = dm) => (await who.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
  const log = async (who = dm) => (await who.agent.get(`/api/combat/encounters/${enc.id}/log`)).body.entries as { kind: string; secret: boolean; data: { name?: string; names?: string[]; rolls?: { name: string }[] } }[];
  return { dm, frodo, story, ch, map, enc, url, post, patch, maps, fight, log };
}

describe('Startplätze', () => {
  beforeEach(() => resetDb());

  it('Kampf stellt jede Seite auf ihre Plätze, Überzählige daneben im selben Raum; Spieler sehen die Plätze nicht', async () => {
    // zwei Räume ohne Verbindung: Gruppe links, Gegner rechts
    let plan = addRoom(addRoom(emptyPlan(20, 12), 1, 1, 6, 8, 's'), 12, 2, 5, 5, 's');
    plan = { ...plan, starts: [{ id: 'a', x: 2.5, y: 2.5, side: 'party' }, { id: 'b', x: 13.5, y: 3.5, side: 'foe' }, { id: 'c', x: 14.5, y: 5.5, side: 'foe' }] };
    const s = await setup(plan);
    expect((await prisma.storyMap.findFirstOrThrow()).plan).not.toContain('party');
    expect(s.map.starts).toHaveLength(3);
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ shown: true });
    expect((await s.maps(s.frodo)).starts).toEqual([]);
    expect(JSON.stringify(await s.maps(s.frodo))).not.toContain('"foe"');

    await s.patch(`/encounters/${s.enc.id}`, { mapId: s.map.id });
    await s.post(`/encounters/${s.enc.id}/characters`, { characterIds: [s.ch.id] });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Skelett', hpMax: 13, count: 6 });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Wache', hpMax: 11, allied: true });
    const ogre = await prisma.monsterTemplate.create({ data: { name: 'Oger', hp: 59, stats: JSON.stringify({ size: 'large' }) } });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Oger', hpMax: 59, templateId: ogre.id });
    const { tokens } = await s.maps();
    const g = planGrid(plan);
    const at = (label: string) => cellAt(g, tokens.find((t: MapToken) => t.label === label).x, tokens.find((t: MapToken) => t.label === label).y)!;
    expect(at('Frodo')).toMatchObject({ i: 2, j: 2 });
    expect(at('Skelett 1')).toMatchObject({ i: 13, j: 3 });
    expect(at('Skelett 2')).toMatchObject({ i: 14, j: 5 });
    for (const t of tokens as MapToken[]) {
      const c = cellAt(g, t.x, t.y)!;
      const left = t.color !== 'red';
      expect(c.i >= (left ? 1 : 12) && c.i < (left ? 7 : 17), t.label).toBe(true);
      expect(floorAt(plan, c.i, c.j)).toBe('s');
    }
    expect(new Set(tokens.map((t: MapToken) => `${t.x},${t.y}`)).size).toBe(tokens.length);

    // wer sich bewegt hat, kommt zurück; freie Figuren bleiben
    const all = tokens.map(({ mine: _m, ...t }: { mine: boolean }) => t);
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ tokens: [...all.map((t: MapToken) => (t.label === 'Frodo' ? { ...t, x: 0.7, y: 0.3 } : t)), { id: 'frei', x: 0.3, y: 0.7, label: 'Fass' }] });
    expect((await s.frodo.agent.post(`/api/combat/encounters/${s.enc.id}/place`).set(CSRF)).status).toBe(403);
    expect((await s.post(`/encounters/${s.enc.id}/place`)).status).toBe(200);
    const after = (await s.maps()).tokens as MapToken[];
    expect(cellAt(g, after.find((t) => t.label === 'Frodo')!.x, after.find((t) => t.label === 'Frodo')!.y)).toMatchObject({ i: 2, j: 2 });
    expect(after.find((t) => t.label === 'Fass')).toMatchObject({ x: 0.3, y: 0.7 });
  });

  it('ohne Startplätze: niemand steht in Wasser, Lava oder Fels; Aufstellen meldet einen Fehler', async () => {
    let plan = addRoom(emptyPlan(12, 12), 1, 1, 10, 10, 's');
    plan = paintFloor(paintFloor(plan, 4, 4, 4, 4, 'o'), 8, 1, 2, 4, 'l');
    const s = await setup(plan);
    await s.patch(`/encounters/${s.enc.id}`, { mapId: s.map.id });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Skelett', hpMax: 13, count: 20 });
    for (const t of (await s.maps()).tokens as MapToken[]) {
      const c = cellAt(planGrid(plan), t.x, t.y)!;
      expect(floorAt(plan, c.i, c.j)).toBe('s');
    }
    expect((await s.post(`/encounters/${s.enc.id}/place`)).body.error.code).toBe('no_starts');
  });

  it('hochgeladene Karte: Plätze speichern, Raster anpassen; alte Editor-Seiten lassen sie stehen', async () => {
    const s = await setup();
    const saved = (await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ starts: [{ id: 'a', x: 0.51, y: 0.49, side: 'foe' }] })).body.map;
    expect(saved.starts).toEqual([{ id: 'a', x: 0.51, y: 0.49, side: 'foe' }]);
    const grid = (await s.dm.agent.put(`/api/maps/${s.map.id}/grid`).set(CSRF).send({ cell: 0.1, offsetX: 0, offsetY: 0, aspect: 0.6 })).body.map;
    expect(grid.starts[0].x).toBeCloseTo(0.55);
    expect((await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ starts: [{ id: 'a', x: 0.5, y: 0.5, side: 'egal' }] })).status).toBe(400);
  });

  it('gehen beim Kopieren, Drehen und Speichern des Plans mit; Beispielkarten bringen welche auf begehbarem Boden mit', () => {
    const plan: MapPlan = { ...emptyPlan(10, 8, 's'), starts: [{ id: 'a', x: 1.5, y: 2.5, side: 'party' }] };
    const cut = cutPiece(plan, { i: 1, j: 1, w: 4, h: 3 });
    expect(cut.starts).toEqual([{ id: 'a', x: 0.5, y: 1.5, side: 'party' }]);
    expect(rotatePiece(cut).starts).toEqual([{ id: 'a', x: 1.5, y: 0.5, side: 'party' }]);
    const pasted = pastePiece(plan, cut, 5, 4);
    expect(pasted.starts).toHaveLength(2);
    expect(pasted.starts![1]).toMatchObject({ x: 5.5, y: 5.5, side: 'party' });
    const { starts } = splitMarks(plan);
    expect(starts).toEqual([{ id: 'a', x: expect.closeTo(0.15), y: 2.5 / 8, side: 'party' }]);
    expect(withMarks(emptyPlan(10, 8), { traps: [], notes: [], starts }).starts![0]).toMatchObject({ x: expect.closeTo(1.5), y: 2.5 });
    expect(mergeMarks(plan.starts!, [], [...plan.starts!, { id: 'neu', x: 1, y: 1, side: 'foe' }])).toHaveLength(1);
    for (const f of Object.values(samplePlans)) {
      const p = f();
      expect(new Set(p.starts!.map((x) => x.side)).size).toBe(2);
      expect(new Set(p.starts!.map((x) => x.id)).size).toBe(p.starts!.length);
      for (const x of p.starts!) expect('.olfON').not.toContain(floorAt(p, Math.floor(x.x), Math.floor(x.y)));
    }
  });
});

describe('Verborgene Gegner', () => {
  beforeEach(() => resetDb());

  it('Spieler erfahren nichts, bis der DM aufdeckt', async () => {
    const s = await setup();
    await s.patch(`/encounters/${s.enc.id}`, { mapId: s.map.id });
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    await s.post(`/encounters/${s.enc.id}/characters`, { characterIds: [s.ch.id] });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Goblin', hpMax: 7, initiative: 10 });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Assassine', hpMax: 78, count: 2, hidden: true, rollInitiative: 'each', hideStats: false });
    await s.post(`/encounters/${s.enc.id}/initiative`, { which: 'all' });
    const enc = await s.fight();
    const [one, two] = enc.combatants.filter((c: { hidden: boolean }) => c.hidden);
    const goblin = enc.combatants.find((c: { name: string }) => c.name === 'Goblin');
    await s.patch(`/combatants/${one.id}`, { conditions: [{ condition: 'invisible', rounds: 1 }], initiative: 50 });
    await s.patch(`/combatants/${two.id}`, { initiative: 49 });
    await s.patch(`/combatants/${goblin.id}`, { initiative: 48 });
    await s.post(`/combatants/${one.id}/hp`, { delta: -5 });
    await s.post(`/encounters/${s.enc.id}/save-request`, { ability: 'dex', dc: 12, combatantIds: [one.id, two.id] });
    expect((await s.fight(s.frodo)).saveRequest).toBeNull();
    await s.post(`/encounters/${s.enc.id}/save-request`, { ability: 'dex', dc: 12, combatantIds: [one.id, goblin.id] });

    const sent = vi.spyOn(events, 'publishToStory');
    const turn = () => s.post(`/encounters/${s.enc.id}/turn`, { direction: 1 });
    await turn(); // Assassine 1
    expect((await s.fight()).turnCombatantId).toBe(one.id);
    expect((await s.fight(s.frodo)).turnCombatantId).toBeNull();
    await turn(); // Assassine 2, der Zustand von 1 läuft ab
    await turn(); // Goblin
    const player = await s.fight(s.frodo);
    expect(player.turnCombatantId).toBe(goblin.id);
    expect(player.combatants).toHaveLength(2);
    expect(player.combatantCount).toBe(2);
    expect(player.saveRequest.entries).toHaveLength(1);
    // einer nach dem anderen aus der Liste: nach dem Goblin folgt für Spieler niemand Verborgenes
    const turns = sent.mock.calls.filter(([, e]) => e.type === 'turn');
    const toPlayers = turns.filter(([, , only]) => only !== 'dm');
    expect(turns.filter(([, , only]) => only === 'dm').length).toBeGreaterThan(0);
    expect(toPlayers.length).toBeGreaterThan(0);
    expect(JSON.stringify(toPlayers)).not.toContain('Assassine');
    sent.mockRestore();
    const secret = [player, await s.log(s.frodo), await s.maps(s.frodo), (await s.frodo.agent.get('/api/combat/encounters')).body];
    expect(JSON.stringify(secret)).not.toContain('Assassine');
    expect((await s.frodo.agent.get('/api/combat/encounters')).body.encounters[0].combatantCount).toBe(2);
    expect((await s.dm.agent.get('/api/combat/encounters')).body.encounters[0].combatantCount).toBe(4);
    expect((await s.log()).filter((l) => l.secret).map((l) => l.kind)).toEqual(expect.arrayContaining(['join', 'initiative', 'condition_on', 'damage', 'turn', 'expired']));
    // Rückgängig verrät es auch nicht
    await s.post(`/combatants/${one.id}/hp`, { delta: -5 });
    await s.post(`/encounters/${s.enc.id}/undo/${(await s.fight()).undo.id}`);
    expect(JSON.stringify(await s.log(s.frodo))).not.toContain('Assassine');

    // aufdecken: Liste, Figur und Protokoll
    await s.patch(`/combatants/${one.id}`, { hidden: false });
    expect((await s.fight(s.frodo)).combatants.map((c: { name: string }) => c.name)).toContain('Assassine 1');
    expect((await s.maps(s.frodo)).tokens.map((t: MapToken) => t.label).sort()).toEqual(['Assassine 1', 'Frodo', 'Goblin']);
    expect((await s.log(s.frodo)).at(-1)).toMatchObject({ kind: 'join', data: { names: ['Assassine 1'] } });
    // zurückgenommen ist er samt Figur wieder verborgen
    await s.post(`/encounters/${s.enc.id}/undo/${(await s.fight()).undo.id}`);
    expect(JSON.stringify([await s.fight(s.frodo), await s.maps(s.frodo), await s.log(s.frodo)])).not.toContain('Assassine');
    // alle auf einmal
    expect((await s.frodo.agent.post(`/api/combat/encounters/${s.enc.id}/reveal`).set(CSRF)).status).toBe(403);
    await s.post(`/encounters/${s.enc.id}/reveal`);
    expect((await s.fight(s.frodo)).combatants).toHaveLength(4);
    expect((await s.maps(s.frodo)).tokens).toHaveLength(4);
  });

  it('Figur auf der Karte aus- und einblenden verbirgt auch im Kampf; Gelegenheitsangriffe verraten niemanden', async () => {
    const s = await setup();
    await s.patch(`/encounters/${s.enc.id}`, { mapId: s.map.id });
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    await s.post(`/encounters/${s.enc.id}/characters`, { characterIds: [s.ch.id] });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Goblin', hpMax: 7 });
    const tokens = ((await s.maps()).tokens as (MapToken & { mine?: boolean })[]).map(({ mine: _m, ...t }) => ({ ...t, x: t.label === 'Frodo' ? 0.525 : 0.575, y: 0.54, ...(t.label === 'Goblin' ? { visible: false } : {}) }));
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ tokens });
    expect((await s.fight()).combatants.find((c: { name: string }) => c.name === 'Goblin').hidden).toBe(true);
    expect((await s.fight(s.frodo)).combatants).toHaveLength(1);
    const me = tokens.find((t) => t.label === 'Frodo')!;
    const sent = vi.spyOn(events, 'publishToStory');
    const moved = await s.frodo.agent.put(`/api/maps/${s.map.id}/tokens/${me.id}`).set(CSRF).send({ x: 0.125, y: 0.54 });
    expect(moved.body.opportunity).toEqual([]);
    expect(sent.mock.calls.filter(([, e]) => e.type === 'opportunity').map(([, , only]) => only)).toEqual(['dm']);
    sent.mockRestore();
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ tokens: tokens.map((t) => ({ ...t, visible: true })) });
    expect((await s.fight(s.frodo)).combatants).toHaveLength(2);
  });

  it('Begegnungsvorlage merkt sich Verborgene und Fähigkeiten', async () => {
    const s = await setup();
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Schütze', hpMax: 11, count: 2, hidden: true });
    const first = (await s.fight()).combatants[0];
    await s.patch(`/combatants/${first.id}`, { abilities: [{ name: 'Netz', max: 1, used: 1, recharge: 5 }] });
    const tpl = (await s.post(`/encounters/${s.enc.id}/template`, { name: 'Überfall' })).body.template;
    expect(tpl.groups[0]).toMatchObject({ hidden: true, abilities: [{ name: 'Netz', used: 0 }] });
    await s.post(`/encounters/${s.enc.id}/template/${tpl.id}`);
    expect((await s.fight()).combatants.filter((c: { hidden: boolean }) => c.hidden)).toHaveLength(4);
    expect((await s.fight(s.frodo)).combatants).toHaveLength(0);
  });
});

describe('Begrenzte Fähigkeiten', () => {
  beforeEach(() => resetDb());
  const read = (...names: string[]) => limitedAbilities(monsterStatsSchema.parse({ actions: names.map((name) => ({ name, text: '…' })) }));

  it('liest Aufladung und Nutzungen aus deutschen und englischen Werteblöcken', () => {
    expect(read('Feueratem (Aufladung 5–6)', 'Fire Breath (Recharge 5-6).', 'Verschlingen (Aufladung 6)', 'Teleport (Recharge 4–6)')).toEqual([
      { name: 'Feueratem', max: 1, used: 0, recharge: 5 },
      { name: 'Fire Breath', max: 1, used: 0, recharge: 5 },
      { name: 'Verschlingen', max: 1, used: 0, recharge: 6 },
      { name: 'Teleport', max: 1, used: 0, recharge: 4 },
    ]);
    expect(read('Legendäre Resistenz (3/Tag)', 'Unsichtbarkeit (1/Tag)', 'Frightful Gaze (2/Day)', 'Netz (2 x pro Tag)', 'Kriegsruf (Aufladung nach kurzer oder langer Rast)', 'Rally (Recharges after a Short or Long Rest)').map((a) => [a.name, a.max, a.recharge])).toEqual([
      ['Legendäre Resistenz', 3, null], ['Unsichtbarkeit', 1, null], ['Frightful Gaze', 2, null], ['Netz', 2, null], ['Kriegsruf', 1, null], ['Rally', 1, null],
    ]);
    expect(read('Biss', 'Mehrfachangriff', 'Tagesblick', 'Dolch (Reichweite 6)', 'Aufladen')).toEqual([]);
  });

  it('beim Hinzufügen übernommen; zu Zugbeginn würfelt die App die Aufladung, „pro Tag“ bleibt verbraucht; Spieler sehen nichts', async () => {
    const s = await setup();
    const tpl = await prisma.monsterTemplate.create({ data: { name: 'Drache', hp: 200, stats: JSON.stringify({ actions: [{ name: 'Feueratem (Aufladung 5–6)', text: '…' }, { name: 'Zauber (2/Tag)', text: '…' }] }) } });
    await s.post(`/encounters/${s.enc.id}/monsters`, { name: 'Drache', hpMax: 200, templateId: tpl.id, initiative: 20 });
    await s.post(`/encounters/${s.enc.id}/characters`, { characterIds: [s.ch.id] });
    const dragon = async () => (await s.fight()).combatants.find((c: { name: string }) => c.name === 'Drache');
    const { id, abilities } = await dragon();
    expect(abilities.map((a: { name: string }) => a.name)).toEqual(['Feueratem', 'Zauber']);
    const spent = abilities.map((a: { max: number }) => ({ ...a, used: a.max }));
    await s.patch(`/combatants/${id}`, { abilities: spent });
    let back = false;
    let failed = false;
    for (let n = 0; n < 200 && !(back && failed); n++) {
      const r = (await s.post(`/encounters/${s.enc.id}/turn`, { direction: 1 })).body;
      const roll = r.notices.find((x: { type: string }) => x.type === 'recharge');
      if (r.encounter.turnCombatantId !== id) {
        expect(roll).toBeUndefined();
        continue;
      }
      expect(roll).toMatchObject({ name: 'Drache', ability: 'Feueratem', success: roll.roll >= 5 });
      expect((await dragon()).abilities.map((a: { used: number }) => a.used)).toEqual([roll.success ? 0 : 1, 2]);
      if (roll.success) {
        back = true;
        // Rückgängig nimmt auch die Aufladung zurück
        await s.post(`/encounters/${s.enc.id}/undo/${r.encounter.undo.id}`);
        expect((await dragon()).abilities[0].used).toBe(1);
      } else failed = true;
    }
    expect([back, failed]).toEqual([true, true]);
    expect((await s.fight(s.frodo)).combatants[0].abilities).toEqual([]);
    expect(JSON.stringify(await s.log(s.frodo))).not.toContain('Feueratem');
    expect((await s.log()).some((l) => l.kind === 'recharge' && l.secret)).toBe(true);
    // mehr verbraucht als vorhanden geht nicht
    await s.patch(`/combatants/${id}`, { abilities: [{ name: 'Blick', max: 2, used: 9 }] });
    expect((await dragon()).abilities).toEqual([{ name: 'Blick', max: 2, used: 2, recharge: null }]);
    const hero = (await s.fight()).combatants.find((c: { kind: string }) => c.kind === 'character');
    expect((await s.patch(`/combatants/${hero.id}`, { hidden: true })).status).toBe(400);
  });
});
