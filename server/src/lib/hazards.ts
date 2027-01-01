import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import type { StoryMap } from '@prisma/client';
import {
  HAZARDS,
  applyWildShapeHp,
  characterSheetSchema,
  concentrationDc,
  gridOf,
  hazardDefense,
  hazardDice,
  hazardUnder,
  mapHazardSchema,
  mapPlanSchema,
  mapTokenSchema,
  monsterStatsSchema,
  parseDamageDice,
  planHazardAt,
  tokenCells,
  type CharacterSheet,
  type CombatNotice,
  type HazardKind,
  type MapHazard,
  type MapToken,
} from '@zauberbuch/shared';
import { prisma } from './prisma';
import { conflict } from './errors';
import { publishToStory, publishToUsers } from './events';
import { liveCombatant } from './companions';

const list = <S extends z.ZodType>(raw: string, schema: S): z.output<S>[] => {
  try {
    return z.array(schema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};
export const hazardsOf = (m: Pick<StoryMap, 'hazards'>): MapHazard[] => list(m.hazards, mapHazardSchema);

/** Vorschläge ändern, ohne gleichzeitige Änderungen (zwei Figuren, zwei DMs) zu überschreiben; fn: null = nichts zu tun */
async function changeHazards(mapId: string, fn: (all: MapHazard[]) => MapHazard[] | null): Promise<boolean> {
  for (let n = 0; n < 10; n++) {
    const m = await prisma.storyMap.findUnique({ where: { id: mapId }, select: { hazards: true } });
    const next = m && fn(hazardsOf(m));
    if (!next) return false;
    if ((await prisma.storyMap.updateMany({ where: { id: mapId, hazards: m.hazards }, data: { hazards: JSON.stringify(next) } })).count) return true;
  }
  throw conflict('hazard_busy', 'Suggestions changed at the same time');
}

/** Vorschlag herausnehmen; false = schon erledigt (z. B. Doppelklick) */
export const takeHazard = (mapId: string, id: string) => changeHazards(mapId, (all) => (all.some((h) => h.id === id) ? all.filter((h) => h.id !== id) : null));

/** Wen der Schaden trifft: Teilnehmer eines laufenden Kampfs, sonst den Bogen des Charakters; null = Figur ohne Lebenspunkte */
export async function hazardTarget(storyId: string, mapId: string, token: MapToken) {
  const combatant = token.combatantId
    ? await prisma.combatant.findFirst({ where: { id: token.combatantId, encounter: { ended: false, storyId } }, include: { template: { select: { stats: true } } } })
    : token.characterId
      ? await prisma.combatant.findFirst({ where: { characterId: token.characterId, encounter: { ended: false, storyId, mapId } }, include: { template: { select: { stats: true } } }, orderBy: { encounter: { updatedAt: 'desc' } } })
      : null;
  if (combatant) return { combatant, characterId: null };
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, storyId }, select: { id: true } }) : null;
  return character ? { combatant: null, characterId: character.id } : null;
}

function rollDice(dice: string): { rolls: number[]; total: number } {
  const p = parseDamageDice(dice);
  if (!p) return { rolls: [], total: Number(dice) || 0 };
  const rolls = Array.from({ length: p.dice.count }, () => randomInt(1, p.dice.sides + 1));
  return { rolls, total: Math.max(0, rolls.reduce((a, b) => a + b, 0) + (typeof p.bonus === 'number' ? p.bonus : 0)) };
}

const hazardMap = (m: StoryMap) => {
  if (!m.plan) return null;
  try {
    const plan = mapPlanSchema.parse(JSON.parse(m.plan));
    const at = planHazardAt(plan), g = gridOf(m);
    return { plan, under: (t: MapToken) => hazardUnder(at, tokenCells(g, t)) };
  } catch {
    return null;
  }
};

