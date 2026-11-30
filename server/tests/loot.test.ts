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
});
