import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { DEFAULT_LANGUAGES, DEFAULT_LIFESTYLES, DEFAULT_TOOLS, storyOptionLists, activeStorySchema, storyInputSchema, storyLevelUpSchema, storyUpdateSchema, type StoryLevelDto, type StoryInput, type StoryRole, type StoryUpdate } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { wikiGodNames, wikiLanguageNames } from './wiki';
import { validate } from '../lib/validate';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { notifyUsers } from '../lib/notifications';
import { moveToTrash } from '../lib/trash';
import { publishToUsers } from '../lib/events';
import { requireAdmin, requireAuth, requireEditor } from '../middleware/auth';
import { toUserDto } from '../lib/users';
import { dmStoryIds, roleFromMembership, storyRole, visibleStoryWhere } from '../lib/stories';
import { isEditorRole } from '@zauberbuch/shared';
import { buildStoryDtos, storyInclude } from './board';

/**
 * Geschichten-Verwaltung (Verwaltung → Geschichten): Admin und Moderatoren legen Geschichten an und vergeben
 * Rollen (Spieler / Dungeon Master). Diese Rollen bestimmen, was jemand auf Infotafel und Kampf sieht.
 * Außerdem: Auswahl der aktiven Geschichte für die Geschichten-Ansicht (für alle Benutzer).
 */
export const storiesRouter = Router();
storiesRouter.use(requireAuth);

/** Alle Mitglieder aus den Eingabeformen zusammenführen (members hat Vorrang vor memberIds/dmIds) */
function normalizeMembers(input: Pick<StoryInput, 'members' | 'memberIds' | 'dmIds'> | Pick<StoryUpdate, 'members' | 'memberIds' | 'dmIds'>): Map<string, StoryRole> | null {
  if (!input.members && !input.memberIds && !input.dmIds) return null;
  const map = new Map<string, StoryRole>();
  for (const id of input.memberIds ?? []) map.set(id, 'player');
  for (const id of input.dmIds ?? []) map.set(id, 'dm');
  for (const m of input.members ?? []) map.set(m.userId, m.role);
  return map;
}

async function setMembers(tx: Prisma.TransactionClient, storyId: string, members: Map<string, StoryRole>) {
  const existing = await tx.user.findMany({ where: { id: { in: [...members.keys()] } }, select: { id: true } });
  const valid = existing.map((u) => u.id);
  await tx.storyMember.deleteMany({ where: { storyId, userId: { notIn: valid } } });
  for (const id of valid) {
    const role = members.get(id)!;
    await tx.storyMember.upsert({ where: { storyId_userId: { storyId, userId: id } }, create: { storyId, userId: id, role }, update: { role } });
  }
}

async function dto(user: Express.Request['user'], id: string) {
  const s = await prisma.story.findUniqueOrThrow({ where: { id }, include: storyInclude });
  return (await buildStoryDtos(user!, [s]))[0];
}

/** Verwaltung: alle Geschichten mit Mitgliedern und Rollen (Dungeon Master ohne Verwaltungsrolle: nur ihre Geschichten) */
storiesRouter.get('/', async (req, res) => {
  const me = req.user!;
  const where = isEditorRole(me.role) ? {} : { id: { in: await dmStoryIds(me) } };
  if (!isEditorRole(me.role) && (where.id?.in.length ?? 0) === 0) throw forbidden();
  const stories = await prisma.story.findMany({ where, orderBy: [{ archived: 'asc' }, { name: 'asc' }], include: storyInclude });
  res.json({ stories: await buildStoryDtos(req.user!, stories) });
});

/** Benutzerliste zur Auswahl der Mitglieder */
storiesRouter.get('/users', requireEditor, async (_req, res) => {
  const users = await prisma.user.findMany({ select: { id: true, username: true, role: true }, orderBy: { username: 'asc' } });
  res.json({ users });
});

