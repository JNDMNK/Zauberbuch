import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, prisma, resetDb } from './helpers';

describe('Kampfhilfe', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const admin = await loginAs('admin', 'admin-password');
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const pippin = await createUser('pippin');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Strahd', memberIds: [frodo.user.id] })).body.story;
    // Frodos Charakterbogen
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Vaelor' })).body.character;
    const sheet = { ...ch.data, identity: { ...ch.data.identity, name: 'Vaelor' }, combat: { ...ch.data.combat, ac: '16+1', hpMax: 24, hpCurrent: 10, hpTemp: 3 } };
    expect((await frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: sheet })).status).toBe(200);
    const enc = await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Überfall' });
    expect(enc.status).toBe(201);
    return { admin, dm, frodo, pippin, storyId: story.id as string, characterId: ch.id as string, encounterId: enc.body.encounter.id as string };
  }

  it('nur DM/Admin verwalten; Mitspieler lesen; Fremde sehen nichts', async () => {
    const { dm, frodo, pippin, storyId, encounterId } = await setup();
    expect((await frodo.agent.post('/api/combat/encounters').set(CSRF).send({ storyId, name: 'X' })).status).toBe(403);
    expect((await frodo.agent.patch(`/api/combat/encounters/${encounterId}`).set(CSRF).send({ round: 3 })).status).toBe(403);
    expect((await frodo.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.canManage).toBe(false);
    expect((await frodo.agent.get('/api/combat/active')).body.count).toBe(1);
    expect((await pippin.agent.get(`/api/combat/encounters/${encounterId}`)).status).toBe(404);
    expect((await pippin.agent.get('/api/combat/encounters')).body.encounters).toEqual([]);
    expect((await dm.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.canManage).toBe(true);
  });

  it('Spielercharaktere: Werte live und nur lesend aus dem Bogen', async () => {
    const { dm, frodo, characterId, encounterId } = await setup();
    const added = await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId, characterId] });
    expect(added.body.encounter.combatants).toHaveLength(1);
    const pc = added.body.encounter.combatants[0];
    expect(pc).toMatchObject({ kind: 'character', name: 'Vaelor', ac: '16+1', hpCurrent: 10, hpMax: 24, hpTemp: 3, status: 'bloodied', owner: 'frodo', characterId });

    // Doppelt hinzufügen wird ignoriert
    expect((await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] })).body.encounter.combatants).toHaveLength(1);
    // Initiative und Zustände darf der DM setzen, Bogenwerte nicht
    const ini = await dm.agent.patch(`/api/combat/combatants/${pc.id}`).set(CSRF).send({ initiative: 17, conditions: ['poisoned', 'prone'] });
    expect(ini.body.encounter.combatants[0]).toMatchObject({ initiative: 17, conditions: ['poisoned', 'prone'] });
    expect((await dm.agent.patch(`/api/combat/combatants/${pc.id}`).set(CSRF).send({ hpCurrent: 1 })).status).toBe(400);
    // Schaden/Heilung per hp-Endpunkt wendet der DM im Bogen an (Werte direkt setzen bleibt gesperrt)
    expect((await dm.agent.post(`/api/combat/combatants/${pc.id}/hp`).set(CSRF).send({ delta: -5 })).status).toBe(200);
    const char = await prisma.character.findUnique({ where: { id: characterId } });
    expect(JSON.parse(char!.data).combat.hpCurrent).toBe(8); // 3 temporäre TP fangen zuerst ab

    // Änderung im Bogen erscheint sofort
    const ch = (await frodo.agent.get(`/api/characters/${characterId}`)).body.character;
    await frodo.agent.put(`/api/characters/${characterId}`).set(CSRF).send({ data: { ...ch.data, combat: { ...ch.data.combat, hpCurrent: 24 } } });
    expect((await frodo.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.combatants[0]).toMatchObject({ hpCurrent: 24, status: 'unharmed' });
  });

  it('Monster: mehrere anlegen, Schaden/Heilung, verdeckte Werte für Spieler', async () => {
    const { dm, frodo, encounterId } = await setup();
    const res = await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Goblin', count: 2, ac: 15, hpMax: 7, initiative: 12 });
    const [g1, g2] = res.body.encounter.combatants;
    expect(g1).toMatchObject({ name: 'Goblin 1', ac: '15', hpCurrent: 7, hpMax: 7, hideStats: true });
    expect(g2.name).toBe('Goblin 2');

    const hit = await dm.agent.post(`/api/combat/combatants/${g1.id}/hp`).set(CSRF).send({ delta: -5 });
    expect(hit.body.encounter.combatants[0]).toMatchObject({ hpCurrent: 2, status: 'bloodied' });
    expect((await dm.agent.post(`/api/combat/combatants/${g1.id}/hp`).set(CSRF).send({ delta: -50 })).body.encounter.combatants[0].hpCurrent).toBe(0);
    expect((await dm.agent.post(`/api/combat/combatants/${g1.id}/hp`).set(CSRF).send({ delta: 99 })).body.encounter.combatants[0].hpCurrent).toBe(7);
    await dm.agent.post(`/api/combat/combatants/${g1.id}/hp`).set(CSRF).send({ delta: -3 });

    // Spieler: keine Zahlen, nur grober Zustand
    const pv = (await frodo.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.combatants[0];
    expect(pv).toMatchObject({ ac: null, hpCurrent: null, hpMax: null, status: 'injured', hideStats: true });
    // DM blendet ein
    await dm.agent.patch(`/api/combat/combatants/${g1.id}`).set(CSRF).send({ hideStats: false });
    expect((await frodo.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.combatants[0]).toMatchObject({ ac: '15', hpCurrent: 4, hpMax: 7 });
    // LP-Maximum senken begrenzt aktuelle LP
    const lower = await dm.agent.patch(`/api/combat/combatants/${g1.id}`).set(CSRF).send({ hpMax: 3, name: 'Goblin-Boss' });
    expect(lower.body.encounter.combatants[0]).toMatchObject({ name: 'Goblin-Boss', hpMax: 3, hpCurrent: 3 });
  });

  it('Zugreihenfolge nach Initiative mit Rundenwechsel; besiegte Monster werden übersprungen', async () => {
    const { dm, characterId, encounterId } = await setup();
    await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] });
    let enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Ork', ac: 13, hpMax: 15, initiative: 20 })).body.encounter;
    enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Wolf', ac: 13, hpMax: 11, initiative: 5 })).body.encounter;
    const byName = (n: string) => enc.combatants.find((c: { name: string }) => c.name === n).id;
    await dm.agent.patch(`/api/combat/combatants/${byName('Vaelor')}`).set(CSRF).send({ initiative: 14 });

    const turn = async (direction: 1 | -1) => (await dm.agent.post(`/api/combat/encounters/${encounterId}/turn`).set(CSRF).send({ direction })).body.encounter;
    const name = (e: { turnCombatantId: string; combatants: { id: string; name: string }[] }) => e.combatants.find((c) => c.id === e.turnCombatantId)!.name;
    let e = await turn(1);
    expect([name(e), e.round]).toEqual(['Ork', 1]);
    e = await turn(1);
    expect(name(e)).toBe('Vaelor');
    e = await turn(1);
    expect(name(e)).toBe('Wolf');
    e = await turn(1);
    expect([name(e), e.round]).toEqual(['Ork', 2]);
    e = await turn(-1);
    expect([name(e), e.round]).toEqual(['Wolf', 1]);
    // Wolf besiegt -> übersprungen
    await dm.agent.post(`/api/combat/combatants/${byName('Wolf')}/hp`).set(CSRF).send({ delta: -99 });
    e = await turn(1);
    expect([name(e), e.round]).toEqual(['Ork', 2]);
    e = await turn(1);
    e = await turn(1);
    expect([name(e), e.round]).toEqual(['Ork', 3]);
  });

  it('Zustände mit Dauer laufen am Ende des eigenen Zugs ab; Konzentration bei Schaden', async () => {
    const { dm, encounterId } = await setup();
    let enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Magier', ac: 12, hpMax: 30, initiative: 15, hideStats: false })).body.encounter;
    enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Ork', ac: 13, hpMax: 15, initiative: 10 })).body.encounter;
    const id = (n: string) => enc.combatants.find((c: { name: string }) => c.name === n).id;
    const set = await dm.agent.patch(`/api/combat/combatants/${id('Magier')}`).set(CSRF).send({
      conditions: [{ condition: 'poisoned', rounds: 2 }, 'prone', { condition: 'concentrating', note: 'Segnen' }, { condition: 'concentrating', note: 'Hast' }],
    });
    const magier = set.body.encounter.combatants.find((c: { name: string }) => c.name === 'Magier');
    expect(magier.conditions).toEqual(['poisoned', 'prone', 'concentrating']);
    expect(magier.conditionDetails).toEqual([
      { condition: 'poisoned', rounds: 2, note: '' },
      { condition: 'prone', rounds: null, note: '' },
      { condition: 'concentrating', rounds: null, note: 'Hast' },
    ]);
    const turn = async () => (await dm.agent.post(`/api/combat/encounters/${encounterId}/turn`).set(CSRF).send({ direction: 1 })).body;
    const details = (b: { encounter: { combatants: { name: string; conditionDetails: unknown[] }[] } }) => b.encounter.combatants.find((c) => c.name === 'Magier')!.conditionDetails;
    let b = await turn(); // Magier am Zug – noch nichts abgelaufen
    expect(b.notices).toEqual([]);
    b = await turn(); // Ende des Magier-Zugs: 2 → 1
    expect(details(b)[0]).toEqual({ condition: 'poisoned', rounds: 1, note: '' });
    b = await turn(); // Ork beendet seinen Zug: Magier unverändert
    expect(details(b)[0]).toMatchObject({ rounds: 1 });
    b = await turn(); // Ende des zweiten Magier-Zugs: Vergiftung endet
    expect(b.notices).toEqual([{ type: 'expired', name: 'Magier', condition: 'poisoned', note: '' }]);
    expect(details(b).map((d) => (d as { condition: string }).condition)).toEqual(['prone', 'concentrating']);

    // Schaden: Rettungswurf SG max(10, halber Schaden); bei 0 LP endet die Konzentration
    // Monster würfeln den Konzentrationswurf sofort; misslungen endet die Konzentration
    const keep = () => dm.agent.patch(`/api/combat/combatants/${id('Magier')}`).set(CSRF).send({ conditions: [{ condition: 'prone' }, { condition: 'concentrating', note: 'Hast' }] });
    const conc = (body: { notices: { success: boolean; total: number }[]; encounter: { combatants: { name: string; conditions: string[] }[] } }) => {
      const n = body.notices[0];
      expect(n).toMatchObject({ type: 'concentrationRoll', name: 'Magier', dc: 10, note: 'Hast' });
      expect(n.success).toBe(n.total >= 10);
      expect(body.encounter.combatants.find((c) => c.name === 'Magier')!.conditions.includes('concentrating')).toBe(n.success);
    };
    let hp = await dm.agent.post(`/api/combat/combatants/${id('Magier')}/hp`).set(CSRF).send({ delta: -8 });
    conc(hp.body);
    await keep();
    hp = await dm.agent.post(`/api/combat/combatants/${id('Magier')}/hp`).set(CSRF).send({ delta: -21 });
    conc(hp.body);
    await keep();
    hp = await dm.agent.post(`/api/combat/combatants/${id('Magier')}/hp`).set(CSRF).send({ delta: -5 });
    expect(hp.body.notices).toEqual([{ type: 'concentrationLost', name: 'Magier', note: 'Hast' }]);
    expect(hp.body.encounter.combatants.find((c: { name: string }) => c.name === 'Magier').conditions).toEqual(['prone']);
    // Heilung löst nichts aus
    expect((await dm.agent.post(`/api/combat/combatants/${id('Ork')}/hp`).set(CSRF).send({ delta: 3 })).body.notices).toEqual([]);
    // Ungültige Dauer
    expect((await dm.agent.patch(`/api/combat/combatants/${id('Ork')}`).set(CSRF).send({ conditions: [{ condition: 'prone', rounds: 0 }] })).status).toBe(400);
  });

  it('Initiative für Monster: beim Hinzufügen und per Knopf würfeln (W20 + Bonus)', async () => {
    const { dm, frodo, characterId, encounterId } = await setup();
    await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] });
    // einzeln
    let r = await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Goblin', count: 3, hpMax: 7, initiativeBonus: 2, rollInitiative: 'each' });
    expect(r.body.notices[0].type).toBe('initiative');
    expect(r.body.notices[0].rolls).toHaveLength(3);
    for (const roll of r.body.notices[0].rolls) {
      expect(roll.roll).toBeGreaterThanOrEqual(1);
      expect(roll.roll).toBeLessThanOrEqual(20);
      expect(roll.total).toBe(roll.roll + 2);
    }
    const goblins = r.body.encounter.combatants.filter((c: { name: string }) => c.name.startsWith('Goblin'));
    expect(goblins.map((g: { initiative: number }) => g.initiative)).toEqual(r.body.notices[0].rolls.map((x: { total: number }) => x.total));
    expect(goblins[0].initiativeBonus).toBe(2);
    // gemeinsam
    r = await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Wolf', count: 4, hpMax: 11, initiativeBonus: -1, rollInitiative: 'group' });
    const wolves = r.body.encounter.combatants.filter((c: { name: string }) => c.name.startsWith('Wolf'));
    expect(new Set(wolves.map((w: { initiative: number }) => w.initiative)).size).toBe(1);
    expect(r.body.notices[0].rolls).toEqual([expect.objectContaining({ name: 'Wolf', bonus: -1 })]);
    // fest vorgegeben bzw. nicht würfeln
    r = await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Oger', hpMax: 59, initiative: 7, rollInitiative: 'each' });
    expect(r.body.notices).toEqual([]);
    r = await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Ratte', hpMax: 1, initiativeBonus: 3 });
    expect(r.body.encounter.combatants.find((c: { name: string }) => c.name === 'Ratte').initiative).toBeNull();
    // Knopf: nur fehlende (Ratte) – der Spieler bleibt ohne Initiative
    r = await dm.agent.post(`/api/combat/encounters/${encounterId}/initiative`).set(CSRF).send({ which: 'missing' });
    expect(r.body.notices[0].rolls.map((x: { name: string }) => x.name)).toEqual(['Ratte']);
    expect(r.body.encounter.combatants.find((c: { kind: string }) => c.kind === 'character').initiative).toBeNull();
    r = await dm.agent.post(`/api/combat/encounters/${encounterId}/initiative`).set(CSRF).send({ which: 'all' });
    expect(r.body.notices[0].rolls).toHaveLength(9);
    // Spieler sehen den Bonus nicht und dürfen nicht würfeln
    const pv = await frodo.agent.get(`/api/combat/encounters/${encounterId}`);
    expect(pv.body.encounter.combatants.every((c: { initiativeBonus: number | null }) => c.initiativeBonus === null)).toBe(true);
    expect((await frodo.agent.post(`/api/combat/encounters/${encounterId}/initiative`).set(CSRF).send({ which: 'all' })).status).toBe(403);
  });

  it('Konzentration aus dem Charakterbogen erscheint im Kampf; DM kann sie beenden', async () => {
    const { dm, frodo, characterId, encounterId } = await setup();
    const ch = (await frodo.agent.get(`/api/characters/${characterId}`)).body.character;
    await frodo.agent.put(`/api/characters/${characterId}`).set(CSRF).send({ data: { ...ch.data, spellcasting: { ...ch.data.spellcasting, concentration: { name: 'Segnen', slug: null } } } });
    const enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] })).body.encounter;
    const pc = enc.combatants[0];
    expect(pc.conditionDetails).toEqual([{ condition: 'concentrating', rounds: null, note: 'Segnen' }]);
    const after = await dm.agent.patch(`/api/combat/combatants/${pc.id}`).set(CSRF).send({ conditions: [] });
    expect(after.body.encounter.combatants[0].conditions).toEqual([]);
    expect((await frodo.agent.get(`/api/characters/${characterId}`)).body.character.data.spellcasting.concentration).toBeNull();
  });

  it('Herausforderungsgrad: aus der Vorlage, änderbar, nur für den DM; Charaktere liefern ihre Stufe', async () => {
    const { dm, frodo, storyId, characterId, encounterId } = await setup();
    const tpl = (await dm.agent.post(`/api/bestiary/dm?storyId=${storyId}`).set(CSRF).send({ name: 'Goblin', ac: 15, hp: 7, stats: { cr: '1/4' } })).body.template;
    await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] });
    let enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Goblin', count: 2, hpMax: 7, templateId: tpl.id })).body.encounter;
    enc = (await dm.agent.post(`/api/combat/encounters/${encounterId}/monsters`).set(CSRF).send({ name: 'Oger', hpMax: 59, cr: '2' })).body.encounter;
    const by = (n: string) => enc.combatants.find((c: { name: string }) => c.name === n);
    expect([by('Goblin 1').cr, by('Goblin 2').cr, by('Oger').cr]).toEqual(['1/4', '1/4', '2']);
    expect(by('Vaelor')).toMatchObject({ level: 1, cr: null });
    const patched = (await dm.agent.patch(`/api/combat/combatants/${by('Oger').id}`).set(CSRF).send({ cr: '3' })).body.encounter;
    expect(patched.combatants.find((c: { name: string }) => c.name === 'Oger').cr).toBe('3');
    const pv = (await frodo.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter;
    expect(pv.combatants.filter((c: { kind: string }) => c.kind === 'monster').every((c: { cr: string | null }) => c.cr === null)).toBe(true);
  });

  it('Kampf beenden/löschen; gelöschter Charakter verschwindet aus dem Kampf', async () => {
    const { dm, frodo, characterId, encounterId } = await setup();
    await dm.agent.post(`/api/combat/encounters/${encounterId}/characters`).set(CSRF).send({ characterIds: [characterId] });
    expect((await dm.agent.patch(`/api/combat/encounters/${encounterId}`).set(CSRF).send({ ended: true })).body.encounter.ended).toBe(true);
    expect((await frodo.agent.get('/api/combat/active')).body.count).toBe(0);
    await frodo.agent.delete(`/api/characters/${characterId}`).set(CSRF);
    expect((await dm.agent.get(`/api/combat/encounters/${encounterId}`)).body.encounter.combatants).toEqual([]);
    expect((await dm.agent.delete(`/api/combat/encounters/${encounterId}`).set(CSRF)).status).toBe(204);
    expect((await dm.agent.get('/api/combat/encounters')).body.encounters).toEqual([]);
  });
});

