import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Kampf als Schritt im Ablauf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    for (const [u, name] of [[frodo, 'Frodo'], [sam, 'Sam']] as const) {
      const c = (await u.agent.post('/api/characters').set(CSRF).send({ name })).body.character;
      await prisma.character.update({ where: { id: c.id }, data: { storyId: story.id } });
    }
    const url = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Wald', imageUrl: url, cols: 20, rows: 20 })).body.map;
    // Vorlage aus einem Übungskampf
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Übung' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Wolf', count: 3, hpMax: 11, ac: 13 });
    const tpl = (await dm.agent.post(`/api/combat/encounters/${enc.id}/template`).set(CSRF).send({ name: 'Wolfsrudel' })).body.template;
    return { dm, frodo, sam, story, map, tpl, enc, plans: `/api/story-tools/stories/${story.id}/plans` };
  }

  it('legt den Kampf aus der Vorlage an: Karte, Figuren, Anwesende; zweiter Start öffnet denselben', async () => {
    const { dm, frodo, story, map, tpl, plans } = await setup();
    await dm.agent.post(`/api/game-nights/stories/${story.id}/start`).set(CSRF).send({ present: [frodo.user.id] });
    const plan = (await dm.agent.post(plans).set(CSRF).send({ title: 'Abend', steps: [{ id: 'k', kind: 'combat', text: 'Wölfe im Nebel\nleise anfangen', combat: { templateId: tpl.id, mapId: map.id } }] })).body.plan;
    expect(plan.steps[0].combat).toEqual({ templateId: tpl.id, mapId: map.id, initiative: true });
    const url = `/api/story-tools/plans/${plan.id}/steps/k/start`;
    expect((await frodo.agent.post(url).set(CSRF)).status).toBe(403);
    const r = await dm.agent.post(url).set(CSRF);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: true, requested: 1 });
    expect(r.body.plan.steps[0].refId).toBe(r.body.encounterId);
    const enc = (await dm.agent.get(`/api/combat/encounters/${r.body.encounterId}`)).body.encounter;
    expect(enc).toMatchObject({ name: 'Wolfsrudel', mapId: map.id });
    expect(enc.combatants.map((c: { name: string }) => c.name).sort()).toEqual(['Frodo', 'Wolf 1', 'Wolf 2', 'Wolf 3']);
    expect(enc.combatants.filter((c: { kind: string }) => c.kind === 'monster').every((c: { initiative: number | null }) => c.initiative !== null)).toBe(true);
    const m = await prisma.storyMap.findUniqueOrThrow({ where: { id: map.id } });
    expect(m.shown).toBe(true);
    expect(JSON.parse(m.tokens)).toHaveLength(4);
    const again = (await dm.agent.post(url).set(CSRF)).body;
    expect(again).toMatchObject({ created: false, encounterId: r.body.encounterId });
    expect(await prisma.combatant.count({ where: { encounterId: enc.id } })).toBe(4);
    // beendeter Kampf: nur öffnen, niemanden mehr auffordern
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ ended: true });
    expect((await dm.agent.post(url).set(CSRF)).body).toMatchObject({ created: false, requested: 0 });
  });

  it('vorbereiteter Kampf ohne Zusatzangaben (alte Schritte) und Fehlerfälle', async () => {
    const { dm, enc, plans, map } = await setup();
    const plan = (await dm.agent.post(plans).set(CSRF).send({ title: 'Alt', steps: [{ id: 'a', kind: 'combat', refId: enc.id }, { id: 'b', kind: 'combat' }, { id: 'n', kind: 'note' }, { id: 'x', kind: 'combat', combat: { templateId: 'gibtsnicht', mapId: map.id } }] })).body.plan;
    const start = (s: string) => dm.agent.post(`/api/story-tools/plans/${plan.id}/steps/${s}/start`).set(CSRF);
    const before = await prisma.encounter.count();
    // ohne Spielabend: alle Charaktere der Geschichte
    expect((await start('a')).body).toMatchObject({ created: false, encounterId: enc.id, requested: 2 });
    expect((await start('b')).body.error.code).toBe('plan_combat_missing');
    expect((await start('x')).body.error.code).toBe('plan_combat_missing');
    expect((await start('n')).status).toBe(404);
    expect(await prisma.encounter.count()).toBe(before);
  });
});
