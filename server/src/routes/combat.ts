import { randomInt } from 'node:crypto';
import { Router, type Request } from 'express';
import type { Character, CombatLog, Combatant, Encounter, Prisma, Story, User } from '@prisma/client';
import {
  concentrationDc,
  boardSearchText,
  combatNoteSchema,
  xpAwardSchema,
  combatPublishSchema,
  type CombatLogDto,
  monsterStatsSchema,
  rollInitiativeSchema,
  type InitiativeRoll,
  normalizeConditions,
  tickConditions,
  type CombatNotice,
  type ConditionEntry,
  MAX_COMBATANTS,
  addCharactersSchema,
  addMonsterSchema,
  characterSheetSchema,
  combatantUpdateSchema,
  compareByInitiative,
  encounterInputSchema,
  encounterUpdateSchema,
  healthStatus,
  hpDeltaSchema,
  isEditorRole,
  turnSchema,
  type CharacterSheet,
  type CharacterSummaryDto,
  type CombatantDto,
  type Condition,
  type DamageType,
  type EncounterDto,
  type EncounterSummaryDto,
  applyDeathSave,
  deathSaveSchema,
  lootSchema,
  speedMeters,
} from '@zauberbuch/shared';
import { distributeLoot } from './party';
import { removeEncounterTokens, syncEncounterTokens } from '../lib/mapCombat';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole, visibleStoryWhere } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { logCombat, logHpChange } from '../lib/combatLog';
import { notifyUsers } from '../lib/notifications';

/**
 * Kampfhilfe je Geschichte.
 * - Admin und Dungeon Master legen Kämpfe an und pflegen sie.
 * - Mitspieler der Geschichte sehen den Kampf nur lesend; bei verdeckten Monstern liefert der Server
 *   statt RK/LP nur einen groben Zustand.
 * - Werte der Spielercharaktere kommen live aus den Charakterbögen und werden hier nie geschrieben.
 */
export const combatRouter = Router();
combatRouter.use(requireAuth);

/** DM-Rechte und Geschichte des Kampfes der aktuellen Anfrage (gesetzt von loadEncounter) */
const encDm = new WeakMap<Request, boolean>();
const encStory = new WeakMap<Request, string>();

/** Nach jeder erfolgreichen Änderung: alle in der Geschichte des Kampfs live informieren */
combatRouter.use((req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => {
      const storyId = encStory.get(req);
      if (res.statusCode < 400 && storyId) publishToStory(storyId, { type: 'combat', storyId });
    });
  }
  next();
});
const isDm = (req: Request) => encDm.get(req) === true;

type CombatantWithCharacter = Combatant & { character: (Character & { user: Pick<User, 'id' | 'username'> }) | null; template?: { stats: string } | null };
type EncounterFull = Encounter & { story: Pick<Story, 'name'>; combatants: CombatantWithCharacter[] };

