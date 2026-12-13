import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, prisma, resetDb } from './helpers';
import { CHAT_PAGE } from '../src/routes/chat';
import { COMBAT_LOG_PAGE } from '../src/routes/combat';

/** Große Kampagnen: Chat und Kampf-Protokoll werden seitenweise geladen */
describe('Paging für lange Listen', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Chat: neueste Seite zuerst, ältere per before, ohne Lücken', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const s = (await admin.post('/api/stories').set(CSRF).send({ name: 'Ringkrieg', members: [frodo, sam].map((u) => ({ userId: u.user.id, role: 'player' })) })).body.story;
    const total = CHAT_PAGE * 2 + 5;
    const t0 = Date.now() - total * 1000;
    await prisma.chatMessage.createMany({
      data: Array.from({ length: total }, (_, i) => ({ storyId: s.id, senderId: i % 2 ? frodo.user.id : sam.user.id, recipientId: i % 2 ? sam.user.id : frodo.user.id, body: `m${i}`, createdAt: new Date(t0 + i * 1000) })),
    });
    const url = `/api/chat/stories/${s.id}/with/${sam.user.id}`;
    let r = await frodo.agent.get(url);
    expect(r.body.messages).toHaveLength(CHAT_PAGE);
    expect(r.body.hasMore).toBe(true);
    const seen: string[] = r.body.messages.map((m: { body: string }) => m.body);
    expect(seen.at(-1)).toBe(`m${total - 1}`);
    while (r.body.hasMore) {
      r = await frodo.agent.get(`${url}?before=${encodeURIComponent(r.body.messages[0].createdAt)}`);
      seen.unshift(...r.body.messages.map((m: { body: string }) => m.body));
    }
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => `m${i}`));
    // Abgleich per since liefert weiterhin nur Neues
    const since = (await frodo.agent.get(url)).body.serverTime;
    await sam.agent.post(`/api/chat/stories/${s.id}/with/${frodo.user.id}`).set(CSRF).send({ body: 'neu' });
    expect((await frodo.agent.get(`${url}?since=${encodeURIComponent(since)}`)).body.messages.map((m: { body: string }) => m.body)).toEqual(['neu']);
  });

  it('Kampf-Protokoll: Seiten per before, all=1 für alles', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const s = (await admin.post('/api/stories').set(CSRF).send({ name: 'Brücke' })).body.story;
    const enc = (await admin.post('/api/combat/encounters').set(CSRF).send({ storyId: s.id, name: 'Brücke' })).body.encounter;
    const total = COMBAT_LOG_PAGE + 20;
    const t0 = Date.now() - total * 1000;
    await prisma.combatLog.createMany({ data: Array.from({ length: total }, (_, i) => ({ encounterId: enc.id, round: 1 + Math.floor(i / 10), kind: 'note', data: JSON.stringify({ text: `n${i}` }), createdAt: new Date(t0 + i * 1000) })) });
    const base = `/api/combat/encounters/${enc.id}/log`;
    const first = (await admin.get(base)).body;
    expect(first.entries).toHaveLength(COMBAT_LOG_PAGE);
    expect(first.hasMore).toBe(true);
    const older = (await admin.get(`${base}?before=${first.entries[0].id}`)).body;
    expect(older.hasMore).toBe(false);
    const ids = [...older.entries, ...first.entries].map((e: { id: string }) => e.id);
    expect(new Set(ids).size).toBe(total);
    const all = (await admin.get(`${base}?all=1`)).body;
    expect(all.entries.map((e: { id: string }) => e.id)).toEqual(ids);
  });
});
