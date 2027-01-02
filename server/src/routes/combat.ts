import { randomInt, randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Character, CombatLog, Combatant, Encounter, EncounterTemplate, MonsterTemplate, Prisma, Story, User } from '@prisma/client';
import {
  monsterInitiativeBonus,
  startFoesSchema,
  type StartFoesResult,
  limitedAbilities,
  parseAbilities,
  type LimitedAbility,
  applyWildShapeHp,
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
  eventPassed,
  nextDueEvent,
  resetEvents,
  type ConditionEntry,
  MAX_COMBATANTS,
  addCharactersSchema,
  companionJoinSchema,
  type SheetCompanion,
  addMonsterSchema,
  encounterTemplateGroupSchema,
  encounterTemplateSaveSchema,
  type EncounterTemplateDto,
  type EncounterTemplateGroup,
  characterSheetSchema,
  combatantUpdateSchema,
  type CombatantUpdate,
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
  saveRequestSchema,
  saveApplySchema,
  turnStateSchema,
  savingThrowBonus,
  initiative as sheetInitiative,
  parseDamageDice,
  builtinFor,
  habitatMatches,
  suggestEncounters,
  randomEncounterSchema,
  type RandomMonster,
  abilityModifier,
  type TurnState,
  type SaveRequestDto,
  type PlanStep,
  turnPlanInputSchema,
  turnPlanSchema,
  type TurnPlan,
} from '@zauberbuch/shared';
import { distributeLoot } from './party';
import { requestConcentration } from './rollRequests';
import { addCompanions, companionSave, liveCombatant, masterInclude, saveCompanionHp, withSheetValues } from '../lib/companions';
import { recordDiceStat } from './dice';
import { eventDtos, eventRoutes, eventStateOf, eventsOf, fireEvent, logHappened, type Arrivals, type EventTools, type Happened } from './combatEvents';
import { encounterMapChanged } from '../lib/ambience';
import { foesOf, freeFoes, moveToStarts, removeEncounterTokens, showTokens, syncEncounterTokens } from '../lib/mapCombat';
import { currentGameNight, presentIds } from '../lib/gameNight';
import { withCombatFaces } from '../lib/faces';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound, conflict } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { dmStoryIds, storyRole, visibleStoryWhere } from '../lib/stories';
import { publishToStory, publishToUsers, showRollOnDisplay } from '../lib/events';
import { logCombat, logHpChange } from '../lib/combatLog';
import { notifyUsers } from '../lib/notifications';
import { hazardOnTurn } from '../lib/hazards';
import { endZones, tickZones } from '../lib/mapZones';
import { inTurn } from '../lib/inTurn';
import { undoDto, undoLast, withUndo } from '../lib/combatUndo';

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
/** Verborgene Teilnehmer gibt es für Spieler nicht: nicht in der Liste, nicht am Zug, nicht im Protokoll */
const seen = <T extends { hidden: boolean }>(req: Request, l: T[]) => (isDm(req) ? l : l.filter((c) => !c.hidden));

/** Begrenzte Fähigkeiten laut Werteblock (JSON für Combatant.abilities) */
export const abilitiesFrom = (stats: string | null | undefined): string => JSON.stringify(stats ? limitedAbilities(monsterStatsSchema.parse(safeJson(stats))) : []);

/** Beitritt und Initiative protokollieren; Verborgene stehen in eigenen Einträgen nur für den DM */
async function logJoin(encounterId: string, round: number, list: { name: string; hidden: boolean }[], rolls: (InitiativeRoll & { hidden?: boolean })[] = []) {
  for (const secret of [false, true]) {
    const names = list.filter((c) => c.hidden === secret).map((c) => c.name);
    const mine = rolls.filter((r) => !!r.hidden === secret).map(({ hidden: _h, ...r }) => r);
    if (names.length) await logCombat(encounterId, 'join', { names }, { round, secret });
    if (mine.length) await logCombat(encounterId, 'initiative', { rolls: mine }, { round, secret });
  }
}

type CombatantWithCharacter = Combatant & { character: (Character & { user: Pick<User, 'id' | 'username'> }) | null; template?: { stats: string } | null; master?: Prisma.CharacterGetPayload<typeof masterInclude> | null; companion?: SheetCompanion | null };
type EncounterFull = Encounter & { story: Pick<Story, 'name' | 'advancement'>; combatants: CombatantWithCharacter[] };

const fullInclude = {
  story: { select: { name: true, advancement: true } },
  combatants: { include: { character: { include: { user: { select: { id: true, username: true } } } }, template: { select: { stats: true } }, master: masterInclude }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.EncounterInclude;

function parseSheet(raw: string): CharacterSheet {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
}

/** Besitzer des Charakters bzw. des Begleiters; null bei Monstern und NPCs */
const playerOf = (c: { character?: { userId: string } | null; master?: { userId: string } | null }) => c.character?.userId ?? c.master?.userId ?? null;
/** Rettungswurf-Bonus: Bogen, Attribut des Begleiters oder Werteblock */
const saveBonusOf = (c: CombatantWithCharacter, ability: SaveRequestDto['ability']) =>
  c.kind === 'character' && c.character ? savingThrowBonus(parseSheet(c.character.data), ability) : c.masterId ? companionSave(c.companion, ability) : monsterSaveBonus(c.template?.stats, ability);

function parseConditions(raw: string): ConditionEntry[] {
  try {
    return normalizeConditions(JSON.parse(raw));
  } catch {
    return [];
  }
}

const turnStateOf = (raw: string): TurnState => {
  try {
    const v = JSON.parse(raw) as Partial<TurnState>;
    return { action: !!v.action, bonus: !!v.bonus, reaction: !!v.reaction, moved: Number(v.moved) || 0 };
  } catch {
    return { action: false, bonus: false, reaction: false, moved: 0 };
  }
};
const turnPlanOf = (raw: string): TurnPlan | null => {
  try {
    return raw ? turnPlanSchema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};
const FRESH_TURN: TurnState = { action: false, bonus: false, reaction: false, moved: 0 };

/** Rettungswurf-Bonus eines Monsters: „Rettungswürfe“ im Werteblock (z. B. „Ges +5“, „Dex +5“), sonst Attributsmodifikator */
const SAVE_NAMES: Record<string, string[]> = { str: ['str', 'stä'], dex: ['dex', 'ges'], con: ['con', 'kon'], int: ['int'], wis: ['wis', 'wei'], cha: ['cha'] };
function monsterSaveBonus(stats: string | undefined, ability: string): number {
  if (!stats) return 0;
  try {
    const st = monsterStatsSchema.parse(JSON.parse(stats));
    for (const n of SAVE_NAMES[ability] ?? []) {
      const m = new RegExp(`\\b${n}[a-zäöü.]*\\s*([+−-]\\s*\\d+)`, 'i').exec(st.saves ?? '');
      if (m) return Number(m[1].replace(/\s/g, '').replace('−', '-'));
    }
    const score = (st.abilities as Record<string, number | null>)[ability];
    return score ? abilityModifier(score) : 0;
  } catch {
    return 0;
  }
}

type StoredSave = { id: string; ability: SaveRequestDto['ability']; dc: number; label: string; damage?: SaveRequestDto['damage']; halfOnSuccess?: boolean; autoApply?: boolean; entries: { combatantId: string; roll: number | null; bonus: number | null; total: number | null; success: boolean | null }[] };
const savedRequest = (raw: string): StoredSave | null => {
  try {
    const v = JSON.parse(raw) as StoredSave;
    return v && Array.isArray(v.entries) ? v : null;
  } catch {
    return null;
  }
};

function saveRequestDto(req: Request, e: EncounterFull): SaveRequestDto | null {
  const sr = savedRequest(e.saveRequest);
  if (!sr) return null;
  const dm = isDm(req);
  // betrifft die Anforderung nur Verborgene, erfahren Spieler nichts davon
  if (!dm && !sr.entries.some((x) => e.combatants.some((c) => c.id === x.combatantId && !c.hidden))) return null;
  return {
    id: sr.id,
    ability: sr.ability,
    dc: sr.dc,
    label: sr.label,
    damage: sr.damage ?? null,
    halfOnSuccess: sr.halfOnSuccess ?? true,
    autoApply: !!sr.autoApply,
    entries: sr.entries.flatMap((x) => {
      const c = e.combatants.find((k) => k.id === x.combatantId);
      if (!c || (c.hidden && !dm)) return [];
      const hidden = c.kind !== 'character' && c.hideStats && !dm;
      const own = playerOf(c) === req.user!.id;
      const name = c.kind === 'character' && c.character ? parseSheet(c.character.data).identity.name || c.character.name : c.name;
      return [{ combatantId: c.id, name, kind: (c.kind === 'character' ? 'character' : c.kind === 'ally' ? 'ally' : 'monster') as 'character' | 'monster' | 'ally', roll: hidden ? null : x.roll, bonus: hidden ? null : x.bonus, total: hidden ? null : x.total, success: x.success, canRoll: x.roll === null && (dm || own) }];
    }),
  };
}

/** Schaden/Heilung anwenden – Monster direkt, Spielercharaktere im Bogen (temporäre TP fangen Schaden zuerst ab) */
export async function applyHp(c: Combatant, delta: number): Promise<CombatNotice[]> {
  const notices: CombatNotice[] = [];
  if (c.kind === 'character' && c.characterId) {
    const ch = await prisma.character.findUnique({ where: { id: c.characterId }, include: { editors: { select: { userId: true } } } });
    if (!ch) return notices;
    let sheet = parseSheet(ch.data);
    const before = sheet.combat.hpCurrent ?? 0;
    if (sheet.wildShape.active) {
      // Tiergestalt fängt Schaden ab; bei 0 TP Rückverwandlung, Rest auf die normalen TP
      const wsBefore = sheet.wildShape.hpCurrent;
      const form = sheet.wildShape.form;
      const r = applyWildShapeHp(sheet, delta);
      sheet = r.sheet;
      const cname = sheet.identity.name || ch.name;
      await logHpChange(c.encounterId, `${cname} (${form})`, wsBefore, sheet.wildShape.hpCurrent, { hidden: false });
      if (r.reverted) {
        notices.push({ type: 'wildShapeEnded', name: cname, note: form });
        await logCombat(c.encounterId, 'wild_shape_ended', { name: cname, note: form });
      }
      await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(sheet) } });
      publishToUsers([ch.userId, ...ch.editors.map((x) => x.userId)], { type: 'character', characterId: ch.id });
      if (r.reverted && sheet.combat.hpCurrent !== before) await logHpChange(c.encounterId, cname, before, sheet.combat.hpCurrent, { hidden: false });
      return notices;
    }
    if (delta < 0) {
      let dmg = -delta;
      const temp = Math.min(sheet.combat.hpTemp || 0, dmg);
      sheet.combat.hpTemp = (sheet.combat.hpTemp || 0) - temp;
      dmg -= temp;
      sheet.combat.hpCurrent = Math.max(0, before - dmg);
      const conc = sheet.spellcasting.concentration;
      const cname = sheet.identity.name || ch.name;
      if (conc?.name && -delta > 0) {
        if (sheet.combat.hpCurrent === 0) {
          // bei 0 LP endet die Konzentration sofort
          sheet.spellcasting.concentration = null;
          notices.push({ type: 'concentrationLost', name: cname, note: conc.name });
          await logCombat(c.encounterId, 'concentration_lost', { name: cname, note: conc.name });
        } else {
          // Spieler bekommt die Aufforderung (würfeln oder eigenen Wert eintragen)
          const dc = concentrationDc(delta);
          const enc = await prisma.encounter.findUnique({ where: { id: c.encounterId }, select: { storyId: true } });
          if (enc) await requestConcentration(enc.storyId, c.encounterId, ch.id, cname, dc, conc.name);
          notices.push({ type: 'concentrationRoll', name: cname, dc, note: conc.name, roll: null, total: null, success: null });
          await logCombat(c.encounterId, 'concentration_check', { name: cname, dc, note: conc.name });
        }
      }
    } else sheet.combat.hpCurrent = Math.min(sheet.combat.hpMax || before + delta, before + delta);
    await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(sheet) } });
    publishToUsers([ch.userId, ...ch.editors.map((x) => x.userId)], { type: 'character', characterId: ch.id });
    await logHpChange(c.encounterId, sheet.identity.name || ch.name, before, sheet.combat.hpCurrent ?? 0, { hidden: false });
    return notices;
  }
  // Begleiter: TP stehen im Bogen seines Charakters
  const live = await liveCombatant(c);
  c = live;
  const hpCurrent = Math.max(0, Math.min(c.hpMax, c.hpCurrent + delta));
  const data: Prisma.CombatantUpdateInput = { hpCurrent };
  const list = parseConditions(c.conditions);
  const conc = list.find((x) => x.condition === 'concentrating');
  if (conc && delta < 0) {
    if (hpCurrent === 0) {
      // Bei 0 LP endet die Konzentration sofort
      data.conditions = JSON.stringify(list.filter((x) => x !== conc));
      notices.push({ type: 'concentrationLost', name: c.name, note: conc.note });
    } else {
      // Monster würfeln sofort (KON-Rettungswurf laut Werten); misslungen: Konzentration endet
      const dc = concentrationDc(delta);
      const stats = c.templateId ? (await prisma.monsterTemplate.findUnique({ where: { id: c.templateId }, select: { stats: true } }))?.stats : undefined;
      const roll = rollD20();
      const total = roll + (live.companion ? companionSave(live.companion, 'con') : monsterSaveBonus(stats, 'con'));
      const success = total >= dc;
      if (!success) data.conditions = JSON.stringify(list.filter((x) => x !== conc));
      notices.push({ type: 'concentrationRoll', name: c.name, dc, note: conc.note, roll, total, success });
    }
  }
  await prisma.combatant.update({ where: { id: c.id }, data });
  if (live.companion) await saveCompanionHp(c, hpCurrent);
  const secret = c.hidden;
  await logHpChange(c.encounterId, c.name, c.hpCurrent, hpCurrent, { hidden: c.hideStats, secret });
  for (const n of notices) {
    if (n.type === 'concentrationCheck') await logCombat(c.encounterId, 'concentration_check', { name: n.name, dc: n.dc, note: n.note }, { hidden: c.hideStats, secret });
    if (n.type === 'concentrationRoll') {
      await logCombat(c.encounterId, 'concentration_save', { name: n.name, total: n.total ?? undefined, dc: n.dc, success: !!n.success, note: n.note }, { hidden: c.hideStats, secret });
      if (!n.success) await logCombat(c.encounterId, 'concentration_lost', { name: n.name, note: n.note }, { secret });
    }
    if (n.type === 'concentrationLost') await logCombat(c.encounterId, 'concentration_lost', { name: n.name, note: n.note }, { secret });
  }
  return notices;
}

