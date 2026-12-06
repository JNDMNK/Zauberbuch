import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Handouts', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    return { dm, frodo, sam, fremd, storyId: story.id as string };
  }

  it('DM zeigt Bild und Text; Empfänger sehen es, Bild wird freigegeben, Benachrichtigung', async () => {
    const { dm, frodo, sam, fremd, storyId } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${storyId}/images`).set(CSRF).send({ image: PNG })).body;
    expect((await frodo.agent.get(url)).status).toBe(404);

    // nur DMs dürfen zeigen
    expect((await frodo.agent.post(`/api/handouts/stories/${storyId}`).set(CSRF).send({ title: 'x' })).status).toBe(403);
    const r = await dm.agent.post(`/api/handouts/stories/${storyId}`).set(CSRF).send({ title: 'Karte von Moria', body: 'Das Westtor …', imageUrl: url });
    expect(r.status).toBe(201);
    expect(r.body.shownTo).toBe(2);
    expect(r.body.handout).toMatchObject({ title: 'Karte von Moria', imageUrl: url, recipients: [], createdBy: 'meister' });
    expect((await frodo.agent.get(url)).status).toBe(200);

    const list = await frodo.agent.get(`/api/handouts/stories/${storyId}`);
    expect(list.body).toMatchObject({ canManage: false, handouts: [{ title: 'Karte von Moria' }] });
    expect((await fremd.agent.get(`/api/handouts/stories/${storyId}`)).status).toBe(404);
    const n = await prisma.notification.findMany({ where: { type: 'handout' } });
    expect(n.map((x) => x.userId).sort()).toEqual([frodo.user.id, sam.user.id].sort());

    // nur an Sam
    const secret = (await dm.agent.post(`/api/handouts/stories/${storyId}`).set(CSRF).send({ title: 'Brief', body: 'Nur für Sam', recipientIds: [sam.user.id, fremd.user.id] })).body;
    expect(secret.shownTo).toBe(1);
    expect(secret.handout.recipients).toEqual(['sam']);
    expect((await frodo.agent.get(`/api/handouts/${secret.handout.id}`)).status).toBe(404);
    expect((await sam.agent.get(`/api/handouts/${secret.handout.id}`)).body.handout.body).toBe('Nur für Sam');
    expect((await frodo.agent.get(`/api/handouts/stories/${storyId}`)).body.handouts).toHaveLength(1);
    expect((await dm.agent.get(`/api/handouts/stories/${storyId}`)).body.handouts).toHaveLength(2);
    // nur Fremde als Empfänger → Fehler
    expect((await dm.agent.post(`/api/handouts/stories/${storyId}`).set(CSRF).send({ title: 'x', recipientIds: [fremd.user.id] })).status).toBe(400);
    // fremde Bild-URLs werden abgelehnt
    expect((await dm.agent.post(`/api/handouts/stories/${storyId}`).set(CSRF).send({ title: 'x', imageUrl: 'https://evil.example/x.png' })).status).toBe(400);

    // merken: jeder für sich; fremdes (nicht sichtbares) Handout nicht
    expect((await sam.agent.post(`/api/handouts/${secret.handout.id}/pin`).set(CSRF).send({ pinned: true })).body.handout.pinned).toBe(true);
    expect((await frodo.agent.post(`/api/handouts/${secret.handout.id}/pin`).set(CSRF).send({ pinned: true })).status).toBe(404);
    expect((await sam.agent.get(`/api/handouts/stories/${storyId}`)).body.handouts.find((h: { id: string }) => h.id === secret.handout.id).pinned).toBe(true);
    expect((await dm.agent.get(`/api/handouts/stories/${storyId}`)).body.handouts.find((h: { id: string }) => h.id === secret.handout.id).pinned).toBe(false);
    expect((await sam.agent.post(`/api/handouts/${secret.handout.id}/pin`).set(CSRF).send({ pinned: false })).body.handout.pinned).toBe(false);

    // erneut zeigen, löschen
    const again = await dm.agent.post(`/api/handouts/${secret.handout.id}/show`).set(CSRF);
    expect(again.body.shownTo).toBe(1);
    expect((await sam.agent.delete(`/api/handouts/${secret.handout.id}`).set(CSRF)).status).toBe(403);
    expect((await dm.agent.delete(`/api/handouts/${secret.handout.id}`).set(CSRF)).status).toBe(204);
  });

  it('aus den DM-Notizen: erstes Bild groß, geheime Stellen entfernt', async () => {
    const { dm, sam, storyId } = await setup();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${storyId}/images`).set(CSRF).send({ image: PNG })).body;
    const note = (await dm.agent.post(`/api/dm-notes/stories/${storyId}`).set(CSRF).send({ title: 'Brief des Zwergs', body: `![Brief](${url})\n\nLieber Freund …\n\n:::geheim\nEr lügt.\n:::` })).body.note;
    const shared = await dm.agent.post(`/api/dm-notes/${note.id}/share`).set(CSRF).send({ to: 'handout', userIds: [sam.user.id] });
    expect(shared.status).toBe(200);
    expect(shared.body.note.sharedInfo).toBe('handout:1');
    const h = (await sam.agent.get(`/api/handouts/stories/${storyId}`)).body.handouts[0];
    expect(h).toMatchObject({ title: 'Brief des Zwergs', imageUrl: url, recipients: ['sam'] });
    expect(h.body).toContain('Lieber Freund');
    expect(h.body).not.toContain('lügt');
    expect((await sam.agent.get(url)).status).toBe(200);
  });
});