storiesRouter.post('/', requireEditor, async (req, res) => {
  const input = validate(storyInputSchema, req.body);
  const members = normalizeMembers(input) ?? new Map<string, StoryRole>();
  // Ein Moderator, der eine Geschichte anlegt, wird (sofern nicht anders angegeben) ihr Dungeon Master
  if (req.user!.role !== 'admin' && !members.has(req.user!.id)) members.set(req.user!.id, 'dm');
  // Neue Geschichten starten mit den Sprachen aus dem Wiki (der DM kann sie danach anpassen)
  const wikiLangs = await wikiLanguageNames();
  const wikiGods = await wikiGodNames();
  const story = await prisma.$transaction(async (tx) => {
    // Neue Geschichten erhalten die Standard-Lebensstile (anpassbar unter Verwaltung → Geschichten)
    const s = await tx.story.create({ data: { name: input.name, description: input.description, lifestyles: JSON.stringify(input.lifestyles ?? DEFAULT_LIFESTYLES), languages: JSON.stringify(input.languages ?? (wikiLangs.length ? wikiLangs : DEFAULT_LANGUAGES)), gods: JSON.stringify(input.gods ?? wikiGods), tools: JSON.stringify(input.tools ?? DEFAULT_TOOLS), sources: input.sources ? JSON.stringify(input.sources) : '', advancement: input.advancement ?? 'xp' } });
    await setMembers(tx, s.id, members);
    return s;
  });
  res.status(201).json({ story: await dto(req.user, story.id) });
});

storiesRouter.patch('/:id', async (req, res) => {
  const id = String(req.params.id);
  const story = await prisma.story.findUnique({ where: { id }, include: { members: true } });
  if (!story) throw notFound();
  const me = req.user!;
  // Dungeon Master der Geschichte (ohne Verwaltungsrolle) darf nur die Einstellungen ändern – nicht Name, Mitglieder, Archiv
  const editor = isEditorRole(me.role);
  if (!editor && !(await dmStoryIds(me)).includes(id)) throw forbidden();
  const parsed = validate(storyUpdateSchema, req.body);
  const input = editor ? parsed : { ...parsed, name: undefined, archived: undefined, members: undefined, memberIds: undefined, dmIds: undefined };
  const members = normalizeMembers(input);
  const before = story.members.find((m) => m.userId === me.id)?.role ?? null;
  await prisma.$transaction(async (tx) => {
    await tx.story.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.archived !== undefined ? { archived: input.archived } : {}),
        ...(input.lifestyles !== undefined ? { lifestyles: JSON.stringify(input.lifestyles) } : {}),
        ...(input.languages !== undefined ? { languages: JSON.stringify(input.languages) } : {}),
        ...(input.gods !== undefined ? { gods: JSON.stringify(input.gods) } : {}),
        ...(input.tools !== undefined ? { tools: JSON.stringify(input.tools) } : {}),
        ...(input.sources !== undefined ? { sources: input.sources ? JSON.stringify(input.sources) : '' } : {}),
        ...(input.advancement !== undefined ? { advancement: input.advancement } : {}),
      },
    });
    if (members) await setMembers(tx, id, members);
  });
  // EP oder Meilensteine umgestellt: offene Bögen laden nach
  if (input.advancement !== undefined && input.advancement !== story.advancement) await refreshSheets(id);
  // Admin gibt seine Spielerrolle auf (Wechsel zu DM oder ausgetragen) -> er sieht wieder alles: DMs informieren
  if (me.role === 'admin' && members && before === 'player' && members.get(me.id) !== 'player') {
    const dms = [...members.entries()].filter(([uid, role]) => role === 'dm' && uid !== me.id).map(([uid]) => uid);
    await notifyUsers(dms, 'admin_story_role_changed', { admin: me.username, story: input.name ?? story.name, link: `/board/${id}` });
  }
  res.json({ story: await dto(req.user, id) });
});

async function refreshSheets(storyId: string) {
  const list = await prisma.character.findMany({ where: { storyId }, select: { id: true, userId: true, editors: { select: { userId: true } } } });
  for (const c of list) publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
}

// ---------------------------------------------------------------- Meilenstein für die ganze Gruppe

async function storyLevels(storyId: string): Promise<StoryLevelDto[]> {
  const list = await prisma.character.findMany({ where: { storyId }, select: { id: true, name: true, level: true, milestoneLevel: true, user: { select: { username: true } } }, orderBy: { name: 'asc' } });
  return list.map((c) => ({ id: c.id, name: c.name || '—', player: c.user.username, level: c.level, granted: c.milestoneLevel !== null && c.milestoneLevel > c.level ? c.milestoneLevel : null }));
}