function monsterSpeed(stats: string | undefined): number | null {
  if (!stats) return null;
  try {
    return speedMeters(monsterStatsSchema.parse(JSON.parse(stats)).speed);
  } catch {
    return null;
  }
}

/** all = Teilnehmer des Kampfs (für Begleiter und ihren Charakter) */
function toCombatantDto(req: Request, c: CombatantWithCharacter, all: CombatantWithCharacter[]): CombatantDto {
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
    const ws = sheet.wildShape;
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
      // In Tiergestalt zählen RK und TP der Gestalt
      ac: ws.active ? String(ws.ac) : sheet.combat.ac || null,
      hpCurrent: ws.active ? ws.hpCurrent : sheet.combat.hpCurrent,
      hpMax: ws.active ? ws.hpMax : sheet.combat.hpMax,
      hpTemp: sheet.combat.hpTemp || null,
      status: ws.active ? healthStatus(ws.hpCurrent, ws.hpMax) : healthStatus(sheet.combat.hpCurrent, sheet.combat.hpMax),
      wildShape: ws.active ? ws.form || '—' : null,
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
      turnState: turnStateOf(c.turnState),
      canTrack: own || isDm(req),
      plan: own || isDm(req) ? turnPlanOf(c.turnPlan) : null,
      canPlan: own,
      legendary: null,
      hidden: false,
      abilities: [],
      companions: own || isDm(req) ? sheet.companions.map((x) => ({ rid: x.rid!, name: x.name.trim() || '—', joined: all.some((k) => k.masterId === c.characterId && k.companionRid === x.rid) })) : [],
    };
  }
  const hidden = c.hideStats && !isDm(req);
  const own = !!c.master && c.master.userId === req.user!.id;
  const masterRow = c.masterId ? all.find((k) => k.characterId === c.masterId) : undefined;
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
    owner: c.master?.user.username ?? null,
    characterId: null,
    // DM-Notizen: Spieler erhalten sie nie
    attack: isDm(req) ? c.attack : null,
    description: isDm(req) ? c.description : null,
    tactics: isDm(req) ? c.tactics : null,
    damage: isDm(req) && c.damageDice && c.damageType ? { dice: c.damageDice, type: c.damageType as DamageType } : null,
    templateId: isDm(req) ? c.templateId : null,
    speed: c.companion ? speedMeters(c.companion.speed) : isDm(req) ? monsterSpeed(c.template?.stats) : null,
    turnState: turnStateOf(c.turnState),
    canTrack: own || isDm(req),
    plan: null,
    canPlan: false,
    legendary: isDm(req) && (c.legendaryMax || c.resistMax) ? { max: c.legendaryMax, used: c.legendaryUsed, resistMax: c.resistMax, resistUsed: c.resistUsed } : null,
    hidden: c.hidden,
    abilities: isDm(req) ? parseAbilities(c.abilities) : [],
    companion: c.master
      ? { kind: c.companion?.kind ?? 'companion', master: parseSheet(c.master.data).identity.name || c.master.name || '—', own, masterInitiative: masterRow?.initiative ?? null, attacks: own || isDm(req) ? (c.companion?.attacks ?? []) : [] }
      : null,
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
    ...toSummary({ ...e, combatants: seen(req, e.combatants) }),
    turnCombatantId: seen(req, e.combatants).some((c) => c.id === e.turnCombatantId) ? e.turnCombatantId : null,
    mapId: e.mapId,
    combatants: seen(req, e.combatants).map((c) => toCombatantDto(req, c, e.combatants)),
    events: isDm(req) ? eventDtos(e) : [],
    saveRequest: saveRequestDto(req, e),
    undo: null,
    advancement: e.story.advancement === 'milestone' ? 'milestone' : 'xp',
    canManage: isDm(req),
  };
}

const withFaces = (e: EncounterFull, list: CombatantDto[], prefix: string) => withCombatFaces(list, new Map(e.combatants.flatMap((c) => (c.characterId ? [[c.id, c.characterId] as const] : []))), e.storyId, prefix);

/** Begleiter mit den Werten aus dem Bogen ihres Charakters */
const withCompanions = <T extends EncounterFull | null>(e: T): T => (e ? { ...e, combatants: e.combatants.map(withSheetValues) } : e);

