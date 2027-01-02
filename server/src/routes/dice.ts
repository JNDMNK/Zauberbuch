import { randomInt } from 'node:crypto';
import { Router } from 'express';
import type { DiceRoll, User } from '@prisma/client';
import { DICE_SIDES, DICE_STATS_RANGES, diceCounts, luckOf, serverRollSchema, type DiceRollDto, type DiceStatsDto, type DiceStatsRow } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { dmStoryIds, storyRole } from '../lib/stories';
import { publishToStory, publishToUsers, showRollOnDisplay } from '../lib/events';

/**
 * Gemeinsamer Würfelverlauf je Geschichte. Gewürfelt wird auf dem Server (kryptografischer Zufall) – das Ergebnis
 * lässt sich also nicht fälschen. Verdeckte Würfe sehen nur die DMs der Geschichte und wer gewürfelt hat.
 */
export const diceRouter = Router();
diceRouter.use(requireAuth);

const KEEP = 200;

const toDto = (r: DiceRoll & { user: Pick<User, 'id' | 'username'> }): DiceRollDto => ({
  id: r.id,
  storyId: r.storyId,
  user: { id: r.user.id, username: r.user.username },
  characterName: r.characterName,
  label: r.label,
  expression: r.expression,
  mode: r.mode as DiceRollDto['mode'],
  modifier: r.modifier,
  dice: JSON.parse(r.dice) as DiceRollDto['dice'],
  total: r.total,
  visibility: r.visibility === 'dm' ? 'dm' : 'public',
  createdAt: r.createdAt.toISOString(),
});

async function member(req: Express.Request, storyId: string) {
  const role = await storyRole(req.user!, storyId);
  if (!role) throw notFound('story_not_found', 'Story not found');
  return role;
}

/** Laufende Statistik fortschreiben (nur öffentliche Würfe) */
export async function recordDiceStat(storyId: string, userId: string, characterName: string, dice: { sides: number; value: number }[]) {
  const c = diceCounts(dice);
  const name = characterName.trim().slice(0, 100);
  await prisma.diceStat.upsert({
    where: { storyId_userId_characterName: { storyId, userId, characterName: name } },
    create: { storyId, userId, characterName: name, rolls: 1, ...c },
    update: { rolls: { increment: 1 }, d20Rolls: { increment: c.d20Rolls }, d20Sum: { increment: c.d20Sum }, nat20: { increment: c.nat20 }, nat1: { increment: c.nat1 } },
  });
}

/** Spielabend = öffentliche Würfe der letzten 12 Stunden */
const SESSION_HOURS = 12;

export async function diceStats(storyId: string, range: DiceStatsDto['range']): Promise<DiceStatsDto> {
  const rows = new Map<string, DiceStatsRow & { d20Sum: number }>();
  const add = (userId: string, username: string, characterName: string, v: { rolls: number; d20Rolls: number; d20Sum: number; nat20: number; nat1: number }) => {
    const key = `${userId}\u0000${characterName}`;
    const r = rows.get(key) ?? { userId, username, characterName, rolls: 0, d20Rolls: 0, d20Sum: 0, avgD20: null, nat20: 0, nat1: 0 };
    r.rolls += v.rolls;
    r.d20Rolls += v.d20Rolls;
    r.d20Sum += v.d20Sum;
    r.nat20 += v.nat20;
    r.nat1 += v.nat1;
    rows.set(key, r);
  };
  if (range === 'all') {
    const stats = await prisma.diceStat.findMany({ where: { storyId }, include: { user: { select: { username: true } } } });
    for (const s of stats) add(s.userId, s.user.username, s.characterName, s);
  } else {
    const since = new Date(Date.now() - SESSION_HOURS * 3600_000);
    const rolls = await prisma.diceRoll.findMany({ where: { storyId, visibility: 'public', createdAt: { gte: since } }, include: { user: { select: { username: true } } } });
    for (const r of rolls) {
      let dice: { sides: number; value: number }[] = [];
      try {
        dice = JSON.parse(r.dice);
      } catch {
        /* defekter Eintrag */
      }
      if (dice.length) add(r.userId, r.user.username, r.characterName.trim(), { rolls: 1, ...diceCounts(dice) });
    }
  }
  const list: DiceStatsRow[] = [...rows.values()]
    .map(({ d20Sum, ...r }) => ({ ...r, avgD20: r.d20Rolls ? Math.round((d20Sum / r.d20Rolls) * 10) / 10 : null }))
    .sort((a, b) => b.rolls - a.rolls || a.username.localeCompare(b.username));
  return { range, rows: list, ...luckOf(list) };
}

