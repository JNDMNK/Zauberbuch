import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const picture = async (r: number, g: number, b: number) => `data:image/png;base64,${(await sharp({ create: { width: 40, height: 40, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;
/** mittlere Farbe des ausgelieferten Bilds: rot oder blau? */
const tint = async (body: Buffer) => {
  const [r, , b] = (await sharp(body).stats()).channels.map((c) => c.mean);
  return r > b ? 'rot' : 'blau';
};
type Tok = { id: string; label: string; portraitUrl?: string; combatantId: string | null };

describe('Bilder für Monster und NPCs', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const frodo = await createUser('frodo');
    const fremd = await createUser('fremd');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] })).body.story;
    const upload = async (image: string) => (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image })).body.url as string;
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: await upload(await picture(9, 9, 9)), cols: 20, rows: 12 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: false });
    const tpl = (await dm.agent.post(`/api/bestiary/dm?storyId=${story.id}`).set(CSRF).send({ name: 'Ork', hp: 15, image: await picture(220, 0, 0) })).body.template;
    const npc = (await dm.agent.post(`/api/npcs/stories/${story.id}`).set(CSRF).send({ name: 'Gollum', imageUrl: await upload(await picture(0, 0, 220)) })).body.npc;
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Kampf' })).body.encounter;
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id });
    const tokens = async (who = dm) => (await who.agent.get(`/api/maps/stories/${story.id}`)).body.maps[0].tokens as Tok[];
    return { dm, frodo, fremd, story, map, tpl, npc, enc, tokens };
  }

  it('Datenbank: setzen, lassen, kopieren, entfernen; nur für Dungeon Master', async () => {
    const { dm, frodo, story, tpl } = await setup();
    const put = (data: object) => dm.agent.put(`/api/bestiary/dm/${tpl.id}?storyId=${story.id}`).set(CSRF).send({ name: 'Ork', hp: 15, ...data });
    expect(tpl.imageUrl).toContain(`/api/bestiary/images/${tpl.id}?v=`);
    expect((await dm.agent.get(tpl.imageUrl)).status).toBe(200);
    expect((await frodo.agent.get(tpl.imageUrl)).status).toBe(404);
    // ohne Angabe bleibt das Bild, ein neues bekommt eine neue Adresse
    expect((await put({})).body.template.imageUrl).toBe(tpl.imageUrl);
    const next = (await put({ image: await picture(0, 0, 220) })).body.template.imageUrl;
    expect(next).not.toBe(tpl.imageUrl);
    expect(await tint((await dm.agent.get(next)).body)).toBe('blau');
    expect((await put({ image: 'data:text/html;base64,AAAA' })).status).toBe(400);
    const copy = (await dm.agent.post(`/api/bestiary/dm?storyId=${story.id}`).set(CSRF).send({ name: 'Ork (Kopie)', hp: 15, imageFrom: tpl.id })).body.template;
    expect((await put({ image: null })).body.template.imageUrl).toBeNull();
    // die Kopie hat ihr eigenes Bild, mit dem Eintrag verschwindet es
    expect(await tint((await dm.agent.get(copy.imageUrl)).body)).toBe('blau');
    await dm.agent.delete(`/api/bestiary/dm/${copy.id}?storyId=${story.id}`).set(CSRF);
    expect(await prisma.monsterImage.count()).toBe(0);
  });

  it('Kampf und Karte: Spieler sehen das Bild erst, wenn der Gegner aufgedeckt ist', async () => {
    const { dm, frodo, fremd, tpl, enc, tokens } = await setup();
    const r = await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15, templateId: tpl.id, hidden: true });
    const c = r.body.encounter.combatants[0];
    expect(c.portraitUrl).toContain(`/api/maps/faces/combatant/${c.id}?v=`);
    expect((await tokens())[0].portraitUrl).toBe(c.portraitUrl);
    expect(await tint((await dm.agent.get(c.portraitUrl)).body)).toBe('rot');
    expect((await frodo.agent.get(c.portraitUrl)).status).toBe(404);
    await dm.agent.patch(`/api/combat/combatants/${c.id}`).set(CSRF).send({ hidden: false });
    const seen = (await frodo.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter.combatants[0];
    expect(seen).toMatchObject({ portraitUrl: c.portraitUrl, templateId: null });
    expect(JSON.stringify(await tokens(frodo))).not.toContain(tpl.id);
    expect((await frodo.agent.get(c.portraitUrl)).status).toBe(200);
    expect((await fremd.agent.get(c.portraitUrl)).status).toBe(404);
  });

  it('NPC: Bild geht dem Werteblock vor, freie Figur zeigt es erst sichtbar den Spielern', async () => {
    const { dm, frodo, story, map, tpl, npc, enc, tokens } = await setup();
    const r = await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Gollum', hpMax: 15, templateId: tpl.id, npcId: npc.id });
    expect(await tint((await frodo.agent.get(r.body.encounter.combatants[0].portraitUrl)).body)).toBe('blau');
    // NPC einer fremden Geschichte wird nicht verknüpft
    const other = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Andere' })).body.story;
    const e2 = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: other.id, name: 'X' })).body.encounter;
    expect((await dm.agent.post(`/api/combat/encounters/${e2.id}/monsters`).set(CSRF).send({ name: 'G', hpMax: 1, npcId: npc.id })).body.encounter.combatants[0].portraitUrl).toBeUndefined();

    const place = async (visible: boolean) => dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ tokens: [{ id: 'frei', x: 0.5, y: 0.5, label: 'Gollum', npcId: npc.id, visible }] });
    await place(false);
    const url = (await tokens())[0].portraitUrl!;
    expect(url).toContain(`/api/maps/faces/npc/${npc.id}?v=`);
    expect((await frodo.agent.get(url)).status).toBe(404);
    await place(true);
    expect((await tokens(frodo))[0].portraitUrl).toBe(url);
    expect(await tint((await frodo.agent.get(url)).body)).toBe('blau');
    // das Verzeichnis bleibt zu
    expect((await frodo.agent.get(`/api/npcs/stories/${story.id}`)).body.npcs).toEqual([]);
    await dm.agent.delete(`/api/npcs/${npc.id}`).set(CSRF);
    expect((await tokens())[0].portraitUrl).toBeUndefined();
  });

  it('Tisch-Anzeige: nur Bilder dessen, was sie gerade zeigt', async () => {
    const { dm, story, map, tpl, npc, enc } = await setup();
    await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name: 'Ork', hpMax: 15, templateId: tpl.id });
    const path = (await dm.agent.post(`/api/display/stories/${story.id}/token`).set(CSRF)).body.path as string;
    const base = `/api/display/t/${path.split('/').pop()}`;
    const show = (state: object) => dm.agent.put(`/api/display/stories/${story.id}/state`).set(CSRF).send(state);
    await show({ kind: 'combat', id: enc.id });
    const tv = await createUser('fernseher');
    const url = (await tv.agent.get(base)).body.encounter.combatants[0].portraitUrl;
    expect(url).toContain(`${base}/faces/combatant/`);
    expect(await tint((await tv.agent.get(url)).body)).toBe('rot');
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: null });
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ tokens: [{ id: 'frei', x: 0.5, y: 0.5, label: 'Gollum', npcId: npc.id }] });
    await show({ kind: 'map', id: map.id });
    expect((await tv.agent.get(url)).status).toBe(404);
    const face = (await tv.agent.get(base)).body.map.tokens[0].portraitUrl;
    expect(await tint((await tv.agent.get(face)).body)).toBe('blau');
    await show({ kind: 'idle' });
    expect((await tv.agent.get(face)).status).toBe(404);
  });
});