/** Kampf für die Tisch-Anzeige: Sicht eines unbeteiligten Spielers (keine DM-Werte, keine Bogen-Links) */
export async function displayEncounterDto(id: string, storyId: string, base: string): Promise<EncounterDto | null> {
  const e = withCompanions(await prisma.encounter.findFirst({ where: { id, storyId }, include: fullInclude }));
  if (!e) return null;
  const viewer = { user: { id: '', role: 'user' } } as unknown as Request;
  const dto = toEncounterDto(viewer, e);
  return { ...dto, combatants: await withFaces(e, dto.combatants, base), canManage: false };
}

/** Geschichten, deren Kämpfe der Benutzer sehen darf */
function storyFilter(req: Request): Prisma.StoryWhereInput {
  return visibleStoryWhere(req.user!);
}

/** Kampf laden; die Rolle in seiner Geschichte bestimmt die Rechte (manage = Dungeon Master) */
async function loadEncounter(req: Request, id: string, opts: { manage?: boolean } = {}): Promise<EncounterFull> {
  const e = withCompanions(await prisma.encounter.findFirst({ where: { id, story: storyFilter(req) }, include: fullInclude }));
  if (!e) throw notFound();
  const role = await storyRole(req.user!, e.storyId);
  if (!role) throw notFound();
  encDm.set(req, role === 'dm');
  encStory.set(req, e.storyId);
  if (opts.manage && role !== 'dm') throw forbidden();
  return e;
}

async function sendEncounter(req: Request, res: import('express').Response, id: string, notices: CombatNotice[] = []) {
  res.json({ encounter: await withUndoInfo(req, await loadEncounter(req, id)), notices });
}
/** für den DM mit der letzten Aktion zum Rückgängigmachen */
async function withUndoInfo(req: Request, e: EncounterFull): Promise<EncounterDto> {
  const dto = toEncounterDto(req, e);
  return { ...dto, combatants: await withFaces(e, dto.combatants, '/api/maps'), undo: isDm(req) ? await undoDto(e.id) : null };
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
  // Spieler sollen auch an der Zahl nicht merken, dass sich jemand verbirgt
  const dmOf = new Set(await dmStoryIds(req.user!));
  const hidden = new Map((await prisma.combatant.groupBy({ by: ['encounterId'], where: { hidden: true, encounterId: { in: list.filter((e) => !dmOf.has(e.storyId)).map((e) => e.id) } }, _count: true })).map((x) => [x.encounterId, x._count]));
  res.json({ encounters: list.map((e) => toSummary({ ...e, _count: { combatants: e._count.combatants - (hidden.get(e.id) ?? 0) } })) });
});

/** Anzahl laufender Kämpfe (Markierung im Menü) */
combatRouter.get('/active', async (req, res) => {
  const count = await prisma.encounter.count({ where: { ended: false, story: storyFilter(req) } });
  res.json({ count });
});

/** Zufallsbegegnung vorschlagen (DM): Gebiet, Schwierigkeit; Gruppe aus den Charakteren der Geschichte (oder `levels`) */
combatRouter.post('/random-encounter', async (req, res) => {
  const input = validate(randomEncounterSchema, req.body);
  const story = await prisma.story.findUnique({ where: { id: input.storyId }, select: { id: true } });
  if (!story || (await storyRole(req.user!, story.id)) !== 'dm') throw forbidden();
  let levels = input.levels ?? [];
  if (!levels.length) {
    const chars = await prisma.character.findMany({ where: { storyId: story.id }, select: { data: true } });
    levels = chars.map((c) => parseSheet(c.data).identity.level || 1);
  }
  const pool: RandomMonster[] = input.builtin ? builtinFor(input.terrain) : [];
  if (input.database) {
    const tpls = await prisma.monsterTemplate.findMany({ select: { id: true, name: true, ac: true, hp: true, stats: true } });
    for (const tp of tpls) {
      const st = (() => {
        try {
          return monsterStatsSchema.parse(JSON.parse(tp.stats));
        } catch {
          return null;
        }
      })();
      if (!st || !st.cr || !habitatMatches(`${st.habitat} ${st.tags}`, input.terrain)) continue;
      const dex = st.abilities.dex;
      pool.push({ name: tp.name, cr: st.cr, ac: tp.ac, hp: tp.hp, init: dex !== null ? Math.floor((dex - 10) / 2) : 0, templateId: tp.id });
    }
  }
  res.json({ levels, poolSize: pool.length, suggestions: suggestEncounters(levels, input.difficulty, pool, 3) });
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
  await withUndo(e.id, 'encounter', '', async () => {
    // Runden zurückgesetzt: geplante Ereignisse stehen wieder aus
    const again = input.turnCombatantId === null && input.round !== undefined ? { eventState: JSON.stringify(resetEvents(eventStateOf(e), new Set(e.combatants.map((c) => c.id)))) } : {};
    await prisma.encounter.update({ where: { id: e.id }, data: { ...input, ...again } });
    if (input.ended && !e.ended) await endZones(e);
    if (input.ended !== undefined && input.ended !== e.ended) await logCombat(e.id, input.ended ? 'end' : 'resume', {}, { round: e.round });
  });
  if (input.mapId) await syncEncounterTokens(e.id);
  if (input.mapId && input.mapId !== e.mapId) await encounterMapChanged(e.storyId, e.id, input.mapId);
  await sendEncounter(req, res, e.id);
});

combatRouter.delete('/encounters/:id', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  if (e.mapId) await removeEncounterTokens(e.mapId, e.id);
  await prisma.encounter.delete({ where: { id: e.id } });
  // abgebrochen: beim Bauen aufgestellte Monster warten wieder in ihrem Raum; nach einem beendeten Kampf nicht
  if (!e.ended) {
    const maps = await prisma.storyMap.findMany({ where: { storyId: e.storyId, foes: { contains: '"combatantId":"' } }, select: { id: true } });
    await freeFoes(maps.map((m) => m.id), e.combatants.map((c) => c.id));
  }
  res.status(204).end();
});

/** Nächster/vorheriger Zug in Initiative-Reihenfolge; besiegte Monster werden übersprungen */
combatRouter.post('/encounters/:id/turn', async (req, res) => {
  const { id } = await loadEncounter(req, String(req.params.id), { manage: true });
  const { direction } = validate(turnSchema, req.body);
  await sendEncounter(req, res, id, await withUndo(id, 'turn', '', () => changeTurn(req, id, direction)));
});

/**
 * Reihenfolge und wer als Nächstes dran ist (beim Umlauf in der nächsten bzw. vorherigen Runde); ändert nichts.
 * after = gerade eingetretenes Ereignis: wer damit dazukam, handelt nicht rückwirkend davor.
 */
function findTurn(req: Request, e: EncounterFull, direction: 1 | -1, after?: ReturnType<typeof nextDueEvent>) {
  const order = e.combatants
    .map((c) => ({ c, dto: toCombatantDto(req, c, e.combatants) }))
    .sort((a, b) => compareByInitiative(a.dto, b.dto));
  const eligible = order.filter(({ c, dto }) => !(c.kind !== 'character' && dto.status === 'down'));
  if (eligible.length === 0) throw badRequest('no_combatants', 'No active combatants');

  const late = (c: Combatant, round: number) => !after || eventPassed(after.event, after.round, { round, initiative: c.initiative });
  let round = e.round;
  const pos = order.findIndex(({ c }) => c.id === e.turnCombatantId);
  /** Teilnehmer, an denen die Reihe vorbeikommt (auch besiegte): danach zählt die Dauer von Zauberflächen */
  const passed = new Set<string>();
  // Noch kein Zug (oder Teilnehmer entfernt): vorwärts beim Ersten beginnen, rückwärts beim Letzten
  if (pos === -1) return { order, eligible, pos, round, passed, next: direction === 1 ? (eligible.find((o) => late(o.c, round)) ?? eligible[0]) : eligible[eligible.length - 1] };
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
    passed.add(order[k].c.id);
    if (eligible.includes(order[k]) && late(order[k].c, round)) break;
  }
  return { order, eligible, pos, round, passed, next: order[k] };
}