diceRouter.get('/stories/:storyId/stats', async (req, res) => {
  const storyId = String(req.params.storyId);
  await member(req, storyId);
  const range = (DICE_STATS_RANGES as readonly string[]).includes(String(req.query.range)) ? (String(req.query.range) as DiceStatsDto['range']) : 'session';
  res.json(await diceStats(storyId, range));
});

diceRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const role = await member(req, storyId);
  const rolls = await prisma.diceRoll.findMany({
    where: { storyId, ...(role === 'dm' ? {} : { OR: [{ visibility: 'public' }, { userId: req.user!.id }] }) },
    include: { user: { select: { id: true, username: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ rolls: rolls.map(toDto), isDm: role === 'dm' });
});

diceRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await member(req, storyId);
  const input = validate(serverRollSchema, req.body);
  const dice: DiceRollDto['dice'] = [];
  const parts: string[] = [];
  for (const sides of DICE_SIDES) {
    const n = input.pool[String(sides) as keyof typeof input.pool] ?? 0;
    if (!n) continue;
    parts.push(`${n}W${sides}`);
    for (let i = 0; i < n; i++) {
      if (sides === 20 && input.mode !== 'normal') {
        const a = randomInt(1, 21);
        const b = randomInt(1, 21);
        const keep = input.mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
        dice.push({ sides, value: keep, dropped: keep === a ? b : a });
      } else dice.push({ sides, value: randomInt(1, sides + 1) });
    }
  }
  if (dice.length === 0) throw badRequest('dice_empty', 'Choose at least one die');
  if (dice.length > 60) throw badRequest('dice_too_many', 'Too many dice');
  let expression = parts.join(' + ');
  if (input.modifier) expression += ` ${input.modifier > 0 ? '+' : '−'} ${Math.abs(input.modifier)}`;
  // selbst gewürfelt: nur das Gesamtergebnis ist bekannt, die Statistik zählt es nicht mit
  const manual = input.own !== undefined;
  const total = input.own ?? dice.reduce((n, d) => n + d.value, 0) + input.modifier;
  if (manual) dice.length = 0;
  const roll = await prisma.diceRoll.create({
    data: { storyId, userId: req.user!.id, characterName: input.characterName, label: input.label, expression, mode: input.mode, modifier: input.modifier, dice: JSON.stringify(dice), total, visibility: input.visibility },
    include: { user: { select: { id: true, username: true } } },
  });
  if (input.visibility === 'public' && !manual) await recordDiceStat(storyId, req.user!.id, input.characterName, dice);
  // ältere Würfe der Geschichte entfernen
  const old = await prisma.diceRoll.findMany({ where: { storyId }, orderBy: { createdAt: 'desc' }, skip: KEEP, select: { id: true } });
  if (old.length) await prisma.diceRoll.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  if (input.visibility === 'public') {
    publishToStory(storyId, { type: 'dice', storyId });
    void showRollOnDisplay(storyId, { id: roll.id, name: roll.characterName || roll.user.username, label: roll.label, expression, mode: input.mode, dice, total });
  }
  else {
    // verdeckt: nur DMs der Geschichte und wer gewürfelt hat
    const dms = await prisma.storyMember.findMany({ where: { storyId, role: 'dm' }, select: { userId: true } });
    const admins = await prisma.user.findMany({ where: { role: 'admin' }, select: { id: true } });
    const adminDms = (await Promise.all(admins.map(async (a) => ((await dmStoryIds({ id: a.id, role: 'admin' })).includes(storyId) ? a.id : null)))).filter((x): x is string => !!x);
    publishToUsers([req.user!.id, ...dms.map((d) => d.userId), ...adminDms], { type: 'dice', storyId });
  }
  res.status(201).json({ roll: toDto(roll) });
});
