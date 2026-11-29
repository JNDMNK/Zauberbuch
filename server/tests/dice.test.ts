import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, resetDb } from './helpers';

describe('Gemeinsamer Würfelverlauf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Server würfelt; öffentlich für alle, verdeckt nur DM und Würfelnde; nur Mitglieder', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const dm = await createUser('meister');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const fremd = await createUser('saruman');
    const s = (await admin.post('/api/stories').set(CSRF).send({ name: 'Strahd', members: [{ userId: dm.user.id, role: 'dm' }, { userId: frodo.user.id, role: 'player' }, { userId: sam.user.id, role: 'player' }] })).body.story;
    const url = `/api/dice/stories/${s.id}`;

    expect((await fremd.agent.post(url).set(CSRF).send({ pool: { 20: 1 } })).status).toBe(404);
    expect((await frodo.agent.post(url).set(CSRF).send({ pool: {} })).status).toBe(400);
    // Werte kommen vom Server – mitgeschickte Ergebnisse werden ignoriert
    const r = (await frodo.agent.post(url).set(CSRF).send({ pool: { 20: 1, 6: 2 }, modifier: 3, mode: 'advantage', label: 'Heimlichkeit', characterName: 'Frodo', total: 999 })).body.roll;
    expect(r).toMatchObject({ expression: '2W6 + 1W20 + 3', label: 'Heimlichkeit', characterName: 'Frodo', visibility: 'public', user: { username: 'frodo' } });
    expect(r.dice).toHaveLength(3);
    const d20 = r.dice.find((x: { sides: number }) => x.sides === 20);
    expect(d20.dropped).toBeGreaterThanOrEqual(1);
    expect(r.total).toBe(r.dice.reduce((n: number, x: { value: number }) => n + x.value, 0) + 3);
    for (const x of r.dice) expect(x.value).toBeGreaterThanOrEqual(1);

    // verdeckter Wurf
    await sam.agent.post(url).set(CSRF).send({ pool: { 20: 1 }, visibility: 'dm', label: 'Geheim' });
    const forFrodo = (await frodo.agent.get(url)).body.rolls.map((x: { label: string }) => x.label);
    const forSam = (await sam.agent.get(url)).body.rolls.map((x: { label: string }) => x.label);
    const forDm = (await dm.agent.get(url)).body;
    expect(forFrodo).toEqual(['Heimlichkeit']);
    expect(forSam).toEqual(['Geheim', 'Heimlichkeit']);
    expect(forDm.isDm).toBe(true);
    expect(forDm.rolls.map((x: { label: string }) => x.label)).toEqual(['Geheim', 'Heimlichkeit']);
    expect((await fremd.agent.get(url)).status).toBe(404);
  });
});
