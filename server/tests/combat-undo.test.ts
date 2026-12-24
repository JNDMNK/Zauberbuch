import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

type Json = Record<string, any>;

describe('Letzte Aktion im Kampf rückgängig', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const setSheet = async (fn: (d: Json) => void) => {
      const d = JSON.parse((await prisma.character.findUniqueOrThrow({ where: { id: ch.id } })).data);
      fn(d);
      await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(d) } });
    };
    await setSheet((d) => ((d.identity.name = 'Frodo'), Object.assign(d.combat, { hpCurrent: 20, hpMax: 20, hpTemp: 5 }), (d.spellcasting.concentration = { name: 'Segen' })));
    const sheet = async () => JSON.parse((await prisma.character.findUniqueOrThrow({ where: { id: ch.id } })).data) as Json;
    const url = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Kampf' })).body.encounter;
    const base = `/api/combat/encounters/${url.id}`;
    await dm.agent.post(`${base}/characters`).set(CSRF).send({ characterIds: [ch.id] });
    let enc = (await dm.agent.post(`${base}/monsters`).set(CSRF).send({ name: 'Ork', count: 2, hpMax: 15, ac: 13 })).body.encounter as Json;
    const c = (name: string) => enc.combatants.find((x: Json) => x.name === name) as Json;
    const [f, o1, o2] = [c('Frodo').id, c('Ork 1').id, c('Ork 2').id];
    await prisma.combatant.update({ where: { id: f }, data: { initiative: 20 } });
    await prisma.combatant.update({ where: { id: o1 }, data: { initiative: 10 } });
    await prisma.combatant.update({ where: { id: o2 }, data: { initiative: 5 } });
    const load = async () => (enc = (await dm.agent.get(base)).body.encounter);
    const undo = async () => {
      const id = (await load()).undo?.id;
      const r = await dm.agent.post(`${base}/undo/${id}`).set(CSRF);
      if (r.status === 200) enc = r.body.encounter;
      return r;
    };
    return { dm, frodo, story, ch, base, id: url.id as string, f, o1, o2, load, undo, sheet, setSheet, get: (n: string) => c(n), post: (u: string, b: object = {}) => dm.agent.post(u).set(CSRF).send(b) };
  }

  it('Schaden am Monster: LP zurück, Eintrag weg, nur der DM darf; Doppelklick trifft keine zweite Aktion', async () => {
    const { frodo, base, o1, o2, post, load, get } = await setup();
    await post(`/api/combat/combatants/${o1}/hp`, { delta: -4 });
    await post(`/api/combat/combatants/${o2}/hp`, { delta: -15 });
    const u = (await load()).undo;
    expect(u).toMatchObject({ kind: 'hp', name: 'Ork 2', more: 1, entry: { kind: 'damage', data: { amount: 15 } } });
    expect((await frodo.agent.get(base)).body.encounter.undo).toBeNull();
    expect((await frodo.agent.post(`${base}/undo/${u.id}`).set(CSRF)).status).toBe(403);
    const [a, b] = await Promise.all([post(`${base}/undo/${u.id}`), post(`${base}/undo/${u.id}`)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    await load();
    expect(get('Ork 2').hpCurrent).toBe(15);
    expect(get('Ork 1').hpCurrent).toBe(11);
    const log = (await frodo.agent.get(`${base}/log`)).body.entries as Json[];
    expect(log.filter((l) => l.kind === 'damage')).toHaveLength(1);
    expect(log.some((l) => l.kind === 'down')).toBe(false);
    // verdecktes Monster: Spieler sehen auch hier keine Zahlen
    expect(log.at(-1)).toMatchObject({ kind: 'undo', data: { undone: 'damage', name: 'Ork 2', amount: null } });
  });

  it('Schaden am Charakter: LP, temporäre LP und Konzentration kommen zurück, der Konzentrationswurf entfällt', async () => {
    const { story, f, frodo, ch, post, undo, sheet } = await setup();
    await post(`/api/combat/combatants/${f}/hp`, { delta: -8 });
    expect((await sheet()).combat).toMatchObject({ hpCurrent: 17, hpTemp: 0 });
    const roll = await prisma.rollRequest.findFirstOrThrow({ where: { storyId: story.id, open: true } });
    // misslungen: Konzentration endet erst durch den Wurf
    await frodo.agent.post(`/api/roll-requests/${roll.id}/roll`).set(CSRF).send({ characterId: ch.id, total: 2 });
    expect((await sheet()).spellcasting.concentration).toBeNull();
    expect((await undo()).status).toBe(200);
    const s = await sheet();
    expect(s.combat).toMatchObject({ hpCurrent: 20, hpTemp: 5 });
    expect(s.spellcasting.concentration).toMatchObject({ name: 'Segen' });
    // tödlicher Treffer beendet die Konzentration sofort
    await post(`/api/combat/combatants/${f}/hp`, { delta: -99 });
    expect((await sheet()).spellcasting.concentration).toBeNull();
    await undo();
    expect((await sheet()).spellcasting.concentration).toMatchObject({ name: 'Segen' });
    expect(await prisma.rollRequest.count({ where: { storyId: story.id, open: true } })).toBe(0);
  });

  it('inzwischen im Bogen geändert: nur der Anteil der Aktion wird zurückgerechnet', async () => {
    const { f, post, undo, sheet, setSheet } = await setup();
    await setSheet((d) => ((d.combat.hpTemp = 0), (d.spellcasting.concentration = null)));
    await post(`/api/combat/combatants/${f}/hp`, { delta: -8 });
    await setSheet((d) => ((d.combat.hpCurrent = 9), (d.notes = 'bleibt')));
    await undo();
    const s = await sheet();
    expect(s.combat.hpCurrent).toBe(17);
  });

  it('Zugwechsel: Runde, Zug, abgelaufener Zustand und Zug-Tracker', async () => {
    const { dm, base, f, o2, post, undo, load, get } = await setup();
    await post(`${base}/turn`, { direction: -1 }); // letzter: Ork 2
    await dm.agent.patch(`/api/combat/combatants/${o2}`).set(CSRF).send({ conditions: [{ condition: 'prone', rounds: 1, note: '' }] });
    await post(`/api/combat/combatants/${f}/turn-state`, { action: true });
    await post(`${base}/turn`, { direction: 1 });
    expect(await load()).toMatchObject({ round: 2, turnCombatantId: f });
    expect(get('Ork 2').conditions).toEqual([]);
    expect(get('Frodo').turnState.action).toBe(false);
    const enc = (await undo()).body.encounter;
    expect(enc).toMatchObject({ round: 1, turnCombatantId: o2, undo: { kind: 'edit', name: 'Ork 2' } });
    expect(get('Ork 2').conditions).toEqual(['prone']);
    expect(get('Frodo').turnState.action).toBe(true);
  });

  it('Entfernen und Hinzufügen samt Figur auf der Karte, Kampf beenden, EP', async () => {
    const { dm, story, base, id, o1, post, undo, load, sheet, ch } = await setup();
    const m = await prisma.storyMap.create({ data: { storyId: story.id, name: 'Wald', imageUrl: '/x.png', cols: 20, rows: 20 } });
    await dm.agent.patch(base).set(CSRF).send({ mapId: m.id });
    const tokens = async () => JSON.parse((await prisma.storyMap.findUniqueOrThrow({ where: { id: m.id } })).tokens) as Json[];
    await dm.agent.put(`/api/maps/${m.id}/tokens/c${o1}`).set(CSRF).send({ x: 0.125, y: 0.875 });
    const before = (await tokens()).find((t) => t.combatantId === o1);
    await dm.agent.delete(`/api/combat/combatants/${o1}`).set(CSRF);
    expect(await tokens()).toHaveLength(2);
    expect((await undo()).body.encounter.combatants).toHaveLength(3);
    expect((await tokens()).find((t) => t.combatantId === o1)).toEqual(before);

    await post(`${base}/monsters`, { name: 'Troll', count: 3, hpMax: 80, ac: 15 });
    expect(await tokens()).toHaveLength(6);
    await undo();
    expect(await tokens()).toHaveLength(3);

    await post(`${base}/xp`, { awards: [{ characterId: ch.id, xp: 300 }], end: true });
    expect((await load()).ended).toBe(true);
    expect((await sheet()).identity.xp).toBe(300);
    await undo();
    expect((await load()).ended).toBe(false);
    expect((await sheet()).identity.xp).toBe(0);
    expect(await prisma.combatLog.count({ where: { encounterId: id, kind: { in: ['xp', 'end'] } } })).toBe(0);
  });

  it('Flächenschaden nach Rettungswurf: alles in einem Schritt, die Anforderung steht wieder da', async () => {
    const { base, o1, o2, post, undo, load } = await setup();
    await post(`${base}/save-request`, { ability: 'dex', dc: 40, label: 'Feuerball', combatantIds: [o1, o2] });
    await post(`${base}/save-request/apply`, { damage: 10, halfOnSuccess: true });
    let e = await load();
    expect(e.saveRequest).toBeNull();
    expect(e.combatants.filter((c: Json) => c.hpCurrent === 5)).toHaveLength(2);
    e = (await undo()).body.encounter;
    expect(e.saveRequest).toMatchObject({ label: 'Feuerball' });
    expect(e.combatants.filter((c: Json) => c.hpCurrent === 15)).toHaveLength(2);
  });

  it('höchstens 20 Schritte; ohne Aktion nichts', async () => {
    const { id, base, o1, post, load } = await setup();
    for (let i = 0; i < 11; i++) {
      await post(`/api/combat/combatants/${o1}/hp`, { delta: -1 });
      await post(`/api/combat/combatants/${o1}/hp`, { delta: 1 });
    }
    expect(await prisma.encounterUndo.count({ where: { encounterId: id } })).toBe(20);
    // Heilung bei vollen LP ändert nichts und wird nicht gemerkt
    const last = (await load()).undo.id;
    await post(`/api/combat/combatants/${o1}/hp`, { delta: 5 });
    expect((await load()).undo.id).toBe(last);
    await prisma.encounterUndo.deleteMany();
    expect((await load()).undo).toBeNull();
    expect((await post(`${base}/undo/x`)).status).toBe(404);
  });
});