async function suggest(m: StoryMap, token: MapToken, kind: HazardKind, dice: string, reason: MapHazard['reason']) {
  if (dice === '0') return;
  const target = await hazardTarget(m.storyId, m.id, token);
  if (!target) return;
  const c = target.combatant && (await liveCombatant(target.combatant));
  let defense: ReturnType<typeof hazardDefense> = null;
  if (c && c.kind !== 'character') {
    if (c.hpMax > 0 && c.hpCurrent <= 0) return;
    const stats = monsterStatsSchema.safeParse(JSON.parse(c.template?.stats || '{}'));
    if (stats.success) defense = hazardDefense(stats.data, HAZARDS[kind].type);
    if (defense === 'immune') return;
  }
  const { rolls, total } = rollDice(dice);
  const amount = defense === 'resistant' ? Math.floor(total / 2) : defense === 'vulnerable' ? total * 2 : total;
  const h: MapHazard = { id: randomBytes(6).toString('hex'), tokenId: token.id, name: token.label, kind, reason, dice, rolls, total, amount, defense };
  // je Figur und Anlass höchstens ein offener Vorschlag, der neueste zählt
  await changeHazards(m.id, (all) => [...all.filter((x) => x.tokenId !== token.id || x.reason !== reason), h].slice(-50));
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId }, 'dm');
}

/** Figur wurde gezogen: Schaden nur, wenn sie die Gefahr neu betritt (nicht bei Schritten innerhalb der Lava) */
export async function hazardOnMove(m: StoryMap, token: MapToken, to: { x: number; y: number }) {
  const map = hazardMap(m);
  const kind = map?.under({ ...token, ...to });
  if (map && kind && map.under(token) !== kind) await suggest(m, token, kind, hazardDice(map.plan, kind), 'enter');
}

/** Zugbeginn: steht die Figur des Teilnehmers in einer Gefahr? */
export async function hazardOnTurn(mapId: string, combatant: { id: string; characterId: string | null }) {
  const m = await prisma.storyMap.findUnique({ where: { id: mapId } });
  const map = m && hazardMap(m);
  if (!map) return;
  const tokens = list(m.tokens, mapTokenSchema);
  const token = tokens.find((t) => t.combatantId === combatant.id) ?? tokens.find((t) => combatant.characterId && !t.combatantId && t.characterId === combatant.characterId);
  const kind = token && map.under(token);
  if (kind) await suggest(m, token, kind, hazardDice(map.plan, kind), 'turn');
}

/** Schaden außerhalb eines Kampfs in den Bogen eintragen (temporäre TP und Tiergestalt zuerst, wie im Kampf) */
export async function damageCharacter(characterId: string, amount: number): Promise<CombatNotice[]> {
  const ch = await prisma.character.findUnique({ where: { id: characterId }, include: { editors: { select: { userId: true } } } });
  if (!ch || amount <= 0) return [];
  const notices: CombatNotice[] = [];
  let sheet: CharacterSheet = characterSheetSchema.parse(JSON.parse(ch.data));
  const name = sheet.identity.name || ch.name;
  if (sheet.wildShape.active) {
    const form = sheet.wildShape.form;
    const r = applyWildShapeHp(sheet, -amount);
    sheet = r.sheet;
    if (r.reverted) notices.push({ type: 'wildShapeEnded', name, note: form });
  } else {
    const temp = Math.min(sheet.combat.hpTemp || 0, amount);
    sheet.combat.hpTemp = (sheet.combat.hpTemp || 0) - temp;
    sheet.combat.hpCurrent = Math.max(0, (sheet.combat.hpCurrent ?? 0) - (amount - temp));
    const conc = sheet.spellcasting.concentration;
    if (conc?.name && sheet.combat.hpCurrent === 0) {
      sheet.spellcasting.concentration = null;
      notices.push({ type: 'concentrationLost', name, note: conc.name });
    } else if (conc?.name) notices.push({ type: 'concentrationCheck', name, dc: concentrationDc(-amount), note: conc.name });
  }
  await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(sheet) } });
  publishToUsers([ch.userId, ...ch.editors.map((e) => e.userId)], { type: 'character', characterId: ch.id });
  return notices;
}
