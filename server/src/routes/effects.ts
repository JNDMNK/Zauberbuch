import { Router, type Request } from 'express';
import type { ActiveEffect } from '@prisma/client';
import { effectInputSchema, effectRestSchema, effectUpdateSchema, formatGameDate, isEditorRole, type CharacterEffectsDto, type EffectDto, type EffectRest } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishEffects, remainingHours, restEnds, untilData, untilOf } from '../lib/effects';
import { loadCalendar } from './calendar';

/** Laufende Effekte je Charakter: Spieler für eigene Bögen, der DM für alle seiner Geschichte (auch verdeckt) */
export const effectsRouter = Router();
effectsRouter.use(requireAuth);

const MAX_EFFECTS = 40;

async function loadChar(req: Request, id: string) {
  const c = await prisma.character.findUnique({ where: { id }, select: { id: true, name: true, userId: true, storyId: true, editors: { select: { userId: true } } } });
  const isDm = !!c?.storyId && (await storyRole(req.user!, c.storyId)) === 'dm';
  const canEdit = !!c && (c.userId === req.user!.id || c.editors.some((e) => e.userId === req.user!.id));
  if (!c || (!canEdit && !isDm && !isEditorRole(req.user!.role))) throw notFound('character_not_found', 'Character not found');
  return { c, isDm, canEdit };
}
type Ctx = Awaited<ReturnType<typeof loadChar>>;

/** Vom DM Eingetragenes beendet nur der DM – außer der Bogen gehört nicht mehr zu dieser Geschichte */
const canEnd = (e: ActiveEffect, x: Ctx) => x.isDm || (x.canEdit && (!e.byDm || e.storyId !== x.c.storyId));

async function dto(x: Ctx): Promise<CharacterEffectsDto> {
  const { c, isDm, canEdit } = x;
  const list = await prisma.activeEffect.findMany({ where: { characterId: c.id, endedAt: null, ...(isDm ? {} : { hidden: false }) }, orderBy: { createdAt: 'asc' } });
  const cal = c.storyId ? await loadCalendar(c.storyId) : null;
  const effects = list.map((e): EffectDto => {
    // Zeit läuft nur im Kalender der Geschichte, in der der Effekt entstand
    const timed = cal && e.storyId === c.storyId;
    const until = timed ? untilOf(e) : null;
    return {
      id: e.id,
      characterId: c.id,
      name: e.name,
      note: e.note,
      remaining: timed ? remainingHours(e, cal) : null,
      until: until ? formatGameDate(cal!.config, until) : null,
      untilHour: until?.hour ?? null,
      rest: e.rest as EffectRest,
      hidden: e.hidden,
      byDm: e.byDm,
      canEnd: canEnd(e, x),
    };
  });
  return { effects, canAdd: canEdit || isDm, isDm };
}

effectsRouter.get('/characters/:id', async (req, res) => {
  res.json(await dto(await loadChar(req, String(req.params.id))));
});

effectsRouter.post('/characters/:id', async (req, res) => {
  const x = await loadChar(req, String(req.params.id));
  if (!x.canEdit && !x.isDm) throw forbidden();
  const { hours, ...input } = validate(effectInputSchema, req.body);
  if (input.hidden && !x.isDm) throw forbidden();
  if (hours !== null && !x.c.storyId) throw badRequest('effect_needs_story', 'Time-limited effects need a story calendar');
  if ((await prisma.activeEffect.count({ where: { characterId: x.c.id, endedAt: null } })) >= MAX_EFFECTS) throw badRequest('too_many_effects', `At most ${MAX_EFFECTS} effects`);
  const until = hours !== null ? untilData(await loadCalendar(x.c.storyId!), hours) : {};
  const e = await prisma.activeEffect.create({ data: { ...input, ...until, characterId: x.c.id, storyId: x.c.storyId, byDm: x.isDm && !x.canEdit } });
  await publishEffects({ ...e, character: x.c });
  res.status(201).json(await dto(x));
});

/** Rast im Bogen: beendet die daran gebundenen Effekte */
effectsRouter.post('/characters/:id/rest', async (req, res) => {
  const x = await loadChar(req, String(req.params.id));
  if (!x.canEdit) throw forbidden();
  const { kind } = validate(effectRestSchema, req.body);
  const ended = await restEnds({ characterId: x.c.id }, kind, req.user!.id);
  // von verdeckten Effekten erfährt der Spieler nichts
  res.json({ ended: ended.filter((e) => x.isDm || !e.hidden).map((e) => e.name) });
});

async function loadEffect(req: Request) {
  const e = await prisma.activeEffect.findUnique({ where: { id: String(req.params.id) } });
  if (!e || e.endedAt) throw notFound();
  const x = await loadChar(req, e.characterId);
  if (e.hidden && !x.isDm) throw notFound();
  return { e, x };
}

/** verdeckten Effekt aufdecken bzw. verbergen (DM) */
effectsRouter.put('/:id', async (req, res) => {
  const { e, x } = await loadEffect(req);
  if (!x.isDm) throw forbidden();
  const { hidden } = validate(effectUpdateSchema, req.body);
  await prisma.activeEffect.update({ where: { id: e.id }, data: { hidden } });
  // beide Seiten laden nach: beim Verbergen muss er beim Spieler verschwinden
  await publishEffects({ ...e, hidden: false, character: x.c });
  res.json(await dto(x));
});

effectsRouter.delete('/:id', async (req, res) => {
  const { e, x } = await loadEffect(req);
  if (!canEnd(e, x)) throw forbidden('effect_dm_only', 'Only the Dungeon Master can end this effect');
  await prisma.activeEffect.delete({ where: { id: e.id } });
  await publishEffects({ ...e, character: x.c });
  res.json(await dto(x));
});
