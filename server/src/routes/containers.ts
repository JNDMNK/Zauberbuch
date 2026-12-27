import { Router, type Request } from 'express';
import type { MapContainer, MapContainerItem, StoryMap } from '@prisma/client';
import { COIN_KEYS, MAX_CONTAINERS, containerMoveSchema, containerOpenSchema, containerSaveSchema, containerTakeSchema, mapPlanSchema, planContainers, type Coins, type ContainerTaken, type MapContainerDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { notifyUsers } from '../lib/notifications';
import { inTurn } from '../lib/inTurn';
import { distributeLoot } from './party';
import { maskedName, unknownItems } from '../lib/unknownItems';

/**
 * Behälter auf Karten: Der DM befüllt sie und öffnet sie für einzelne Charaktere. Wer keinen dieser Charaktere spielt,
 * erfährt weder vom Behälter noch von seinem Inhalt.
 */
export const containersRouter = Router();
containersRouter.use(requireAuth);

type Row = MapContainer & { items: MapContainerItem[]; map: Pick<StoryMap, 'id' | 'storyId'> };
type Char = { id: string; name: string; userId: string; editors: { userId: string }[] };
const include = { items: { orderBy: { position: 'asc' } }, map: { select: { id: true, storyId: true } } } as const;

async function access(req: Request, storyId: string, opts: { dm?: boolean; write?: boolean } = {}) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound();
  if (opts.dm && role !== 'dm') throw forbidden();
  if (opts.write && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

const list = <T>(raw: string): T[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const openIds = (c: MapContainer) => list<string>(c.openFor);
const plays = (c: Char, userId: string) => c.userId === userId || c.editors.some((e) => e.userId === userId);
const charsOf = (storyId: string): Promise<Char[]> => prisma.character.findMany({ where: { storyId }, select: { id: true, name: true, userId: true, editors: { select: { userId: true } } }, orderBy: { name: 'asc' } });
const usersOf = (chars: Char[]) => [...new Set(chars.flatMap((c) => [c.userId, ...c.editors.map((e) => e.userId)]))];

async function toDto(c: Row, chars: Char[], userId: string, dm: boolean): Promise<MapContainerDto> {
  // Spieler sehen bei unbekannten magischen Gegenständen nur, wonach sie aussehen (auch nicht, dass sie magisch sind)
  const unknown = dm ? null : await unknownItems(c.map.storyId, c.items.map((i) => i.magicItemId));
  const ids = new Set(openIds(c));
  const all = chars.filter((x) => ids.has(x.id));
  return {
    id: c.id,
    mapId: c.mapId,
    storyId: c.map.storyId,
    thingId: dm ? c.thingId : null,
    name: c.name,
    x: c.x,
    y: c.y,
    coins: Object.fromEntries(COIN_KEYS.map((k) => [k, c[k]])) as Coins,
    items: c.items.map(({ id, name, qty, magicItemId, catalogId, keyId }) => {
      const hidden = magicItemId ? unknown?.get(magicItemId) : undefined;
      return hidden ? { id, name: maskedName(hidden, name), qty, magicItemId: null, catalogId: null, keyId: null } : { id, name, qty, magicItemId, catalogId, keyId: dm ? keyId : keyId && 'key' };
    }),
    taken: list(c.taken),
    open: all.length > 0,
    openFor: all.filter((x) => dm || plays(x, userId)).map((x) => ({ id: x.id, name: x.name || '—' })),
    openCount: all.length,
    note: dm ? c.note : '',
    rev: c.updatedAt.toISOString(),
  };
}

async function load(id: string): Promise<Row> {
  const c = await prisma.mapContainer.findUnique({ where: { id }, include });
  if (!c) throw notFound();
  return c;
}

/** Signal an den DM und an alle, die den Behälter sehen dürfen (oder gerade noch durften) */
function changed(c: Row, chars: Char[], ids: Iterable<string>) {
  const event = { type: 'containers', storyId: c.map.storyId, mapId: c.mapId, containerId: c.id } as const;
  const set = new Set(ids);
  publishToStory(c.map.storyId, event, 'dm');
  publishToUsers(usersOf(chars.filter((x) => set.has(x.id))), event);
}

containersRouter.get('/maps/:mapId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) }, select: { storyId: true, shown: true } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const [rows, chars] = await Promise.all([prisma.mapContainer.findMany({ where: { mapId: String(req.params.mapId) }, include, orderBy: { createdAt: 'asc' } }), charsOf(m.storyId)]);
  const containers = (await Promise.all(rows.map((c) => toDto(c, chars, req.user!.id, dm)))).filter((c) => dm || c.openFor.length > 0);
  res.json({ storyId: m.storyId, containers, characters: dm ? chars.map((c) => ({ id: c.id, name: c.name || '—' })) : [] });
});

/** DM: Behälter anlegen oder Inhalt ändern */
containersRouter.put('/maps/:mapId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) }, select: { id: true, storyId: true, plan: true } });
  if (!m) throw notFound();
  await access(req, m.storyId, { dm: true, write: true });
  const input = validate(containerSaveSchema, req.body);
  const c = await inTurn(m.storyId, async () => {
    const old = input.id ? await load(input.id) : input.thingId ? await prisma.mapContainer.findUnique({ where: { mapId_thingId: { mapId: m.id, thingId: input.thingId } }, include }) : null;
    if (old && old.mapId !== m.id) throw notFound();
    if (old && old.updatedAt.toISOString() !== input.rev) throw conflict('container_changed', 'Container changed meanwhile');
    const data = { name: input.name, note: input.note, ...input.coins };
    const items = input.items.map((i, position) => ({ ...i, position }));
    if (old) {
      const [, row] = await prisma.$transaction([prisma.mapContainerItem.deleteMany({ where: { containerId: old.id } }), prisma.mapContainer.update({ where: { id: old.id }, data: { ...data, updatedAt: new Date(), items: { create: items } }, include })]);
      return row;
    }
    if ((await prisma.mapContainer.count({ where: { mapId: m.id } })) >= MAX_CONTAINERS) throw badRequest('container_limit', 'Too many containers on this map');
    let place = { x: input.x, y: input.y, thingId: null as string | null };
    if (input.thingId) {
      const plan = m.plan ? mapPlanSchema.safeParse(JSON.parse(m.plan)) : null;
      const thing = plan?.success ? planContainers(plan.data).find((t) => t.id === input.thingId) : undefined;
      if (!thing) throw badRequest('container_thing_gone', 'Object is not on this map');
      place = { x: thing.x, y: thing.y, thingId: thing.id };
    }
    return prisma.mapContainer.create({ data: { mapId: m.id, ...data, ...place, items: { create: items } }, include });
  });
  const chars = await charsOf(m.storyId);
  changed(c, chars, openIds(c));
  res.json({ container: await toDto(c, chars, req.user!.id, true) });
});

containersRouter.get('/:id', async (req, res) => {
  const c = await load(String(req.params.id));
  const dm = await access(req, c.map.storyId);
  const dto = await toDto(c, await charsOf(c.map.storyId), req.user!.id, dm);
  if (!dm && !dto.openFor.length) throw notFound();
  res.json({ container: dto });
});

/** DM: frei gesetzten Behälter verschieben */
containersRouter.put('/:id/position', async (req, res) => {
  const c = await load(String(req.params.id));
  await access(req, c.map.storyId, { dm: true, write: true });
  const data = validate(containerMoveSchema, req.body);
  if (c.thingId) throw conflict('container_fixed', 'Belongs to an object of the map');
  const row = await prisma.mapContainer.update({ where: { id: c.id }, data, include });
  const chars = await charsOf(c.map.storyId);
  changed(row, chars, openIds(row));
  res.json({ container: await toDto(row, chars, req.user!.id, true) });
});

/** DM: für diese Charaktere öffnen (leer = schließen); bei neu Dazugekommenen geht der Behälter auf */
containersRouter.post('/:id/open', async (req, res) => {
  const { map } = await load(String(req.params.id));
  await access(req, map.storyId, { dm: true, write: true });
  const { characterIds } = validate(containerOpenSchema, req.body);
  const chars = await charsOf(map.storyId);
  const ids = [...new Set(characterIds)];
  if (ids.some((id) => !chars.some((x) => x.id === id))) throw badRequest('party_character_invalid', 'Character is not part of this story');
  const { before, row } = await inTurn(map.storyId, async () => {
    const c = await load(String(req.params.id));
    return { before: openIds(c), row: await prisma.mapContainer.update({ where: { id: c.id }, data: { openFor: JSON.stringify(ids) }, include }) };
  });
  changed(row, chars, [...before, ...ids]);
  const users = usersOf(chars.filter((x) => ids.includes(x.id) && !before.includes(x.id))).filter((u) => u !== req.user!.id);
  publishToUsers(users, { type: 'containers', storyId: map.storyId, mapId: row.mapId, containerId: row.id, open: true });
  if (users.length) await notifyUsers(users, 'container_opened', { dm: req.user!.username, name: row.name, link: `/board/${map.storyId}?tab=maps&container=${row.id}` });
  res.json({ container: await toDto(row, chars, req.user!.id, true) });
});

/** Spieler: Gegenstände und Münzen in den eigenen Bogen oder in die Gruppenkasse nehmen */
containersRouter.post('/:id/take', async (req, res) => {
  const { map } = await load(String(req.params.id));
  const dm = await access(req, map.storyId, { write: true });
  const input = validate(containerTakeSchema, req.body);
  const chars = await charsOf(map.storyId);
  const row = await inTurn(map.storyId, async () => {
    const c = await load(String(req.params.id));
    const open = chars.filter((x) => openIds(c).includes(x.id));
    const mine = open.filter((x) => plays(x, req.user!.id));
    if (!mine.length) throw notFound();
    if (input.target !== 'party' && !mine.some((x) => x.id === input.target)) throw forbidden('party_character_forbidden', 'Not your character');
    const items = input.items.map(({ id, qty }) => {
      const item = c.items.find((i) => i.id === id);
      if (!item || item.qty < qty) throw conflict('container_item_gone', 'Item was already taken');
      return { item, qty };
    });
    const coins = Object.fromEntries(COIN_KEYS.map((k) => [k, input.coins === 'none' ? 0 : c[k]])) as Coins;
    const anyCoins = COIN_KEYS.some((k) => coins[k] > 0);
    if (input.coins !== 'none' && !anyCoins && !items.length) throw conflict('container_item_gone', 'Coins were already taken');
    const given = await distributeLoot(
      map.storyId,
      req.user!,
      { coins, coinsTarget: input.coins === 'split' ? 'split' : input.target, splitAmong: input.coins === 'split' ? open.map((x) => x.id) : [], items: items.map(({ item, qty }) => ({ name: item.name, qty, target: input.target, magicItemId: item.magicItemId, catalogId: item.catalogId, keyId: item.keyId })) },
      c.name,
      [],
    );
    const taken = [
      ...list<ContainerTaken>(c.taken),
      ...(anyCoins ? [{ coins: Object.fromEntries(COIN_KEYS.filter((k) => coins[k]).map((k) => [k, coins[k]])), to: given.coinsTo.replace(/^split:/, '') }] : []),
      ...given.items,
    ].slice(-100);
    const [, next] = await prisma.$transaction([
      prisma.mapContainerItem.deleteMany({ where: { id: { in: items.filter(({ item, qty }) => item.qty === qty).map(({ item }) => item.id) } } }),
      prisma.mapContainer.update({
        where: { id: c.id },
        data: {
          ...(anyCoins ? { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 } : {}),
          taken: JSON.stringify(taken),
          items: { update: items.filter(({ item, qty }) => item.qty > qty).map(({ item, qty }) => ({ where: { id: item.id }, data: { qty: item.qty - qty } })) },
        },
        include,
      }),
    ]);
    return next;
  });
  changed(row, chars, openIds(row));
  res.json({ container: await toDto(row, chars, req.user!.id, dm) });
});

containersRouter.delete('/:id', async (req, res) => {
  const c = await load(String(req.params.id));
  await access(req, c.map.storyId, { dm: true, write: true });
  await prisma.mapContainer.delete({ where: { id: c.id } });
  changed(c, await charsOf(c.map.storyId), openIds(c));
  res.status(204).end();
});