describe('Kampfhilfe – Rollen pro Geschichte', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Admin: DM-Rechte, außer er ist in der Geschichte Spieler', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const adminId = (await admin.get('/api/auth/me')).body.user.id;
    const spielt = (await admin.post('/api/stories').set(CSRF).send({ name: 'Admin spielt', memberIds: [adminId] })).body.story;
    const leitet = (await admin.post('/api/stories').set(CSRF).send({ name: 'Admin leitet' })).body.story;
    expect((await admin.post('/api/combat/encounters').set(CSRF).send({ storyId: spielt.id, name: 'X' })).status).toBe(403);
    const eB = (await admin.post('/api/combat/encounters').set(CSRF).send({ storyId: leitet.id, name: 'Kampf B' })).body.encounter;
    expect(eB.canManage).toBe(true);

    // Als Spieler eingetragen: Kampf von einem DM der Geschichte, Admin sieht Spieleransicht
    const dm = await createUser('meister');
    await admin.patch(`/api/stories/${spielt.id}`).set(CSRF).send({ members: [{ userId: adminId, role: 'player' }, { userId: dm.user.id, role: 'dm' }] });
    const eA = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: spielt.id, name: 'Kampf A' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${eA.id}/monsters`).set(CSRF).send({ name: 'Oger', ac: 11, hpMax: 59 });
    const pv = (await admin.get(`/api/combat/encounters/${eA.id}`)).body.encounter;
    expect(pv.canManage).toBe(false);
    expect(pv.combatants[0]).toMatchObject({ ac: null, hpMax: null, status: 'unharmed' });
    expect((await admin.post(`/api/combat/encounters/${eA.id}/turn`).set(CSRF).send({ direction: 1 })).status).toBe(403);
    expect((await admin.get('/api/combat/encounters')).body.encounters).toHaveLength(2);
  });

  it('Moderatoren sehen Kämpfe nur gemäß ihrer Rolle in der Geschichte', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const mod = await createUser('moderator', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await admin.post('/api/stories').set(CSRF).send({ name: 'S', dmIds: [frodo.user.id] })).body.story;
    const enc = (await frodo.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'K' })).body.encounter;
    expect(enc.canManage).toBe(true); // Benutzer, aber DM der Geschichte
    expect((await mod.agent.get(`/api/combat/encounters/${enc.id}`)).status).toBe(404);
    expect((await mod.agent.get('/api/combat/encounters')).body.encounters).toEqual([]);
    await admin.patch(`/api/stories/${story.id}`).set(CSRF).send({ memberIds: [mod.user.id], dmIds: [frodo.user.id] });
    const view = (await mod.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
    expect(view.canManage).toBe(false);
  });

  it('DMs werden benachrichtigt, wenn der Admin seine Spielerrolle aufgibt', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const adminId = (await admin.get('/api/auth/me')).body.user.id;
    const dm = await createUser('meister');
    const player = await createUser('frodo');
    const story = (await admin.post('/api/stories').set(CSRF).send({ name: 'Strahd', memberIds: [adminId, player.user.id], dmIds: [dm.user.id] })).body.story;
    expect((await dm.agent.get('/api/notifications')).body.unread).toBe(0);
    await admin.patch(`/api/stories/${story.id}`).set(CSRF).send({ memberIds: [player.user.id], dmIds: [dm.user.id, adminId] });
    const n = (await dm.agent.get('/api/notifications')).body;
    expect(n.unread).toBe(1);
    expect(n.notifications[0]).toMatchObject({ type: 'admin_story_role_changed', data: { admin: 'admin', story: 'Strahd' } });
    expect((await player.agent.get('/api/notifications')).body.unread).toBe(0);
  });
});

describe('Kampfhilfe – verbündete NSCs', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('werden wie Monster gepflegt, aber als Verbündete gekennzeichnet', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'S', memberIds: [frodo.user.id] })).body.story;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'K' })).body.encounter;
    const r = await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Stadtwache', count: 2, ac: 16, hpMax: 11, initiative: 10, hideStats: false, allied: true });
    const [w1, w2] = r.body.encounter.combatants;
    expect(w1).toMatchObject({ kind: 'ally', name: 'Stadtwache 1', ac: '16', hpMax: 11 });
    expect(w2.kind).toBe('ally');
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15, initiative: 12 });

    // Schaden, Bearbeiten, Verbergen wie bei Monstern
    expect((await dm.agent.post(`/api/combat/combatants/${w1.id}/hp`).set(CSRF).send({ delta: -4 })).body.encounter.combatants[0].hpCurrent).toBe(7);
    await dm.agent.patch(`/api/combat/combatants/${w2.id}`).set(CSRF).send({ hideStats: true, conditions: ['prone'] });
    const pv = (await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.combatants;
    expect(pv[0]).toMatchObject({ kind: 'ally', hpCurrent: 7 });
    expect(pv[1]).toMatchObject({ kind: 'ally', hpCurrent: null, conditions: ['prone'] });
    expect(pv[2].kind).toBe('monster');

    // Besiegte Verbündete werden im Zugwechsel übersprungen
    await dm.agent.post(`/api/combat/combatants/${w2.id}/hp`).set(CSRF).send({ delta: -99 });
    const t1 = (await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 })).body.encounter;
    const t2 = (await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 })).body.encounter;
    const t3 = (await dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction: 1 })).body.encounter;
    const nm = (e: { turnCombatantId: string; combatants: { id: string; name: string }[] }) => e.combatants.find((c) => c.id === e.turnCombatantId)!.name;
    expect([nm(t1), nm(t2), nm(t3), t3.round]).toEqual(['Ork', 'Stadtwache 1', 'Ork', 2]);
  });
});

describe('Kampf-Protokoll', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('protokolliert Züge, Schaden, Zustände, Notizen; verdeckte Zahlen nur für den DM; Bogen-LP zusammengefasst; Veröffentlichen', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const put = (hp: number) => frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: { ...ch.data, identity: { ...ch.data.identity, name: 'Frodo' }, combat: { ...ch.data.combat, hpMax: 20, hpCurrent: hp } } });
    await put(20);
    const encId = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter.id;
    await dm.agent.post(`/api/combat/encounters/${encId}/characters`).set(CSRF).send({ characterIds: [ch.id] });
    let enc = (await dm.agent.post(`/api/combat/encounters/${encId}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15, initiative: 12, hideStats: true })).body.encounter;
    const ork = enc.combatants.find((c: { name: string }) => c.name === 'Ork');
    await dm.agent.post(`/api/combat/encounters/${encId}/turn`).set(CSRF).send({ direction: 1 });
    await dm.agent.post(`/api/combat/combatants/${ork.id}/hp`).set(CSRF).send({ delta: -6 });
    await dm.agent.patch(`/api/combat/combatants/${ork.id}`).set(CSRF).send({ conditions: [{ condition: 'prone', rounds: 1 }] });
    await dm.agent.post(`/api/combat/encounters/${encId}/log`).set(CSRF).send({ text: 'Frodo trifft den Ork mit Stich' });
    // Bogen: 20 → 1 → 12 (Tippen) = ein Eintrag 8 Schaden
    await put(1);
    await put(12);
    await dm.agent.post(`/api/combat/combatants/${ork.id}/hp`).set(CSRF).send({ delta: -20 });

    const dmLog = (await dm.agent.get(`/api/combat/encounters/${encId}/log`)).body.entries;
    const kinds = dmLog.map((l: { kind: string }) => l.kind);
    expect(kinds).toEqual(['join', 'join', 'turn', 'damage', 'condition_on', 'note', 'damage', 'damage', 'down']);
    expect(dmLog[3].data).toMatchObject({ name: 'Ork', amount: 6, from: 15, to: 9 });
    expect(dmLog[6].data).toMatchObject({ name: 'Frodo', amount: 8, from: 20, to: 12, character: true });
    const pLog = (await frodo.agent.get(`/api/combat/encounters/${encId}/log`)).body.entries;
    expect(pLog[3].data).toMatchObject({ name: 'Ork', amount: null, from: null });
    expect(pLog[6].data.amount).toBe(8);
    expect((await frodo.agent.post(`/api/combat/encounters/${encId}/log`).set(CSRF).send({ text: 'x' })).status).toBe(403);
    // Veröffentlichen
    const pub = await dm.agent.post(`/api/combat/encounters/${encId}/log/publish`).set(CSRF).send({ title: 'Kampfprotokoll: Brücke', body: '- Runde 1 …' });
    expect(pub.status).toBe(201);
    const posts = (await frodo.agent.get(`/api/board/stories/${story.id}/posts`)).body;
    expect(JSON.stringify(posts)).toContain('Kampfprotokoll: Brücke');
  });
});

