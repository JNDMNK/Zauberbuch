import { randomInt } from 'node:crypto';
import { Router, type Request } from 'express';
import type { RollRequest } from '@prisma/client';
import {
  ABILITIES,
  SKILL_KEYS,
  characterSheetSchema,
  passivePerception,
  rollRequestInputSchema,
  rollRequestRollSchema,
  savingThrowBonus,
  skillBonus,
  type Ability,
  type CharacterSheet,
  type RollCandidateDto,
  type RollRequestDto,
  type SkillKey,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers, showRollOnDisplay } from '../lib/events';
import { logCombat } from '../lib/combatLog';

/**
 * Gruppenwurf: Fertigkeitsprobe oder Rettungswurf für ausgewählte Charaktere. Spieler würfeln (Server: W20 + Bonus aus
 * dem Bogen) oder tragen ein selbst gewürfeltes Ergebnis ein. Pro Geschichte ist höchstens ein Gruppenwurf offen.
 */
export const rollRequestsRouter = Router();
rollRequestsRouter.use(requireAuth);

type Entry = { characterId: string; name: string; roll: number | null; bonus: number | null; total: number | null; manual: boolean; success: boolean | null };

const parseSheet = (raw: string): CharacterSheet => {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
};
const entriesOf = (r: RollRequest): Entry[] => {
  try {
    return JSON.parse(r.entries) as Entry[];
  } catch {
    return [];
  }
};

async function access(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  return { dm: role === 'dm', archived: story.archived };
}

/** Charaktere, für die der Benutzer würfeln darf (eigene oder als Mitbearbeiter) */
async function ownCharacterIds(userId: string, ids: string[]) {
  const list = await prisma.character.findMany({ where: { id: { in: ids }, OR: [{ userId }, { editors: { some: { userId } } }] }, select: { id: true } });
  return new Set(list.map((c) => c.id));
}

async function toDto(r: RollRequest, req: Request, dm: boolean): Promise<RollRequestDto> {
  const entries = entriesOf(r);
  const mine = dm ? new Set<string>() : await ownCharacterIds(req.user!.id, entries.map((e) => e.characterId));
  const secret = r.hidden && !dm;
  return {
    id: r.id,
    storyId: r.storyId,
    kind: r.kind as RollRequestDto['kind'],
    skill: r.skill,
    ability: r.ability,
    dc: secret ? null : r.dc,
    label: r.label,
    hidden: r.hidden,
    open: r.open,
    createdAt: r.createdAt.toISOString(),
    entries: entries
      // verdeckt: Spieler sehen nur die eigenen Charaktere
      .filter((e) => !secret || mine.has(e.characterId))
      .map((e) => ({ ...e, success: secret ? null : e.success, canRoll: r.open && e.total === null && (dm || mine.has(e.characterId)) })),
  };
}

const bonusFor = (sheet: CharacterSheet, r: Pick<RollRequest, 'kind' | 'skill' | 'ability'>) =>
  r.kind === 'check' && r.skill ? skillBonus(sheet, r.skill as SkillKey) : r.ability ? (r.kind === 'save' ? savingThrowBonus(sheet, r.ability as Ability) : savingThrowBonus({ ...sheet, savingThrows: { ...sheet.savingThrows, [r.ability]: false } }, r.ability as Ability)) : 0;

/** aktueller (offener oder zuletzt geschlossener) Gruppenwurf; für den DM zusätzlich die Charaktere mit Boni */
rollRequestsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const { dm } = await access(req, storyId);
  const r = await prisma.rollRequest.findFirst({ where: { storyId, purpose: '' }, orderBy: { createdAt: 'desc' } });
  let candidates: RollCandidateDto[] = [];
  if (dm) {
    const chars = await prisma.character.findMany({ where: { storyId }, select: { id: true, name: true, data: true }, orderBy: { name: 'asc' } });
    candidates = chars.map((c) => {
      const sheet = parseSheet(c.data);
      return {
        id: c.id,
        name: sheet.identity.name || c.name,
        skills: Object.fromEntries(SKILL_KEYS.map((k) => [k, skillBonus(sheet, k)])),
        saves: Object.fromEntries(ABILITIES.map((a) => [a, savingThrowBonus(sheet, a)])),
        passivePerception: passivePerception(sheet),
      };
    });
  }
  res.json({ request: r ? await toDto(r, req, dm) : null, candidates, canManage: dm });
});

rollRequestsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const { dm, archived } = await access(req, storyId);
  if (!dm) throw forbidden();
  if (archived) throw conflict('story_archived', 'Story is archived');
  const input = validate(rollRequestInputSchema, req.body);
  const chars = await prisma.character.findMany({ where: { storyId, id: { in: input.characterIds } }, select: { id: true, name: true, data: true } });
  if (!chars.length) throw notFound();
  await prisma.rollRequest.updateMany({ where: { storyId, open: true, purpose: '' }, data: { open: false } });
  const entries: Entry[] = chars.map((c) => ({ characterId: c.id, name: parseSheet(c.data).identity.name || c.name, roll: null, bonus: null, total: null, manual: false, success: null }));
  const r = await prisma.rollRequest.create({
    data: { storyId, kind: input.kind, skill: input.kind === 'check' ? input.skill : null, ability: input.kind === 'check' && input.skill ? null : input.ability, dc: input.dc, label: input.label, hidden: input.hidden, entries: JSON.stringify(entries) },
  });
  publishToStory(storyId, { type: 'roll_request', storyId, requestId: r.id });
  res.status(201).json({ request: await toDto(r, req, true) });
});

/** einzelner Gruppenwurf (z. B. für die Aufforderung bei den Spielern) */
rollRequestsRouter.get('/:id', async (req, res) => {
  const r = await prisma.rollRequest.findUnique({ where: { id: String(req.params.id) } });
  if (!r) throw notFound();
  const { dm } = await access(req, r.storyId);
  res.json({ request: await toDto(r, req, dm), canManage: dm });
});

/** Konzentrationswurf für einen Charakter anfordern (nach Schaden im Kampf); läuft neben einem offenen Gruppenwurf */
export async function requestConcentration(storyId: string, encounterId: string, characterId: string, name: string, dc: number, note: string) {
  // ein noch offener Konzentrationswurf desselben Charakters wird ersetzt (z. B. mehrere Treffer hintereinander)
  const open = await prisma.rollRequest.findMany({ where: { storyId, open: true, purpose: `concentration:${encounterId}` } });
  for (const o of open) if (entriesOf(o).some((e) => e.characterId === characterId)) await prisma.rollRequest.update({ where: { id: o.id }, data: { open: false } });
  const entries: Entry[] = [{ characterId, name, roll: null, bonus: null, total: null, manual: false, success: null }];
  const r = await prisma.rollRequest.create({
    data: { storyId, kind: 'save', ability: 'con', dc, label: note ? `Konzentration: ${note}` : 'Konzentration', entries: JSON.stringify(entries), purpose: `concentration:${encounterId}` },
  });
  publishToStory(storyId, { type: 'roll_request', storyId, requestId: r.id });
  return r.id;
}

/** Rettungswurf nach einer Falle für einen Charakter anfordern */
export async function requestTrapSave(storyId: string, characterId: string, ability: string, dc: number, label: string) {
  const ch = await prisma.character.findUnique({ where: { id: characterId }, select: { name: true, data: true, storyId: true } });
  if (!ch || ch.storyId !== storyId) return;
  const entries: Entry[] = [{ characterId, name: parseSheet(ch.data).identity.name || ch.name, roll: null, bonus: null, total: null, manual: false, success: null }];
  const r = await prisma.rollRequest.create({ data: { storyId, kind: 'save', ability, dc, label: label ? `Falle: ${label}` : 'Falle', entries: JSON.stringify(entries), purpose: 'trap' } });
  publishToStory(storyId, { type: 'roll_request', storyId, requestId: r.id });
}

