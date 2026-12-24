import { beforeEach, describe, expect, it } from 'vitest';
import { characterSheetSchema, type TrashItemDto } from '@zauberbuch/shared';
import { exportAll } from '../src/routes/backup';
import { purgeTrash } from '../src/lib/trash';
import { CSRF, createUser, loginAs, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** gesamte Datenbank ohne Papierkorb, Reihenfolge der Zeilen egal */
async function snapshot() {
  const { tables } = await exportAll();
  return Object.fromEntries(Object.entries(tables).filter(([t]) => !t.startsWith('Trash') && t !== 'Session').map(([t, rows]) => [t, rows.map((r) => JSON.stringify(r)).sort()]));
}

describe('Papierkorb', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const admin = await loginAs('admin', 'admin-password');
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id] })).body.story;
    const char = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const url = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body.url;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Wald', imageUrl: url, cols: 20, rows: 20 })).body.map;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Orks' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [char.id] });
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', count: 2, hpMax: 15, ac: 13 });
    await prisma.encounter.update({ where: { id: enc.id }, data: { mapId: map.id } });
    const post = (await frodo.agent.post(`/api/board/stories/${story.id}/posts`).set(CSRF).send({ title: 'Hallo', body: '„Text“ mit \'Zeichen\' und {"json": 1}', category: 'general' })).body.post;
    await dm.agent.post(`/api/board/posts/${post.id}/comments`).set(CSRF).send({ body: 'Antwort' });
    await prisma.characterNote.create({ data: { characterId: char.id, title: 'Geheim', body: 'Ring' } });
    await prisma.storySound.create({ data: { storyId: story.id, name: 'Regen', mime: 'audio/mpeg', size: 4, data: Buffer.from([0, 255, 16, 128]) } });
    const list = async (agent = admin) => (await agent.get('/api/trash')).body.items as TrashItemDto[];
    return { admin, dm, frodo, story, char, map, enc, post, list };
  }

  it('Geschichte: alles ist nach dem Wiederherstellen bis auf den letzten Wert wie vorher', async () => {
    const { admin, dm, frodo, story, char, list } = await setup();
    const before = await snapshot();
    expect((await admin.delete(`/api/stories/${story.id}`).set(CSRF)).status).toBe(204);
    expect(await prisma.encounter.count()).toBe(0);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: char.id } })).storyId).toBeNull();
    const items = await list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'story', name: 'Bree', deletedBy: 'admin' });
    // DM und Spieler sehen gelöschte Geschichten nicht
    expect(await list(dm.agent)).toEqual([]);
    expect((await frodo.agent.post(`/api/trash/${items[0].id}/restore`).set(CSRF)).status).toBe(404);
    const r = await admin.post(`/api/trash/${items[0].id}/restore`).set(CSRF);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ kind: 'story', entityId: story.id, storyId: story.id });
    const after = await snapshot();
    for (const t of Object.keys(before)) expect(after[t], t).toEqual(before[t]);
    expect(await list()).toEqual([]);
    expect(await prisma.trashRow.count()).toBe(0);
  });

  it('Charakter: Besitzer stellt ihn samt Kampf-Teilnahme wieder her, andere sehen ihn nicht', async () => {
    const { dm, frodo, char, enc, list } = await setup();
    const before = await snapshot();
    expect((await frodo.agent.delete(`/api/characters/${char.id}`).set(CSRF)).status).toBe(204);
    expect((await frodo.agent.get(`/api/characters/${char.id}`)).status).toBe(404);
    expect(await prisma.combatant.count({ where: { encounterId: enc.id } })).toBe(2);
    expect(await list(dm.agent)).toEqual([]);
    const [item] = await list(frodo.agent);
    expect(item).toMatchObject({ kind: 'character', name: 'Frodo', storyName: 'Bree', deletedBy: 'frodo', needsOwner: false });
    expect((await frodo.agent.post(`/api/trash/${item.id}/restore`).set(CSRF)).status).toBe(200);
    const after = await snapshot();
    for (const t of Object.keys(before)) expect(after[t], t).toEqual(before[t]);
  });

  it('Karte: DM der Geschichte stellt sie wieder her, der Kampf ist wieder verknüpft', async () => {
    const { admin, dm, frodo, story, map, enc, list } = await setup();
    await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF);
    expect((await prisma.encounter.findUniqueOrThrow({ where: { id: enc.id } })).mapId).toBeNull();
    expect(await list(frodo.agent)).toEqual([]);
    const [item] = await list(dm.agent);
    expect(item).toMatchObject({ kind: 'map', name: 'Wald', deletedBy: 'meister', storyGone: false });
    // Geschichte inzwischen auch gelöscht: erst sie wiederherstellen
    await admin.delete(`/api/stories/${story.id}`).set(CSRF);
    const items = await list();
    expect(items.find((i) => i.kind === 'map')?.storyGone).toBe(true);
    expect((await admin.post(`/api/trash/${item.id}/restore`).set(CSRF)).body.error.code).toBe('trash_story_gone');
    await admin.post(`/api/trash/${items.find((i) => i.kind === 'story')!.id}/restore`).set(CSRF);
    expect((await dm.agent.post(`/api/trash/${item.id}/restore`).set(CSRF)).status).toBe(200);
    expect((await dm.agent.get(`/api/maps/stories/${story.id}`)).body.maps.map((m: { id: string }) => m.id)).toEqual([map.id]);
    expect((await prisma.encounter.findUniqueOrThrow({ where: { id: enc.id } })).mapId).toBe(map.id);
  });

  it('gelöschter Benutzer: seine Charaktere bleiben im Papierkorb, der Admin gibt sie weiter', async () => {
    const { admin, dm, frodo, char, list } = await setup();
    expect((await admin.delete(`/api/users/${frodo.user.id}`).set(CSRF)).status).toBe(204);
    const [item] = await list();
    expect(item).toMatchObject({ kind: 'character', ownerName: 'frodo', deletedBy: 'admin', needsOwner: true });
    expect((await admin.post(`/api/trash/${item.id}/restore`).set(CSRF)).body.error.code).toBe('trash_owner_gone');
    expect((await admin.post(`/api/trash/${item.id}/restore`).set(CSRF).send({ ownerId: dm.user.id })).status).toBe(200);
    const c = (await dm.agent.get(`/api/characters/${char.id}`)).body.character;
    expect(c).toMatchObject({ isOwner: true, name: 'Frodo' });
    expect(characterSheetSchema.parse(c.data).identity.name).toBe('Frodo');
  });

  it('Verweise auf inzwischen Gelöschtes fallen beim Wiederherstellen weg', async () => {
    const { admin, frodo, story, post, list } = await setup();
    await admin.delete(`/api/stories/${story.id}`).set(CSRF);
    await admin.delete(`/api/users/${frodo.user.id}`).set(CSRF);
    const item = (await list()).find((i) => i.kind === 'story')!;
    expect((await admin.post(`/api/trash/${item.id}/restore`).set(CSRF)).status).toBe(200);
    expect((await prisma.boardPost.findUniqueOrThrow({ where: { id: post.id } })).authorId).toBeNull();
    expect(await prisma.storyMember.count({ where: { storyId: story.id } })).toBe(1);
    expect(await prisma.$queryRawUnsafe('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('endgültig löschen und Ablauf nach 90 Tagen', async () => {
    const { dm, frodo, char, map, list } = await setup();
    await frodo.agent.delete(`/api/characters/${char.id}`).set(CSRF);
    await dm.agent.delete(`/api/maps/${map.id}`).set(CSRF);
    const [mine] = await list(frodo.agent);
    expect((await dm.agent.delete(`/api/trash/${mine.id}`).set(CSRF)).status).toBe(404);
    expect((await frodo.agent.delete(`/api/trash/${mine.id}`).set(CSRF)).status).toBe(204);
    expect(await purgeTrash(new Date(Date.now() + 89 * 86_400_000))).toBe(0);
    expect(await purgeTrash(new Date(Date.now() + 91 * 86_400_000))).toBe(1);
    expect(await prisma.trashRow.count()).toBe(0);
  });
});
