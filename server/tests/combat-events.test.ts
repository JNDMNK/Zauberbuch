import { beforeEach, describe, expect, it } from 'vitest';
import { combatEventSchema, nextDueEvent, eventKey, type CombatEventDto, type CombatEventInput, type CombatantDto, type EventState } from '@zauberbuch/shared';
import { displayEncounterDto } from '../src/routes/combat';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const ev = (id: string, round: number, initiative: number | null = null, repeat = false) => combatEventSchema.parse({ id, title: id, round, initiative, repeat });

describe('Fälligkeit geplanter Ereignisse', () => {
  const due = (events: ReturnType<typeof ev>[], from: [number, number | null] | null, to: [number, number | null], state: EventState = {}) => {
    const r = nextDueEvent(events, state, from && { round: from[0], initiative: from[1] }, { round: to[0], initiative: to[1] });
    return r && `${r.event.id}@${r.round}`;
  };
  it('Rundenbeginn, nach Gleichstand bei der Initiative und am Ende der Runde', () => {
    expect(due([ev('a', 1)], null, [1, 18])).toBe('a@1');
    expect(due([ev('a', 3)], [2, 5], [3, 18])).toBe('a@3');
    expect(due([ev('a', 3)], [1, 5], [2, 18])).toBeNull();
    const lair = ev('h', 1, 20, true);
    expect(due([lair], null, [1, 23])).toBeNull();
    expect(due([lair], [1, 23], [1, 20])).toBeNull();
    expect(due([lair], [1, 20], [1, 15])).toBe('h@1');
    expect(due([lair], [1, 15], [1, 12])).toBeNull();
    expect(due([lair], [1, 12], [2, 15])).toBe('h@2');
    // niemand kommt nach Initiative 2 dran: beim Umlauf, noch zur alten Runde
    expect(due([ev('e', 1, 2)], [1, 12], [2, 23])).toBe('e@1');
    expect(due([ev('e', 1, 2)], [1, 12], [1, null])).toBe('e@1');
    // das frühere zuerst
    expect(due([ev('spaet', 2, 20), ev('frueh', 2)], [1, 3], [2, 10])).toBe('frueh@2');
  });
  it('tritt je Runde nur einmal ein; verschoben gilt es wieder als offen', () => {
    const lair = ev('h', 1, 20, true);
    const state: EventState = { h: { key: eventKey(lair), round: 2, done: true, ids: [], names: [], problem: null } };
    expect(due([lair], [2, 22], [2, 10], state)).toBeNull();
    expect(due([lair], [3, 22], [3, 10], state)).toBe('h@3');
    expect(due([ev('h', 1, 15, true)], [2, 22], [2, 10], state)).toBe('h@2');
  });
});

async function setup() {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
  const wolf = (await dm.agent.post(`/api/bestiary/dm?storyId=${story.id}`).set(CSRF).send({ name: 'Wolf', ac: 13, hp: 11, stats: { cr: '1/4', abilities: { dex: 14 } } })).body.template.id as string;
  const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Hinterhalt' })).body.encounter;
  const base = `/api/combat/encounters/${enc.id}`;
  const post = (path: string, body: object = {}, who = dm) => who.agent.post(base + path).set(CSRF).send(body);
  await post('/monsters', { name: 'Drache', hpMax: 200, initiative: 22 });
  await post('/monsters', { name: 'Ork', hpMax: 15, initiative: 10 });
  const fight = async (who = dm) => (await who.agent.get(base)).body.encounter as { round: number; turnCombatantId: string; combatants: CombatantDto[]; events: CombatEventDto[]; undo: { id: string; kind: string; entry: { kind: string } | null } };
  const plan = async (e: CombatEventInput) => (await post('/events', e)).body.encounter.events as CombatEventDto[];
  const next = () => post('/turn', { direction: 1 });
  const names = async (who = dm) => (await fight(who)).combatants.map((c) => c.name).sort();
  const undo = async () => post(`/undo/${(await fight()).undo.id}`);
  const log = async (who = dm) => (await who.agent.get(`${base}/log`)).body.entries as { kind: string; data: object }[];
  return { dm, frodo, story, wolf, enc, base, post, fight, plan, next, names, undo, log };
}

