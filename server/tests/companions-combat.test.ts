import { beforeEach, describe, expect, it } from 'vitest';
import { characterSheetSchema, companionFromBeast, compareByInitiative, srdBeast, type CombatantDto } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function setup() {
  const dm = await createUser('meister', 'dungeonmaster');
  const frodo = await createUser('frodo');
  const sam = await createUser('sam');
  const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Wald', memberIds: [frodo.user.id, sam.user.id] })).body.story;
  const ch = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Radagast', storyId: story.id })).body.character;
  const full = (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character;
  const wolf = { ...companionFromBeast(srdBeast('wolf')!, 'companion', 'de'), rid: 'wolf', fights: true };
  const bat = { ...companionFromBeast(srdBeast('bat')!, 'familiar', 'de'), rid: 'bat' };
  const save = (patch: object) => frodo.agent.put(`/api/characters/${ch.id}`).set(CSRF).send({ data: characterSheetSchema.parse({ ...full.data, combat: { ...full.data.combat, hpMax: 15, hpCurrent: 15 }, companions: [wolf, bat], ...patch }) });
  await save({});
  const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Lichtung' })).body.encounter;
  const join = () => dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] });
  const get = async (who = dm) => (await who.agent.get(`/api/combat/encounters/${enc.id}`)).body.encounter;
  const sheet = async () => (await frodo.agent.get(`/api/characters/${ch.id}`)).body.character.data;
  return { dm, frodo, sam, story, ch, enc, save, join, get, sheet, wolf, bat };
}
const find = (e: { combatants: CombatantDto[] }, name: string) => e.combatants.find((c) => c.name === name)!;

