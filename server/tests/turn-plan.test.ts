import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, app, createUser, prisma, request, resetDb } from './helpers';

type C = { id: string; name: string; plan: unknown; canPlan: boolean };

describe('Zug vorplanen', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Plan nur für Besitzer und DM sichtbar, endet mit dem Zug', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const cf = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const cs = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Moria' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [cf.id, cs.id] });
    const list = (await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15, initiative: 5 })).body.encounter.combatants as C[];
    const [f, s, ork] = ['Frodo', 'Sam', 'Ork'].map((n) => list.find((c) => c.name === n)!);
    await prisma.combatant.update({ where: { id: f.id }, data: { initiative: 20 } });
    await prisma.combatant.update({ where: { id: s.id }, data: { initiative: 10 } });
    const get = async (who: typeof dm, id: string) => ((await who.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.combatants as C[]).find((c) => c.id === id)!;

    const url = `/api/combat/combatants/${f.id}/plan`;
    const plan = { kind: 'attack', name: 'Stich', targets: [ork.id, 'fremd'], note: 'von hinten' };
    expect((await sam.agent.put(url).set(CSRF).send({ plan })).status).toBe(403);
    expect((await dm.agent.put(url).set(CSRF).send({ plan })).status).toBe(403);
    expect((await frodo.agent.put(`/api/combat/combatants/${ork.id}/plan`).set(CSRF).send({ plan })).status).toBe(403);
    expect((await frodo.agent.put(url).set(CSRF).send({ plan: { kind: 'quatsch' } })).status).toBe(400);
    expect((await frodo.agent.put(url).set(CSRF).send({ plan })).status).toBe(200);
    const stored = { kind: 'attack', name: 'Stich', targets: [ork.id], bonus: '', note: 'von hinten' };
    expect(await get(frodo, f.id)).toMatchObject({ plan: stored, canPlan: true });
    expect(await get(dm, f.id)).toMatchObject({ plan: stored, canPlan: false });
    expect(await get(sam, f.id)).toMatchObject({ plan: null, canPlan: false });
    // auch die Tisch-Anzeige bekommt ihn nicht
    const token = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path.split('/').pop();
    await dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send({ kind: 'combat', id: enc.id });
    expect((await request(app).get(`/api/display/t/${token}`)).text).not.toContain('Stich');

    const turn = (direction: 1 | -1) => dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction });
    await turn(1); // Frodo ist dran, Plan bleibt
    expect((await get(frodo, f.id)).plan).toEqual(stored);
    await turn(1); // Frodos Zug endet
    expect((await get(frodo, f.id)).plan).toBeNull();
    // verwerfen
    await frodo.agent.put(url).set(CSRF).send({ plan });
    await frodo.agent.put(url).set(CSRF).send({ plan: null });
    expect((await get(frodo, f.id)).plan).toBeNull();
  });
});
