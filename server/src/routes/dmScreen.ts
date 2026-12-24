import { Router } from 'express';
import { characterSheetSchema, passivePerception, skillBonus, spellSaveDc, type CharacterSheet, type DmScreenDto } from '@zauberbuch/shared';
import { remainingHours } from '../lib/effects';
import { loadCalendar } from './calendar';
import { prisma } from '../lib/prisma';
import { forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';

/** DM-Bildschirm: passive Werte, LP und Sinne aller Charaktere einer Geschichte auf einen Blick */
export const dmScreenRouter = Router();
dmScreenRouter.use(requireAuth);

const parse = (raw: string): CharacterSheet => {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
};

dmScreenRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, name: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (role !== 'dm') throw forbidden();
  const chars = await prisma.character.findMany({ where: { storyId }, include: { user: { select: { username: true } }, effects: { where: { endedAt: null }, orderBy: { createdAt: 'asc' } } }, orderBy: { name: 'asc' } });
  const cal = await loadCalendar(storyId);
  const characters = chars.map((c) => {
    const s = parse(c.data);
    const ws = s.wildShape.active;
    const darkvision = s.combat.darkvision || Number(/(\d+)\s*m/i.exec(/dunkelsicht[^\n]*|darkvision[^\n]*/i.exec(`${s.features.senses}\n${s.features.racialTraits}`)?.[0] ?? '')?.[1] ?? 0);
    return {
      id: c.id,
      name: s.identity.name || c.name,
      owner: c.user.username,
      classLevel: s.identity.classLevel,
      level: s.identity.level,
      ac: ws ? String(s.wildShape.ac) : s.combat.ac,
      hpCurrent: ws ? s.wildShape.hpCurrent : s.combat.hpCurrent,
      hpMax: ws ? s.wildShape.hpMax : s.combat.hpMax,
      hpTemp: s.combat.hpTemp,
      speed: ws ? s.wildShape.speed : s.combat.speed,
      passivePerception: passivePerception(s),
      passiveInsight: 10 + skillBonus(s, 'insight'),
      passiveInvestigation: 10 + skillBonus(s, 'investigation'),
      spellSaveDc: spellSaveDc(s),
      darkvision,
      languages: s.proficiencies.languages.split(/[,\n;]/).map((x) => x.trim()).filter(Boolean).join(', '),
      inspiration: s.inspiration,
      concentration: s.spellcasting.concentration?.name || null,
      wildShape: ws ? s.wildShape.form || '—' : null,
      effects: c.effects.map((e) => ({ id: e.id, name: e.name, note: e.note, remaining: e.storyId === storyId ? remainingHours(e, cal) : null, hidden: e.hidden })),
      deathSaves: !ws && s.combat.hpMax > 0 && s.combat.hpCurrent <= 0 ? { successes: s.combat.deathSuccesses, failures: s.combat.deathFailures } : null,
    };
  });
  const enc = await prisma.encounter.findFirst({ where: { storyId, ended: false }, orderBy: { updatedAt: 'desc' }, include: { combatants: { select: { id: true, name: true, kind: true, characterId: true } } } });
  let encounter: DmScreenDto['encounter'] = null;
  if (enc) {
    const turn = enc.combatants.find((x) => x.id === enc.turnCombatantId);
    const turnName = turn ? (turn.characterId ? (characters.find((c) => c.id === turn.characterId)?.name ?? turn.name) : turn.name) : null;
    encounter = { id: enc.id, name: enc.name, round: enc.round, turn: turnName };
  }
  const out: DmScreenDto = { storyId, storyName: story.name, characters, encounter };
  res.json(out);
});