const fullInclude = {
  story: { select: { name: true } },
  combatants: { include: { character: { include: { user: { select: { id: true, username: true } } } }, template: { select: { stats: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.EncounterInclude;

function parseSheet(raw: string): CharacterSheet {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
}

function parseConditions(raw: string): ConditionEntry[] {
  try {
    return normalizeConditions(JSON.parse(raw));
  } catch {
    return [];
  }
}

function monsterSpeed(stats: string | undefined): number | null {
  if (!stats) return null;
  try {
    return speedMeters(monsterStatsSchema.parse(JSON.parse(stats)).speed);
  } catch {
    return null;
  }
}

function toCombatantDto(req: Request, c: CombatantWithCharacter): CombatantDto {
  const conditionDetails = parseConditions(c.conditions);
  const conditions = conditionDetails.map((x) => x.condition);
  if (c.kind === 'character' && c.character) {
    const sheet = parseSheet(c.character.data);
    // Konzentration aus dem Charakterbogen (dort beim Wirken gesetzt) wie einen Zustand zeigen
    const conc = sheet.spellcasting.concentration;
    if (conc?.name && !conditions.includes('concentrating')) {
      conditionDetails.push({ condition: 'concentrating', rounds: null, note: conc.name.slice(0, 80) });
      conditions.push('concentrating');
    }
    const own = c.character.userId === req.user!.id;
    return {
      id: c.id,
      kind: 'character',
      name: sheet.identity.name || c.character.name || '—',
      initiative: c.initiative,
      initiativeBonus: null,
      cr: null,
      level: sheet.identity.level || null,
      inspiration: sheet.inspiration,
      deathSaves: { successes: sheet.combat.deathSuccesses, failures: sheet.combat.deathFailures },
      canDeathSave: own || isDm(req),
      ac: sheet.combat.ac || null,
      hpCurrent: sheet.combat.hpCurrent,
      hpMax: sheet.combat.hpMax,
      hpTemp: sheet.combat.hpTemp || null,
      status: healthStatus(sheet.combat.hpCurrent, sheet.combat.hpMax),
      hideStats: false,
      conditions,
      conditionDetails,
      owner: c.character.user.username,
      // Bogen öffnen: Besitzer, Moderator/Admin oder DM, wenn der Bogen dieser Geschichte zugeordnet ist
      characterId: own || isEditorRole(req.user!.role) || (isDm(req) && c.character.storyId === encStory.get(req)) ? c.character.id : null,
      attack: null,
      description: null,
      damage: null,
      templateId: null,
      speed: speedMeters(sheet.combat.speed),
    };
  }
  const hidden = c.hideStats && !isDm(req);
  return {
    id: c.id,
    kind: c.kind === 'ally' ? 'ally' : 'monster',
    name: c.name,
    initiative: c.initiative,
    initiativeBonus: isDm(req) ? c.initiativeBonus : null,
    cr: isDm(req) ? c.cr || null : null,
    level: null,
    inspiration: false,
    deathSaves: null,
    canDeathSave: false,
    ac: hidden || c.ac === null ? null : String(c.ac),
    hpCurrent: hidden ? null : c.hpCurrent,
    hpMax: hidden ? null : c.hpMax,
    hpTemp: null,
    status: healthStatus(c.hpCurrent, c.hpMax),
    hideStats: c.hideStats,
    conditions,
    conditionDetails,
    owner: null,
    characterId: null,
    // DM-Notizen: Spieler erhalten sie nie
    attack: isDm(req) ? c.attack : null,
    description: isDm(req) ? c.description : null,
    damage: isDm(req) && c.damageDice && c.damageType ? { dice: c.damageDice, type: c.damageType as DamageType } : null,
    templateId: isDm(req) ? c.templateId : null,
    speed: isDm(req) ? monsterSpeed(c.template?.stats) : null,
  };
}

function toSummary(e: Encounter & { story: Pick<Story, 'name'>; _count?: { combatants: number }; combatants?: unknown[] }): EncounterSummaryDto {
  return {
    id: e.id,
    storyId: e.storyId,
    storyName: e.story.name,
    name: e.name,
    round: e.round,
    ended: e.ended,
    combatantCount: e._count?.combatants ?? e.combatants?.length ?? 0,
    updatedAt: e.updatedAt.toISOString(),
  };
}

function toEncounterDto(req: Request, e: EncounterFull): EncounterDto {
  return {
    ...toSummary(e),
    turnCombatantId: e.turnCombatantId,
    mapId: e.mapId,
    combatants: e.combatants.map((c) => toCombatantDto(req, c)),
    canManage: isDm(req),
  };
}

/** Kampf für die Tisch-Anzeige: Sicht eines unbeteiligten Spielers (keine DM-Werte, keine Bogen-Links) */
export async function displayEncounterDto(id: string, storyId: string): Promise<EncounterDto | null> {
  const e = await prisma.encounter.findFirst({ where: { id, storyId }, include: fullInclude });
  if (!e) return null;
  const viewer = { user: { id: '', role: 'user' } } as unknown as Request;
  return { ...toEncounterDto(viewer, e), canManage: false };
}

/** Geschichten, deren Kämpfe der Benutzer sehen darf */
function storyFilter(req: Request): Prisma.StoryWhereInput {
  return visibleStoryWhere(req.user!);
}

/** Kampf laden; die Rolle in seiner Geschichte bestimmt die Rechte (manage = Dungeon Master) */
async function loadEncounter(req: Request, id: string, opts: { manage?: boolean } = {}): Promise<EncounterFull> {
  const e = await prisma.encounter.findFirst({ where: { id, story: storyFilter(req) }, include: fullInclude });
  if (!e) throw notFound();
  const role = await storyRole(req.user!, e.storyId);
  if (!role) throw notFound();
  encDm.set(req, role === 'dm');
  encStory.set(req, e.storyId);
  if (opts.manage && role !== 'dm') throw forbidden();
  return e;
}

async function sendEncounter(req: Request, res: import('express').Response, id: string, notices: CombatNotice[] = []) {
  res.json({ encounter: toEncounterDto(req, await loadEncounter(req, id)), notices });
}

const safeJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

/** Fairer W20 (kryptografischer Zufall wie im Würfelverlauf) */
const rollD20 = () => randomInt(1, 21);
const clampInitiative = (n: number) => Math.max(-20, Math.min(99, n));

const touch = (id: string) => prisma.encounter.update({ where: { id }, data: { updatedAt: new Date() } });

async function loadCombatant(req: Request, id: string) {
  const c = await prisma.combatant.findUnique({ where: { id } });
  if (!c) throw notFound();
  await loadEncounter(req, c.encounterId, { manage: true });
  return c;
}

// ---------------------------------------------------------------- Kämpfe

combatRouter.get('/encounters', async (req, res) => {
  const storyId = typeof req.query.storyId === 'string' && req.query.storyId ? req.query.storyId : undefined;
  const list = await prisma.encounter.findMany({
    where: { story: storyFilter(req), ...(storyId ? { storyId } : {}) },
    include: { story: { select: { name: true } }, _count: { select: { combatants: true } } },
    orderBy: [{ ended: 'asc' }, { updatedAt: 'desc' }],
  });
  res.json({ encounters: list.map(toSummary) });
});

/** Anzahl laufender Kämpfe (Markierung im Menü) */
combatRouter.get('/active', async (req, res) => {
  const count = await prisma.encounter.count({ where: { ended: false, story: storyFilter(req) } });
  res.json({ count });
});

combatRouter.post('/encounters', async (req, res) => {
  const input = validate(encounterInputSchema, req.body);
  const story = await prisma.story.findUnique({ where: { id: input.storyId } });
  if (!story) throw badRequest('story_not_found', 'Story not found');
  if ((await storyRole(req.user!, story.id)) !== 'dm') throw forbidden();
  const e = await prisma.encounter.create({ data: { storyId: story.id, name: input.name } });
  encStory.set(req, story.id);
  res.status(201);
  await sendEncounter(req, res, e.id);
});

combatRouter.get('/encounters/:id', async (req, res) => {
  await sendEncounter(req, res, String(req.params.id));
});

combatRouter.patch('/encounters/:id', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const input = validate(encounterUpdateSchema, req.body);
  if (input.turnCombatantId && !e.combatants.some((c) => c.id === input.turnCombatantId)) throw badRequest('invalid_combatant', 'Unknown combatant');
  if (input.mapId && !(await prisma.storyMap.findFirst({ where: { id: input.mapId, storyId: e.storyId } }))) throw badRequest('map_not_found', 'Map not found');
  // Karte gewechselt oder gelöst: Figuren dieses Kampfs von der bisherigen Karte nehmen
  if (input.mapId !== undefined && e.mapId && e.mapId !== input.mapId) await removeEncounterTokens(e.mapId, e.id);
  await prisma.encounter.update({ where: { id: e.id }, data: input });
  if (input.mapId) await syncEncounterTokens(e.id);
  if (input.ended !== undefined && input.ended !== e.ended) await logCombat(e.id, input.ended ? 'end' : 'resume', {}, { round: e.round });
  await sendEncounter(req, res, e.id);
});

combatRouter.delete('/encounters/:id', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  if (e.mapId) await removeEncounterTokens(e.mapId, e.id);
  await prisma.encounter.delete({ where: { id: e.id } });
  res.status(204).end();
});

/** Nächster/vorheriger Zug in Initiative-Reihenfolge; besiegte Monster werden übersprungen */
combatRouter.post('/encounters/:id/turn', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { direction } = validate(turnSchema, req.body);
  const order = e.combatants
    .map((c) => ({ c, dto: toCombatantDto(req, c) }))
    .sort((a, b) => compareByInitiative(a.dto, b.dto));
  const eligible = order.filter(({ c, dto }) => !(c.kind !== 'character' && dto.status === 'down'));
  if (eligible.length === 0) throw badRequest('no_combatants', 'No active combatants');

  let round = e.round;
  const notices: CombatNotice[] = [];
  const pos = order.findIndex(({ c }) => c.id === e.turnCombatantId);
  let next: string;
  if (pos === -1) {
    // Noch kein Zug (oder Teilnehmer entfernt): vorwärts beim Ersten beginnen, rückwärts beim Letzten
    next = (direction === 1 ? eligible[0] : eligible[eligible.length - 1]).c.id;
  } else {
    // Ausgehend von der Position in der Gesamtreihenfolge den nächsten aktiven Teilnehmer suchen;
    // beim Umlauf beginnt eine neue Runde (rückwärts: vorherige Runde)
    const n = order.length;
    let k = pos;
    for (let step = 0; step < n; step++) {
      k += direction;
      if (k >= n) {
        k = 0;
        round++;
      } else if (k < 0) {
        k = n - 1;
        round = Math.max(1, round - 1);
      }
      if (eligible.includes(order[k])) break;
    }
    next = order[k].c.id;
    // Vorwärts endet der Zug des bisherigen Teilnehmers: Dauer seiner Zustände läuft ab
    if (direction === 1) {
      const ended = order[pos];
      const { kept, expired } = tickConditions(parseConditions(ended.c.conditions));
      if (kept.length + expired.length > 0) await prisma.combatant.update({ where: { id: ended.c.id }, data: { conditions: JSON.stringify(kept) } });
      for (const x of expired) notices.push({ type: 'expired', name: ended.dto.name, condition: x.condition, note: x.note });
    }
  }
  await prisma.encounter.update({ where: { id: e.id }, data: { turnCombatantId: next, round } });
  for (const n of notices) if (n.type === 'expired') await logCombat(e.id, 'expired', { name: n.name, condition: n.condition, note: n.note }, { round });
  await logCombat(e.id, 'turn', { name: order.find((o) => o.c.id === next)?.dto.name ?? '', back: direction === -1 }, { round });
  await sendEncounter(req, res, e.id, notices);
});

/** Initiative für Monster und verbündete NSCs würfeln (W20 + Bonus); Spieler würfeln selbst */
combatRouter.post('/encounters/:id/initiative', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { which } = validate(rollInitiativeSchema, req.body);
  const targets = e.combatants.filter((c) => c.kind !== 'character' && (which === 'all' || c.initiative === null));
  const rolls: InitiativeRoll[] = [];
  for (const c of targets) {
    const roll = rollD20();
    const total = clampInitiative(roll + c.initiativeBonus);
    await prisma.combatant.update({ where: { id: c.id }, data: { initiative: total } });
    rolls.push({ name: c.name, roll, bonus: c.initiativeBonus, total });
  }
  if (targets.length) {
    await touch(e.id);
    await logCombat(e.id, 'initiative', { rolls }, { round: e.round });
  }
  await sendEncounter(req, res, e.id, [{ type: 'initiative', rolls }]);
});

// ---------------------------------------------------------------- Teilnehmer

combatRouter.post('/encounters/:id/characters', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { characterIds } = validate(addCharactersSchema, req.body);
  const present = new Set(e.combatants.map((c) => c.characterId).filter(Boolean));
  const chars = await prisma.character.findMany({ where: { id: { in: [...new Set(characterIds)] } }, select: { id: true, name: true } });
  const toAdd = chars.filter((c) => !present.has(c.id));
  if (e.combatants.length + toAdd.length > MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
  await prisma.combatant.createMany({ data: toAdd.map((c) => ({ encounterId: e.id, kind: 'character', characterId: c.id, hideStats: false })) });
  if (toAdd.length) await logCombat(e.id, 'join', { names: toAdd.map((c) => c.name), character: true }, { round: e.round });
  await touch(e.id);
  await syncEncounterTokens(e.id);
  await sendEncounter(req, res, e.id);
});

combatRouter.post('/encounters/:id/monsters', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const input = validate(addMonsterSchema, req.body);
  if (e.combatants.length + input.count > MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
  // Verknüpfung mit der Vorlage (unbekannte ids werden ignoriert); „als Vorlage speichern“ legt sie zuerst an
  const tpl0 = input.templateId ? await prisma.monsterTemplate.findUnique({ where: { id: input.templateId }, select: { id: true, stats: true } }) : null;
  let templateId = tpl0 ? tpl0.id : null;
  const cr = input.cr || (tpl0 ? monsterStatsSchema.parse(safeJson(tpl0.stats)).cr : '');
  if (input.saveAsTemplate && !templateId) {
    const tpl = await prisma.monsterTemplate.create({
      data: { name: input.name, ac: input.ac, hp: input.hpMax, attack: input.attack, description: input.description, damageDice: input.damageDice, damageType: input.damageType, createdById: req.user!.id, updatedById: req.user!.id },
    });
    templateId = tpl.id;
  }
  // Initiative: fest vorgegeben, je Monster gewürfelt oder einmal für die Gruppe
  const rolls: InitiativeRoll[] = [];
  const groupRoll = rollD20();
  const names = Array.from({ length: input.count }, (_, i) => (input.count > 1 ? `${input.name} ${i + 1}` : input.name));
  const inits = names.map((name, i) => {
    if (input.initiative !== null || input.rollInitiative === 'none') return input.initiative;
    const roll = input.rollInitiative === 'group' ? groupRoll : rollD20();
    const total = clampInitiative(roll + input.initiativeBonus);
    if (input.rollInitiative === 'each' || i === 0) rolls.push({ name: input.rollInitiative === 'group' && input.count > 1 ? input.name : name, roll, bonus: input.initiativeBonus, total });
    return total;
  });
  await prisma.combatant.createMany({
    data: names.map((name, i) => ({
      encounterId: e.id,
      kind: input.allied ? 'ally' : 'monster',
      name,
      ac: input.ac,
      hpMax: input.hpMax,
      hpCurrent: input.hpMax,
      initiative: inits[i],
      initiativeBonus: input.initiativeBonus,
      cr: cr.slice(0, 10),
      hideStats: input.hideStats,
      attack: input.attack,
      description: input.description,
      damageDice: input.damageDice,
      damageType: input.damageType,
      templateId,
    })),
  });
  await logCombat(e.id, 'join', { names }, { round: e.round });
  if (rolls.length) await logCombat(e.id, 'initiative', { rolls }, { round: e.round });
  await touch(e.id);
  await syncEncounterTokens(e.id);
  await sendEncounter(req, res, e.id, rolls.length ? [{ type: 'initiative', rolls }] : []);
});

combatRouter.patch('/combatants/:id', async (req, res) => {
  const c = await loadCombatant(req, String(req.params.id));
  const input = validate(combatantUpdateSchema, req.body);
  const data: Prisma.CombatantUpdateInput = {};
  if (input.initiative !== undefined) data.initiative = input.initiative;
  if (input.conditions !== undefined) data.conditions = JSON.stringify(normalizeConditions(input.conditions));
  const monsterFields = ['name', 'ac', 'initiativeBonus', 'cr', 'hpMax', 'hpCurrent', 'hideStats', 'attack', 'description', 'damageDice', 'damageType'] as const;
  if (c.kind === 'character' && c.characterId && input.conditions !== undefined && !normalizeConditions(input.conditions).some((x) => x.condition === 'concentrating')) {
    // Entfernt der DM die (aus dem Bogen stammende) Konzentration, endet sie auch im Charakterbogen
    const ch = await prisma.character.findUnique({ where: { id: c.characterId }, select: { data: true } });
    const sheet = ch ? parseSheet(ch.data) : null;
    if (sheet?.spellcasting.concentration) {
      sheet.spellcasting.concentration = null;
      await prisma.character.update({ where: { id: c.characterId }, data: { data: JSON.stringify(sheet) } });
    }
  }
  if (c.kind === 'character') {
    // Werte aus dem Charakterbogen sind hier nur lesbar
    if (monsterFields.some((k) => input[k] !== undefined)) throw badRequest('character_read_only', 'Character values come from the character sheet');
  } else {
    if (input.name !== undefined) data.name = input.name;
    if (input.ac !== undefined) data.ac = input.ac;
    if (input.initiativeBonus !== undefined) data.initiativeBonus = input.initiativeBonus;
    if (input.cr !== undefined) data.cr = input.cr;
    if (input.hideStats !== undefined) data.hideStats = input.hideStats;
    if (input.attack !== undefined) data.attack = input.attack;
    if (input.description !== undefined) data.description = input.description;
    if (input.damageDice !== undefined || input.damageType !== undefined) {
      const dice = input.damageDice !== undefined ? input.damageDice : c.damageDice;
      const type = input.damageType !== undefined ? input.damageType : c.damageType;
      // nur vollständig (Würfel + Art) speichern, sonst beides leeren
      data.damageDice = dice && type ? dice : null;
      data.damageType = dice && type ? type : null;
    }
    const hpMax = input.hpMax ?? c.hpMax;
    if (input.hpMax !== undefined) data.hpMax = hpMax;
    if (input.hpCurrent !== undefined || input.hpMax !== undefined) data.hpCurrent = Math.min(input.hpCurrent ?? c.hpCurrent, hpMax);
  }
  await prisma.combatant.update({ where: { id: c.id }, data });
  if (input.conditions !== undefined) {
    const before = parseConditions(c.conditions);
    const after = normalizeConditions(input.conditions);
    const name = c.kind === 'character' && c.characterId ? (await prisma.character.findUnique({ where: { id: c.characterId }, select: { name: true } }))?.name ?? '' : c.name;
    for (const a of after) if (!before.some((b) => b.condition === a.condition)) await logCombat(c.encounterId, 'condition_on', { name, condition: a.condition, rounds: a.rounds, note: a.note });
    for (const b of before) if (!after.some((a) => a.condition === b.condition)) await logCombat(c.encounterId, 'condition_off', { name, condition: b.condition });
  }
  if (c.kind !== 'character' && data.hpCurrent !== undefined) await logHpChange(c.encounterId, input.name ?? c.name, c.hpCurrent, data.hpCurrent as number, { hidden: input.hideStats ?? c.hideStats });
  await touch(c.encounterId);
  await sendEncounter(req, res, c.encounterId);
});

/** Schaden/Heilung für Monster, begrenzt auf 0 … LP-Maximum */
combatRouter.post('/combatants/:id/hp', async (req, res) => {
  const c = await loadCombatant(req, String(req.params.id));
  if (c.kind === 'character') throw badRequest('character_read_only', 'Character values come from the character sheet');
  const { delta } = validate(hpDeltaSchema, req.body);
  const hpCurrent = Math.max(0, Math.min(c.hpMax, c.hpCurrent + delta));
  const data: Prisma.CombatantUpdateInput = { hpCurrent };
  const notices: CombatNotice[] = [];
  const list = parseConditions(c.conditions);
  const conc = list.find((x) => x.condition === 'concentrating');
  if (conc && delta < 0) {
    if (hpCurrent === 0) {
      // Bei 0 LP endet die Konzentration sofort
      data.conditions = JSON.stringify(list.filter((x) => x !== conc));
      notices.push({ type: 'concentrationLost', name: c.name, note: conc.note });
    } else notices.push({ type: 'concentrationCheck', name: c.name, dc: concentrationDc(delta), note: conc.note });
  }
  await prisma.combatant.update({ where: { id: c.id }, data });
  await logHpChange(c.encounterId, c.name, c.hpCurrent, hpCurrent, { hidden: c.hideStats });
  for (const n of notices) {
    if (n.type === 'concentrationCheck') await logCombat(c.encounterId, 'concentration_check', { name: n.name, dc: n.dc, note: n.note }, { hidden: c.hideStats });
    if (n.type === 'concentrationLost') await logCombat(c.encounterId, 'concentration_lost', { name: n.name, note: n.note });
  }
  await touch(c.encounterId);
  await sendEncounter(req, res, c.encounterId, notices);
});

/** Beute nach dem Kampf direkt in die Gruppenkasse (DM); steht im Protokoll und im Sitzungsbericht */
combatRouter.post('/encounters/:id/loot', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const loot = validate(lootSchema, req.body);
  const story = await prisma.story.findUniqueOrThrow({ where: { id: e.storyId }, select: { archived: true } });
  if (story.archived) throw badRequest('story_archived', 'Story is archived');
  const chars = e.combatants.filter((c) => c.kind === 'character' && c.characterId).map((c) => c.characterId!);
  const result = await distributeLoot(e.storyId, req.user!, loot, e.name.slice(0, 200), chars);
  const coins = Object.fromEntries(Object.entries(loot.coins).filter(([, v]) => v > 0));
  await logCombat(e.id, 'loot', { coins, coinsTo: result.coinsTo, items: result.items }, { round: e.round });
  await touch(e.id);
  await sendEncounter(req, res, e.id);
});