describe('EP nach dem Kampf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM verteilt EP je Charakter, Besitzer benachrichtigt, Protokoll, Kampf beendet', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const mk = async (u: typeof frodo, name: string) => (await u.agent.post('/api/characters').set(CSRF).send({ name, storyId: story.id })).body.character.id as string;
    const f = await mk(frodo, 'Frodo');
    const s = await mk(sam, 'Sam');
    const fremd = await mk(frodo, 'Nicht im Kampf');
    const encId = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter.id;
    await dm.agent.post(`/api/combat/encounters/${encId}/characters`).set(CSRF).send({ characterIds: [f, s] });
    expect((await frodo.agent.post(`/api/combat/encounters/${encId}/xp`).set(CSRF).send({ awards: [{ characterId: f, xp: 100 }] })).status).toBe(403);
    expect((await dm.agent.post(`/api/combat/encounters/${encId}/xp`).set(CSRF).send({ awards: [{ characterId: fremd, xp: 100 }] })).status).toBe(400);
    const r = await dm.agent.post(`/api/combat/encounters/${encId}/xp`).set(CSRF).send({ awards: [{ characterId: f, xp: 150 }, { characterId: s, xp: 100 }], end: true });
    expect(r.body.encounter.ended).toBe(true);
    expect((await frodo.agent.get(`/api/characters/${f}`)).body.character.data.identity.xp).toBe(150);
    expect((await sam.agent.get(`/api/characters/${s}`)).body.character.data.identity.xp).toBe(100);
    const n = await prisma.notification.findMany({ where: { type: 'xp_awarded' } });
    expect(n.map((x) => x.userId).sort()).toEqual([frodo.user.id, sam.user.id].sort());
    const log = (await dm.agent.get(`/api/combat/encounters/${encId}/log`)).body.entries;
    expect(log.slice(-2).map((l: { kind: string }) => l.kind)).toEqual(['xp', 'end']);
    expect(log.at(-2).data.awards).toEqual([{ name: 'Frodo', xp: 150 }, { name: 'Sam', xp: 100 }]);
  });
});

