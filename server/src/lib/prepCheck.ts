import { characterSheetSchema, levelForXp, seriesDates, type PlanStep, type PrepCheckDto, type PrepCode, type PrepItemDto, type PrepLevel, type SessionPlanDto } from '@zauberbuch/shared';
import { prisma } from './prisma';

/** Vorbereitungs-Check: offene Schritte im Ablauf, Termin mit Zusagen, Charaktere und liegen gebliebene Kämpfe prüfen */
export async function prepCheck(storyId: string, userId: string, plan: SessionPlanDto | null, now = new Date()): Promise<PrepCheckDto> {
  const items: PrepItemDto[] = [];
  const board = `/board/${storyId}`;
  const add = (level: PrepLevel, code: PrepCode, extra: Partial<PrepItemDto> = {}) => items.push({ level, code, step: null, stepKind: null, names: [], at: null, count: null, link: null, ...extra });

  if (!plan) add('missing', 'noPlan');
  else if (!plan.steps.length) add('missing', 'noSteps');
  else if (plan.steps.every((s) => s.done)) add('warn', 'allDone');
  else {
    const before = items.length;
    await checkSteps(storyId, userId, plan.steps, (level, code, i, s, extra) => add(level, code, { step: i + 1, stepKind: s.kind, ...extra }));
    if (items.length === before) add('ok', 'planReady', { count: plan.steps.filter((s) => !s.done).length });
  }

  // ------------------------------------------------------------ Termin und Zusagen
  const [members, story] = await Promise.all([
    prisma.storyMember.findMany({ where: { storyId }, select: { userId: true, role: true, user: { select: { username: true } } }, orderBy: { user: { username: 'asc' } } }),
    prisma.story.findUniqueOrThrow({ where: { id: storyId }, select: { advancement: true } }),
  ]);
  const players = members.filter((m) => m.role !== 'dm');
  const next = await nextSession(storyId, now);
  const dates = `${board}?tab=dates`;
  if (next) {
    add('ok', 'date', { at: next.at.toISOString(), names: next.title ? [next.title] : [], link: dates });
    const open = players.filter((p) => !next.answers.has(p.userId)).map((p) => p.user.username);
    const no = players.filter((p) => next.answers.get(p.userId) === 'no').map((p) => p.user.username);
    if (open.length) add('warn', 'rsvpOpen', { names: open, link: dates });
    if (no.length) add('warn', 'rsvpNo', { names: no, link: dates });
    if (players.length && !open.length && !no.length) add('ok', 'rsvpAll', { link: dates });
  } else if (await prisma.sessionPoll.count({ where: { storyId, status: 'open' } })) add('warn', 'pollOpen', { link: dates });
  else add('warn', 'noDate', { link: dates });

  // ------------------------------------------------------------ Charaktere
  const characters = await prisma.character.findMany({ where: { storyId }, select: { id: true, name: true, userId: true, level: true, milestoneLevel: true, data: true, editors: { select: { userId: true } } }, orderBy: { name: 'asc' } });
  const without = players.filter((p) => !characters.some((c) => c.userId === p.userId || c.editors.some((e) => e.userId === p.userId))).map((p) => p.user.username);
  if (without.length) add('warn', 'noCharacter', { names: without, link: `${board}?tab=party` });
  const pending = characters.filter((c) => (story.advancement === 'milestone' ? (c.milestoneLevel ?? 0) > c.level : c.level < 20 && levelForXp(xpOf(c.data)) > c.level)).map((c) => c.name || '—');
  if (pending.length) add('warn', 'levelUps', { names: pending });

  // ------------------------------------------------------------ vom letzten Mal
  const last = await prisma.gameNight.findFirst({ where: { storyId, endedAt: { not: null } }, orderBy: { startedAt: 'desc' } });
  if (last && !(await prisma.boardPost.count({ where: { storyId, category: 'sessions', deletedAt: null, createdAt: { gte: last.startedAt } } }))) add('warn', 'recapMissing', { at: last.startedAt.toISOString(), link: board });
  const used = new Set((plan?.steps ?? []).filter((s) => !s.done).map((s) => s.refId));
  const running = (await prisma.encounter.findMany({ where: { storyId, ended: false, turnCombatantId: { not: null } }, select: { id: true, name: true }, orderBy: { updatedAt: 'desc' } })).filter((e) => !used.has(e.id));
  if (running.length) add('warn', 'openFights', { names: running.map((e) => e.name), link: running.length === 1 ? `/combat/${running[0].id}` : '/combat' });

  const order: Record<PrepLevel, number> = { missing: 0, warn: 1, ok: 2 };
  return { plan: plan ? { id: plan.id, title: plan.title } : null, items: items.sort((a, b) => order[a.level] - order[b.level]) };
}

function xpOf(raw: string): number {
  try {
    return characterSheetSchema.parse(JSON.parse(raw)).identity.xp;
  } catch {
    return 0;
  }
}