/** Todesrettungswurf eines Spielercharakters bei 0 TP: würfeln (Besitzer oder DM) oder Stand setzen (DM) */
combatRouter.post('/combatants/:id/death-save', async (req, res) => {
  const c = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { character: { include: { editors: { select: { userId: true } } } } } });
  if (!c) throw notFound();
  const e = await loadEncounter(req, c.encounterId);
  if (c.kind !== 'character' || !c.character) throw badRequest('death_save_character_only', 'Only player characters make death saves');
  const dm = isDm(req);
  const own = c.character.userId === req.user!.id || c.character.editors.some((x) => x.userId === req.user!.id);
  const input = validate(deathSaveSchema, req.body);
  if (!(dm || (own && input.action === 'roll'))) throw forbidden();
  const sheet = parseSheet(c.character.data);
  const name = sheet.identity.name || c.character.name || '—';
  const notices: CombatNotice[] = [];
  if (input.action === 'set') {
    sheet.combat.deathSuccesses = input.successes;
    sheet.combat.deathFailures = input.failures;
  } else {
    if (sheet.combat.deathFailures >= 3) throw badRequest('death_save_dead', 'The character is dead');
    if (sheet.combat.hpCurrent > 0) throw badRequest('death_save_not_down', 'Only at 0 hit points');
    const roll = randomInt(1, 21);
    const r = applyDeathSave(roll, sheet.combat.deathSuccesses, sheet.combat.deathFailures);
    sheet.combat.deathSuccesses = r.successes;
    sheet.combat.deathFailures = r.failures;
    if (r.revived) sheet.combat.hpCurrent = 1;
    notices.push({ type: 'deathSave', name, roll, result: r.result, successes: r.successes, failures: r.failures });
    // im Würfelverlauf der Geschichte (öffentlich) und im Protokoll
    await prisma.diceRoll.create({ data: { storyId: e.storyId, userId: req.user!.id, characterName: name, label: 'Todesrettungswurf', expression: '1W20', dice: JSON.stringify([{ sides: 20, value: roll }]), total: roll, visibility: 'public' } });
    publishToStory(e.storyId, { type: 'dice', storyId: e.storyId });
    await logCombat(e.id, 'death_save', { name, roll, result: r.result, successes: r.successes, failures: r.failures }, { round: e.round });
  }
  await prisma.character.update({ where: { id: c.character.id }, data: { data: JSON.stringify(sheet) } });
  publishToUsers([c.character.userId, ...c.character.editors.map((x) => x.userId)], { type: 'character', characterId: c.character.id });
  await touch(e.id);
  await sendEncounter(req, res, e.id, notices);
});