async function changeTurn(req: Request, id: string, direction: 1 | -1): Promise<CombatNotice[]> {
  let e = await loadEncounter(req, id, { manage: true });
  let turn = findTurn(req, e, direction);
  // geplante Ereignisse auf dem Weg dorthin; dazugekommene Monster können selbst die Nächsten sein
  const happened: Happened[] = [];
  while (direction === 1 && !e.ended) {
    const from = turn.pos === -1 ? null : { round: e.round, initiative: turn.order[turn.pos].c.initiative };
    const due = nextDueEvent(eventsOf(e), eventStateOf(e), from, { round: turn.round, initiative: turn.next.c.initiative });
    if (!due) break;
    happened.push(await fireEvent(eventTools, e, due.event, due.round));
    e = await loadEncounter(req, id, { manage: true });
    turn = findTurn(req, e, direction, due);
  }
  const { order, eligible, pos, round, passed } = turn;
  const next = turn.next.c.id;
  const notices: CombatNotice[] = happened.map((h) => h.notice);
  // Vorwärts endet der Zug des bisherigen Teilnehmers: Dauer seiner Zustände läuft ab
  if (pos !== -1 && direction === 1) {
    const ended = order[pos];
    const { kept, expired } = tickConditions(parseConditions(ended.c.conditions));
    if (kept.length + expired.length > 0) await prisma.combatant.update({ where: { id: ended.c.id }, data: { conditions: JSON.stringify(kept) } });
    // sein vorgeplanter Zug ist damit erledigt
    if (ended.c.turnPlan) await prisma.combatant.update({ where: { id: ended.c.id }, data: { turnPlan: '' } });
    for (const x of expired) {
      notices.push({ type: 'expired', name: ended.dto.name, condition: x.condition, note: x.note });
      await logCombat(e.id, 'expired', { name: ended.dto.name, condition: x.condition, note: x.note }, { round, secret: ended.c.hidden });
    }
  }
  await prisma.encounter.update({ where: { id: e.id }, data: { turnCombatantId: next, round } });
  // Zu Beginn des eigenen Zugs: Aktion, Bonusaktion, Reaktion und Bewegung frisch; legendäre Aktionen wieder voll
  if (direction === 1) await prisma.combatant.update({ where: { id: next }, data: { turnState: JSON.stringify(FRESH_TURN), legendaryUsed: 0 } });
  const cur = order.find((o) => o.c.id === next)!;
  await logCombat(e.id, 'turn', { name: cur.dto.name, back: direction === -1 }, { round, secret: cur.c.hidden });
  await logHappened(eventTools, e.id, round, happened);
  if (happened.some((h) => h.arrivals)) await syncEncounterTokens(e.id);
  if (direction === 1) notices.push(...(await rollRecharge(cur.c, round)));
  if (direction === 1 && !e.ended)
    for (const x of await tickZones(e, new Set(order.map((o) => o.c.id)), passed, round > e.round)) {
      notices.push({ type: 'zoneExpired', name: x.label, shape: x.shape });
      await logCombat(e.id, 'zone_expired', { name: x.label, shape: x.shape }, { round, secret: x.secret });
    }
  // Ansage: wer ist dran, wer folgt (Handy des Spielers vibriert, Tisch-Anzeige blendet groß ein)
  if (!e.ended) {
    const at = order.findIndex((o) => o.c.id === next);
    const after = order.map((_, step) => order[(at + step) % order.length]).slice(1).filter((o) => eligible.includes(o));
    const announce = (following: (typeof order)[number] | undefined) => ({
      type: 'turn' as const,
      storyId: e.storyId,
      encounterId: e.id,
      round,
      name: cur.dto.name,
      userId: playerOf(cur.c),
      nextName: following?.dto.name ?? null,
      nextUserId: following ? playerOf(following.c) : null,
    });
    const shown = after.find((o) => !o.c.hidden);
    if (!cur.c.hidden && shown === after[0]) publishToStory(e.storyId, announce(after[0]));
    else {
      publishToStory(e.storyId, announce(after[0]), 'dm');
      if (!cur.c.hidden) publishToStory(e.storyId, announce(shown), 'player');
    }
    // beginnt der Zug in Lava oder Säure: Schadensvorschlag für den DM
    if (direction === 1 && e.mapId) await hazardOnTurn(e.mapId, cur.c);
  }
  return notices;
}

/** Aufladung zu Zugbeginn: für jede verbrauchte Fähigkeit ein W6 (nur der DM erfährt davon) */
async function rollRecharge(c: Combatant, round: number): Promise<CombatNotice[]> {
  const notices: Extract<CombatNotice, { type: 'recharge' }>[] = [];
  const next = parseAbilities(c.abilities).map((a): LimitedAbility => {
    if (a.recharge === null || !a.used) return a;
    const roll = randomInt(1, 7);
    notices.push({ type: 'recharge', name: c.name, ability: a.name, roll, success: roll >= a.recharge });
    return roll >= a.recharge ? { ...a, used: 0 } : a;
  });
  if (!notices.length) return [];
  await prisma.combatant.update({ where: { id: c.id }, data: { abilities: JSON.stringify(next) } });
  for (const { name, ability, roll, success } of notices) await logCombat(c.encounterId, 'recharge', { name, ability, roll, success }, { round, secret: true });
  return notices;
}

/** Alle Verborgenen auf einmal aufdecken (Hinterhalt, Verstärkung) */
combatRouter.post('/encounters/:id/reveal', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const names = e.combatants.filter((c) => c.hidden).map((c) => c.name);
  if (names.length) await withUndo(e.id, 'edit', names.join(', '), () => setHidden(e.id, e.combatants.filter((c) => c.hidden), false));
  await touch(e.id);
  await sendEncounter(req, res, e.id);
});

/** Verbergen oder aufdecken, samt Figuren; beim Aufdecken „betreten“ sie für alle den Kampf */
export async function setHidden(encounterId: string, list: Pick<Combatant, 'id' | 'name'>[], hidden: boolean) {
  const ids = list.map((c) => c.id);
  await prisma.combatant.updateMany({ where: { id: { in: ids } }, data: { hidden } });
  await showTokens(encounterId, ids, !hidden);
  if (!hidden) await logCombat(encounterId, 'join', { names: list.map((c) => c.name) });
}

/** Alle Figuren auf die Startplätze der verknüpften Karte stellen */
combatRouter.post('/encounters/:id/place', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  await moveToStarts(e.id);
  await sendEncounter(req, res, e.id);
});

/** Zug-Tracker: Aktion, Bonusaktion, Reaktion abhaken (DM oder Besitzer des Charakters bzw. Begleiters) */
combatRouter.post('/combatants/:id/turn-state', async (req, res) => {
  const c = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { character: { select: { userId: true } }, master: { select: { userId: true } } } });
  if (!c) throw notFound();
  await loadEncounter(req, c.encounterId);
  if (!isDm(req) && playerOf(c) !== req.user!.id) throw forbidden();
  const input = validate(turnStateSchema, req.body);
  await prisma.combatant.update({ where: { id: c.id }, data: { turnState: JSON.stringify({ ...turnStateOf(c.turnState), ...input }) } });
  const e = await prisma.encounter.findUniqueOrThrow({ where: { id: c.encounterId }, select: { storyId: true } });
  publishToStory(e.storyId, { type: 'combat', storyId: e.storyId });
  await sendEncounter(req, res, c.encounterId);
});

/** Zug vorplanen (nur Besitzer des Charakters); null verwirft den Plan */
combatRouter.put('/combatants/:id/plan', async (req, res) => {
  const c = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { character: { select: { userId: true } } } });
  if (!c) throw notFound();
  const e = await loadEncounter(req, c.encounterId);
  if (!c.character || c.character.userId !== req.user!.id) throw forbidden();
  const { plan } = validate(turnPlanInputSchema, req.body);
  const known = new Set(e.combatants.map((x) => x.id));
  await prisma.combatant.update({ where: { id: c.id }, data: { turnPlan: plan ? JSON.stringify({ ...plan, targets: [...new Set(plan.targets)].filter((id) => known.has(id)) }) : '' } });
  await sendEncounter(req, res, c.encounterId);
});

/** Rettungswurf anfordern (DM): Monster würfeln sofort, Spieler bekommen die Aufforderung */
combatRouter.post('/encounters/:id/save-request', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { ability, dc, label, combatantIds, damage: damageExpr, halfOnSuccess, autoApply, rollMonsters } = validate(saveRequestSchema, req.body);
  // Schaden vorab: Zahl oder Würfelausdruck (der Server würfelt)
  let damage: StoredSave['damage'] = null;
  if (/^\d{1,4}$/.test(damageExpr)) damage = { expr: damageExpr, total: Number(damageExpr), rolls: [] };
  else if (damageExpr) {
    const parsed = parseDamageDice(damageExpr);
    if (!parsed || typeof parsed.bonus !== 'number' || parsed.dice.count > 40) throw badRequest('damage_invalid', 'Damage must be a number or dice like 8d6');
    const rolls = Array.from({ length: parsed.dice.count }, () => randomInt(1, parsed.dice.sides + 1));
    damage = { expr: damageExpr, total: Math.max(0, rolls.reduce((a, b) => a + b, 0) + parsed.bonus), rolls };
  }
  const picked = e.combatants.filter((c) => combatantIds.includes(c.id));
  if (!picked.length) throw badRequest('invalid_combatant', 'Unknown combatant');
  const entries = picked.map((c) => {
    if (playerOf(c) || !rollMonsters) return { combatantId: c.id, roll: null, bonus: null, total: null, success: null };
    const bonus = monsterSaveBonus(c.template?.stats, ability);
    const roll = rollD20();
    return { combatantId: c.id, roll, bonus, total: roll + bonus, success: roll + bonus >= dc };
  });
  const stored: StoredSave = { id: randomUUID(), ability, dc, label, entries, damage, halfOnSuccess, autoApply };
  await prisma.encounter.update({ where: { id: e.id }, data: { saveRequest: JSON.stringify(stored) } });
  const owners = [...new Set(picked.map(playerOf).filter((id) => id !== null))];
  publishToUsers(owners, { type: 'save_request', storyId: e.storyId, encounterId: e.id });
  await notifyUsers(owners.filter((id) => id !== req.user!.id), 'save_request', { dm: req.user!.username, ability: ability.toUpperCase(), dc: String(dc), label, encounter: e.name, link: `/combat/${e.id}` });
  await sendEncounter(req, res, e.id);
});