async function assertDm(user: NonNullable<Express.Request['user']>, storyId: string) {
  const role = await storyRole(user, storyId);
  if (!role) throw notFound();
  if (role !== 'dm') throw forbidden();
}

storiesRouter.get('/:id/levels', async (req, res) => {
  const id = String(req.params.id);
  await assertDm(req.user!, id);
  res.json({ characters: await storyLevels(id) });
});

/** Allen Charakteren der Geschichte eine Stufe geben (nur bei Meilensteinen); bei den Spielern öffnet sich der Aufstieg */
storiesRouter.post('/:id/level-up', async (req, res) => {
  const id = String(req.params.id);
  await assertDm(req.user!, id);
  const { action } = validate(storyLevelUpSchema, req.body);
  const story = await prisma.story.findUniqueOrThrow({ where: { id }, select: { advancement: true } });
  if (action === 'grant' && story.advancement !== 'milestone') throw badRequest('advancement_xp', 'This story uses experience points');
  const list = await prisma.character.findMany({ where: { storyId: id }, include: { editors: { select: { userId: true } } } });
  const changed: { c: (typeof list)[number]; level: number | null }[] = [];
  for (const c of list) {
    // noch nicht genutzte Freigaben bleiben erhalten, die neue Stufe kommt dazu
    const open = c.milestoneLevel !== null && c.milestoneLevel > c.level ? c.milestoneLevel : null;
    const level = action === 'revoke' ? null : Math.min(20, (open ?? c.level) + 1);
    if (level === open || (level !== null && level <= c.level)) continue;
    changed.push({ c, level });
  }
  await prisma.$transaction(changed.map(({ c, level }) => prisma.character.update({ where: { id: c.id }, data: { milestoneLevel: level } })));
  for (const { c, level } of changed) {
    publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
    if (level === null) continue;
    publishToUsers([c.userId], { type: 'level_up', storyId: id, characterId: c.id });
    if (c.userId !== req.user!.id) await notifyUsers([c.userId], 'milestone_granted', { dm: req.user!.username, character: c.name || '—', level: String(level), link: `/characters/${c.id}?levelup=1` });
  }
  res.json({ characters: await storyLevels(id), changed: changed.length });
});

/** Geschichte samt Beiträgen und Kämpfen löschen (in den Papierkorb) – nur Admin */
storiesRouter.delete('/:id', requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.story.findUnique({ where: { id } }))) throw notFound();
  await moveToTrash('story', id, req.user!);
  res.status(204).end();
});

// ---------------------------------------------------------------- Geschichten-Ansicht

/** Geschichten, auf die der Benutzer umschalten kann, inkl. eigener Rolle */
storiesRouter.get('/mine', async (req, res) => {
  const stories = await prisma.story.findMany({
    where: { archived: false, ...visibleStoryWhere(req.user!) },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, languages: true, tools: true, gods: true, sources: true, advancement: true, members: { where: { userId: req.user!.id }, select: { role: true } } },
  });
  const [languages, gods] = await Promise.all([wikiLanguageNames(), wikiGodNames()]);
  res.json({
    stories: stories.map((s) => {
      const lists = storyOptionLists(s, { languages, gods });
      return { id: s.id, name: s.name, role: roleFromMembership(req.user!, s.members[0]?.role), languages: lists.languages, tools: lists.tools, gods: lists.gods, sources: lists.sources, advancement: lists.advancement };
    }),
  });
});

/** Aktive Geschichte setzen (null = Allgemein) */
storiesRouter.put('/active', async (req, res) => {
  const { storyId } = validate(activeStorySchema, req.body);
  if (storyId) {
    const visible = await prisma.story.findFirst({ where: { id: storyId, archived: false, ...visibleStoryWhere(req.user!) }, select: { id: true } });
    if (!visible) throw badRequest('story_not_found', 'Story not found');
  }
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: { activeStoryId: storyId } });
  res.json({ user: toUserDto(user) });
});

