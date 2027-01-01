import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Lange Rast der ganzen Gruppe', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const make = async (who: typeof dm, name: string, combat: object, storyId: string | null = story.id) => {
      const c = (await who.agent.post('/api/characters').set(CSRF).send({ name, storyId })).body.character;
      const data = {
        ...c.data,
        identity: { ...c.data.identity, level: 4 },
        combat: { ...c.data.combat, hpMax: 30, hpTemp: 5, hitDiceTotal: '4W8', hitDiceCurrent: '1', ...combat },
        resources: [{ name: 'Ki', max: 4, used: 3, reset: 'short' }, { name: 'Ring', max: 1, used: 1, reset: 'none' }],
        spellcasting: { ...c.data.spellcasting, slots: c.data.spellcasting.slots.map((s: object, i: number) => (i === 0 ? { ...s, total: 3, used: 2 } : s)), concentration: { name: 'Segen', slug: null, level: 1 } },
      };
      expect((await who.agent.put(`/api/characters/${c.id}`).set(CSRF).send({ data })).status).toBe(200);
      return c.id as string;
    };
    const a = await make(frodo, 'Frodo', { hpCurrent: 7 });
    const b = await make(sam, 'Sam', { hpCurrent: 0, deathFailures: 3 });
    const url = `/api/calendar/stories/${story.id}`;
    const sheet = async (who: typeof dm, id: string) => (await who.agent.get(`/api/characters/${id}`)).body.character.data;
    const rest = (who: typeof dm, characterIds: string[], kind = 'long') => who.agent.post(`${url}/advance`).set(CSRF).send({ hours: 8, rest: kind, characterIds });
    return { dm, frodo, sam, story, make, a, b, url, sheet, rest };
  }

  it('Vorschau ändert nichts und nennt Gewinne, Tote und den laufenden Kampf', async () => {
    const { dm, frodo, story, a, url, sheet } = await setup();
    await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Wetterspitze' });
    const r = await dm.agent.get(`${url}/rest`);
    expect(r.status).toBe(200);
    expect(r.body.fight).toBe('Wetterspitze');
    expect(r.body.characters).toMatchObject([
      { id: a, name: 'Frodo', player: 'frodo', hp: 7, hpMax: 30, hpGained: 23, hitDiceRegained: 2, slotsRestored: true, resourcesReset: ['Ki'], recharged: [], dead: false },
      { name: 'Sam', dead: true },
    ]);
    expect((await sheet(frodo, a)).combat.hpCurrent).toBe(7);
    expect((await frodo.agent.get(`${url}/rest`)).status).toBe(403);
  });

  it('füllt nur die gewählten Bögen, beendet deren Effekte, stellt die Uhr vor und sichert den alten Stand', async () => {
    const { dm, frodo, sam, a, b, url, sheet, rest } = await setup();
    for (const [who, id] of [[frodo, a], [sam, b]] as const) await who.agent.post(`/api/effects/characters/${id}`).set(CSRF).send({ name: 'Bis zur Rast', rest: 'long' });
    const hour = (await dm.agent.get(url)).body.now.hour;
    const r = await rest(dm, [a]);
    expect(r.status).toBe(200);
    expect(r.body.now.hour).toBe(hour + 8);
    expect(r.body.endedEffects).toEqual([{ character: 'Frodo', name: 'Bis zur Rast', hidden: false }]);
    const s = await sheet(frodo, a);
    expect(s.combat).toMatchObject({ hpCurrent: 30, hpTemp: 0, hitDiceCurrent: '3' });
    expect(s.spellcasting.slots[0]).toMatchObject({ total: 3, used: 0 });
    expect(s.spellcasting.concentration).toBeNull();
    expect(s.resources.map((x: { used: number }) => x.used)).toEqual([0, 1]);
    // Sam war nicht dabei
    expect((await sheet(sam, b)).combat).toMatchObject({ hpCurrent: 0, deathFailures: 3 });
    expect((await sam.agent.get(`/api/effects/characters/${b}`)).body.effects).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: frodo.user.id, type: 'party_rest' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: sam.user.id, type: 'party_rest' } })).toBe(0);
    // Versehen: der Spieler holt den Stand vor der Rast zurück
    const v = (await frodo.agent.get(`/api/characters/${a}/versions`)).body.versions.find((x: { kind: string }) => x.kind === 'rest');
    expect((await frodo.agent.post(`/api/characters/${a}/versions/${v.id}/restore`).set(CSRF)).body.character.data.combat.hpCurrent).toBe(7);
  });

  it('Rechte und fremde Charaktere: dann ändert sich gar nichts', async () => {
    const { dm, frodo, make, a, url, sheet, rest } = await setup();
    const other = await make(frodo, 'Bilbo', { hpCurrent: 3 }, null);
    const now = (await dm.agent.get(url)).body.now;
    expect((await rest(frodo, [a])).status).toBe(403);
    expect((await rest(dm, [a, other])).status).toBe(400);
    expect((await rest(dm, [a], 'short')).status).toBe(400);
    expect((await sheet(frodo, a)).combat.hpCurrent).toBe(7);
    expect((await sheet(frodo, other)).combat.hpCurrent).toBe(3);
    expect((await dm.agent.get(url)).body.now).toEqual(now);
  });

  it('im laufenden Kampf steht die Heilung im Protokoll', async () => {
    const { dm, story, a, rest } = await setup();
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Moor' })).body.encounter;
    await prisma.combatant.create({ data: { encounterId: enc.id, kind: 'character', characterId: a } });
    await rest(dm, [a]);
    const logs = await prisma.combatLog.findMany({ where: { encounterId: enc.id, kind: 'heal' } });
    expect(logs.map((l) => JSON.parse(l.data))).toMatchObject([{ name: 'Frodo', from: 7, to: 30 }]);
  });
});