combatRouter.delete('/combatants/:id', async (req, res) => {
  const c = await loadCombatant(req, String(req.params.id));
  await prisma.combatant.delete({ where: { id: c.id } });
  const leftName = c.kind === 'character' && c.characterId ? (await prisma.character.findUnique({ where: { id: c.characterId }, select: { name: true } }))?.name ?? '' : c.name;
  await logCombat(c.encounterId, 'leave', { name: leftName });
  await prisma.encounter.updateMany({ where: { id: c.encounterId, turnCombatantId: c.id }, data: { turnCombatantId: null } });
  await touch(c.encounterId);
  await syncEncounterTokens(c.encounterId);
  await sendEncounter(req, res, c.encounterId);
});

// ---------------------------------------------------------------- Protokoll

const logDto = (l: CombatLog, dm: boolean): CombatLogDto => {
  let data: CombatLogDto['data'] = {};
  try {
    data = JSON.parse(l.data);
  } catch {
    /* leer */
  }
  // verdeckte Monster: Spieler sehen „getroffen“, aber keine Zahlen
  if (l.hidden && !dm) data = { ...data, amount: null, from: null, to: null, dc: null };
  return { id: l.id, round: l.round, kind: l.kind as CombatLogDto['kind'], data, hidden: l.hidden, createdAt: l.createdAt.toISOString() };
};

