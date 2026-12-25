import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeFog, encodeFog } from '@zauberbuch/shared';
import { prisma } from '../src/lib/prisma';
import { exploreAllMaps } from '../src/routes/maps';
import { CSRF, createUser, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SQL = fs.readFileSync(path.resolve(import.meta.dirname, '../prisma/migrations/20261225230000_map_auto_fog_on/migration.sql'), 'utf8');
const open = (fog: string) => decodeFog(fog, 80).filter(Boolean).length;

describe('Automatischer Nebel als Voreinstellung', () => {
  beforeEach(resetDb);

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const ch = (await dm.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const mk = async (name: string) => (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name, imageUrl: url, cols: 10, rows: 8 })).body.map;
    return { dm, story, ch, mk };
  }

  it('neue Karte: Automatik an; Figuren aus einem Kampf und ein neues Raster decken sofort auf; abschaltbar', async () => {
    const { dm, story, ch, mk } = await setup();
    const map = await mk('Minen');
    expect(map).toMatchObject({ fogEnabled: true, autoFog: true });
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Brücke' })).body.encounter;
    await dm.agent.post(`/api/combat/encounters/${enc.id}/characters`).set(CSRF).send({ characterIds: [ch.id] });
    expect((await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: map.id })).status).toBe(200);
    const row = () => prisma.storyMap.findUniqueOrThrow({ where: { id: map.id } });
    expect(open((await row()).fog)).toBe(80);
    const grid = (await dm.agent.put(`/api/maps/${map.id}/grid`).set(CSRF).send({ cell: 0.1, offsetX: 0, offsetY: 0, aspect: 0.8 })).body.map;
    expect(open(grid.fog)).toBe(80);
    expect((await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ autoFog: false })).body.map.autoFog).toBe(false);
  });

  it('vorhandene Karten: Automatik geht an, Aufgedecktes bleibt, ohne Nebel des Krieges bleibt alles sichtbar', async () => {
    const { dm, ch, mk } = await setup();
    const fog = encodeFog(Array.from({ length: 80 }, (_, i) => i < 10));
    const [hand, world, party] = [await mk('Von Hand'), await mk('Weltkarte'), await mk('Mit Gruppe')];
    const put = (id: string, d: object) => dm.agent.put(`/api/maps/${id}`).set(CSRF).send({ autoFog: false, ...d });
    await put(hand.id, { fog });
    await put(world.id, { fogEnabled: false });
    await put(party.id, { tokens: [{ id: 'f', x: 0.45, y: 0.45, label: 'Frodo', characterId: ch.id }] });

    await prisma.$executeRawUnsafe(SQL);
    await exploreAllMaps();
    const row = (id: string) => prisma.storyMap.findUniqueOrThrow({ where: { id } });
    expect(await row(hand.id)).toMatchObject({ autoFog: true, fogEnabled: true, fog });
    expect(await row(world.id)).toMatchObject({ autoFog: true, fogEnabled: false, fog: '' });
    expect(open((await row(party.id)).fog)).toBe(80);
  });
});
