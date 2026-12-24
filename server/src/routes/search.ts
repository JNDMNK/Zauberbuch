import { Router } from 'express';
import type { SearchHitDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { badRequest } from '../lib/errors';
import { dmStoryIds, visibleStoryWhere } from '../lib/stories';
import { gameToday, viewerContext, visibleFor } from './quests';

/** Schnellsuche (Taste /): je Bereich die ersten Treffer, nur was der Benutzer sehen darf */
export const searchRouter = Router();
searchRouter.use(requireAuth);

const PER_KIND = 6;

searchRouter.get('/', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 80);
  if (q.length < 2) throw badRequest('query_too_short', 'Query too short');
  const locale = req.query.locale === 'en' ? 'en' : 'de';
  const user = req.user!;
  const has = { contains: q };
  const stories = await prisma.story.findMany({ where: visibleStoryWhere(user), select: { id: true, name: true } });
  const storyIds = stories.map((s) => s.id);
  const storyName = new Map(stories.map((s) => [s.id, s.name]));
  const dmIds = new Set(await dmStoryIds(user));
  const myChars = await viewerContext(user.id);

  const [spells, chars, npcs, maps, quests, wiki] = await Promise.all([
    prisma.spellTranslation.findMany({ where: { name: has }, select: { name: true, locale: true, spell: { select: { slug: true, level: true } } }, take: 40 }),
    prisma.character.findMany({ where: { name: has, OR: [{ userId: user.id }, { editors: { some: { userId: user.id } } }, { storyId: { in: [...dmIds] } }] }, select: { id: true, name: true, storyId: true }, take: PER_KIND }),
    prisma.storyNpc.findMany({
      where: { storyId: { in: storyIds }, OR: [{ name: has }, { role: has }], AND: [{ OR: [{ ownerId: user.id }, { ownerId: null, OR: [{ revealed: true }, { storyId: { in: [...dmIds] } }] }] }] },
      select: { id: true, name: true, role: true, storyId: true },
      take: PER_KIND,
    }),
    prisma.storyMap.findMany({ where: { storyId: { in: storyIds }, name: has, OR: [{ shown: true }, { storyId: { in: [...dmIds] } }] }, select: { id: true, name: true, storyId: true }, take: PER_KIND }),
    prisma.quest.findMany({ where: { storyId: { in: storyIds }, title: has }, include: { board: true, responses: true }, take: 30 }),
    prisma.wikiEntry.findMany({ where: { OR: [{ name: has }, { nameEn: has }] }, select: { id: true, kind: true, name: true, nameEn: true }, take: PER_KIND }),
  ]);

  // Zauber: je Zauber ein Treffer, bevorzugt in der Sprache der Oberfläche
  const bySlug = new Map<string, { name: string; level: number; pref: boolean }>();
  for (const s of spells) {
    const pref = s.locale === locale;
    const prev = bySlug.get(s.spell.slug);
    if (!prev || (pref && !prev.pref)) bySlug.set(s.spell.slug, { name: s.name, level: s.spell.level, pref });
  }
  const today = new Map<string, Awaited<ReturnType<typeof gameToday>>>();
  const visibleQuests = [];
  for (const qu of quests) {
    if (!dmIds.has(qu.storyId)) {
      if (!today.has(qu.storyId)) today.set(qu.storyId, await gameToday(qu.storyId));
      if (!visibleFor(qu, user.id, myChars, today.get(qu.storyId)!)) continue;
    }
    visibleQuests.push(qu);
    if (visibleQuests.length >= PER_KIND) break;
  }
  const rank = (title: string) => (title.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1);
  const sorted = <T extends { title: string }>(l: T[]) => l.sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title)).slice(0, PER_KIND);

  const hits: SearchHitDto[] = [
    ...sorted([...bySlug].map(([slug, s]) => ({ kind: 'spell' as const, id: slug, title: s.name, subtitle: String(s.level), link: `/spells/${slug}` }))),
    ...sorted(chars.map((c) => ({ kind: 'character' as const, id: c.id, title: c.name || '?', subtitle: c.storyId ? storyName.get(c.storyId) ?? '' : '', link: `/characters/${c.id}` }))),
    ...sorted(stories.filter((s) => s.name.toLowerCase().includes(q.toLowerCase())).map((s) => ({ kind: 'story' as const, id: s.id, title: s.name, subtitle: '', link: `/board/${s.id}` }))),
    ...sorted(npcs.map((n) => ({ kind: 'npc' as const, id: n.id, title: n.name, subtitle: [n.role, storyName.get(n.storyId)].filter(Boolean).join(' · '), link: `/board/${n.storyId}?tab=npcs&npc=${n.id}` }))),
    ...sorted(maps.map((m) => ({ kind: 'map' as const, id: m.id, title: m.name, subtitle: storyName.get(m.storyId) ?? '', link: `/board/${m.storyId}?tab=maps&map=${m.id}` }))),
    ...sorted(visibleQuests.map((qu) => ({ kind: 'quest' as const, id: qu.id, title: qu.title, subtitle: storyName.get(qu.storyId) ?? '', link: `/board/${qu.storyId}?tab=quests&quest=${qu.id}` }))),
    ...sorted(wiki.map((w) => ({ kind: 'wiki' as const, id: w.id, title: locale === 'en' && w.nameEn ? w.nameEn : w.name, subtitle: w.kind, link: `/wiki?tab=${w.kind}&entry=${w.id}` }))),
  ];
  res.json({ hits });
});