describe('Inspiration vom DM', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM gibt und entzieht Inspiration, Besitzer benachrichtigt, Kampfkarte zeigt sie', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    expect((await frodo.agent.put(`/api/characters/${ch.id}/inspiration`).set(CSRF).send({ inspiration: true })).status).toBe(403);
    const encId = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter.id;
    await dm.agent.post(`/api/combat/encounters/${encId}/characters`).set(CSRF).send({ characterIds: [ch.id] });
    const r = await dm.agent.put(`/api/characters/${ch.id}/inspiration`).set(CSRF).send({ inspiration: true, reason: 'tolles Rollenspiel' });
    expect(r.body.character.data.inspiration).toBe(true);
    expect((await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data.inspiration).toBe(true);
    const n = await prisma.notification.findMany({ where: { type: 'inspiration_granted' } });
    expect(JSON.parse(n[0].data)).toMatchObject({ dm: 'meister', character: 'Frodo', reason: 'tolles Rollenspiel' });
    expect((await dm.agent.get(`/api/combat/encounters/${encId}`)).body.encounter.combatants[0].inspiration).toBe(true);
    expect((await dm.agent.get(`/api/combat/encounters/${encId}/log`)).body.entries.at(-1).data.text).toContain('Frodo – tolles Rollenspiel');
    await dm.agent.put(`/api/characters/${ch.id}/inspiration`).set(CSRF).send({ inspiration: false });
    expect((await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data.inspiration).toBe(false);
  });
});
