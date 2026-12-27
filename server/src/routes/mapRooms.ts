import { Router } from 'express';
import type { MapRoom } from '@prisma/client';
import { ROOM_MAX_COUNT, planPieceSchema, roomRenameSchema, roomTemplateSchema, type RoomTemplateDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { requireStoryDm } from './bestiary';

/** Raumvorlagen des Karten-Editors: wie die eigenen Objekte gemeinsam für alle Dungeon Master */
export const mapRoomsRouter = Router();
mapRoomsRouter.use(requireAuth, requireStoryDm);

const toDto = (r: MapRoom): RoomTemplateDto | null => {
  try {
    return { id: r.id, name: r.name, plan: planPieceSchema.parse(JSON.parse(r.data)) };
  } catch {
    return null;
  }
};

mapRoomsRouter.get('/', async (_req, res) => {
  const list = await prisma.mapRoom.findMany({ orderBy: { name: 'asc' } });
  res.json({ rooms: list.map(toDto).filter((r) => r !== null) });
});

mapRoomsRouter.post('/', async (req, res) => {
  const { name, plan } = validate(roomTemplateSchema, req.body);
  if ((await prisma.mapRoom.count()) >= ROOM_MAX_COUNT) throw conflict('map_rooms_full', 'Too many room templates');
  // Schlüssel gehören zu einer Geschichte, Vorlagen allen: das Schloss kommt mit, sein Schlüssel nicht
  const locks = plan.locks && Object.fromEntries(Object.entries(plan.locks).map(([id, l]) => [id, { ...l, keyId: null }]));
  const r = await prisma.mapRoom.create({ data: { name, data: JSON.stringify({ ...plan, ...(locks && { locks }) }) } });
  res.status(201).json({ room: toDto(r) });
});

mapRoomsRouter.put('/:id', async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.mapRoom.count({ where: { id } }))) throw notFound();
  const { name } = validate(roomRenameSchema, req.body);
  res.json({ room: toDto(await prisma.mapRoom.update({ where: { id }, data: { name } })) });
});

/** Karten behalten, was aus der Vorlage eingesetzt wurde */
mapRoomsRouter.delete('/:id', async (req, res) => {
  const { count } = await prisma.mapRoom.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound();
  res.status(204).end();
});