/** Konzentrationswurf misslungen: Konzentration im Bogen beenden und protokollieren; geschafft: nur protokollieren */
async function finishConcentration(r: RollRequest, entry: Entry) {
  const encounterId = r.purpose.slice('concentration:'.length);
  const note = r.label.replace(/^Konzentration:?\s*/, '');
  await logCombat(encounterId, 'concentration_save', { name: entry.name, total: entry.total ?? undefined, dc: r.dc, success: !!entry.success, note });
  if (entry.success) return;
  const ch = await prisma.character.findUnique({ where: { id: entry.characterId }, include: { editors: { select: { userId: true } } } });
  if (!ch) return;
  const sheet = parseSheet(ch.data);
  if (sheet.spellcasting.concentration) {
    sheet.spellcasting.concentration = null;
    await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(sheet) } });
    publishToUsers([ch.userId, ...ch.editors.map((x) => x.userId)], { type: 'character', characterId: ch.id });
  }
  await logCombat(encounterId, 'concentration_lost', { name: entry.name, note });
  publishToStory(r.storyId, { type: 'combat', storyId: r.storyId, encounterId });
}

rollRequestsRouter.post('/:id/roll', async (req, res) => {
  const r = await prisma.rollRequest.findUnique({ where: { id: String(req.params.id) } });
  if (!r) throw notFound();
  const { dm } = await access(req, r.storyId);
  if (!r.open) throw conflict('roll_request_closed', 'Roll request is closed');
  const { characterId, total } = validate(rollRequestRollSchema, req.body);
  const entries = entriesOf(r);
  const entry = entries.find((e) => e.characterId === characterId);
  if (!entry) throw notFound();
  if (entry.total !== null) throw conflict('already_rolled', 'Already rolled');
  if (!dm && !(await ownCharacterIds(req.user!.id, [characterId])).has(characterId)) throw forbidden();
  if (total !== undefined) Object.assign(entry, { roll: null, bonus: null, total, manual: true });
  else {
    const ch = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } });
    const bonus = ch ? bonusFor(parseSheet(ch.data), r) : 0;
    const roll = randomInt(1, 21);
    Object.assign(entry, { roll, bonus, total: roll + bonus, manual: false });
  }
  entry.success = r.dc !== null ? entry.total! >= r.dc : null;
  const done = entries.every((e) => e.total !== null);
  const updated = await prisma.rollRequest.update({ where: { id: r.id }, data: { entries: JSON.stringify(entries), ...(r.purpose && done ? { open: false } : {}) } });
  if (r.purpose.startsWith('concentration:')) await finishConcentration(r, entry);
  publishToStory(r.storyId, { type: 'roll_request', storyId: r.storyId, requestId: r.id });
  // offen gewürfelt: kurz groß auf der Tisch-Anzeige
  if (!r.hidden && entry.roll !== null)
    void showRollOnDisplay(r.storyId, { id: `rr${Date.now()}`, name: entry.name, label: r.label || '', expression: `1W20 ${entry.bonus! >= 0 ? '+' : '−'} ${Math.abs(entry.bonus!)}`, mode: 'normal', dice: [{ sides: 20, value: entry.roll }], total: entry.total!, success: entry.success });
  res.json({ request: await toDto(updated, req, dm), done });
});

/** abschließen (DM) */
rollRequestsRouter.delete('/:id', async (req, res) => {
  const r = await prisma.rollRequest.findUnique({ where: { id: String(req.params.id) } });
  if (!r) throw notFound();
  const { dm } = await access(req, r.storyId);
  if (!dm) throw forbidden();
  const updated = await prisma.rollRequest.update({ where: { id: r.id }, data: { open: false } });
  publishToStory(r.storyId, { type: 'roll_request', storyId: r.storyId, requestId: r.id });
  res.json({ request: await toDto(updated, req, true) });
});