/** Rettungswurf würfeln: Spieler für den eigenen Charakter (Bonus aus dem Bogen), DM für jeden */
combatRouter.post('/encounters/:id/save-request/roll', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id));
  const sr = savedRequest(e.saveRequest);
  const combatantId = String((req.body as { combatantId?: unknown })?.combatantId ?? '');
  const entry = sr?.entries.find((x) => x.combatantId === combatantId);
  const c = e.combatants.find((k) => k.id === combatantId);
  if (!sr || !entry || !c) throw notFound();
  if (entry.roll !== null) throw conflict('already_rolled', 'Already rolled');
  if (!isDm(req) && playerOf(c) !== req.user!.id) throw forbidden();
  // selbst gewürfelt: eingetragener Gesamtwert statt Serverwurf
  const manualRaw = (req.body as { total?: unknown })?.total;
  const manual = typeof manualRaw === 'number' && Number.isInteger(manualRaw) && manualRaw >= -20 && manualRaw <= 99 ? manualRaw : null;
  const bonus = saveBonusOf(c, sr.ability);
  const roll = manual === null ? rollD20() : null;
  const total = manual ?? roll! + bonus;
  Object.assign(entry, { roll, bonus: manual === null ? bonus : null, total, success: total >= sr.dc });
  await prisma.encounter.update({ where: { id: e.id }, data: { saveRequest: JSON.stringify(sr) } });
  // alle gewürfelt und automatisch: Schaden anwenden
  if (sr.autoApply && sr.damage && sr.entries.every((x) => x.success !== null)) await withUndo(e.id, 'save', sr.label, () => applySave(e, sr, sr.damage!.total, sr.halfOnSuccess ?? true));
  publishToStory(e.storyId, { type: 'combat', storyId: e.storyId });
  if (playerOf(c) && roll !== null) void showRollOnDisplay(e.storyId, { id: `sv${Date.now()}`, name: c.name, label: `Rettungswurf SG ${sr.dc}`, expression: `1W20 ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)}`, mode: 'normal', dice: [{ sides: 20, value: roll }], total: roll + bonus, success: roll + bonus >= sr.dc });
  await sendEncounter(req, res, e.id);
});

/** Schaden nach Rettungswurf anwenden (DM): Fehlschlag voll, Erfolg halb (oder keiner) – danach ist die Anforderung erledigt */
combatRouter.post('/encounters/:id/save-request/apply', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const sr = savedRequest(e.saveRequest);
  if (!sr) throw notFound();
  const { damage, halfOnSuccess } = validate(saveApplySchema, req.body);
  const notices = await withUndo(e.id, 'save', sr.label, () => applySave(e, sr, damage, halfOnSuccess));
  await sendEncounter(req, res, e.id, notices);
});

/** Schaden nach Rettungswurf: Fehlschlag voll, Erfolg halb (oder keiner); danach ist die Anforderung erledigt */
async function applySave(e: EncounterFull, sr: StoredSave, damage: number, halfOnSuccess: boolean) {
  const notices: CombatNotice[] = [];
  if (damage > 0)
    for (const x of sr.entries) {
      const c = e.combatants.find((k) => k.id === x.combatantId);
      if (!c || x.success === null) continue;
      const amount = x.success ? (halfOnSuccess ? Math.floor(damage / 2) : 0) : damage;
      if (amount > 0) notices.push(...(await applyHp(c, -amount)));
    }
  await prisma.encounter.update({ where: { id: e.id }, data: { saveRequest: '' } });
  await touch(e.id);
  return notices;
}

combatRouter.delete('/encounters/:id/save-request', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  await withUndo(e.id, 'save', savedRequest(e.saveRequest)?.label ?? '', () => prisma.encounter.update({ where: { id: e.id }, data: { saveRequest: '' } }));
  await sendEncounter(req, res, e.id);
});

/** Initiative für Monster und verbündete NPCs würfeln (W20 + Bonus); Spieler würfeln selbst, auch für Begleiter */
combatRouter.post('/encounters/:id/initiative', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { which } = validate(rollInitiativeSchema, req.body);
  const targets = e.combatants.filter((c) => c.kind !== 'character' && !c.masterId && (which === 'all' || c.initiative === null));
  const rolls: (InitiativeRoll & { hidden: boolean })[] = [];
  await withUndo(e.id, 'initiative', '', async () => {
    for (const c of targets) {
      const roll = rollD20();
      const total = clampInitiative(roll + c.initiativeBonus);
      await prisma.combatant.update({ where: { id: c.id }, data: { initiative: total } });
      rolls.push({ name: c.name, roll, bonus: c.initiativeBonus, total, hidden: c.hidden });
    }
    if (targets.length) {
      await touch(e.id);
      await logJoin(e.id, e.round, [], rolls);
    }
  });
  await sendEncounter(req, res, e.id, [{ type: 'initiative', rolls: rolls.map(({ hidden: _h, ...r }) => r) }]);
});

/** Initiative anfordern (DM): Spieler, deren Charaktere noch keine Initiative haben, bekommen die Aufforderung */
combatRouter.post('/encounters/:id/initiative-request', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const requested = await requestInitiative(e.id, e.storyId);
  res.json({ encounter: await withUndoInfo(req, await loadEncounter(req, e.id)), notices: [], requested });
});

/** Aufforderung an alle Spieler, deren Charaktere noch keine Initiative haben; liefert deren Anzahl */
async function requestInitiative(encounterId: string, storyId: string): Promise<number> {
  const missing = await prisma.combatant.count({ where: { encounterId, initiative: null, OR: [{ kind: 'character', characterId: { not: null } }, { masterId: { not: null } }] } });
  publishToStory(storyId, { type: 'initiative_request', storyId, encounterId });
  return missing;
}

/**
 * Kampf-Schritt aus dem Ablauf starten (Rechte prüft der Aufrufer): vorbereiteten Kampf öffnen oder aus der
 * Begegnungsvorlage anlegen, Karte verknüpfen, Charaktere der Anwesenden dazu, Initiative anfordern. Läuft der Kampf
 * dieses Schritts schon, wird er nur geöffnet und Fehlendes ergänzt.
 */
export async function startPlannedCombat(storyId: string, userId: string, step: PlanStep): Promise<{ encounterId: string; created: boolean; requested: number }> {
  const plan = step.combat;
  let e = step.refId ? await prisma.encounter.findFirst({ where: { id: step.refId, storyId }, include: { combatants: true } }) : null;
  if (e?.ended) return { encounterId: e.id, created: false, requested: 0 };
  // alles prüfen, bevor etwas angelegt wird
  if (plan?.mapId && !(await prisma.storyMap.count({ where: { id: plan.mapId, storyId } }))) throw badRequest('map_not_found', 'Map not found');
  const created = !e;
  if (!e) {
    // Vorlagen gehören ihrem DM; im Ablauf darf sie auch ein Mit-DM derselben Geschichte starten
    const dms = await prisma.storyMember.findMany({ where: { storyId, role: 'dm' }, select: { userId: true } });
    const tpl = plan?.templateId ? await prisma.encounterTemplate.findFirst({ where: { id: plan.templateId, userId: { in: [userId, ...dms.map((d) => d.userId)] } } }) : null;
    if (!tpl) throw badRequest('plan_combat_missing', 'No encounter or template for this step');
    // Name der Vorlage, nicht die Schritt-Notiz: den Kampfnamen sehen auch Spieler und TV
    e = await prisma.encounter.create({ data: { storyId, name: tpl.name, mapId: plan?.mapId ?? null }, include: { combatants: true } });
    try {
      await addTemplate(e, tpl);
    } catch (err) {
      await prisma.encounter.delete({ where: { id: e.id } });
      throw err;
    }
  } else if (plan?.mapId && e.mapId !== plan.mapId) {
    if (e.mapId) await removeEncounterTokens(e.mapId, e.id);
    e = await prisma.encounter.update({ where: { id: e.id }, data: { mapId: plan.mapId }, include: { combatants: true } });
    await encounterMapChanged(storyId, e.id, plan.mapId);
  }
  const requested = await joinParty(e, plan?.initiative !== false);
  return { encounterId: e.id, created, requested };
}

/** Gegner stehen: Gruppe dazu, Karte freigeben, Figuren aufstellen, auf Wunsch Initiative anfordern (liefert, wie viele noch würfeln) */
async function joinParty(e: Encounter & { combatants: Combatant[] }, initiative: boolean): Promise<number> {
  const storyId = e.storyId;
  // noch keine Charaktere im Kampf: am Spielabend die der Anwesenden, sonst alle der Geschichte
  if (!e.combatants.some((c) => c.kind === 'character')) {
    const chars = await prisma.character.findMany({ where: { storyId }, select: { id: true, name: true, userId: true, editors: { select: { userId: true } } } });
    const night = await currentGameNight(storyId);
    const here = new Set(night ? presentIds(night) : []);
    const present = chars.filter((c) => here.has(c.userId) || c.editors.some((x) => here.has(x.userId)));
    const free = MAX_COMBATANTS - (await prisma.combatant.count({ where: { encounterId: e.id } }));
    const add = (present.length ? present : chars).slice(0, Math.max(0, free));
    await prisma.combatant.createMany({ data: add.map((c) => ({ encounterId: e.id, kind: 'character', characterId: c.id, hideStats: false })) });
    if (add.length) await logCombat(e.id, 'join', { names: add.map((c) => c.name), character: true }, { round: e.round });
    await addCompanions(e, add.map((c) => c.id));
  }
  await touch(e.id);
  // Karte für die Spieler freigeben, damit sie sie im Kampf sehen
  if (e.mapId) await prisma.storyMap.update({ where: { id: e.mapId }, data: { shown: true } });
  await syncEncounterTokens(e.id);
  publishToStory(storyId, { type: 'combat', storyId });
  return initiative ? requestInitiative(e.id, storyId) : 0;
}

/** Gruppe mit den heutigen Werten aus der Monster-Datenbank */
const groupOf = (t: MonsterTemplate, opts: { count: number; hidden: boolean; allied?: boolean }): EncounterTemplateGroup =>
  encounterTemplateGroupSchema.extend({ count: z.number() }).parse({ name: t.name, ac: t.ac, hpMax: t.hp, initiativeBonus: monsterInitiativeBonus(t.stats), cr: monsterStatsSchema.parse(safeJson(t.stats)).cr.slice(0, 10), attack: t.attack, description: t.description, damageDice: t.damageDice, damageType: t.damageType, templateId: t.id, ...opts, hideStats: !opts.allied });

