import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Geschichte exportieren/importieren', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('exportiert Inhalte und importiert sie mit neuen Kennungen in eine andere Geschichte', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const a = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const b = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Neue Runde' })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${a.id}/images`).set(CSRF).send({ image: PNG })).body;
    const note = (await dm.agent.post(`/api/dm-notes/stories/${a.id}`).set(CSRF).send({ title: 'Kapitel 1', body: `![Bild](${url})` })).body.note;
    const map = (await dm.agent.post(`/api/maps/stories/${a.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 10, rows: 10 })).body.map;
    const fac = (await dm.agent.post(`/api/story-tools/stories/${a.id}/factions`).set(CSRF).send({ name: 'Gilde' })).body.faction;
    const board = (await dm.agent.post(`/api/quests/stories/${a.id}/boards`).set(CSRF).send({ name: 'Brett' })).body.board;
    const q2 = (await dm.agent.post(`/api/quests/stories/${a.id}`).set(CSRF).send({ title: 'Teil 2', draft: true })).body.quest;
    await dm.agent.post(`/api/quests/stories/${a.id}`).set(CSRF).send({ title: 'Teil 1', boardId: board.id, nextQuestId: q2.id, reputation: [{ factionId: fac.id, delta: 1 }] });
    await dm.agent.post(`/api/story-tools/stories/${a.id}/plans`).set(CSRF).send({ title: 'Abend 1', steps: [{ id: 's1', kind: 'map', refId: map.id, text: '', done: false }] });

    expect((await frodo.agent.get(`/api/story-tools/stories/${a.id}/export`)).status).toBe(403);
    const exp = await dm.agent.get(`/api/story-tools/stories/${a.id}/export`);
    expect(exp.status).toBe(200);
    expect(exp.headers['content-disposition']).toContain('Moria.zauberbuch.json');
    expect(exp.body).toMatchObject({ format: 'zauberbuch-story', version: 1 });
    expect(exp.body.images).toHaveLength(1);

    expect((await dm.agent.post(`/api/story-tools/stories/${b.id}/import`).set(CSRF).send({ format: 'x' })).status).toBe(400);
    const imp = await dm.agent.post(`/api/story-tools/stories/${b.id}/import`).set(CSRF).send(exp.body);
    expect(imp.status).toBe(201);
    expect(imp.body.imported).toMatchObject({ images: 1, notes: 1, maps: 1, quests: 2, boards: 1, factions: 1, plans: 1 });

    const img = await prisma.dmNoteImage.findFirstOrThrow({ where: { storyId: b.id } });
    expect(img.id).not.toBe(url.split('/').pop());
    const newUrl = `/api/dm-notes/images/${img.id}`;
    const n = await prisma.dmNote.findFirstOrThrow({ where: { storyId: b.id } });
    expect(n.id).not.toBe(note.id);
    expect(n.body).toBe(`![Bild](${newUrl})`);
    const m = await prisma.storyMap.findFirstOrThrow({ where: { storyId: b.id } });
    expect(m.imageUrl).toBe(newUrl);
    const qs = await prisma.quest.findMany({ where: { storyId: b.id } });
    const t1 = qs.find((q) => q.title === 'Teil 1')!;
    const t2 = qs.find((q) => q.title === 'Teil 2')!;
    const nb = await prisma.questBoard.findFirstOrThrow({ where: { storyId: b.id } });
    const nf = await prisma.faction.findFirstOrThrow({ where: { storyId: b.id } });
    expect(t1.nextQuestId).toBe(t2.id);
    expect(t1.boardId).toBe(nb.id);
    expect(JSON.parse(t1.reputation)).toEqual([{ factionId: nf.id, delta: 1 }]);
    const plan = await prisma.sessionPlan.findFirstOrThrow({ where: { storyId: b.id } });
    expect(JSON.parse(plan.steps)[0].refId).toBe(m.id);
    // Original unverändert
    expect(await prisma.quest.count({ where: { storyId: a.id } })).toBe(2);
  });
});
