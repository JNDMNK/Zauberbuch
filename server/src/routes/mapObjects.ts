import { Router } from 'express';
import type { MapObject } from '@prisma/client';
import { OWN_MAX_COUNT, ownThingSchema, type OwnThingDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { requireStoryDm } from './bestiary';

/** Eigene Objekte aus dem Baukasten des Karten-Editors: wie die Monster-Vorlagen gemeinsam für alle Dungeon Master */
export const mapObjectsRouter = Router();
mapObjectsRouter.use(requireAuth, requireStoryDm);

const toDto = (o: MapObject): OwnThingDto | null => {
  try {
    return { id: o.id, ...ownThingSchema.parse(JSON.parse(o.data)) };
  } catch {
    return null;
  }
};

mapObjectsRouter.get('/', async (_req, res) => {
  const list = await prisma.mapObject.findMany({ orderBy: { name: 'asc' } });
  res.json({ objects: list.map(toDto).filter((o) => o !== null) });
});

mapObjectsRouter.post('/', async (req, res) => {
  const input = validate(ownThingSchema, req.body);
  if ((await prisma.mapObject.count()) >= OWN_MAX_COUNT) throw conflict('map_objects_full', 'Too many map objects');
  const o = await prisma.mapObject.create({ data: { name: input.name, data: JSON.stringify(input) } });
  res.status(201).json({ object: toDto(o) });
});

mapObjectsRouter.put('/:id', async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.mapObject.count({ where: { id } }))) throw notFound();
  const input = validate(ownThingSchema, req.body);
  const o = await prisma.mapObject.update({ where: { id }, data: { name: input.name, data: JSON.stringify(input) } });
  res.json({ object: toDto(o) });
});

/** Karten behalten ihre Kopie des Objekts */
mapObjectsRouter.delete('/:id', async (req, res) => {
  const { count } = await prisma.mapObject.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound();
  res.status(204).end();
});
