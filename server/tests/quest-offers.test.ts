import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

type Q = { id: string; title: string; myResponse: string | null; participants: string[]; offer: { open: boolean } | null; secretFor: string | null; status: string; responses: { name: string; accepted: boolean; reason: string }[] };

describe('Quest-Angebote', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Bree', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const sc = (await sam.agent.post('/api/characters').set(CSRF).send({ name: 'Sam', storyId: story.id })).body.character;
    const base = `/api/quests/stories/${story.id}`;
    const list = async (u: typeof dm): Promise<Q[]> => (await u.agent.get(base)).body.quests;
    return { dm, frodo, sam, story, fc, sc, base, list };
  }

  it('Entwurf unsichtbar; Auftrag an alle: jeder entscheidet für sich, Ablehnung mit Begründung nur für den DM', async () => {
    const { dm, frodo, sam, story, base, list } = await setup();
    const q = (await dm.agent.post(base).set(CSRF).send({ title: 'Wölfe vertreiben', draft: true, reward: '20 GM' })).body.quest;
    expect(await list(frodo)).toEqual([]);
    expect(await prisma.notification.count({ where: { type: 'quest_new' } })).toBe(0);
    expect((await frodo.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({})).status).toBe(403);
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({});
    expect(await prisma.notification.count({ where: { type: 'quest_offer' } })).toBe(2);
    let fl = await list(frodo);
    expect(fl).toHaveLength(1);
    expect(fl[0]).toMatchObject({ myResponse: null, offer: { open: true }, responses: [] });
    // Frodo nimmt an → aktiv, Sam lehnt ab
    const acc = (await frodo.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true })).body.quest;
    expect(acc).toMatchObject({ myResponse: 'accepted', participants: ['Frodo'], status: 'active' });
    await sam.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: false, reason: 'zu gefährlich' });
    expect(await prisma.notification.count({ where: { type: { in: ['quest_accepted', 'quest_declined'] }, userId: dm.user.id } })).toBe(2);
    // Sam sieht die Quest trotzdem in der Gruppenübersicht (öffentlich, jemand hat angenommen), aber ohne Begründungen
    const sl = await list(sam);
    expect(sl[0]).toMatchObject({ myResponse: 'declined', participants: ['Frodo'], responses: [] });
    const dl = await list(dm);
    expect(dl[0].responses.map((r) => [r.name, r.accepted, r.reason])).toEqual([
      ['Frodo', true, ''],
      ['Sam', false, 'zu gefährlich'],
    ]);
    // zurückziehen: Antworten nicht mehr möglich
    await dm.agent.post(`/api/quests/${q.id}/withdraw`).set(CSRF);
    expect((await sam.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true })).body.error.code).toBe('offer_closed');
    // erneut anbieten: Sam darf neu entscheiden
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({});
    expect((await list(sam))[0].myResponse).toBeNull();
    void story;
  });

  it('Geheimer Auftrag an einen Charakter: nur dessen Spieler sieht ihn, auch nicht im Kalender', async () => {
    const { dm, frodo, sam, story, fc, base, list } = await setup();
    const q = (await dm.agent.post(base).set(CSRF).send({ title: 'Der Ring', draft: true, due: { year: 1, month: 0, day: 5 } })).body.quest;
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({ characterId: fc.id });
    expect(await prisma.notification.count({ where: { type: 'quest_offer_secret' } })).toBe(1);
    expect((await list(frodo))[0]).toMatchObject({ secretFor: 'Frodo', offer: { open: true } });
    expect(await list(sam)).toEqual([]);
    expect((await sam.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true })).status).toBe(404);
    await frodo.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true });
    expect(await list(sam)).toEqual([]);
    expect((await sam.agent.get(`/api/calendar/stories/${story.id}`)).body.events ?? []).toEqual([]);
    // aufdecken
    await dm.agent.post(`/api/quests/${q.id}/reveal`).set(CSRF);
    expect((await list(sam))[0]).toMatchObject({ title: 'Der Ring', secretFor: null, participants: ['Frodo'] });
  });

  it('Frist nach Spielwelt-Datum; schwarzes Brett: sichtbar solange offen, Ignoriertes kommt beim Öffnen zurück', async () => {
    const { dm, frodo, sam, story, base, list } = await setup();
    // Kalender auf Tag 10
    await dm.agent.put(`/api/calendar/stories/${story.id}/date`).set(CSRF).send({ year: 1, month: 0, day: 10, hour: 8 });
    const q = (await dm.agent.post(base).set(CSRF).send({ title: 'Bote', draft: true })).body.quest;
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({ until: { year: 1, month: 0, day: 9 } });
    expect(await list(frodo)).toEqual([]);
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({ until: { year: 1, month: 0, day: 10 } });
    expect((await list(frodo))[0].offer).toMatchObject({ open: true });

    // Brett
    expect((await frodo.agent.post(`${base}/boards`).set(CSRF).send({ name: 'x' })).status).toBe(403);
    const board = (await dm.agent.post(`${base}/boards`).set(CSRF).send({ name: 'Zum tänzelnden Pony' })).body.board;
    const a = (await dm.agent.post(base).set(CSRF).send({ title: 'Ratten im Keller', boardId: board.id })).body.quest;
    const b = (await dm.agent.post(base).set(CSRF).send({ title: 'Verlorener Hund', boardId: board.id })).body.quest;
    const titles = async (u: typeof dm) => (await list(u)).map((x) => x.title).sort();
    expect(await titles(frodo)).toEqual(['Bote']);
    expect((await frodo.agent.get(base)).body.boards).toEqual([]);
    await dm.agent.put(`/api/quests/boards/${board.id}`).set(CSRF).send({ open: true });
    expect(await prisma.notification.count({ where: { type: 'quest_board' } })).toBe(2);
    expect((await frodo.agent.get(base)).body.boards.map((x: { name: string }) => x.name)).toEqual(['Zum tänzelnden Pony']);
    expect(await titles(frodo)).toEqual(['Bote', 'Ratten im Keller', 'Verlorener Hund']);
    await frodo.agent.post(`/api/quests/${a.id}/respond`).set(CSRF).send({ accept: true });
    await frodo.agent.post(`/api/quests/${b.id}/respond`).set(CSRF).send({ accept: false });
    expect(await titles(frodo)).toEqual(['Bote', 'Ratten im Keller']);
    // Brett schließen: Nicht-Angenommenes verschwindet (Sam hat nichts angenommen)
    await dm.agent.put(`/api/quests/boards/${board.id}`).set(CSRF).send({ open: false });
    expect(await titles(sam)).toEqual(['Bote', 'Ratten im Keller']);
    expect((await frodo.agent.post(`/api/quests/${b.id}/respond`).set(CSRF).send({ accept: true })).body.error.code).toBe('offer_closed');
    // wieder öffnen: der ignorierte Zettel ist zurück
    await dm.agent.put(`/api/quests/boards/${board.id}`).set(CSRF).send({ open: true });
    expect(await titles(frodo)).toEqual(['Bote', 'Ratten im Keller', 'Verlorener Hund']);
    expect((await dm.agent.delete(`/api/quests/boards/${board.id}`).set(CSRF)).status).toBe(204);
    expect((await prisma.quest.findUnique({ where: { id: a.id } }))!.boardId).toBeNull();
  });

  it('Belohnung beim Abschluss: Münzen unter Teilnehmern aufgeteilt, Gegenstand in die Gruppenkasse, EP', async () => {
    const { dm, frodo, sam, story, fc, sc, base } = await setup();
    const q = (await dm.agent.post(base).set(CSRF).send({ title: 'Wölfe', draft: true })).body.quest;
    await dm.agent.post(`/api/quests/${q.id}/offer`).set(CSRF).send({});
    await frodo.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true });
    await sam.agent.post(`/api/quests/${q.id}/respond`).set(CSRF).send({ accept: true });
    const dl = (await dm.agent.get(base)).body.quests[0];
    expect(dl.participantCharacterIds.sort()).toEqual([fc.id, sc.id].sort());
    expect((await frodo.agent.get(base)).body.quests[0].participantCharacterIds).toEqual([]);
    expect((await frodo.agent.post(`/api/quests/${q.id}/reward`).set(CSRF).send({})).status).toBe(403);
    const r = await dm.agent.post(`/api/quests/${q.id}/reward`).set(CSRF).send({
      loot: { coins: { gp: 21 }, coinsTarget: 'split', items: [{ name: 'Wolfsfell', qty: 3, target: 'party' }] },
      xp: [{ characterId: fc.id, xp: 100 }, { characterId: sc.id, xp: 100 }],
    });
    expect(r.body.quest.status).toBe('done');
    const fs = (await frodo.agent.get(`/api/characters/${fc.id}`)).body.character.data;
    expect(fs.coins.gp).toBe(10);
    expect(fs.identity.xp).toBe(100);
    const party = (await frodo.agent.get(`/api/party/stories/${story.id}`)).body;
    expect(party.coins.gp).toBe(1);
    expect(party.items.map((i: { name: string; qty: number }) => [i.name, i.qty])).toEqual([['Wolfsfell', 3]]);
    expect(await prisma.notification.count({ where: { type: 'quest_xp' } })).toBe(2);
    // nur EP, ohne Beute
    const q2 = (await dm.agent.post(base).set(CSRF).send({ title: 'Brief' })).body.quest;
    expect((await dm.agent.post(`/api/quests/${q2.id}/reward`).set(CSRF).send({ xp: [] })).body.quest.status).toBe('done');
  });

  it('Mehrere Bretter: jede Quest gibt es nur an ihrem Brett', async () => {
    const { dm, frodo, base, list } = await setup();
    const pony = (await dm.agent.post(`${base}/boards`).set(CSRF).send({ name: 'Pony' })).body.board;
    const drache = (await dm.agent.post(`${base}/boards`).set(CSRF).send({ name: 'Grüner Drache' })).body.board;
    await dm.agent.post(base).set(CSRF).send({ title: 'Ratten', boardId: pony.id });
    await dm.agent.post(base).set(CSRF).send({ title: 'Pilze sammeln', boardId: drache.id });
    await dm.agent.put(`/api/quests/boards/${pony.id}`).set(CSRF).send({ open: true });
    expect((await list(frodo)).map((q) => q.title)).toEqual(['Ratten']);
    await dm.agent.put(`/api/quests/boards/${pony.id}`).set(CSRF).send({ open: false });
    await dm.agent.put(`/api/quests/boards/${drache.id}`).set(CSRF).send({ open: true });
    expect((await list(frodo)).map((q) => q.title)).toEqual(['Pilze sammeln']);
  });
});