describe('Begleiter im Kampf', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('kommt mit dem Charakter, Werte aus dem Bogen; nur Besitzer und DM sehen Angriffe', async () => {
    const s = await setup();
    const e = (await s.join()).body.encounter;
    expect(e.combatants).toHaveLength(2);
    expect(find(e, 'Wolf')).toMatchObject({ kind: 'ally', ac: '13', hpCurrent: 11, hpMax: 11, owner: 'frodo', speed: 12, canTrack: true, companion: { master: 'Radagast', own: false } });
    expect(find(e, 'Radagast').companions).toEqual([{ rid: 'wolf', name: 'Wolf', joined: true }, { rid: 'bat', name: 'Fledermaus', joined: false }]);
    expect(find(await s.get(s.frodo), 'Wolf')).toMatchObject({ canTrack: true, companion: { own: true, attacks: [{ name: 'Biss' }] } });
    const other = await s.get(s.sam);
    expect(find(other, 'Wolf')).toMatchObject({ canTrack: false, companion: { own: false, attacks: [] } });
    expect(find(other, 'Radagast').companions).toEqual([]);
    // umbenannt im Bogen
    await s.save({ companions: [{ ...s.wolf, name: 'Grauer' }, s.bat] });
    expect(find(await s.get(), 'Grauer').hpMax).toBe(11);
    // im Bogen gelöscht: kämpft mit dem letzten Stand weiter
    await s.save({ companions: [] });
    expect((await s.get()).combatants).toHaveLength(2);
  });

  it('TP landen im Bogen; der Besitzer darf eintragen, andere nicht; DM kann zurücknehmen', async () => {
    const s = await setup();
    const wolf = find((await s.join()).body.encounter, 'Wolf');
    const hp = (who: typeof s.dm, delta: number) => who.agent.post(`/api/combat/combatants/${wolf.id}/hp`).set(CSRF).send({ delta });
    expect((await hp(s.sam, -1)).status).toBe(403);
    expect(find((await hp(s.frodo, -3)).body.encounter, 'Wolf').hpCurrent).toBe(8);
    expect((await s.sheet()).companions[0].hpCurrent).toBe(8);
    // eigener Eintrag des Spielers ist nicht die letzte Aktion des DM
    expect((await s.get()).undo.kind).toBe('add');
    await hp(s.dm, -20);
    expect((await s.sheet()).companions[0].hpCurrent).toBe(0);
    const undo = (await s.get()).undo;
    const back = await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/undo/${undo.id}`).set(CSRF);
    expect(find(back.body.encounter, 'Wolf').hpCurrent).toBe(8);
    expect((await s.sheet()).companions[0].hpCurrent).toBe(8);
    // Werte pflegt der Bogen, der Held selbst bleibt für Spieler gesperrt
    expect((await s.dm.agent.patch(`/api/combat/combatants/${wolf.id}`).set(CSRF).send({ hpMax: 50 })).status).toBe(400);
    const hero = find(await s.get(), 'Radagast');
    expect((await s.frodo.agent.post(`/api/combat/combatants/${hero.id}/hp`).set(CSRF).send({ delta: 1 })).status).toBe(403);
  });

  it('Initiative: Spieler würfelt oder übernimmt die des Charakters und folgt dann direkt auf ihn', async () => {
    const s = await setup();
    const e = (await s.join()).body.encounter;
    const wolf = find(e, 'Wolf'), hero = find(e, 'Radagast');
    // „NPCs würfeln“ lässt Begleiter aus
    await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/initiative`).set(CSRF).send({ which: 'all' });
    expect(find(await s.get(), 'Wolf').initiative).toBeNull();
    expect((await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/initiative-request`).set(CSRF)).body.requested).toBe(2);
    const roll = (who: typeof s.dm, id: string, body: object) => who.agent.post(`/api/combat/combatants/${id}/initiative-roll`).set(CSRF).send(body);
    await roll(s.frodo, hero.id, { total: 14 });
    expect((await roll(s.sam, wolf.id, {})).status).toBe(403);
    const r = (await roll(s.frodo, wolf.id, { withMaster: true })).body.encounter;
    expect(find(r, 'Wolf').initiative).toBe(14);
    await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/monsters`).set(CSRF).send({ name: 'Spinne', hpMax: 5, initiative: 14 });
    await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/monsters`).set(CSRF).send({ name: 'Adler', hpMax: 5, initiative: 14 });
    const order = [...(await s.get()).combatants].sort(compareByInitiative).map((c: CombatantDto) => c.name);
    expect(order).toEqual(['Adler', 'Radagast', 'Wolf', 'Spinne']);
    const turn = async () => (await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/turn`).set(CSRF).send({ direction: 1 })).body.encounter;
    await turn();
    await turn();
    expect((await turn()).turnCombatantId).toBe(wolf.id);
  });

  it('holen und wegschicken; geht der Charakter, gehen die Begleiter mit', async () => {
    const s = await setup();
    const e = (await s.join()).body.encounter;
    const hero = find(e, 'Radagast');
    const put = (who: typeof s.dm, rid: string, joined: boolean) => who.agent.put(`/api/combat/combatants/${hero.id}/companions/${rid}`).set(CSRF).send({ joined });
    expect((await put(s.sam, 'bat', true)).status).toBe(403);
    expect((await put(s.frodo, 'gibtsnicht', true)).status).toBe(404);
    expect((await put(s.frodo, 'bat', true)).body.encounter.combatants).toHaveLength(3);
    expect((await put(s.frodo, 'bat', true)).body.encounter.combatants).toHaveLength(3);
    expect((await put(s.frodo, 'wolf', false)).body.encounter.combatants.map((c: CombatantDto) => c.name).sort()).toEqual(['Fledermaus', 'Radagast']);
    const gone = (await s.dm.agent.delete(`/api/combat/combatants/${hero.id}`).set(CSRF)).body.encounter;
    expect(gone.combatants).toHaveLength(0);
    const back = (await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/undo/${gone.undo.id}`).set(CSRF)).body.encounter;
    expect(back.combatants).toHaveLength(2);
    expect(find(back, 'Fledermaus').companion).toMatchObject({ master: 'Radagast' });
  });

  it('Rettungswurf: der Spieler würfelt mit dem Attribut des Begleiters', async () => {
    const s = await setup();
    const wolf = find((await s.join()).body.encounter, 'Wolf');
    const e = (await s.dm.agent.post(`/api/combat/encounters/${s.enc.id}/save-request`).set(CSRF).send({ ability: 'dex', dc: 10, combatantIds: [wolf.id] })).body.encounter;
    expect(e.saveRequest.entries[0]).toMatchObject({ roll: null, success: null });
    expect((await s.get(s.sam)).saveRequest.entries[0].canRoll).toBe(false);
    const r = (await s.frodo.agent.post(`/api/combat/encounters/${s.enc.id}/save-request/roll`).set(CSRF).send({ combatantId: wolf.id })).body.encounter;
    expect(r.saveRequest.entries[0].bonus).toBe(2); // GES 15
  });

  it('Karte: Figur neben dem Charakter, der Spieler zieht sie und sieht mit ihr', async () => {
    const s = await setup();
    const { url } = (await s.dm.agent.post(`/api/dm-notes/stories/${s.story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const map = (await s.dm.agent.post(`/api/maps/stories/${s.story.id}`).set(CSRF).send({ name: 'Wald', imageUrl: url, cols: 20, rows: 20 })).body.map;
    // Mauer quer über die Karte, automatischer Nebel
    await s.dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true, fogEnabled: true, autoFog: true, walls: [{ id: 'w', x1: 0, y1: 0.25, x2: 1, y2: 0.25 }] });
    await s.join();
    await s.dm.agent.patch(`/api/combat/encounters/${s.enc.id}`).set(CSRF).send({ mapId: map.id });
    const mapOf = async (who: typeof s.dm) => (await who.agent.get(`/api/maps/stories/${s.story.id}`)).body.maps[0];
    const tokens = (await mapOf(s.frodo)).tokens;
    const hero = tokens.find((t: { characterId: string }) => t.characterId === s.ch.id);
    const wolf = tokens.find((t: { label: string }) => t.label === 'Wolf');
    expect(wolf).toMatchObject({ mine: true, color: 'green', characterId: null, companion: { characterId: s.ch.id, rid: 'wolf' } });
    expect(Math.max(Math.abs(wolf.x - hero.x), Math.abs(wolf.y - hero.y))).toBeLessThan(0.06);
    const before = (await mapOf(s.frodo)).visible;
    expect((await s.sam.agent.put(`/api/maps/${map.id}/tokens/${wolf.id}`).set(CSRF).send({ x: 0.525, y: 0.125 })).status).toBe(403);
    expect((await s.frodo.agent.put(`/api/maps/${map.id}/tokens/${wolf.id}`).set(CSRF).send({ x: 0.525, y: 0.125 })).status).toBe(200);
    expect((await mapOf(s.frodo)).visible).not.toBe(before);
    // nächster Kampf auf derselben Karte: dieselbe Figur, keine zweite
    await s.dm.agent.patch(`/api/combat/encounters/${s.enc.id}`).set(CSRF).send({ ended: true });
    const next = (await s.dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: s.story.id, name: 'Zwei' })).body.encounter;
    await s.dm.agent.patch(`/api/combat/encounters/${next.id}`).set(CSRF).send({ mapId: map.id });
    await s.dm.agent.post(`/api/combat/encounters/${next.id}/characters`).set(CSRF).send({ characterIds: [s.ch.id] });
    const again = (await mapOf(s.dm)).tokens;
    expect(again).toHaveLength(2);
    expect(again.find((t: { label: string }) => t.label === 'Wolf')).toMatchObject({ x: 0.525, y: 0.125 });
  });
});
