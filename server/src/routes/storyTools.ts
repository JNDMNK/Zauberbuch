import { Router, type Request } from 'express';
import type { Faction, SessionPlan } from '@prisma/client';
import { z } from 'zod';
import { factionInputSchema, factionUpdateSchema, planStepSchema, sessionPlanInputSchema, sessionPlanUpdateSchema, type ChronicleEntryDto, type FactionDto, type PlanCombatStartDto, type SessionPlanDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { startPlannedCombat } from './combat';
import { publishToStory } from '../lib/events';
import { prepCheck } from '../lib/prepCheck';

/**
 * Werkzeuge für die Geschichte: Fraktionen mit Ruf, Sitzungspläne des DMs und eine Chronik der Kampagne
 * (aus Sitzungsberichten, abgeschlossenen Quests, beendeten Kämpfen und vergangenen Kalender-Ereignissen).
 */
export const storyToolsRouter = Router();
storyToolsRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

// ---------------------------------------------------------------- Fraktionen

const factionDto = (f: Faction): FactionDto => ({ id: f.id, name: f.name, description: f.description, reputation: f.reputation, public: f.public });

storyToolsRouter.get('/stories/:storyId/factions', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const list = await prisma.faction.findMany({ where: { storyId, ...(dm ? {} : { public: true }) }, orderBy: { name: 'asc' } });
  res.json({ factions: list.map(factionDto), canManage: dm });
});

storyToolsRouter.post('/stories/:storyId/factions', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const f = await prisma.faction.create({ data: { ...validate(factionInputSchema, req.body), storyId } });
  publishToStory(storyId, { type: 'factions', storyId });
  res.status(201).json({ faction: factionDto(f) });
});

async function loadFaction(req: Request) {
  const f = await prisma.faction.findUnique({ where: { id: String(req.params.id) } });
  if (!f) throw notFound();
  await access(req, f.storyId, true);
  return f;
}

storyToolsRouter.put('/factions/:id', async (req, res) => {
  const f = await loadFaction(req);
  const updated = await prisma.faction.update({ where: { id: f.id }, data: validate(factionUpdateSchema, req.body) });
  publishToStory(f.storyId, { type: 'factions', storyId: f.storyId });
  res.json({ faction: factionDto(updated) });
});

storyToolsRouter.delete('/factions/:id', async (req, res) => {
  const f = await loadFaction(req);
  await prisma.faction.delete({ where: { id: f.id } });
  publishToStory(f.storyId, { type: 'factions', storyId: f.storyId });
  res.status(204).end();
});

// ---------------------------------------------------------------- Sitzungspläne (nur DM)

export const planDto = (p: SessionPlan): SessionPlanDto => {
  let steps: SessionPlanDto['steps'] = [];
  try {
    steps = z.array(planStepSchema).parse(JSON.parse(p.steps));
  } catch {
    steps = [];
  }
  return { id: p.id, title: p.title, steps, current: Math.min(p.current, Math.max(0, steps.length - 1)), updatedAt: p.updatedAt.toISOString() };
};

storyToolsRouter.get('/stories/:storyId/plans', async (req, res) => {
  const storyId = String(req.params.storyId);
  if (!(await access(req, storyId))) throw forbidden();
  const list = await prisma.sessionPlan.findMany({ where: { storyId }, orderBy: { updatedAt: 'desc' } });
  res.json({ plans: list.map(planDto) });
});

/** Vorbereitungs-Check (DM): ?planId= oder der zuletzt bearbeitete Ablauf mit offenen Schritten */
storyToolsRouter.get('/stories/:storyId/prep-check', async (req, res) => {
  const storyId = String(req.params.storyId);
  if (!(await access(req, storyId))) throw forbidden();
  const plans = (await prisma.sessionPlan.findMany({ where: { storyId }, orderBy: { updatedAt: 'desc' } })).map(planDto);
  const wanted = typeof req.query.planId === 'string' && req.query.planId ? plans.find((p) => p.id === req.query.planId) : undefined;
  res.json(await prepCheck(storyId, req.user!.id, wanted ?? plans.find((p) => p.steps.some((s) => !s.done)) ?? plans[0] ?? null));
});

storyToolsRouter.post('/stories/:storyId/plans', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const { steps, ...input } = validate(sessionPlanInputSchema, req.body);
  const p = await prisma.sessionPlan.create({ data: { ...input, steps: JSON.stringify(steps), storyId } });
  publishToStory(storyId, { type: 'plans', storyId }, 'dm');
  res.status(201).json({ plan: planDto(p) });
});

async function loadPlan(req: Request) {
  const p = await prisma.sessionPlan.findUnique({ where: { id: String(req.params.id) } });
  if (!p) throw notFound();
  await access(req, p.storyId, true);
  return p;
}

storyToolsRouter.put('/plans/:id', async (req, res) => {
  const p = await loadPlan(req);
  const { steps, ...input } = validate(sessionPlanUpdateSchema, req.body);
  const updated = await prisma.sessionPlan.update({ where: { id: p.id }, data: { ...input, ...(steps !== undefined ? { steps: JSON.stringify(steps) } : {}) } });
  publishToStory(p.storyId, { type: 'plans', storyId: p.storyId }, 'dm');
  res.json({ plan: planDto(updated) });
});