/** Laufende Kämpfe auf einer Karte (DM), der jüngste zuerst: dorthin lassen sich wartende Monster dazuholen */
combatRouter.get('/maps/:mapId/running', async (req, res) => {
  const map = await dmMap(req);
  res.json({ encounters: await prisma.encounter.findMany({ where: { mapId: map.id, ended: false }, orderBy: { updatedAt: 'desc' }, select: { id: true, name: true } }) });
});
async function dmMap(req: Request) {
  const map = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) } });
  const role = map && (await storyRole(req.user!, map.storyId));
  if (!map || !role) throw notFound();
  if (role !== 'dm') throw forbidden();
  return map;
}

/** Kampf mit Monstern starten, die beim Bauen auf die Karte gestellt wurden, oder sie zu einem laufenden dazuholen */
combatRouter.post('/maps/:mapId/foes', async (req, res) => {
  const { foeIds, encounterId } = validate(startFoesSchema, req.body);
  // nacheinander, damit ein Doppelklick dieselben Monster nicht zweimal holt
  const { storyId } = await dmMap(req);
  const r = await inTurn(storyId, async () => {
    const map = await dmMap(req);
    const wanted = foesOf(map).filter((f) => foeIds.includes(f.id) && !f.combatantId);
    // zweiter Klick oder zweites Gerät: diese Monster kämpfen schon
    if (!wanted.length) throw conflict('foes_gone', 'These monsters are already fighting');
    const templates = new Map((await prisma.monsterTemplate.findMany({ where: { id: { in: wanted.map((f) => f.templateId) } } })).map((t) => [t.id, t]));
    const missing = [...new Set(wanted.filter((f) => !templates.has(f.templateId)).map((f) => f.name))];
    const foes = wanted.filter((f) => templates.has(f.templateId));
    if (!foes.length) throw badRequest('foes_missing', 'The stat blocks of these monsters no longer exist');
    const open = encounterId ? await prisma.encounter.findFirst({ where: { id: encounterId, mapId: map.id, ended: false }, include: { combatants: true } }) : null;
    if (encounterId && !open) throw notFound();
    if ((open?.combatants.length ?? 0) + foes.length > MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);

    // gleiche Monster fortlaufend nummeriert
    const kinds = new Map<string, typeof foes>();
    for (const f of foes) kinds.set(`${f.templateId}:${f.hidden}`, [...(kinds.get(`${f.templateId}:${f.hidden}`) ?? []), f]);
    // verborgene zuletzt, sonst verriete den Spielern eine Lücke in den Nummern, dass jemand fehlt
    const lists = [...kinds.values()].sort((a, b) => Number(a[0].hidden) - Number(b[0].hidden));
    const groups = lists.map((l) => groupOf(templates.get(l[0].templateId)!, { count: l.length, hidden: l[0].hidden }));
    const add = async (e: Encounter & { combatants: Combatant[] }) => {
      const { ids } = await addGroups(e, groups);
      const at = new Map(lists.flat().map((f, n) => [f.id, ids[n]]));
      // frisch lesen: inzwischen kann jemand anderes Monster dieser Karte in den Kampf geholt haben
      const fresh = await prisma.storyMap.findUniqueOrThrow({ where: { id: map.id }, select: { foes: true } });
      await prisma.storyMap.update({ where: { id: map.id }, data: { foes: JSON.stringify(foesOf(fresh).map((f) => (at.has(f.id) ? { ...f, combatantId: at.get(f.id)! } : f))) } });
    };
    let requested = 0;
    // den Namen sehen auch Spieler: Karte, nicht Raumnotiz
    const taken = new Set((await prisma.encounter.findMany({ where: { storyId: map.storyId }, select: { name: true } })).map((x) => x.name));
    let name = map.name.slice(0, 90);
    for (let n = 2; taken.has(name); n++) name = `${map.name.slice(0, 90)} ${n}`;
    const e = open ?? (await prisma.encounter.create({ data: { storyId: map.storyId, name, mapId: map.id }, include: { combatants: true } }));
    if (open) {
      await withUndo(e.id, 'add', groups.map((g) => g.name).join(', '), () => add(e));
      await touch(e.id);
      await syncEncounterTokens(e.id);
      publishToStory(e.storyId, { type: 'combat', storyId: e.storyId });
    } else {
      try {
        await add(e);
      } catch (err) {
        await prisma.encounter.delete({ where: { id: e.id } });
        throw err;
      }
      requested = await joinParty(e, true);
    }
    return { encounterId: e.id, created: !open, added: foes.length, missing, requested } satisfies StartFoesResult;
  });
  encStory.set(req, storyId);
  res.status(r.created ? 201 : 200).json(r);
});

/** Initiative eines Charakters oder Begleiters: würfeln (W20 + Initiative laut Bogen), selbst gewürfelten Wert eintragen oder (Begleiter) die seines Charakters übernehmen */
combatRouter.post('/combatants/:id/initiative-roll', async (req, res) => {
  const c = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { character: { select: { userId: true, data: true, name: true } }, master: { select: { userId: true, data: true } } } });
  if (!c || !playerOf(c)) throw notFound();
  const e = await loadEncounter(req, c.encounterId);
  if (!isDm(req) && playerOf(c) !== req.user!.id) throw forbidden();
  if (c.initiative !== null && !isDm(req)) throw conflict('already_rolled', 'Initiative already set');
  const manualRaw = (req.body as { total?: unknown })?.total;
  const manual = typeof manualRaw === 'number' && Number.isInteger(manualRaw) ? clampInitiative(manualRaw) : null;
  const shared = c.masterId && (req.body as { withMaster?: unknown })?.withMaster === true ? (e.combatants.find((x) => x.characterId === c.masterId)?.initiative ?? null) : null;
  const sheet = c.character ? parseSheet(c.character.data) : null;
  const own = withSheetValues(c);
  const name = c.character ? sheet!.identity.name || c.character.name : own.name;
  const bonus = sheet ? sheetInitiative(sheet) : own.initiativeBonus;
  const roll = manual === null && shared === null ? rollD20() : null;
  const total = shared ?? manual ?? clampInitiative(roll! + bonus);
  await prisma.combatant.update({ where: { id: c.id }, data: { initiative: total } });
  await touch(e.id);
  await logCombat(e.id, 'initiative', { rolls: [{ name, roll: roll ?? total, bonus: roll === null ? 0 : bonus, total }] }, { round: e.round });
  publishToStory(e.storyId, { type: 'combat', storyId: e.storyId });
  if (roll !== null) void showRollOnDisplay(e.storyId, { id: `in${Date.now()}`, name, label: 'Initiative', expression: `1W20 ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)}`, mode: 'normal', dice: [{ sides: 20, value: roll }], total });
  await sendEncounter(req, res, e.id);
});

// ---------------------------------------------------------------- Teilnehmer

combatRouter.post('/encounters/:id/characters', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { characterIds } = validate(addCharactersSchema, req.body);
  const present = new Set(e.combatants.map((c) => c.characterId).filter(Boolean));
  const chars = await prisma.character.findMany({ where: { id: { in: [...new Set(characterIds)] } }, select: { id: true, name: true } });
  const toAdd = chars.filter((c) => !present.has(c.id));
  if (e.combatants.length + toAdd.length > MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
  await withUndo(e.id, 'add', toAdd.map((c) => c.name).join(', '), async () => {
    await prisma.combatant.createMany({ data: toAdd.map((c) => ({ encounterId: e.id, kind: 'character', characterId: c.id, hideStats: false })) });
    if (toAdd.length) await logCombat(e.id, 'join', { names: toAdd.map((c) => c.name), character: true }, { round: e.round });
    await addCompanions(e, toAdd.map((c) => c.id));
  });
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
  const npcId = input.npcId && (await prisma.storyNpc.count({ where: { id: input.npcId, storyId: e.storyId, ownerId: null } })) ? input.npcId : null;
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
  await withUndo(e.id, 'add', input.name, async () => {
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
        hidden: input.hidden,
        abilities: abilitiesFrom(tpl0?.stats),
        attack: input.attack,
        description: input.description,
        damageDice: input.damageDice,
        damageType: input.damageType,
        templateId,
        npcId,
      })),
    });
    await logJoin(e.id, e.round, names.map((name) => ({ name, hidden: input.hidden })), rolls.map((r) => ({ ...r, hidden: input.hidden })));
  });
  await touch(e.id);
  await syncEncounterTokens(e.id);
  await sendEncounter(req, res, e.id, rolls.length ? [{ type: 'initiative', rolls }] : []);
});

// ---------------------------------------------------------------- Begegnungsvorlagen

const templateDto = (t: { id: string; name: string; groups: string; createdAt: Date }): EncounterTemplateDto => ({
  id: t.id,
  name: t.name,
  groups: z.array(encounterTemplateGroupSchema).catch([]).parse(safeJson(t.groups)),
  createdAt: t.createdAt.toISOString(),
});

/** eigene Vorlagen (für jeden DM über alle Geschichten) */
combatRouter.get('/templates', async (req, res) => {
  const list = await prisma.encounterTemplate.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' } });
  res.json({ templates: list.map(templateDto) });
});

