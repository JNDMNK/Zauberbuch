import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Beute aus dem Kampf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM verbucht Münzen und Gegenstände in der Gruppenkasse; Protokoll und Sitzungsbericht', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Ork-Lager' })).body.encounter;
    const url = `/api/combat/encounters/${enc.id}/loot`;
    expect((await dm.agent.post(url).set(CSRF).send({ coins: {}, items: [] })).status).toBe(400);
    expect((await frodo.agent.post(url).set(CSRF).send({ coins: { gp: 5 } })).status).toBe(403);
    expect((await dm.agent.post(url).set(CSRF).send({ coins: { gp: 40, sp: 12 }, items: [{ name: 'Heiltrank', qty: 2 }, { name: 'Krummsäbel' }] })).status).toBe(200);
    await dm.agent.post(url).set(CSRF).send({ items: [{ name: 'Heiltrank', qty: 1 }] });
    const party = (await frodo.agent.get(`/api/party/stories/${story.id}`)).body;
    expect(party.coins).toMatchObject({ gp: 40, sp: 12 });
    expect(party.items).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Heiltrank', qty: 3, note: 'Ork-Lager' }), expect.objectContaining({ name: 'Krummsäbel', qty: 1 })]));
    expect(await prisma.combatLog.count({ where: { encounterId: enc.id, kind: 'loot' } })).toBe(2);
    const recap = (await frodo.agent.get(`/api/board/stories/${story.id}/recap?from=${new Date(Date.now() - 3600e3).toISOString()}&to=${new Date(Date.now() + 60e3).toISOString()}`)).body.recap;
    expect(recap.loot).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'coins', coins: { gp: 40, sp: 12 }, text: 'Ork-Lager' }), expect.objectContaining({ kind: 'item', text: '2× Heiltrank (Ork-Lager)' })]));
  });

  it('verteilt an Spieler: Münzen aufteilen, Ausrüstung ins Inventar, magische Gegenstände als Besitz', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const cf = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const cs = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const other = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Fremd' })).body.character;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Spinnenhöhle' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [cf.id, cs.id] });
    const sting = await prisma.magicItem.create({ data: { name: 'Stich', weight: 1 } });
    const rope = await prisma.catalogItem.create({ data: { storyId: null, category: 'gear', name: 'Seil (Elbenseil)', weight: 3 } });
    const url = `/api/combat/encounters/${enc.id}/loot`;
    expect((await dm.agent.post(url).set(CSRF).send({ items: [{ name: 'x', target: other.id }] })).body.error.code).toBe('party_character_invalid');
    const r = await dm.agent.post(url).set(CSRF).send({
      coins: { gp: 25, sp: 3 },
      coinsTarget: 'split',
      items: [
        { name: 'Stich', target: cf.id, magicItemId: sting.id },
        { name: 'Seil (Elbenseil)', qty: 2, target: cs.id, catalogId: rope.id },
        { name: 'Spinnengift', target: 'party' },
      ],
    });
    expect(r.status).toBe(200);
    const f = (await frodo.agent.get(`/api/characters/${cf.id}`)).body.character.data;
    const sm = (await sam.agent.get(`/api/characters/${cs.id}`)).body.character.data;
    expect(f.coins.gp + sm.coins.gp).toBe(24); // 12 je Charakter, 1 GM Rest in die Kasse
    expect(sm.inventory).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Seil (Elbenseil)', qty: 2, weight: 3, ref: rope.id })]));
    expect(await prisma.magicItemHolder.count({ where: { itemId: sting.id, characterId: cf.id } })).toBe(1);
    const party = (await dm.agent.get(`/api/party/stories/${story.id}`)).body;
    expect(party.coins).toMatchObject({ gp: 1, sp: 1 });
    expect(party.items.map((i: { name: string }) => i.name)).toEqual(['Spinnengift']);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'loot_received' } })).toBe(1);
    const log = await prisma.combatLog.findFirst({ where: { encounterId: enc.id, kind: 'loot' } });
    expect(JSON.parse(log!.data).items).toEqual(expect.arrayContaining([{ name: 'Stich', qty: 1, to: 'Frodo' }]));
  });
});