async function checkSteps(storyId: string, userId: string, steps: PlanStep[], add: (level: PrepLevel, code: PrepCode, i: number, s: PlanStep, extra?: Partial<PrepItemDto>) => void) {
  const dms = await prisma.storyMember.findMany({ where: { storyId, role: 'dm' }, select: { userId: true } });
  const templateIds = steps.flatMap((s) => (s.combat?.templateId ? [s.combat.templateId] : []));
  const [maps, handouts, boards, sounds, fights, templates] = await Promise.all([
    prisma.storyMap.findMany({ where: { storyId }, select: { id: true } }),
    prisma.handout.findMany({ where: { storyId }, select: { id: true } }),
    prisma.questBoard.findMany({ where: { storyId }, select: { id: true } }),
    prisma.storySound.findMany({ where: { storyId, kind: 'music' }, select: { id: true } }),
    prisma.encounter.findMany({ where: { storyId, id: { in: steps.flatMap((s) => (s.refId ? [s.refId] : [])) } }, select: { id: true, name: true, ended: true, mapId: true, _count: { select: { combatants: { where: { kind: 'monster' } } } } } }),
    prisma.encounterTemplate.findMany({ where: { id: { in: templateIds }, userId: { in: [userId, ...dms.map((d) => d.userId)] } }, select: { id: true, name: true, groups: true } }),
  ]);
  const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id);
  for (const [i, s] of steps.entries()) {
    if (s.done) continue;
    if (s.kind === 'note') {
      if (!s.text) add('warn', 'noteEmpty', i, s);
    } else if (s.kind === 'scene') {
      const sc = s.scene;
      if (!sc || (!sc.mapId && !sc.imageUrl && !sc.title && !sc.soundId && sc.weather === 'keep')) add('warn', 'sceneEmpty', i, s);
      if (sc?.mapId && !has(maps, sc.mapId)) add('missing', 'mapGone', i, s);
      if (sc?.soundId && sc.soundId !== 'stop' && !has(sounds, sc.soundId)) add('missing', 'soundGone', i, s);
    } else if (s.kind === 'combat') {
      const fight = s.refId ? fights.find((f) => f.id === s.refId) : undefined;
      const tpl = s.combat?.templateId ? templates.find((x) => x.id === s.combat!.templateId) : undefined;
      if (fight) {
        // schon angelegt: der Kampf zählt, nicht mehr die Vorlage
        if (fight.ended) add('warn', 'fightEnded', i, s, { names: [fight.name], link: `/combat/${fight.id}` });
        else if (!fight._count.combatants) add('warn', 'fightEmpty', i, s, { names: [fight.name], link: `/combat/${fight.id}` });
      } else if (s.combat?.templateId) {
        if (!tpl) add('missing', 'templateGone', i, s);
        else if (tpl.groups === '[]') add('warn', 'templateEmpty', i, s, { names: [tpl.name] });
      } else add('missing', s.refId ? 'refGone' : 'combatNothing', i, s);
      if (s.combat?.mapId) {
        if (!has(maps, s.combat.mapId)) add('missing', 'mapGone', i, s);
      } else if ((tpl && !fight) || (fight && !fight.mapId && !fight.ended)) add('warn', 'combatNoMap', i, s);
    } else if (!s.refId) add('missing', 'noRef', i, s);
    else if (!has(s.kind === 'map' ? maps : s.kind === 'handout' ? handouts : boards, s.refId)) add('missing', 'refGone', i, s);
  }
}

/** nächster nicht abgesagter Termin: feste Serie oder festgelegte Abstimmung, mit den Antworten der Mitglieder */
async function nextSession(storyId: string, now: Date): Promise<{ title: string; at: Date; answers: Map<string, string> } | null> {
  const found: { title: string; at: Date; load: () => Promise<Map<string, string>> }[] = [];
  for (const s of await prisma.gameSeries.findMany({ where: { storyId, active: true } })) {
    const skipped = safeList(s.skipped);
    const day = seriesDates(s.startDate, s.intervalWeeks, 12, now).find((d) => !skipped.includes(d));
    if (!day) continue;
    found.push({ title: s.title, at: new Date(`${day}T${s.time}:00`), load: async () => new Map((await prisma.seriesRsvp.findMany({ where: { seriesId: s.id, date: day } })).map((r) => [r.userId, r.status])) });
  }
  // ein gerade laufender Abend zählt noch als nächster Termin
  const since = new Date(now.getTime() - 12 * 3600_000);
  for (const p of await prisma.sessionPoll.findMany({ where: { storyId, status: 'decided', decidedOptionId: { not: null } }, include: { options: { include: { votes: true } } } })) {
    const opt = p.options.find((o) => o.id === p.decidedOptionId);
    if (opt && opt.startsAt >= since) found.push({ title: p.title, at: opt.startsAt, load: async () => new Map(opt.votes.map((v) => [v.userId, v.answer])) });
  }
  const first = found.sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  return first ? { title: first.title, at: first.at, answers: await first.load() } : null;
}

function safeList(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
