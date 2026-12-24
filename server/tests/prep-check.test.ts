import { beforeEach, describe, expect, it } from 'vitest';
import type { PrepItemDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Vorbereitungs-Check', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const base = `/api/story-tools/stories/${story.id}`;
    const check = async (planId?: string) => {
      const items = (await dm.agent.get(`${base}/prep-check${planId ? `?planId=${planId}` : ''}`)).body.items as PrepItemDto[];
      return { items, codes: items.map((i) => (i.step ? `${i.step}:${i.code}` : i.code)), of: (code: string) => items.find((i) => i.code === code) };
    };
    return { dm, frodo, sam, story, base, check };
  }

  it('nur für den DM; meldet fehlenden Ablauf, Termin und Charaktere', async () => {
    const { frodo, base, check, story } = await setup();
    expect((await frodo.agent.get(`${base}/prep-check`)).status).toBe(403);
    const r = await check();
    expect(r.codes).toEqual(['noPlan', 'noDate', 'noCharacter']);
    expect(r.of('noCharacter')?.names).toEqual(['frodo', 'sam']);
    await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id });
    expect((await check()).of('noCharacter')?.names).toEqual(['sam']);
  });

  it('prüft jeden offenen Schritt: fehlende Auswahl, gelöschte Karte, Vorlage ohne Karte', async () => {
    const { dm, story, base, check } = await setup();
    const url = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Wald', imageUrl: url, cols: 20, rows: 20 })).body.map;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Übung' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Wolf', count: 2, hpMax: 11, ac: 13 });
    const tpl = (await dm.agent.post(`/api/combat/encounters/${enc.id}/template`).set(CSRF).send({ name: 'Wölfe' })).body.template;
    const steps = [
      { id: 'a', kind: 'map', refId: map.id },
      { id: 'b', kind: 'combat', combat: { templateId: tpl.id, mapId: null } },
      { id: 'c', kind: 'combat' },
      { id: 'd', kind: 'handout', refId: 'weg' },
      { id: 'e', kind: 'scene' },
      { id: 'f', kind: 'map', done: true },
    ];
    const plan = (await dm.agent.post(`${base}/plans`).set(CSRF).send({ title: 'Abend', steps })).body.plan;
    expect((await check()).codes.filter((c) => c.includes(':')).sort()).toEqual(['2:combatNoMap', '3:combatNothing', '4:refGone', '5:sceneEmpty']);
    // alles ergänzt
    await dm.agent.put(`${base.replace(/\/stories.*/, '')}/plans/${plan.id}`).set(CSRF).send({ steps: [steps[0], { ...steps[1], combat: { templateId: tpl.id, mapId: map.id } }] });
    expect((await check(plan.id)).of('planReady')).toMatchObject({ level: 'ok', count: 2 });
    // Karte gelöscht
    await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF);
    expect((await check(plan.id)).codes.filter((c) => c.includes(':'))).toEqual(['1:refGone', '2:mapGone']);
  });

  it('nächster Termin mit offenen Antworten und Absagen, offene Aufstiege, fehlender Bericht, laufender Kampf', async () => {
    const { dm, frodo, sam, story, check } = await setup();
    const day = (n: number) => {
      const d = new Date(Date.now() + n * 86_400_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const series = (await dm.agent.post(`/api/series/stories/${story.id}`).set(CSRF).send({ title: 'Freitagsrunde', startDate: day(3), time: '19:00', intervalWeeks: 1 })).body.series;
    expect((await check()).of('rsvpOpen')?.names).toEqual(['frodo', 'sam']);
    await prisma.seriesRsvp.create({ data: { seriesId: series.id, date: day(3), userId: frodo.user.id, status: 'yes' } });
    await prisma.seriesRsvp.create({ data: { seriesId: series.id, date: day(3), userId: sam.user.id, status: 'no' } });
    let r = await check();
    expect(r.of('rsvpOpen')).toBeUndefined();
    expect(r.of('rsvpNo')?.names).toEqual(['sam']);
    expect(r.of('date')?.at?.slice(0, 4)).toBe(day(3).slice(0, 4));
    // abgesagter Termin: der übernächste zählt, dort hat noch niemand geantwortet
    await prisma.gameSeries.update({ where: { id: series.id }, data: { skipped: JSON.stringify([day(3)]) } });
    expect((await check()).of('rsvpOpen')?.names).toEqual(['frodo', 'sam']);

    const c = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    await frodo.agent.put(`/api/characters/${c.id}`).set(CSRF).send({ data: { ...c.data, identity: { ...c.data.identity, name: 'Frodo', xp: 300 } } });
    await prisma.gameNight.create({ data: { storyId: story.id, startedAt: new Date(Date.now() - 86_400_000), endedAt: new Date(Date.now() - 80_000_000) } });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Orks' })).body.encounter;
    expect((await check()).of('openFights')).toBeUndefined();
    await prisma.encounter.update({ where: { id: enc.id }, data: { turnCombatantId: 'x' } });
    r = await check();
    expect(r.of('levelUps')?.names).toEqual(['Frodo']);
    expect(r.of('recapMissing')).toBeDefined();
    expect(r.of('openFights')).toMatchObject({ names: ['Orks'], link: `/combat/${enc.id}` });
  });
});