describe('Geplante Ereignisse im Kampf', () => {
  beforeEach(() => resetDb());

  it('Hortaktion erinnert jede Runde nach Initiative 20, Spieler und TV erfahren nichts', async () => {
    const s = await setup();
    expect(await s.plan({ title: 'Hortaktion', note: 'Stein fällt', round: 1, initiative: 20, repeat: true })).toMatchObject([{ title: 'Hortaktion', fired: null }]);
    await s.next();
    expect((await s.fight()).events[0].fired).toBeNull();
    const r = await s.next();
    expect(r.body.notices).toContainEqual({ type: 'event', name: 'Hortaktion', names: [] });
    expect((await s.fight()).events[0].fired).toMatchObject({ round: 1, done: false });
    // Rückgängig beschriftet weiter den Zug, nicht das Ereignis
    expect((await s.fight()).undo).toMatchObject({ kind: 'turn', entry: { kind: 'turn' } });

    expect((await s.fight(s.frodo)).events).toEqual([]);
    expect((await displayEncounterDto(s.enc.id, s.story.id, ''))!.events).toEqual([]);
    const id = (await s.fight()).events[0].id;
    expect((await s.post(`/events/${id}/done`, {}, s.frodo)).status).toBe(403);
    expect((await s.post('/events', { title: 'x', round: 1 }, s.frodo)).status).toBe(403);
    await s.post(`/events/${id}/done`);
    expect((await s.fight()).events[0].fired).toMatchObject({ round: 1, done: true });
    await s.undo();
    expect((await s.fight()).events[0].fired).toMatchObject({ round: 1, done: false });
    expect(JSON.stringify(await s.log(s.frodo))).not.toContain('Hortaktion');
    expect((await s.log()).some((l) => l.kind === 'event')).toBe(true);

    await s.next();
    await s.next();
    expect((await s.fight()).events[0].fired).toMatchObject({ round: 2, done: false });
  });

  it('Verstärkung kommt von selbst, einmal, mit heutigen Werten; Rückgängig nimmt sie samt Ereignis zurück', async () => {
    const s = await setup();
    await s.plan({ round: 2, monsters: [{ templateId: s.wolf, name: 'Wolf', count: 2 }, ], auto: true });
    await prisma.monsterTemplate.update({ where: { id: s.wolf }, data: { hp: 18 } });
    await s.next();
    await s.next();
    expect(await s.names()).toEqual(['Drache', 'Ork']);
    await s.next();
    const e = await s.fight();
    expect(e.round).toBe(2);
    expect(e.combatants.filter((c) => c.name.startsWith('Wolf'))).toMatchObject([{ hpMax: 18, ac: '13', hideStats: true }, { hpMax: 18 }]);
    expect(e.events[0].fired).toMatchObject({ round: 2, done: false, names: ['Wolf 1', 'Wolf 2'] });
    // wer am höchsten würfelt, beginnt die Runde, auch ein Neuer; niemand handelt rückwirkend in Runde 1
    const top = [...e.combatants].sort((a, b) => b.initiative! - a.initiative!)[0].initiative;
    expect(e.combatants.find((c) => c.id === e.turnCombatantId)!.initiative).toBe(top);
    expect(await s.names(s.frodo)).toContain('Wolf 1');

    // zurück und wieder vor holt sie nicht doppelt
    await s.post('/turn', { direction: -1 });
    await s.next();
    expect((await s.names()).length).toBe(4);
    await s.undo();
    await s.undo();
    await s.undo();
    expect(await s.names()).toEqual(['Drache', 'Ork']);
    expect((await s.fight()).events[0].fired).toBeNull();
    await s.next();
    expect((await s.names()).length).toBe(4);

    // Runden zurückgesetzt: solange die Wölfe da sind, kommen keine weiteren
    await s.dm.agent.patch(s.base).set(CSRF).send({ round: 1, turnCombatantId: null });
    expect((await s.fight()).events[0].fired).not.toBeNull();
    for (const c of (await s.fight()).combatants.filter((x) => x.name.startsWith('Wolf'))) await s.dm.agent.delete(`/api/combat/combatants/${c.id}`).set(CSRF);
    await s.dm.agent.patch(s.base).set(CSRF).send({ round: 1, turnCombatantId: null });
    expect((await s.fight()).events[0].fired).toBeNull();
  });

  it('nach einer Initiative dazugekommen: mit höherem Wurf erst in der nächsten Runde dran', async () => {
    const s = await setup();
    // GES 30: mindestens 11, also sicher über 5
    const fast = (await s.dm.agent.post(`/api/bestiary/dm?storyId=${s.story.id}`).set(CSRF).send({ name: 'Blitz', hp: 5, stats: { abilities: { dex: 30 } } })).body.template.id as string;
    await s.dm.agent.patch(`/api/combat/combatants/${(await s.fight()).combatants.find((c) => c.name === 'Ork')!.id}`).set(CSRF).send({ initiative: -10 });
    await s.plan({ round: 1, initiative: 5, monsters: [{ templateId: fast, name: 'Blitz' }], auto: true });
    const who = async () => {
      await s.next();
      const e = await s.fight();
      return `${e.round} ${e.combatants.find((c) => c.id === e.turnCombatantId)!.name}`;
    };
    expect(await who()).toBe('1 Drache');
    expect(await who()).toBe('1 Ork');
    expect((await s.fight()).combatants.find((c) => c.name === 'Blitz')!.initiative).toBeGreaterThan(5);
    expect([await who(), await who()].sort()).toEqual(['2 Blitz', '2 Drache']);
  });

  it('nur erinnern: per Knopf dazuholen, Doppelklick zählt einmal; Verborgene verrät nichts', async () => {
    const s = await setup();
    const [e] = await s.plan({ title: 'Hinterhalt von oben', round: 1, monsters: [{ templateId: s.wolf, name: 'Wolf', hidden: true }] });
    await s.next();
    expect(await s.names()).toEqual(['Drache', 'Ork']);
    await Promise.all([s.post(`/events/${e.id}/arrive`), s.post(`/events/${e.id}/arrive`)]);
    expect(await s.names()).toEqual(['Drache', 'Ork', 'Wolf']);
    expect((await s.fight()).events[0].fired).toMatchObject({ done: true, names: ['Wolf'] });
    expect(await s.names(s.frodo)).toEqual(['Drache', 'Ork']);
    await s.undo();
    expect(await s.names()).toEqual(['Drache', 'Ork']);
    expect((await s.fight()).events[0].fired).toMatchObject({ done: false });
    const seen = JSON.stringify(await s.log(s.frodo));
    expect(seen).not.toContain('Wolf');
    expect(seen).not.toContain('Hinterhalt von oben');
  });

  it('voller Kampf oder gelöschtes Monster hält den Zugwechsel nicht auf', async () => {
    const s = await setup();
    for (let i = 0; i < 3; i++) await s.post('/monsters', { name: `Ratte${i}`, count: i < 2 ? 20 : 18, hpMax: 1, initiative: 1 });
    await s.plan({ round: 1, monsters: [{ templateId: s.wolf, name: 'Wolf' }], auto: true });
    await s.plan({ title: 'weg', round: 1, initiative: 15, monsters: [{ templateId: 'fehlt', name: 'Geist' }], auto: true });
    expect((await s.next()).status).toBe(200);
    let [full, gone] = (await s.fight()).events;
    expect(full.fired).toMatchObject({ problem: 'full', names: [] });
    expect((await s.post(`/events/${full.id}/arrive`)).body.error.code).toBe('too_many_combatants');
    await s.next();
    [full, gone] = (await s.fight()).events;
    expect(gone.fired).toMatchObject({ problem: 'missing', names: [] });
    expect((await s.fight()).round).toBe(1);
  });

  it('ändern, löschen, prüfen; vorzeitig geholte Verstärkung kommt nicht noch einmal', async () => {
    const s = await setup();
    expect((await s.post('/events', { round: 1 })).status).toBe(400);
    const [e] = await s.plan({ round: 2, monsters: [{ templateId: s.wolf, name: 'Wolf' }], auto: true });
    await s.next();
    expect((await s.post(`/events/${e.id}/arrive`)).status).toBe(200);
    for (let i = 0; i < 4; i++) await s.next();
    expect((await s.names()).filter((n) => n.startsWith('Wolf'))).toHaveLength(1);
    const put = (id: string, body: object) => s.dm.agent.put(`${s.base}/events/${id}`).set(CSRF).send(body);
    expect((await put('nein', { title: 'x', round: 1 })).status).toBe(404);
    expect((await put(e.id, { title: 'Nachschub', round: 9 })).body.encounter.events).toMatchObject([{ id: e.id, title: 'Nachschub', round: 9, fired: null, monsters: [] }]);
    expect((await s.dm.agent.delete(`${s.base}/events/${e.id}`).set(CSRF)).body.encounter.events).toEqual([]);
  });
});
