import { beforeEach, describe, expect, it } from 'vitest';
import { findMentions } from '@zauberbuch/shared';
import { CSRF, createUser, loginAs, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Chat: Bilder, Antworten, Reaktionen, Erwähnungen', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const admin = await loginAs('admin', 'admin-password');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const pippin = await createUser('pippin');
    const s = (await admin.post('/api/stories').set(CSRF).send({ name: 'Ringkrieg', members: [frodo, sam, pippin].map((u) => ({ userId: u.user.id, role: 'player' })) })).body.story;
    return { frodo, sam, pippin, storyId: s.id as string };
  }

  it('erkennt Erwähnungen', () => {
    expect(findMentions('Hallo @Sam und @pippin.', ['sam', 'pippin', 'frodo'])).toEqual(['sam', 'pippin']);
    expect(findMentions('mail@sam.de @niemand', ['sam'])).toEqual([]);
  });

  it('Zweiergespräch: Bild nur für die beiden, Antwort mit Zitat, Reaktionen an/aus', async () => {
    const { frodo, sam, pippin, storyId } = await setup();
    const url = (u: { user: { id: string } }) => `/api/chat/stories/${storyId}/with/${u.user.id}`;
    const first = (await frodo.agent.post(url(sam)).set(CSRF).send({ body: '', image: PNG })).body.message;
    expect(first.imageUrl).toMatch(/^\/api\/chat\/images\//);
    expect((await sam.agent.get(first.imageUrl)).headers['content-type']).toBe('image/png');
    expect((await pippin.agent.get(first.imageUrl)).status).toBe(404);
    // leere Nachricht ohne Bild weiterhin ungültig
    expect((await frodo.agent.post(url(sam)).set(CSRF).send({ body: ' ' })).status).toBe(400);

    const reply = (await sam.agent.post(url(frodo)).set(CSRF).send({ body: 'Schöne Karte!', replyToId: first.id })).body.message;
    expect(reply.replyTo).toMatchObject({ id: first.id, senderName: 'frodo', hasImage: true });
    // Antwort auf eine Nachricht aus einem anderen Gespräch
    const other = (await pippin.agent.post(url(sam)).set(CSRF).send({ body: 'Hi' })).body.message;
    expect((await frodo.agent.post(url(sam)).set(CSRF).send({ body: 'x', replyToId: other.id })).status).toBe(400);

    let r = await frodo.agent.post(`/api/chat/messages/${reply.id}/reactions`).set(CSRF).send({ emoji: '👍' });
    expect(r.body.message.reactions).toEqual([{ emoji: '👍', users: ['frodo'], mine: true }]);
    r = await sam.agent.post(`/api/chat/messages/${reply.id}/reactions`).set(CSRF).send({ emoji: '👍' });
    expect(r.body.message.reactions).toEqual([{ emoji: '👍', users: ['frodo', 'sam'], mine: true }]);
    r = await frodo.agent.post(`/api/chat/messages/${reply.id}/reactions`).set(CSRF).send({ emoji: '👍' });
    expect(r.body.message.reactions).toEqual([{ emoji: '👍', users: ['sam'], mine: false }]);
    expect((await frodo.agent.post(`/api/chat/messages/${reply.id}/reactions`).set(CSRF).send({ emoji: '💩' })).status).toBe(400);
    expect((await pippin.agent.post(`/api/chat/messages/${reply.id}/reactions`).set(CSRF).send({ emoji: '👍' })).status).toBe(404);
    // Reaktion kommt über ?since (geänderte Nachricht)
    const since = new Date(Date.now() - 5000).toISOString();
    const inc = (await sam.agent.get(`${url(frodo)}?since=${since}`)).body.messages;
    expect(inc.find((m: { id: string }) => m.id === reply.id).reactions[0].emoji).toBe('👍');
    // Löschen entfernt das Bild
    await frodo.agent.delete(`/api/chat/messages/${first.id}`).set(CSRF);
    expect((await sam.agent.get(first.imageUrl)).status).toBe(404);
  });

  it('Gruppe: @Erwähnung benachrichtigt die Genannten', async () => {
    const { frodo, sam, pippin, storyId } = await setup();
    const gid = (await frodo.agent.post(`/api/chat/stories/${storyId}/groups`).set(CSRF).send({ name: 'Hobbits', memberIds: [sam.user.id, pippin.user.id] })).body.group.id;
    await frodo.agent.post(`/api/chat/groups/${gid}/messages`).set(CSRF).send({ body: '@sam bring das Seil mit, @frodo auch' });
    const n = await prisma.notification.findMany({ where: { type: 'chat_mention' } });
    expect(n.map((x) => x.userId)).toEqual([sam.user.id]);
    expect(JSON.parse(n[0].data)).toMatchObject({ author: 'frodo', group: 'Hobbits' });
  });
});