/** laufende Starts, damit ein doppelter Klick keinen zweiten Kampf anlegt */
const starting = new Set<string>();

/** Kampf-Schritt starten: Vorlage und Karte laden, Charaktere dazu, Initiative anfordern */
storyToolsRouter.post('/plans/:id/steps/:stepId/start', async (req, res) => {
  const { id, storyId } = await loadPlan(req);
  const key = `${id}:${String(req.params.stepId)}`;
  if (starting.has(key)) throw conflict('plan_step_starting', 'Step is already starting');
  starting.add(key);
  try {
    // erst jetzt lesen: ein gerade beendeter Start hat den Kampf schon eingetragen
    const step = planDto(await prisma.sessionPlan.findUniqueOrThrow({ where: { id } })).steps.find((s) => s.id === req.params.stepId);
    if (!step || step.kind !== 'combat') throw notFound();
    const r = await startPlannedCombat(storyId, req.user!.id, step);
    // Schritte frisch lesen, damit zwischenzeitliche Änderungen am Ablauf erhalten bleiben
    let plan = await prisma.sessionPlan.findUniqueOrThrow({ where: { id } });
    if (step.refId !== r.encounterId) {
      const steps = planDto(plan).steps.map((s) => (s.id === step.id ? { ...s, refId: r.encounterId } : s));
      plan = await prisma.sessionPlan.update({ where: { id }, data: { steps: JSON.stringify(steps) } });
      publishToStory(storyId, { type: 'plans', storyId }, 'dm');
    }
    const out: PlanCombatStartDto = { plan: planDto(plan), ...r };
    res.json(out);
  } finally {
    starting.delete(key);
  }
});

storyToolsRouter.delete('/plans/:id', async (req, res) => {
  const p = await loadPlan(req);
  await prisma.sessionPlan.delete({ where: { id: p.id } });
  publishToStory(p.storyId, { type: 'plans', storyId: p.storyId }, 'dm');
  res.status(204).end();
});

// ---------------------------------------------------------------- Chronik

storyToolsRouter.get('/stories/:storyId/chronicle', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const [posts, quests, encounters, calendar, events] = await Promise.all([
    prisma.boardPost.findMany({ where: { storyId, category: 'sessions', deletedAt: null }, select: { id: true, title: true, body: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 }),
    prisma.quest.findMany({ where: { storyId, status: 'done', draft: false, ...(dm ? {} : { public: true, offerCharacterId: null }) }, select: { id: true, title: true, reward: true, updatedAt: true, doneYear: true, doneMonth: true, doneDay: true } }),
    prisma.encounter.findMany({ where: { storyId, ended: true }, select: { id: true, name: true, round: true, updatedAt: true } }),
    prisma.storyCalendar.findUnique({ where: { storyId }, select: { year: true, month: true, day: true } }),
    prisma.calendarEvent.findMany({ where: { storyId, yearly: false, ...(dm ? {} : { public: true }) }, select: { id: true, title: true, description: true, year: true, month: true, day: true, createdAt: true } }),
  ]);
  // nur Ereignisse bis heute (Datum der Spielwelt); ohne Kalender alle
  const past = (e: { year: number; month: number; day: number }) => !calendar || (e.year - calendar.year || e.month - calendar.month || e.day - calendar.day) <= 0;
  const entries: ChronicleEntryDto[] = [
    ...posts.map((p) => ({ id: `s:${p.id}`, kind: 'session' as const, title: p.title || '—', text: p.body.slice(0, 400), at: p.createdAt.toISOString(), gameDate: null, link: `/board/${storyId}?post=${p.id}` })),
    ...quests.map((q) => ({ id: `q:${q.id}`, kind: 'quest' as const, title: q.title, text: q.reward, at: q.updatedAt.toISOString(), gameDate: q.doneYear !== null && q.doneMonth !== null && q.doneDay !== null ? { year: q.doneYear, month: q.doneMonth, day: q.doneDay } : null, link: `/board/${storyId}?tab=quests` })),
    ...encounters.map((e) => ({ id: `e:${e.id}`, kind: 'encounter' as const, title: e.name, text: '', at: e.updatedAt.toISOString(), gameDate: null, link: `/combat/${e.id}` })),
    ...events.filter(past).map((e) => ({ id: `c:${e.id}`, kind: 'event' as const, title: e.title, text: e.description, at: e.createdAt.toISOString(), gameDate: { year: e.year, month: e.month, day: e.day }, link: `/board/${storyId}?tab=calendar` })),
  ];
  // nach Spielwelt-Datum, wo bekannt, sonst nach realem Datum – neueste zuerst
  entries.sort((a, b) => (a.gameDate && b.gameDate ? b.gameDate.year - a.gameDate.year || b.gameDate.month - a.gameDate.month || b.gameDate.day - a.gameDate.day : 0) || b.at.localeCompare(a.at));
  res.json({ entries });
});