/** Protokoll samt Würfen der Geschichte während des Kampfes (verdeckte Würfe nur für DMs bzw. die Würfelnden) */
combatRouter.get('/encounters/:id/log', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id));
  const dm = isDm(req);
  const [entries, rolls] = await Promise.all([
    prisma.combatLog.findMany({ where: { encounterId: e.id }, orderBy: { createdAt: 'asc' }, take: 2000 }),
    prisma.diceRoll.findMany({
      where: { storyId: e.storyId, createdAt: { gte: e.createdAt, ...(e.ended ? { lte: e.updatedAt } : {}) }, ...(dm ? {} : { OR: [{ visibility: 'public' }, { userId: req.user!.id }] }) },
      include: { user: { select: { username: true } } },
      orderBy: { createdAt: 'asc' },
      take: 500,
    }),
  ]);
  res.json({
    entries: entries.map((l) => logDto(l, dm)),
    rolls: rolls.map((r) => ({ id: r.id, user: r.user.username, characterName: r.characterName, label: r.label, expression: r.expression, total: r.total, visibility: r.visibility, createdAt: r.createdAt.toISOString() })),
  });
});

/** Eigener Eintrag des DM (z. B. „Frodo trifft den Ork mit Stich“) */
combatRouter.post('/encounters/:id/log', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { text } = validate(combatNoteSchema, req.body);
  await logCombat(e.id, 'note', { text, author: req.user!.username }, { round: e.round });
  res.status(201).json({ ok: true });
});

