import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Gruppenwurf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Fertigkeitsprobe anfordern, würfeln oder eigenen Wert eintragen, verdeckt', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const s = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const base = `/api/roll-requests/stories/${story.id}`;
    const g = (await dm.agent.get(base)).body;
    expect(g.candidates.map((c: { name: string }) => c.name).sort()).toEqual(['Frodo', 'Sam']);
    expect(g.candidates[0].passivePerception).toBe(10);
    expect((await frodo.agent.post(base).set(CSRF).send({ kind: 'check', skill: 'perception', characterIds: [f.id] })).status).toBe(403);
    const r = (await dm.agent.post(base).set(CSRF).send({ kind: 'check', skill: 'perception', dc: 12, hidden: true, label: 'Geräusch', characterIds: [f.id, s.id] })).body.request;
    // Frodo sieht verdeckt nur sich selbst, ohne SG
    let fv = (await frodo.agent.get(base)).body.request;
    expect(fv.entries).toHaveLength(1);
    expect(fv.dc).toBeNull();
    expect(fv.entries[0].canRoll).toBe(true);
    // fremder Charakter: verboten
    expect((await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: s.id })).status).toBe(403);
    // würfeln
    fv = (await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: f.id })).body.request;
    expect(fv.entries[0].roll).toBeGreaterThan(0);
    expect(fv.entries[0].success).toBeNull();
    expect((await frodo.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: f.id })).status).toBe(409);
    // eigener Wert
    const sv = await sam.agent.post(`/api/roll-requests/${r.id}/roll`).set(CSRF).send({ characterId: s.id, total: 15 });
    expect(sv.body.done).toBe(true);
    const dv = (await dm.agent.get(base)).body.request;
    const se = dv.entries.find((e: { characterId: string }) => e.characterId === s.id);
    expect(se).toMatchObject({ total: 15, manual: true, success: true, roll: null });
    expect(dv.dc).toBe(12);
    expect((await dm.agent.delete(`/api/roll-requests/${r.id}`).set(CSRF)).body.request.open).toBe(false);
  });

  it('Konzentrationswurf nach Schaden: Aufforderung an den Spieler, Fehlschlag beendet die Konzentration', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const f = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const full = (await frodo.agent.get(`/api/characters/${f.id}`)).body.character;
    await frodo.agent.put(`/api/characters/${f.id}`).set(CSRF).send({ data: { ...full.data, combat: { ...full.data.combat, hpMax: 20, hpCurrent: 20 }, spellcasting: { ...full.data.spellcasting, concentration: { name: 'Segnen', slug: null } } } });
    // ein offener Gruppenwurf bleibt daneben bestehen
    const group = (await dm.agent.post(`/api/roll-requests/stories/${story.id}`).set(CSRF).send({ kind: 'check', skill: 'stealth', characterIds: [f.id] })).body.request;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    const e = (await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [f.id] })).body.encounter;
    const hp = await dm.agent.post(`/api/combat/combatants/${e.combatants[0].id}/hp`).set(CSRF).send({ delta: -6 });
    expect(hp.body.notices[0]).toMatchObject({ type: 'concentrationRoll', name: 'Frodo', dc: 10, note: 'Segnen', roll: null });
    const open = await prisma.rollRequest.findFirstOrThrow({ where: { storyId: story.id, purpose: `concentration:${enc.id}` } });
    expect(open).toMatchObject({ kind: 'save', ability: 'con', dc: 10, open: true });
    expect((await prisma.rollRequest.findUniqueOrThrow({ where: { id: group.id } })).open).toBe(true);
    // Spieler trägt eine 4 ein → misslungen
    const r = await frodo.agent.post(`/api/roll-requests/${open.id}/roll`).set(CSRF).send({ characterId: f.id, total: 4 });
    expect(r.body.request).toMatchObject({ open: false });
    expect((await frodo.agent.get(`/api/characters/${f.id}`)).body.character.data.spellcasting.concentration).toBeNull();
    const log = await prisma.combatLog.findMany({ where: { encounterId: enc.id }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => l.kind)).toEqual(expect.arrayContaining(['concentration_check', 'concentration_save', 'concentration_lost']));
  });
});