/** Monster und Verbündete des Kampfs als Vorlage speichern; gleichnamige („Ork 1“, „Ork 2“) mit gleichen Werten werden zur Gruppe */
combatRouter.post('/encounters/:id/template', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const { name } = validate(encounterTemplateSaveSchema, req.body);
  const groups: EncounterTemplateGroup[] = [];
  for (const c of e.combatants) {
    // Begleiter kommen mit ihrem Charakter, nicht aus der Vorlage
    if (c.kind === 'character' || c.masterId) continue;
    const g: EncounterTemplateGroup = encounterTemplateGroupSchema.parse({
      name: c.name.replace(/\s+\d+$/, '') || c.name,
      count: 1,
      ac: c.ac,
      hpMax: c.hpMax,
      initiativeBonus: Math.max(-10, Math.min(20, c.initiativeBonus)),
      cr: c.cr,
      hideStats: c.hideStats,
      hidden: c.hidden,
      allied: c.kind === 'ally',
      attack: c.attack,
      description: c.description,
      damageDice: c.damageDice,
      damageType: c.damageType,
      tactics: c.tactics,
      legendaryMax: c.legendaryMax,
      resistMax: c.resistMax,
      abilities: parseAbilities(c.abilities).map((a) => ({ ...a, used: 0 })),
      templateId: c.templateId,
    });
    const same = groups.find((x) => JSON.stringify({ ...x, count: 1 }) === JSON.stringify(g));
    if (same && same.count < 20) same.count++;
    else groups.push(g);
  }
  if (!groups.length) throw badRequest('no_monsters', 'No monsters to save');
  const existing = await prisma.encounterTemplate.findFirst({ where: { userId: req.user!.id, name } });
  const data = { name, groups: JSON.stringify(groups) };
  const t = existing ? await prisma.encounterTemplate.update({ where: { id: existing.id }, data }) : await prisma.encounterTemplate.create({ data: { ...data, userId: req.user!.id } });
  res.status(existing ? 200 : 201).json({ template: templateDto(t) });
});

/** Gegner einer Begegnungsvorlage in einen Kampf setzen, Initiative einzeln gewürfelt */
async function addTemplate(e: { id: string; round: number; combatants: { name: string }[] }, t: EncounterTemplate): Promise<InitiativeRoll[]> {
  return (await addGroups(e, templateDto(t).groups)).rolls;
}
/** ids = die neuen Teilnehmer in der Reihenfolge der Gruppen; ohne `log` protokolliert der Aufrufer (`logArrivals`) */
async function addGroups(e: { id: string; round: number; combatants: { name: string }[] }, groups: EncounterTemplateGroup[], log = true): Promise<Arrivals> {
  const total = groups.reduce((n, g) => n + g.count, 0);
  if (e.combatants.length + total > MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
  const known = new Map((await prisma.monsterTemplate.findMany({ where: { id: { in: groups.flatMap((g) => (g.templateId ? [g.templateId] : [])) } }, select: { id: true, stats: true } })).map((x) => [x.id, x.stats]));
  const taken = new Set(e.combatants.map((c) => c.name));
  const rolls: InitiativeRoll[] = [];
  const data: (Prisma.CombatantCreateManyInput & { id: string })[] = [];
  for (const g of groups) {
    // fortlaufende Nummern, ohne vorhandene Namen zu doppeln
    let n = g.count > 1 ? 1 : 2;
    for (let i = 0; i < g.count; i++) {
      let name = g.name;
      if (g.count > 1 || taken.has(name) || taken.has(`${name} 1`)) {
        while (taken.has(`${g.name} ${n}`)) n++;
        name = `${g.name} ${n}`;
      }
      taken.add(name);
      const roll = rollD20();
      const init = clampInitiative(roll + g.initiativeBonus);
      rolls.push({ name, roll, bonus: g.initiativeBonus, total: init });
      data.push({
        id: randomUUID(),
        encounterId: e.id,
        kind: g.allied ? 'ally' : 'monster',
        name: name.slice(0, 80),
        ac: g.ac,
        hpMax: g.hpMax,
        hpCurrent: g.hpMax,
        initiative: init,
        initiativeBonus: g.initiativeBonus,
        cr: g.cr,
        hideStats: g.hideStats,
        hidden: g.hidden,
        // ältere Vorlagen kennen die Liste noch nicht
        abilities: g.abilities ? JSON.stringify(g.abilities) : abilitiesFrom(known.get(g.templateId ?? '')),
        attack: g.attack,
        description: g.description,
        damageDice: g.damageDice,
        damageType: g.damageType,
        tactics: g.tactics,
        legendaryMax: g.legendaryMax,
        resistMax: g.resistMax,
        templateId: g.templateId && known.has(g.templateId) ? g.templateId : null,
      });
    }
  }
  await prisma.combatant.createMany({ data });
  const added = { rolls, ids: data.map((d) => d.id), joined: data.map((d) => ({ name: d.name ?? '', hidden: !!d.hidden })) };
  if (log) await logArrivals(e.id, e.round, added);
  return added;
}
const logArrivals = (id: string, round: number, a: Arrivals) => logJoin(id, round, a.joined, a.rolls.map((r, i) => ({ ...r, hidden: a.joined[i].hidden })));

/** Geplante Ereignisse: eigene Routen in combatEvents.ts */
const eventTools: EventTools = { load: loadEncounter, send: sendEncounter, group: groupOf, add: (e, groups) => addGroups(e, groups, false), logJoin: logArrivals };
eventRoutes(combatRouter, eventTools);

/** Vorlage in einen Kampf übernehmen: alle Gruppen mit einzeln gewürfelter Initiative */
combatRouter.post('/encounters/:id/template/:templateId', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  const t = await prisma.encounterTemplate.findFirst({ where: { id: String(req.params.templateId), userId: req.user!.id } });
  if (!t) throw notFound();
  const rolls = await withUndo(e.id, 'add', t.name, () => addTemplate(e, t));
  await touch(e.id);
  await syncEncounterTokens(e.id);
  await sendEncounter(req, res, e.id, [{ type: 'initiative', rolls }]);
});

combatRouter.delete('/templates/:templateId', async (req, res) => {
  const r = await prisma.encounterTemplate.deleteMany({ where: { id: String(req.params.templateId), userId: req.user!.id } });
  if (!r.count) throw notFound();
  res.status(204).end();
});

combatRouter.patch('/combatants/:id', async (req, res) => {
  const c = await loadCombatant(req, String(req.params.id));
  const input = validate(combatantUpdateSchema, req.body);
  await withUndo(c.encounterId, 'edit', await combatantName(c), () => patchCombatant(c.id, input));
  await touch(c.encounterId);
  await sendEncounter(req, res, c.encounterId);
});

const combatantName = async (c: Combatant) => (c.kind === 'character' && c.characterId ? ((await prisma.character.findUnique({ where: { id: c.characterId }, select: { name: true } }))?.name ?? '') : (await liveCombatant(c)).name);