combatRouter.delete('/encounters/:id/log/:entryId', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  await prisma.combatLog.deleteMany({ where: { id: String(req.params.entryId), encounterId: e.id } });
  res.status(204).end();
});

/** Protokoll als Beitrag auf der Infotafel (Text wird im Browser in der Sprache des DM erstellt) */
combatRouter.post('/encounters/:id/log/publish', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { title, body } = validate(combatPublishSchema, req.body);
  const story = await prisma.story.findUniqueOrThrow({ where: { id: e.storyId }, include: { members: { select: { userId: true } } } });
  if (story.archived) throw forbidden('story_archived', 'Story is archived');
  const post = await prisma.boardPost.create({ data: { storyId: e.storyId, authorId: req.user!.id, title, body, category: 'general', searchText: boardSearchText(title, body) } });
  await notifyUsers(story.members.map((m) => m.userId).filter((id) => id !== req.user!.id), 'board_post', { author: req.user!.username, story: story.name, title, link: `/board/${e.storyId}` });
  publishToStory(e.storyId, { type: 'board', storyId: e.storyId });
  res.status(201).json({ postId: post.id });
});

/** EP verteilen: in die Bögen der Charaktere des Kampfes; Besitzer werden benachrichtigt */
combatRouter.post('/encounters/:id/xp', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { awards, end } = validate(xpAwardSchema, req.body);
  const story = await prisma.story.findUniqueOrThrow({ where: { id: e.storyId }, select: { name: true } });
  const given: { name: string; xp: number }[] = [];
  for (const a of awards) {
    if (a.xp <= 0) continue;
    const c = e.combatants.find((x) => x.kind === 'character' && x.characterId === a.characterId)?.character;
    if (!c) throw badRequest('invalid_combatant', 'Character is not part of this encounter');
    const sheet = parseSheet(c.data);
    sheet.identity.xp = Math.min(10_000_000, sheet.identity.xp + a.xp);
    await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
    const name = sheet.identity.name || c.name;
    given.push({ name, xp: a.xp });
    const editors = await prisma.characterEditor.findMany({ where: { characterId: c.id }, select: { userId: true } });
    publishToUsers([c.userId, ...editors.map((x) => x.userId)], { type: 'character', characterId: c.id });
    await notifyUsers([c.userId], 'xp_awarded', { dm: req.user!.username, character: name, xp: a.xp.toLocaleString('de-DE'), story: story.name, encounter: e.name, link: `/characters/${c.id}` });
  }
  if (given.length) await logCombat(e.id, 'xp', { awards: given }, { round: e.round });
  if (end && !e.ended) {
    await prisma.encounter.update({ where: { id: e.id }, data: { ended: true } });
    await logCombat(e.id, 'end', {}, { round: e.round });
  }
  await sendEncounter(req, res, e.id);
});

/** Auswahl für „Spieler hinzufügen“: Bögen dieser Geschichte und Bögen ihrer Mitglieder (nur DM) */
combatRouter.get('/encounters/:id/candidates', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const members = await prisma.storyMember.findMany({ where: { storyId: e.storyId }, select: { userId: true } });
  const list = await prisma.character.findMany({
    where: { OR: [{ storyId: e.storyId }, { userId: { in: members.map((m) => m.userId) } }] },
    select: { id: true, name: true, classLevel: true, race: true, level: true, createdAt: true, updatedAt: true, user: { select: { id: true, username: true } }, story: { select: { id: true, name: true } } },
    orderBy: [{ user: { username: 'asc' } }, { name: 'asc' }],
  });
  const characters: CharacterSummaryDto[] = list.map((c) => ({
    id: c.id,
    name: c.name,
    classLevel: c.classLevel,
    race: c.race,
    level: c.level,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    owner: c.user,
    story: c.story,
  }));
  res.json({ characters });
});
