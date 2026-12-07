import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Schnellsuche', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('findet nur Sichtbares: eigene Charaktere, freigegebene NPCs und Karten, Zauber', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo Beutlin', storyId: story.id });
    await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Samweis Gamdschie', storyId: story.id });
    await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Balin', revealed: true });
    await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Balrog', revealed: false });
    await prisma.spell.create({ data: { slug: 'balance-test', level: 2, school: 'evocation', castingTime: 'action', range: '9 m', duration: 'sofort', translations: { create: [{ locale: 'de', name: 'Balancetest', description: 'x' }] } } });
    const f = (await frodo.agent.get('/api/search').query({ q: 'bal' })).body.hits as { kind: string; title: string; link: string }[];
    expect(f.map((h) => `${h.kind}:${h.title}`).sort()).toEqual(['npc:Balin', 'spell:Balancetest']);
    expect(f.find((h) => h.kind === 'spell')!.link).toBe('/spells/balance-test');
    const d = (await dm.agent.get('/api/search').query({ q: 'bal' })).body.hits as { kind: string; title: string }[];
    expect(d.filter((h) => h.kind === 'npc').map((h) => h.title).sort()).toEqual(['Balin', 'Balrog']);
    // fremde Charaktere: Spieler nicht, DM schon
    expect((await frodo.agent.get('/api/search').query({ q: 'samweis' })).body.hits).toEqual([]);
    expect((await dm.agent.get('/api/search').query({ q: 'samweis' })).body.hits.map((h: { kind: string }) => h.kind)).toEqual(['character']);
    expect((await frodo.agent.get('/api/search').query({ q: 'mor' })).body.hits.map((h: { kind: string }) => h.kind)).toEqual(['story']);
    expect((await frodo.agent.get('/api/search').query({ q: 'b' })).status).toBe(400);
  });
});
