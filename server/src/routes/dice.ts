import { randomInt } from 'node:crypto';
import { Router } from 'express';
import type { DiceRoll, User } from '@prisma/client';
import { DICE_SIDES, serverRollSchema, type DiceRollDto } from '@zauberbuch/shared';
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
  const total = dice.reduce((n, d) => n + d.value, 0) + input.modifier;
  const roll = await prisma.diceRoll.create({
    data: { storyId, userId: req.user!.id, characterName: input.characterName, label: input.label, expression, mode: input.mode, modifier: input.modifier, dice: JSON.stringify(dice), total, visibility: input.visibility },
    include: { user: { select: { id: true, username: true } } },
  });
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