async function patchCombatant(id: string, input: CombatantUpdate) {
  const c = await prisma.combatant.findUniqueOrThrow({ where: { id } });
  const data: Prisma.CombatantUpdateInput = {};
  if (input.initiative !== undefined) data.initiative = input.initiative;
  if (input.conditions !== undefined) data.conditions = JSON.stringify(normalizeConditions(input.conditions));
  const monsterFields = ['name', 'ac', 'initiativeBonus', 'cr', 'hpMax', 'hpCurrent', 'hideStats', 'attack', 'description', 'damageDice', 'damageType', 'legendaryMax', 'legendaryUsed', 'resistMax', 'resistUsed', 'hidden', 'abilities'] as const;
  if (c.kind === 'character' && c.characterId && input.conditions !== undefined && !normalizeConditions(input.conditions).some((x) => x.condition === 'concentrating')) {
    // Entfernt der DM die (aus dem Bogen stammende) Konzentration, endet sie auch im Charakterbogen
    const ch = await prisma.character.findUnique({ where: { id: c.characterId }, select: { data: true, userId: true, editors: { select: { userId: true } } } });
    const sheet = ch ? parseSheet(ch.data) : null;
    if (ch && sheet?.spellcasting.concentration) {
      sheet.spellcasting.concentration = null;
      await prisma.character.update({ where: { id: c.characterId }, data: { data: JSON.stringify(sheet) } });
      publishToUsers([ch.userId, ...ch.editors.map((x) => x.userId)], { type: 'character', characterId: c.characterId });
    }
  }
  if (c.kind === 'character' || c.masterId) {
    // Werte aus dem Charakterbogen sind hier nur lesbar
    if (monsterFields.some((k) => input[k] !== undefined)) throw badRequest('character_read_only', 'Character values come from the character sheet');
  } else {
    if (input.name !== undefined) data.name = input.name;
    if (input.ac !== undefined) data.ac = input.ac;
    if (input.initiativeBonus !== undefined) data.initiativeBonus = input.initiativeBonus;
    if (input.cr !== undefined) data.cr = input.cr;
    if (input.hideStats !== undefined) data.hideStats = input.hideStats;
    if (input.abilities !== undefined) data.abilities = JSON.stringify(input.abilities.map((a) => ({ ...a, used: Math.min(a.used ?? 0, a.max) })));
    if (input.legendaryMax !== undefined) data.legendaryMax = input.legendaryMax;
    if (input.legendaryUsed !== undefined) data.legendaryUsed = Math.min(input.legendaryUsed, input.legendaryMax ?? c.legendaryMax);
    if (input.resistMax !== undefined) data.resistMax = input.resistMax;
    if (input.resistUsed !== undefined) data.resistUsed = Math.min(input.resistUsed, input.resistMax ?? c.resistMax);
    if (input.attack !== undefined) data.attack = input.attack;
    if (input.tactics !== undefined) data.tactics = input.tactics;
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
  const secret = input.hidden ?? c.hidden;
  if (c.kind !== 'character' && input.hidden !== undefined && input.hidden !== c.hidden) await setHidden(c.encounterId, [{ id: c.id, name: input.name ?? c.name }], input.hidden);
  if (input.conditions !== undefined) {
    const before = parseConditions(c.conditions);
    const after = normalizeConditions(input.conditions);
    const name = await combatantName(c);
    for (const a of after) if (!before.some((b) => b.condition === a.condition)) await logCombat(c.encounterId, 'condition_on', { name, condition: a.condition, rounds: a.rounds, note: a.note }, { secret });
    for (const b of before) if (!after.some((a) => a.condition === b.condition)) await logCombat(c.encounterId, 'condition_off', { name, condition: b.condition }, { secret });
  }
  if (c.kind !== 'character' && data.hpCurrent !== undefined) await logHpChange(c.encounterId, input.name ?? c.name, c.hpCurrent, data.hpCurrent as number, { hidden: input.hideStats ?? c.hideStats, secret });
}

/** Schaden/Heilung für Monster, begrenzt auf 0 … LP-Maximum */
combatRouter.post('/combatants/:id/hp', async (req, res) => {
  const found = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { master: { select: { userId: true } } } });
  const own = found?.master?.userId === req.user!.id;
  // Spieler: nur der eigene Begleiter (dessen TP sie auch im Bogen ändern)
  const c = own ? found! : await loadCombatant(req, String(req.params.id));
  if (own) await loadEncounter(req, c.encounterId);
  const { delta } = validate(hpDeltaSchema, req.body);
  // Spielercharaktere: der DM wendet Schaden/Heilung im Bogen an (z. B. nach einem Angriff oder Rettungswurf)
  const apply = async () => applyHp(await prisma.combatant.findUniqueOrThrow({ where: { id: c.id } }), delta);
  // was Spieler selbst eintragen, nimmt der DM nicht versehentlich zurück
  const notices = await (isDm(req) ? withUndo(c.encounterId, 'hp', await combatantName(c), apply) : apply());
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
  const character = c.character;
  const sheet = parseSheet(character.data);
  const name = sheet.identity.name || character.name || '—';
  const notices: CombatNotice[] = [];
  const save = async () => {
    if (input.action === 'set') {
      sheet.combat.deathSuccesses = input.successes;
      sheet.combat.deathFailures = input.failures;
    } else {
      if (sheet.combat.deathFailures >= 3) throw badRequest('death_save_dead', 'The character is dead');
      if (sheet.combat.hpCurrent > 0) throw badRequest('death_save_not_down', 'Only at 0 hit points');
      const roll = input.own ?? randomInt(1, 21);
      // selbst gewürfelt: ohne Einzelwürfel im Verlauf, zählt nicht in die Würfelstatistik
      const dice = input.own === undefined ? [{ sides: 20, value: roll }] : [];
      const r = applyDeathSave(roll, sheet.combat.deathSuccesses, sheet.combat.deathFailures);
      sheet.combat.deathSuccesses = r.successes;
      sheet.combat.deathFailures = r.failures;
      if (r.revived) sheet.combat.hpCurrent = 1;
      notices.push({ type: 'deathSave', name, roll, result: r.result, successes: r.successes, failures: r.failures });
      // im Würfelverlauf der Geschichte (öffentlich) und im Protokoll
      await prisma.diceRoll.create({ data: { storyId: e.storyId, userId: req.user!.id, characterName: name, label: 'Todesrettungswurf', expression: '1W20', dice: JSON.stringify(dice), total: roll, visibility: 'public' } });
      if (dice.length) await recordDiceStat(e.storyId, req.user!.id, name, dice);
      publishToStory(e.storyId, { type: 'dice', storyId: e.storyId });
      void showRollOnDisplay(e.storyId, { id: `ds${Date.now()}`, name, label: 'Todesrettungswurf', expression: '1W20', mode: 'normal', dice, total: roll, success: roll >= 10 });
      await logCombat(e.id, 'death_save', { name, roll, result: r.result, successes: r.successes, failures: r.failures }, { round: e.round });
    }
    await prisma.character.update({ where: { id: character.id }, data: { data: JSON.stringify(sheet) } });
    publishToUsers([character.userId, ...character.editors.map((x) => x.userId)], { type: 'character', characterId: character.id });
  };
  // eigene Würfe der Spieler nimmt der DM nicht versehentlich zurück
  await (dm ? withUndo(e.id, 'deathSave', name, save) : save());
  await touch(e.id);
  await sendEncounter(req, res, e.id, notices);
});

async function removeCombatant(c: Combatant, name: string) {
  await prisma.combatant.delete({ where: { id: c.id } });
  await logCombat(c.encounterId, 'leave', { name }, { secret: c.hidden });
  await prisma.encounter.updateMany({ where: { id: c.encounterId, turnCombatantId: c.id }, data: { turnCombatantId: null } });
}

/** Begleiter eines kämpfenden Charakters holen oder wegschicken (Besitzer oder DM) */
combatRouter.put('/combatants/:id/companions/:rid', async (req, res) => {
  const hero = await prisma.combatant.findUnique({ where: { id: String(req.params.id) }, include: { character: { select: { userId: true } } } });
  if (!hero?.characterId || !hero.character) throw notFound();
  const e = await loadEncounter(req, hero.encounterId);
  if (!isDm(req) && hero.character.userId !== req.user!.id) throw forbidden();
  if (e.ended) throw conflict('encounter_ended', 'The encounter has ended');
  const { joined } = validate(companionJoinSchema, req.body);
  const rid = String(req.params.rid);
  const there = e.combatants.find((c) => c.masterId === hero.characterId && c.companionRid === rid);
  const row = e.combatants.find((c) => c.id === hero.id)!;
  const name = there?.name ?? parseSheet(row.character!.data).companions.find((c) => c.rid === rid)?.name;
  if (name === undefined) throw notFound();
  if (joined && !there && e.combatants.length >= MAX_COMBATANTS) throw badRequest('too_many_combatants', `At most ${MAX_COMBATANTS} combatants`);
  if (joined !== !!there) {
    const change = async () => void (joined ? await addCompanions(e, [hero.characterId!], rid) : await removeCombatant(there!, name));
    await (isDm(req) ? withUndo(e.id, joined ? 'add' : 'remove', name, change) : change());
    await touch(e.id);
    await syncEncounterTokens(e.id);
    // der Besitzer würfelt gleich Initiative
    if (joined) publishToUsers([hero.character.userId], { type: 'initiative_request', storyId: e.storyId, encounterId: e.id });
  }
  await sendEncounter(req, res, e.id);
});

combatRouter.delete('/combatants/:id', async (req, res) => {
  const c = await loadCombatant(req, String(req.params.id));
  const leftName = await combatantName(c);
  await withUndo(c.encounterId, 'remove', leftName, async () => {
    await removeCombatant(c, leftName);
    // mit dem Charakter gehen auch seine Begleiter
    if (c.characterId) for (const x of await prisma.combatant.findMany({ where: { encounterId: c.encounterId, masterId: c.characterId } })) await removeCombatant(x, await combatantName(x));
  });
  await touch(c.encounterId);
  await syncEncounterTokens(c.encounterId);
  await sendEncounter(req, res, c.encounterId);
});

/** Letzte Aktion des DM zurücknehmen (undoId aus der Anzeige, damit ein Doppelklick nicht zwei Aktionen trifft) */
combatRouter.post('/encounters/:id/undo/:undoId', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id), { manage: true });
  await undoLast(e.id, String(req.params.undoId));
  await sendEncounter(req, res, e.id);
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
  return { id: l.id, round: l.round, kind: l.kind as CombatLogDto['kind'], data, hidden: l.hidden, secret: l.secret, createdAt: l.createdAt.toISOString() };
};

/** Protokoll samt Würfen der Geschichte während des Kampfes (verdeckte Würfe nur für DMs bzw. die Würfelnden) */
/** Einträge je Seite im Kampf-Protokoll (lange Kämpfe) */
export const COMBAT_LOG_PAGE = 150;

combatRouter.get('/encounters/:id/log', async (req, res) => {
  const e = await loadEncounter(req, String(req.params.id));
  const dm = isDm(req);
  // Seitenweise von hinten (neueste zuerst): ?before=<Eintrags-id> lädt ältere, ?all=1 alles (zum Veröffentlichen)
  const all = req.query.all === '1';
  const cursor = typeof req.query.before === 'string' ? await prisma.combatLog.findFirst({ where: { id: req.query.before, encounterId: e.id } }) : null;
  const take = all ? 2000 : COMBAT_LOG_PAGE;
  const rows = await prisma.combatLog.findMany({
    where: { encounterId: e.id, ...(dm ? {} : { secret: false }) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
    take: take + 1,
  });
  const hasMore = rows.length > take;
  const entries = rows.slice(0, take).reverse();
  // Würfe nur aus dem Zeitraum dieser Seite
  const from = hasMore && entries.length ? entries[0].createdAt : e.createdAt;
  const to = cursor ? cursor.createdAt : e.ended ? e.updatedAt : null;
  const rolls = await prisma.diceRoll.findMany({
    where: { storyId: e.storyId, createdAt: { gte: from, ...(to ? (cursor ? { lt: to } : { lte: to }) : {}) }, ...(dm ? {} : { OR: [{ visibility: 'public' }, { userId: req.user!.id }] }) },
    include: { user: { select: { username: true } } },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  res.json({
    hasMore,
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
  const story = await prisma.story.findUniqueOrThrow({ where: { id: e.storyId }, select: { name: true, advancement: true } });
  if (story.advancement === 'milestone' && awards.some((a) => a.xp > 0)) throw badRequest('advancement_milestone', 'This story uses milestones');
  const given: { name: string; xp: number }[] = [];
  await withUndo(e.id, 'award', '', async () => {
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
      await endZones(e);
      await logCombat(e.id, 'end', {}, { round: e.round });
    }
  });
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
