import { beforeEach, describe, expect, it } from 'vitest';
import { addRoom, cellAt, cutPiece, derivePlan, emptyPlan, foeGroups, foeSpot, gridOf, mergeMarks, pastePiece, resizePlan, roomTemplateSchema, rotatePiece, setEdges, splitMarks, withMarks, type MapFoe, type MapPlan, type MapToken, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const foe = (id: string, x: number, y: number, templateId = 'tpl', more: Partial<MapFoe> = {}): MapFoe => ({ id, x, y, templateId, name: 'Ork', size: 1, hidden: false, combatantId: null, ...more });
/** Gruppe links, zwei Räume rechts mit einer Tür dazwischen */
const rooms = () => setEdges(addRoom(addRoom(addRoom(emptyPlan(20, 12), 1, 1, 6, 8, 's'), 9, 1, 5, 6, 's'), 14, 1, 5, 6, 's'), ['v14,3'], 'door');

async function setup(place: (id: Record<'orc' | 'ogre', string>) => MapFoe[]) {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
  const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
  const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
  const tpl = async (body: object) => (await dm.agent.post(`/api/bestiary/dm?storyId=${story.id}`).set(CSRF).send(body)).body.template.id as string;
  const ids = { orc: await tpl({ name: 'Ork', ac: 13, hp: 15, stats: { cr: '1/2', abilities: { dex: 12 } } }), ogre: await tpl({ name: 'Oger', ac: 11, hp: 59, stats: { size: 'large' } }) };
  const plan: MapPlan = { ...rooms(), starts: [{ id: 'p', x: 2.5, y: 2.5, side: 'party' }], foes: place(ids) };
  const r = await dm.agent.post(`/api/maps/stories/${story.id}/built`).set(CSRF).send({ name: 'Gruft', plan, imageUrl: url });
  const map = r.body.map as StoryMapDto;
  const maps = async (who = dm) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((m: StoryMapDto) => m.id === map.id) as StoryMapDto;
  const start = (foeIds: string[], encounterId: string | null = null, who = dm) => who.agent.post(`/api/combat/maps/${map.id}/foes`).set(CSRF).send({ foeIds, encounterId });
  const fight = async (id: string, who = dm) => (await who.agent.get(`/api/combat/encounters/${id}`)).body.encounter;
  const cell = (m: StoryMapDto, label: string) => { const t = m.tokens.find((x: MapToken) => x.label === label)!; return cellAt(gridOf(m), t.x - ((t.size - 1) / 2) * m.cell, t.y - (((t.size - 1) / 2) * m.cell) / m.aspect); };
  return { dm, frodo, story, ch, ids, plan, url, map, maps, start, fight, cell };
}

describe('Monster im Editor (Bauplan)', () => {
  it('wandern beim Kopieren, Drehen, Vergrößern und Speichern mit', () => {
    const p: MapPlan = { ...emptyPlan(10, 8, 's'), foes: [foe('a', 2.5, 3.5, 'tpl', { combatantId: 'c1' }), foe('b', 5, 3, 'tpl', { size: 2 })] };
    const cut = cutPiece(p, { i: 1, j: 1, w: 5, h: 4 });
    expect(cut.foes).toMatchObject([{ x: 1.5, y: 2.5 }, { x: 4, y: 2 }]);
    expect(rotatePiece(cut).foes).toMatchObject([{ x: 1.5, y: 1.5 }, { x: 2, y: 4 }]);
    // Kopien und Vorlagen haben noch nicht gekämpft, Verschobene schon
    expect(pastePiece(p, cut, 0, 0).foes!.slice(2)).toMatchObject([{ combatantId: null }, { combatantId: null }]);
    expect(pastePiece({ ...p, foes: [] }, cut, 0, 0, true).foes![0]).toMatchObject({ id: 'a', combatantId: 'c1' });
    expect(roomTemplateSchema.parse({ name: 'Wache', plan: cut }).plan.foes![0].combatantId).toBeNull();
    expect(resizePlan(p, { left: 2, top: 1, right: -4, bottom: 0 }).foes).toMatchObject([{ id: 'a', x: 4.5, y: 4.5 }, { id: 'b', x: 7, y: 4 }]);
    const { plan, foes } = splitMarks(p);
    expect(plan).not.toHaveProperty('foes');
    expect(withMarks(plan, { traps: [], notes: [], foes }).foes![1]).toMatchObject({ id: 'b', x: expect.closeTo(5), y: expect.closeTo(3) });
    // am Tisch gestartet, während der Editor offen war
    expect(mergeMarks([foe('a', 1, 1)], [foe('a', 2, 1)], [foe('a', 1, 1, 'tpl', { combatantId: 'c' })])).toMatchObject([{ x: 2, combatantId: 'c' }]);
  });

  it('rasten nach Größe ein und bleiben auf der Karte', () => {
    expect(foeSpot({ x: 3.2, y: 0.1 }, 1, 10, 8)).toEqual({ x: 3.5, y: 0.5 });
    expect(foeSpot({ x: 9.9, y: 0.1 }, 2, 10, 8)).toEqual({ x: 9, y: 1 });
    expect(foeSpot({ x: 5.4, y: 7.9 }, 3, 10, 8)).toEqual({ x: 5.5, y: 6.5 });
  });

  it('gehören zu ihrem Raum, im Freien zu den Nachbarn', () => {
    const p: MapPlan = { ...rooms(), foes: [foe('a', 10.5, 2.5), foe('b', 12.5, 4.5), foe('c', 15.5, 2.5), foe('d', 16.5, 2.5, 'tpl', { combatantId: 'x' }), foe('e', 1.5, 10.5), foe('f', 12.5, 10.5), foe('g', 7, 10, 'tpl', { size: 2 })], notes: [{ id: 'n', x: 11.5, y: 1.5, title: 'Wachstube', text: '' }] };
    const m = splitMarks(p);
    const of = (foes: MapFoe[]) => foeGroups({ cols: 20, rows: 12, gridX0: 0, gridY0: 0, cell: 1 / 20, aspect: 12 / 20, walls: derivePlan(p).walls, foes, notes: m.notes! }).groups.map((g) => [g.foes.map((f) => f.id).sort().join(''), g.title, g.room === null]);
    expect(of(m.foes!)).toEqual([['ab', 'Wachstube', false], ['c', '', false], ['efg', '', true]]);
    expect(of(m.foes!.filter((f) => f.id !== 'g')).slice(2)).toEqual([['e', '', true], ['f', '', true]]);
  });
});

describe('Kampf aus dem Raum starten', () => {
  beforeEach(() => resetDb());

  it('stellt die Monster an ihren Platz, holt die Gruppe dazu, Spieler erfahren vorher nichts', async () => {
    const s = await setup((t) => [foe('a', 10.5, 2.5, t.orc), foe('b', 12.5, 4.5, t.orc), foe('c', 16, 3, t.ogre, { name: 'Oger', size: 2 }), foe('d', 9.5, 5.5, t.orc, { hidden: true })]);
    expect((await prisma.storyMap.findFirstOrThrow()).plan).not.toContain('templateId');
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    const seen = await s.maps(s.frodo);
    expect(seen.foes).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('Ork');
    expect((await s.start(['a'], null, s.frodo)).status).toBe(403);
    expect((await s.frodo.agent.get(`/api/combat/maps/${s.map.id}/running`)).status).toBe(403);

    const r = await s.start(['a', 'b', 'd']);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ created: true, added: 3, missing: [], requested: 1 });
    const e = await s.fight(r.body.encounterId);
    expect(e).toMatchObject({ name: 'Gruft', mapId: s.map.id });
    const orc = e.combatants.find((c: { name: string }) => c.name === 'Ork 1');
    expect(orc).toMatchObject({ ac: '13', hpMax: 15, hpCurrent: 15, cr: '1/2', initiativeBonus: 1 });
    expect(orc.initiative).not.toBeNull();
    const m = await s.maps();
    expect([s.cell(m, 'Ork 1'), s.cell(m, 'Ork 2'), s.cell(m, 'Ork 3'), s.cell(m, 'Frodo')]).toEqual([{ i: 10, j: 2 }, { i: 12, j: 4 }, { i: 9, j: 5 }, { i: 2, j: 2 }]);
    expect((await s.fight(e.id, s.frodo)).combatants.map((c: { name: string }) => c.name).sort()).toEqual(['Frodo', 'Ork 1', 'Ork 2']);
    expect(m.foes.filter((f) => !f.combatantId).map((f) => f.id)).toEqual(['c']);
    // Doppelklick
    expect((await s.start(['a', 'b'])).body.error.code).toBe('foes_gone');

    // nächster Raum zum selben Kampf, mit Rückgängig
    expect((await s.dm.agent.get(`/api/combat/maps/${s.map.id}/running`)).body.encounters).toEqual([{ id: e.id, name: 'Gruft' }]);
    expect((await s.start(['c'], e.id)).body).toMatchObject({ created: false, added: 1, encounterId: e.id });
    expect(s.cell(await s.maps(), 'Oger')).toEqual({ i: 15, j: 2 });
    // „Auf Startplätze stellen“ bringt es genau dorthin zurück
    const og = (await s.maps()).tokens.find((t) => t.label === 'Oger')!;
    await s.dm.agent.put(`/api/maps/${s.map.id}/tokens/${og.id}`).set(CSRF).send({ x: 0.5, y: 0.8 });
    await s.dm.agent.post(`/api/combat/encounters/${e.id}/place`).set(CSRF).send({});
    expect(s.cell(await s.maps(), 'Oger')).toEqual({ i: 15, j: 2 });
    const { undo } = await s.fight(e.id);
    await s.dm.agent.post(`/api/combat/encounters/${e.id}/undo/${undo.id}`).set(CSRF).send({});
    const back = await s.maps();
    expect(back.foes.filter((f) => !f.combatantId).map((f) => f.id)).toEqual(['c']);
    expect(back.tokens.some((t) => t.label === 'Oger')).toBe(false);
  });

  it('zwei gleichzeitige Klicks holen die Monster nur einmal', async () => {
    const s = await setup((t) => [foe('a', 10.5, 2.5, t.orc)]);
    const r = await Promise.all([s.start(['a']), s.start(['a'])]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    expect(await prisma.combatant.count({ where: { kind: 'monster' } })).toBe(1);
  });

  it('wer schon auf der Karte steht, bleibt dort, auch wenn der Kampf wieder verschwindet', async () => {
    const s = await setup((t) => [foe('a', 10.5, 2.5, t.orc), foe('b', 16.5, 2.5, t.orc)]);
    const hero = { id: 'held', x: 5.5 / 20, y: 6.5 / 12, label: 'Frodo', color: 'blue', characterId: s.ch.id, visible: true, size: 1, combatantId: null, light: 4, darkvision: 0 };
    await s.dm.agent.put(`/api/maps/${s.map.id}`).set(CSRF).send({ tokens: [hero] });
    const one = (await s.start(['a'])).body.encounterId;
    const at = async () => (await s.maps()).tokens.filter((t) => t.characterId);
    expect(await at()).toMatchObject([{ id: 'held', x: hero.x, light: 4, combatantId: expect.any(String) }]);
    // beendet: der zweite Raum ist ein neuer Kampf, dieselbe Figur macht mit
    await s.dm.agent.patch(`/api/combat/encounters/${one}`).set(CSRF).send({ ended: true });
    const two = (await s.start(['b'])).body.encounterId;
    expect((await s.fight(two)).name).toBe('Gruft 2');
    expect(await at()).toHaveLength(1);
    // abgebrochen: Monster wartet wieder, Frodo bleibt stehen
    await s.dm.agent.delete(`/api/combat/encounters/${two}`).set(CSRF);
    expect(await at()).toMatchObject([{ id: 'held', combatantId: null }]);
    expect((await s.maps()).foes.map((f) => !f.combatantId)).toEqual([false, true]);
    // einen beendeten Kampf aufräumen weckt niemanden auf
    await s.dm.agent.delete(`/api/combat/encounters/${one}`).set(CSRF);
    expect((await s.maps()).foes.map((f) => !f.combatantId)).toEqual([false, true]);
  });

  it('gelöschte Werteblöcke werden gemeldet, Kopien der Karte sind unberührt, alte Seiten löschen nichts', async () => {
    const s = await setup((t) => [foe('a', 10.5, 2.5, t.orc), foe('b', 11.5, 2.5, 'weg', { name: 'Balrog' })]);
    expect((await s.start(['b'])).body.error.code).toBe('foes_missing');
    expect(await prisma.encounter.count()).toBe(0);
    expect((await s.start(['a', 'b'])).body).toMatchObject({ added: 1, missing: ['Balrog'] });
    const copy = (await s.dm.agent.post(`/api/maps/${s.map.id}/duplicate`).set(CSRF).send({ name: 'Kopie' })).body.map as StoryMapDto;
    expect(copy.foes.map((f) => f.combatantId)).toEqual([null, null]);
    const now = await s.maps();
    const { foes: _f, ...older } = withMarks(now.plan!, now);
    const r = await s.dm.agent.put(`/api/maps/${s.map.id}/plan`).set(CSRF).send({ plan: older, imageUrl: s.url });
    expect(r.body.map.foes).toEqual(now.foes);
  });
});
