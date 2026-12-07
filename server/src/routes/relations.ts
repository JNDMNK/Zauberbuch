import { Router, type Request } from 'express';
import type { StoryRelation } from '@prisma/client';
import { relationInputSchema, type RelationDto, type RelationGraphDto, type RelationNodeDto, type RelationNodeKind, type RelationTone } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';

/** Beziehungsnetz (Infotafel → NPCs & Fraktionen): der DM verbindet NPCs, Fraktionen und Spielercharaktere */
export const relationsRouter = Router();
relationsRouter.use(requireAuth);

const MAX_RELATIONS = 300;

async function access(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  return role === 'dm';
}

/** Knoten, die der Benutzer sehen darf: DM alle DM-NPCs und Fraktionen, Spieler freigegebene/öffentliche; Charaktere der Geschichte */
async function nodesFor(storyId: string, dm: boolean): Promise<RelationNodeDto[]> {
  const [npcs, factions, chars] = await Promise.all([
    prisma.storyNpc.findMany({ where: { storyId, ownerId: null, ...(dm ? {} : { revealed: true }) }, select: { id: true, name: true, attitude: true }, orderBy: { name: 'asc' } }),
    prisma.faction.findMany({ where: { storyId, ...(dm ? {} : { public: true }) }, select: { id: true, name: true, reputation: true }, orderBy: { name: 'asc' } }),
    prisma.character.findMany({ where: { storyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return [
    ...chars.map((c) => ({ kind: 'pc' as const, id: c.id, name: c.name || '?' })),
    ...factions.map((f) => ({ kind: 'faction' as const, id: f.id, name: f.name, reputation: f.reputation })),
    ...npcs.map((n) => ({ kind: 'npc' as const, id: n.id, name: n.name, attitude: n.attitude })),
  ];
}

const toDto = (r: StoryRelation): RelationDto => ({
  id: r.id,
  fromKind: r.fromKind as RelationNodeKind,
  fromId: r.fromId,
  toKind: r.toKind as RelationNodeKind,
  toId: r.toId,
  label: r.label,
  tone: r.tone as RelationTone,
  public: r.public,
});

async function graph(storyId: string, dm: boolean): Promise<RelationGraphDto> {
  const nodes = await nodesFor(storyId, dm);
  const keys = new Set(nodes.map((n) => `${n.kind}:${n.id}`));
  const rows = await prisma.storyRelation.findMany({ where: { storyId, ...(dm ? {} : { public: true }) }, orderBy: { createdAt: 'asc' } });
  // nur Verbindungen, deren beide Enden sichtbar sind (gelöschte NPCs/Fraktionen fallen weg)
  return { nodes, relations: rows.filter((r) => keys.has(`${r.fromKind}:${r.fromId}`) && keys.has(`${r.toKind}:${r.toId}`)).map(toDto), canManage: dm };
}

async function checkEnds(storyId: string, input: { fromKind: string; fromId: string; toKind: string; toId: string }) {
  const keys = new Set((await nodesFor(storyId, true)).map((n) => `${n.kind}:${n.id}`));
  if (!keys.has(`${input.fromKind}:${input.fromId}`) || !keys.has(`${input.toKind}:${input.toId}`)) throw badRequest('unknown_node', 'Unknown node');
}

relationsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  res.json(await graph(storyId, dm));
});

relationsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  if (!(await access(req, storyId))) throw forbidden();
  const input = validate(relationInputSchema, req.body);
  await checkEnds(storyId, input);
  if ((await prisma.storyRelation.count({ where: { storyId } })) >= MAX_RELATIONS) throw conflict('too_many_relations', 'Too many relations');
  const r = await prisma.storyRelation.create({ data: { storyId, ...input } });
  publishToStory(storyId, { type: 'relations', storyId });
  res.status(201).json({ relation: toDto(r) });
});

async function loadRelation(req: Request) {
  const r = await prisma.storyRelation.findUnique({ where: { id: String(req.params.id) } });
  if (!r) throw notFound();
  if (!(await access(req, r.storyId))) throw forbidden();
  return r;
}

relationsRouter.put('/:id', async (req, res) => {
  const r = await loadRelation(req);
  const input = validate(relationInputSchema, req.body);
  await checkEnds(r.storyId, input);
  const updated = await prisma.storyRelation.update({ where: { id: r.id }, data: input });
  publishToStory(r.storyId, { type: 'relations', storyId: r.storyId });
  res.json({ relation: toDto(updated) });
});

relationsRouter.delete('/:id', async (req, res) => {
  const r = await loadRelation(req);
  await prisma.storyRelation.delete({ where: { id: r.id } });
  publishToStory(r.storyId, { type: 'relations', storyId: r.storyId });
  res.status(204).end();
});
