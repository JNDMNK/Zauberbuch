import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('NPC-Verzeichnis', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('DM-Einträge erst nach Freigabe sichtbar; eigene Einträge und Notizen privat', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const base = `/api/npcs/stories/${story.id}`;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const butterbur = (await dm.agent.post(base).set(CSRF).send({ name: 'Gerstenmann Butterblume', role: 'Wirt', attitude: 'friendly', imageUrl: url })).body.npc;
    expect((await frodo.agent.get(base)).body.npcs).toEqual([]);
    expect((await frodo.agent.get(url)).status).toBe(404);
    await dm.agent.put(`/api/npcs/${butterbur.id}`).set(CSRF).send({ revealed: true });
    const list = (await frodo.agent.get(base)).body;
    expect(list.canManage).toBe(false);
    expect(list.npcs).toEqual([expect.objectContaining({ name: 'Gerstenmann Butterblume', role: 'Wirt', own: false, dmNoteId: null })]);
    expect((await frodo.agent.get(url)).status).toBe(200);
    expect((await frodo.agent.get('/api/notifications')).body.notifications.some((n: { type: string }) => n.type === 'npc_revealed')).toBe(true);
    // Spieler dürfen DM-Einträge nicht ändern, aber eine private Notiz führen
    expect((await frodo.agent.put(`/api/npcs/${butterbur.id}`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    await frodo.agent.put(`/api/npcs/${butterbur.id}/note`).set(CSRF).send({ body: 'Vergisst Briefe' });
    expect((await frodo.agent.get(base)).body.npcs[0].myNote).toBe('Vergisst Briefe');
    expect((await sam.agent.get(base)).body.npcs[0].myNote).toBe('');
    // eigener Eintrag: Bild und Freigabe werden ignoriert, nur für den Besitzer sichtbar
    const own = (await frodo.agent.post(base).set(CSRF).send({ name: 'Streicher', imageUrl: url, revealed: true })).body.npc;
    expect(own).toMatchObject({ own: true, imageUrl: null, revealed: false });
    expect((await sam.agent.get(base)).body.npcs).toHaveLength(1);
    expect((await dm.agent.get(base)).body.npcs).toHaveLength(1);
    expect((await sam.agent.put(`/api/npcs/${own.id}/note`).set(CSRF).send({ body: 'x' })).status).toBe(404);
    expect((await frodo.agent.delete(`/api/npcs/${own.id}`).set(CSRF)).status).toBe(204);
  });

  it('DM-Abschnitt ins Verzeichnis übernehmen: Bild als Porträt, geheime Stellen entfernt, erneut = aktualisieren', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const body = `![Bild](${url})\n\nZwielichtiger Kerl.\n\n:::secret\nSpion Sarumans\n:::`;
    const note = (await dm.agent.post(`/api/dm-notes/stories/${story.id}`).set(CSRF).send({ title: 'Bill Farnie', kind: 'npc', body })).body.note;
    expect(note.body).toContain('Zwielichtiger');
    expect((await dm.agent.post(`/api/dm-notes/${note.id}/share`).set(CSRF).send({ to: 'npc' })).status).toBe(200);
    let npcs = (await frodo.agent.get(`/api/npcs/stories/${story.id}`)).body.npcs;
    expect(npcs).toEqual([expect.objectContaining({ name: 'Bill Farnie', imageUrl: url })]);
    expect(npcs[0].description).toContain('Zwielichtiger Kerl.');
    expect(npcs[0].description).not.toContain('Spion');
    expect((await dm.agent.put(`/api/dm-notes/${note.id}`).set(CSRF).send({ title: 'Bill Farnie (Lutz)', kind: 'npc', body })).status).toBe(200);
    await dm.agent.post(`/api/dm-notes/${note.id}/share`).set(CSRF).send({ to: 'npc' });
    npcs = (await frodo.agent.get(`/api/npcs/stories/${story.id}`)).body.npcs;
    expect(npcs).toEqual([expect.objectContaining({ name: 'Bill Farnie (Lutz)', imageUrl: url })]);
    expect((await dm.agent.get(`/api/npcs/stories/${story.id}`)).body.npcs[0].dmNoteId).toBe(note.id);
  });

  it('„Erwähnt in“ findet Beiträge und (für DMs) DM-Notizen mit @[Name]', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const npc = (await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Bill Farnie', revealed: true })).body.npc;
    await frodo.agent.post(`/api/board/stories/${story.id}/posts`).set(CSRF).send({ title: 'Abend in Bree', body: 'Wir trafen @[Bill Farnie] im Pony.' });
    await frodo.agent.post(`/api/board/stories/${story.id}/posts`).set(CSRF).send({ body: 'Nur Bill erwähnt, ohne Verweis.' });
    await dm.agent.post(`/api/dm-notes/stories/${story.id}`).set(CSRF).send({ title: 'Verschwörung', body: '@[Bill Farnie] arbeitet für Saruman.' });
    const asPlayer = (await frodo.agent.get(`/api/npcs/${npc.id}/mentions`)).body.mentions;
    expect(asPlayer).toEqual([expect.objectContaining({ kind: 'post', title: 'Abend in Bree' })]);
    const asDm = (await dm.agent.get(`/api/npcs/${npc.id}/mentions`)).body.mentions;
    expect(asDm.map((m: { kind: string }) => m.kind).sort()).toEqual(['dmnote', 'post']);
  });
});
