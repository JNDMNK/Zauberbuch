import express, { Router } from 'express';
import type { Character, CharacterNote, User } from '@prisma/client';
import {
  CHARACTER_EXPORT_FORMAT,
  MAX_ATTACKS,
  characterImportSchema,
  characterSheetSchema,
  giveItemSchema,
  characterNoteSchema,
  NOTE_CATEGORIES,
  type CharacterNoteDto,
  createCharacterSchema,
  type CharacterExportFile,
  type CharacterImportPreview,
  type CharacterImportPreviewItem,
  type CharacterImportResult,
  isEditorRole,
  updateCharacterSchema,
  mergeCharacterSchema,
  applySheetPatch,
  updateCharacterNoteSchema,
  mergeText,
  type CharacterDto,
  type CharacterSheet,
  type CharacterSummaryDto,
  type CharacterSettingsDto,
  characterSettingsSchema,
  parseLifestyles,
  storyOptionLists,
  lifestyleCost,
  type CharacterVersionDto,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { moveToTrash } from '../lib/trash';
import { publishToStory, publishToUsers } from '../lib/events';
import { logCombat, logHpChange } from '../lib/combatLog';
import { logCompanionHp } from '../lib/companions';
import { wikiGodNames, wikiLanguageNames } from './wiki';
import { validate } from '../lib/validate';
import { notifyUsers } from '../lib/notifications';
import { z } from 'zod';

const milestoneSchema = z.object({ level: z.number().int().min(2).max(20).nullable() });
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { dmStoryIds, storyRole, visibleStoryWhere } from '../lib/stories';

/**
 * Charakterbögen: Jeder Benutzer verwaltet beliebig viele eigene Charaktere.
 * Admin und Dungeon Master dürfen alle Bögen lesen (nicht bearbeiten).
 */
export const charactersRouter = Router();

charactersRouter.use(requireAuth);

const MAX_PER_USER = 50;

function parseSheet(raw: string): CharacterSheet {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
}

function summaryFields(sheet: CharacterSheet) {
  return {
    name: sheet.identity.name,
    classLevel: sheet.identity.classLevel,
    race: sheet.identity.race,
    level: sheet.identity.level,
  };
}

type WithStory = { story?: { id: string; name: string } | null };

function toSummary(c: Character & WithStory, owner?: Pick<User, 'id' | 'username'>): CharacterSummaryDto {
  return {
    id: c.id,
    name: c.name,
    classLevel: c.classLevel,
    race: c.race,
    level: c.level,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    ...(owner ? { owner: { id: owner.id, username: owner.username } } : {}),
    story: c.story ? { id: c.story.id, name: c.story.name } : null,
  };
}

const summarySelect = { id: true, name: true, classLevel: true, race: true, level: true, createdAt: true, updatedAt: true, userId: true, storyId: true, story: { select: { id: true, name: true } } } as const;

/** Eigene Charaktere und Bögen, bei denen man Mitbearbeiter ist */
charactersRouter.get('/', async (req, res) => {
  const [list, shared] = await Promise.all([
    prisma.character.findMany({ where: { userId: req.user!.id }, select: summarySelect, orderBy: { updatedAt: 'desc' } }),
    prisma.character.findMany({
      where: { editors: { some: { userId: req.user!.id } } },
      select: { ...summarySelect, user: { select: { id: true, username: true } } },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);
  res.json({
    characters: list.map((c) => toSummary(c as unknown as Character & WithStory)),
    shared: shared.map((c) => toSummary(c as unknown as Character & WithStory, c.user)),
  });
});

/** Fremde Bögen: Admin/Moderator alle, Dungeon Master einer Geschichte die Bögen ihrer Geschichten */
charactersRouter.get('/all', async (req, res) => {
  const where = isEditorRole(req.user!.role) ? {} : { storyId: { in: await dmStoryIds(req.user!) } };
  const list = await prisma.character.findMany({
    where,
    select: { ...summarySelect, user: { select: { id: true, username: true } } },
    orderBy: [{ user: { username: 'asc' } }, { name: 'asc' }],
  });
  res.json({ characters: list.map((c) => toSummary(c as unknown as Character & WithStory, c.user)) });
});

// ---------------------------------------------------------------- Export / Import (nur Admin)

charactersRouter.get('/export', requireAdmin, async (_req, res) => {
  const list = await prisma.character.findMany({
    include: { user: { select: { username: true } }, story: { select: { name: true } }, editors: { include: { user: { select: { username: true } } } } },
    orderBy: [{ user: { username: 'asc' } }, { name: 'asc' }],
  });
  const body: CharacterExportFile = {
    format: CHARACTER_EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    characters: list.map((c) => ({
      owner: c.user.username,
      name: c.name,
      createdAt: c.createdAt.toISOString(),
      data: parseSheet(c.data),
      story: c.story?.name ?? null,
      editors: c.editors.map((e) => e.user.username),
    })),
  };
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="zauberbuch-charaktere-${date}.json"`);
  res.json(body);
});

const largeJson = express.json({ limit: '100mb' });

interface AnalyzedEntry {
  item: CharacterImportPreviewItem;
  sheet?: CharacterSheet;
  userId?: string;
  storyName?: string | null;
  editorNames?: string[];
}

async function analyzeImport(raw: unknown[], fallbackOwnerId: string | null): Promise<AnalyzedEntry[]> {
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  const byName = new Map(users.map((u) => [u.username.toLowerCase(), u]));
  const fallback = fallbackOwnerId ? users.find((u) => u.id === fallbackOwnerId) ?? null : null;
  const existing = await prisma.character.findMany({ select: { userId: true, name: true } });
  const taken = new Set(existing.map((c) => `${c.userId}\u0000${c.name.trim().toLowerCase()}`));

  return raw.map((entry, index) => {
    const e = (entry && typeof entry === 'object' ? entry : null) as { owner?: unknown; name?: unknown; data?: unknown; story?: unknown; editors?: unknown } | null;
    const ownerName = typeof e?.owner === 'string' ? e.owner : null;
    if (!e || !e.data || typeof e.data !== 'object' || Array.isArray(e.data)) {
      return { item: { index, name: typeof e?.name === 'string' ? e.name : '', owner: ownerName, targetUser: null, status: 'invalid' } };
    }
    const sheet = characterSheetSchema.parse(e.data);
    const name = sheet.identity.name;
    const target = (ownerName && byName.get(ownerName.toLowerCase())) || fallback;
    if (!target) {
      return { item: { index, name, owner: ownerName, targetUser: null, status: 'no_owner' }, sheet };
    }
    const key = `${target.id}\u0000${name.trim().toLowerCase()}`;
    const status = taken.has(key) ? 'duplicate' : 'new';
    taken.add(key); // Dubletten innerhalb der Datei ebenfalls erkennen
    return {
      item: { index, name, owner: ownerName, targetUser: target.username, status },
      sheet,
      userId: target.id,
      storyName: typeof e.story === 'string' ? e.story : null,
      editorNames: Array.isArray(e.editors) ? e.editors.filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    };
  });
}

charactersRouter.post('/import/preview', requireAdmin, largeJson, async (req, res) => {
  const { characters, fallbackOwnerId } = validate(characterImportSchema, req.body);
  const analyzed = await analyzeImport(characters, fallbackOwnerId);
  const items = analyzed.map((a) => a.item);
  const count = (s: CharacterImportPreviewItem['status']) => items.filter((i) => i.status === s).length;
  const body: CharacterImportPreview = {
    items,
    summary: { total: items.length, new: count('new'), duplicate: count('duplicate'), no_owner: count('no_owner'), invalid: count('invalid') },
  };
  res.json(body);
});

charactersRouter.post('/import', requireAdmin, largeJson, async (req, res) => {
  const { characters, fallbackOwnerId, duplicates } = validate(characterImportSchema, req.body);
  const analyzed = await analyzeImport(characters, fallbackOwnerId);
  const result: CharacterImportResult = { created: 0, skipped: 0, invalid: 0 };
  const toCreate = analyzed.filter((a) => {
    if (a.item.status === 'invalid') {
      result.invalid++;
      return false;
    }
    if (a.item.status === 'no_owner' || (a.item.status === 'duplicate' && duplicates === 'skip')) {
      result.skipped++;
      return false;
    }
    return true;
  });
  const stories = await prisma.story.findMany({ select: { id: true, name: true } });
  const storyByName = new Map(stories.map((s) => [s.name.toLowerCase(), s.id]));
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  const userByName = new Map(users.map((u) => [u.username.toLowerCase(), u.id]));
  await prisma.$transaction(async (tx) => {
    for (const a of toCreate) {
      const storyId = a.storyName ? storyByName.get(a.storyName.toLowerCase()) ?? null : null;
      const editorIds = [...new Set((a.editorNames ?? []).map((n) => userByName.get(n.toLowerCase())).filter((id): id is string => !!id && id !== a.userId))];
      await tx.character.create({
        data: { userId: a.userId!, ...summaryFields(a.sheet!), data: JSON.stringify(a.sheet), storyId, editors: { create: editorIds.map((userId) => ({ userId })) } },
      });
    }
  });
  result.created = toCreate.length;
  res.json(result);
});

charactersRouter.post('/', async (req, res) => {
  const { name, storyId } = validate(createCharacterSchema, req.body ?? {});
  await assertCharacterLimit(req.user!.id);
  // Nur Geschichten, die der Benutzer sieht (Mitglied bzw. Admin) und die nicht archiviert sind
  const story = storyId ? await prisma.story.findFirst({ where: { id: storyId, archived: false, ...visibleStoryWhere(req.user!) } }) : null;
  if (storyId && !story) throw badRequest('story_not_found', 'Story not found');
  const sheet = characterSheetSchema.parse({ identity: { name: name ?? '', playerName: req.user!.username } });
  const c = await prisma.character.create({
    data: { userId: req.user!.id, storyId: story?.id ?? null, ...summaryFields(sheet), data: JSON.stringify(sheet) },
  });
  const body: CharacterDto = {
    ...toSummary({ ...c, story: story ? { id: story.id, name: story.name } : null }),
    data: sheet,
    canEdit: true,
    canManageSettings: true,
    isOwner: true,
    isStoryDm: story ? (await storyRole(req.user!, story.id)) === 'dm' : false,
    milestoneLevel: null,
    ...storyOptionLists(story, { languages: await wikiLanguageNames(), gods: await wikiGodNames() }),
  };
  res.status(201).json({ character: body });
});

/** Obergrenze je Benutzer (Anlegen, Duplizieren, Wiederherstellen) */
export async function assertCharacterLimit(userId: string) {
  if ((await prisma.character.count({ where: { userId } })) >= MAX_PER_USER) throw forbidden('too_many_characters', 'Character limit reached');
}

/** Besitzer und Mitbearbeiter */
const editorsOf = (c: { userId: string; editors: { userId: string }[] }) => [c.userId, ...c.editors.map((e) => e.userId)];

async function loadReadable(id: string, user: User) {
  const c = await prisma.character.findUnique({
    where: { id },
    include: { user: { select: { id: true, username: true } }, story: { select: { id: true, name: true, lifestyles: true, languages: true, tools: true, gods: true, sources: true, advancement: true } }, editors: { select: { userId: true } } },
  });
  const isOwner = !!c && c.userId === user.id;
  const isCoEditor = !!c && c.editors.some((e) => e.userId === user.id);
  // Dungeon Master der zugeordneten Geschichte: lesen und Einstellungen ändern
  const isStoryDm = !!c?.storyId && (await storyRole(user, c.storyId)) === 'dm';
  const privileged = isEditorRole(user.role) || isStoryDm;
  // Fremde Bögen gibt es für normale Benutzer „nicht“ (404 statt 403, verrät keine IDs)
  if (!c || (!isOwner && !isCoEditor && !privileged)) throw notFound('character_not_found', 'Character not found');
  return { ...c, isOwner, isStoryDm, canEdit: isOwner || isCoEditor, canManageSettings: isOwner || privileged, wikiLanguages: await wikiLanguageNames(), wikiGods: await wikiGodNames() };
}

function toDto(c: Awaited<ReturnType<typeof loadReadable>>, data: CharacterSheet, updated?: Character): CharacterDto {
  return {
    ...toSummary({ ...(updated ?? c), story: c.story ? { id: c.story.id, name: c.story.name } : null }, c.user),
    data,
    canEdit: c.canEdit,
    canManageSettings: c.canManageSettings,
    isOwner: c.isOwner,
    isStoryDm: c.isStoryDm,
    milestoneLevel: (updated ?? c).milestoneLevel,
    ...storyOptionLists(c.story, { languages: c.wikiLanguages, gods: c.wikiGods }),
  };
}

/** Inspiration geben oder entziehen (DM der Geschichte); Besitzer wird benachrichtigt, offene Bögen laden nach */
charactersRouter.put('/:id/inspiration', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.isStoryDm) throw forbidden('not_story_dm', 'Only the Dungeon Master of the story can grant inspiration');
  const { inspiration, reason } = validate(z.object({ inspiration: z.boolean(), reason: z.string().trim().max(200).optional().default('') }), req.body);
  const sheet = parseSheet(c.data);
  const changed = sheet.inspiration !== inspiration;
  sheet.inspiration = inspiration;
  const updated = await prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
  if (changed) {
    publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
    if (c.userId !== req.user!.id) await notifyUsers([c.userId], inspiration ? 'inspiration_granted' : 'inspiration_removed', { dm: req.user!.username, character: sheet.identity.name || c.name || '—', reason, link: `/characters/${c.id}` });
    // in einem laufenden Kampf: Karte aktualisieren und ins Protokoll
    const fighting = await prisma.combatant.findFirst({ where: { characterId: c.id, encounter: { ended: false } }, select: { encounterId: true, encounter: { select: { storyId: true } } } });
    if (fighting) {
      if (inspiration) await logCombat(fighting.encounterId, 'note', { text: `⭐ ${sheet.identity.name || c.name}${reason ? ` – ${reason}` : ''}`, author: req.user!.username });
      publishToStory(fighting.encounter.storyId, { type: 'combat', storyId: fighting.encounter.storyId });
    }
  }
  res.json({ character: toDto(c, sheet, updated) });
});

/**
 * Meilenstein-Aufstieg freigeben (Dungeon Master der Geschichte des Bogens): { level } = Zielstufe (aktuelle Stufe + 1
 * bis 20) bzw. null zum Zurücknehmen. Der Besitzer wird benachrichtigt und führt den Aufstieg im Bogen selbst durch.
 * Nur in Geschichten mit Meilensteinen; für alle auf einmal: POST /api/stories/:id/level-up.
 */
charactersRouter.put('/:id/milestone', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.isStoryDm) throw forbidden('not_story_dm', 'Only the Dungeon Master of the story can grant a milestone level');
  const { level } = validate(milestoneSchema, req.body);
  if (level !== null && c.story?.advancement !== 'milestone') throw badRequest('advancement_xp', 'This story uses experience points');
  const current = parseSheet(c.data).identity.level;
  if (level !== null && (level <= current || level > 20)) throw badRequest('milestone_invalid', 'Level must be above the current level');
  const updated = await prisma.character.update({ where: { id: c.id }, data: { milestoneLevel: level } });
  publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
  if (level !== null && c.storyId) publishToUsers([c.userId], { type: 'level_up', storyId: c.storyId, characterId: c.id });
  if (level !== null && c.userId !== req.user!.id) {
    await notifyUsers([c.userId], 'milestone_granted', { dm: req.user!.username, character: c.name || '—', level: String(level), link: `/characters/${c.id}` });
  }
  res.json({ character: toDto(c, parseSheet(c.data), updated) });
});

/** mögliche Empfänger: andere Charaktere derselben Geschichte */
charactersRouter.get('/:id/give-targets', async (req, res) => {
  const c = await loadEditable(req);
  const list = c.storyId ? await prisma.character.findMany({ where: { storyId: c.storyId, id: { not: c.id } }, select: { id: true, name: true, data: true, user: { select: { username: true } } } }) : [];
  res.json({ targets: list.map((x) => ({ id: x.id, name: parseSheet(x.data).identity.name || x.name || '—', player: x.user.username })).sort((a, b) => a.name.localeCompare(b.name)) });
});

/** Gegenstand an einen anderen Charakter derselben Geschichte übergeben (Besitzer/Mitbearbeiter des Gebers) */
charactersRouter.post('/:id/give', async (req, res) => {
  const c = await loadEditable(req);
  const { index: rawIndex, name, qty, toCharacterId, note } = validate(giveItemSchema, req.body);
  if (!c.storyId) throw badRequest('give_no_story', 'The character is not part of a story');
  if (toCharacterId === c.id) throw badRequest('give_self', 'Cannot give to yourself');
  const target = await prisma.character.findUnique({ where: { id: toCharacterId }, include: { editors: { select: { userId: true } } } });
  if (!target || target.storyId !== c.storyId) throw notFound();
  const from = parseSheet(c.data);
  const index = name && from.inventory[rawIndex]?.name.trim() !== name ? from.inventory.findIndex((x) => x.name.trim() === name) : rawIndex;
  const item = from.inventory[index];
  if (!item || !item.name.trim()) throw notFound();
  const n = Math.min(qty, item.qty || 1);
  const to = parseSheet(target.data);
  // abgeben: Anzahl verringern, bei 0 entfernen
  if ((item.qty || 1) - n <= 0) from.inventory.splice(index, 1);
  else from.inventory[index] = { ...item, qty: item.qty - n };
  // annehmen: gleichen Gegenstand (Name + Verweis) zusammenführen
  const same = to.inventory.find((x) => x.name.trim().toLowerCase() === item.name.trim().toLowerCase() && x.ref === item.ref && (x.letterId || '') === (item.letterId || '') && (x.magicItemId || '') === (item.magicItemId || '') && (x.keyId || '') === (item.keyId || ''));
  if (same) same.qty += n;
  else to.inventory.push({ ...item, qty: n });
  await autoVersion(c.id, c.data, req.user!.username);
  await autoVersion(target.id, target.data, req.user!.username);
  const [updated] = await prisma.$transaction([
    prisma.character.update({ where: { id: c.id }, data: { data: JSON.stringify(from) } }),
    prisma.character.update({ where: { id: target.id }, data: { data: JSON.stringify(to) } }),
  ]);
  const fromName = from.identity.name || c.name || '—';
  const toName = to.identity.name || target.name || '—';
  await prisma.partyLog.create({ data: { storyId: c.storyId, userId: req.user!.id, action: 'item_give', data: JSON.stringify({ item: item.name, qty: n, character: fromName, to: toName, note }) } });
  publishToStory(c.storyId, { type: 'party', storyId: c.storyId });
  const owners = [...new Set([target.userId, ...target.editors.map((x) => x.userId)])];
  publishToUsers(owners, { type: 'character', characterId: target.id });
  publishToUsers(editorsOf(c), { type: 'character', characterId: c.id });
  await notifyUsers(owners.filter((u) => u !== req.user!.id), 'item_given', { from: fromName, to: toName, item: n > 1 ? `${n}× ${item.name}` : item.name, link: `/characters/${target.id}` });
  res.json({ character: toDto(c, from, updated), given: { item: item.name, qty: n, to: toName } });
});

// ---------------------------------------------------------------- Versionen

const VERSION_INTERVAL_MS = 30 * 60 * 1000;
const MAX_AUTO_VERSIONS = 50;

/** Vor dem Speichern: alten Stand sichern, wenn die letzte Fassung älter als 30 Minuten ist */
async function autoVersion(characterId: string, oldData: string, by: string) {
  const last = await prisma.characterVersion.findFirst({ where: { characterId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (last && Date.now() - last.createdAt.getTime() < VERSION_INTERVAL_MS) return;
  await prisma.characterVersion.create({ data: { characterId, kind: 'auto', data: oldData, createdBy: by } });
  const old = await prisma.characterVersion.findMany({ where: { characterId, kind: 'auto' }, orderBy: { createdAt: 'desc' }, skip: MAX_AUTO_VERSIONS, select: { id: true } });
  if (old.length) await prisma.characterVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
}

const versionDto = (v: { id: string; kind: string; label: string; createdBy: string | null; createdAt: Date; data: string }): CharacterVersionDto => {
  const s = parseSheet(v.data);
  return {
    id: v.id,
    kind: v.kind as CharacterVersionDto['kind'],
    label: v.label,
    createdBy: v.createdBy,
    createdAt: v.createdAt.toISOString(),
    summary: { name: s.identity.name, classLevel: s.identity.classLevel, level: s.identity.level, xp: s.identity.xp, hpMax: s.combat.hpMax, items: s.inventory.filter((i) => i.name.trim()).length, spells: s.spellcasting.spells.filter((x) => x.name.trim()).length },
  };
};

async function loadEditable(req: import('express').Request) {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canEdit) throw forbidden('read_only', 'Only the owner and co-editors can edit this character');
  return c;
}

charactersRouter.get('/:id/versions', async (req, res) => {
  const c = await loadEditable(req);
  const list = await prisma.characterVersion.findMany({ where: { characterId: c.id }, orderBy: { createdAt: 'desc' } });
  res.json({ versions: list.map(versionDto) });
});

charactersRouter.get('/:id/versions/:versionId', async (req, res) => {
  const c = await loadEditable(req);
  const v = await prisma.characterVersion.findFirst({ where: { id: String(req.params.versionId), characterId: c.id } });
  if (!v) throw notFound();
  res.json({ version: versionDto(v), data: parseSheet(v.data) });
});

/** Aktuellen Stand von Hand sichern */
charactersRouter.post('/:id/versions', async (req, res) => {
  const c = await loadEditable(req);
  const { label } = validate(z.object({ label: z.string().trim().max(100).optional().default('') }), req.body);
  const v = await prisma.characterVersion.create({ data: { characterId: c.id, kind: 'manual', label, data: c.data, createdBy: req.user!.username } });
  res.status(201).json({ version: versionDto(v) });
});

/** Fassung wiederherstellen; der aktuelle Stand wird vorher gesichert */
charactersRouter.post('/:id/versions/:versionId/restore', async (req, res) => {
  const c = await loadEditable(req);
  const v = await prisma.characterVersion.findFirst({ where: { id: String(req.params.versionId), characterId: c.id } });
  if (!v) throw notFound();
  await prisma.characterVersion.create({ data: { characterId: c.id, kind: 'restore', label: '', data: c.data, createdBy: req.user!.username } });
  const data = parseSheet(v.data);
  const updated = await prisma.character.update({ where: { id: c.id }, data: { ...summaryFields(data), data: JSON.stringify(data) } });
  publishToUsers(editorsOf(c), { type: 'character', characterId: c.id, updatedAt: updated.updatedAt.toISOString() });
  res.json({ character: toDto(c, data, updated) });
});

charactersRouter.delete('/:id/versions/:versionId', async (req, res) => {
  const c = await loadEditable(req);
  await prisma.characterVersion.deleteMany({ where: { id: String(req.params.versionId), characterId: c.id } });
  res.status(204).end();
});

charactersRouter.get('/:id', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  res.json({ character: toDto(c, parseSheet(c.data)) });
});

charactersRouter.put('/:id', async (req, res) => {
  // Mit base nur die eigenen Änderungen übernehmen; ohne (ältere, noch offene Seite) ersetzt data den ganzen Bogen
  const patch = req.body?.base ? validate(mergeCharacterSchema, req.body) : null;
  const full = patch ? null : validate(updateCharacterSchema, req.body).data;
  for (let attempt = 0; ; attempt++) {
    const c = await loadReadable(String(req.params.id), req.user!);
    if (!c.canEdit) throw forbidden('read_only', 'Only the owner and co-editors can edit this character');
    const stored = parseSheet(c.data);
    // Höchstens MAX_ATTACKS Angriffe – Bögen, die schon mehr haben, behalten sie, dürfen aber nicht weiter wachsen
    const count = (x: unknown) => (Array.isArray(x) ? x.length : 0);
    if (count((full ?? patch!.data).attacks) > Math.max(MAX_ATTACKS, stored.attacks.length, count(patch?.base.attacks))) {
      throw badRequest('too_many_attacks', `At most ${MAX_ATTACKS} attacks allowed`);
    }
    const data = full ?? applySheetPatch(stored, patch!);
    // Tägliche Kosten kommen aus der Lebensstil-Tabelle (Geschichte bzw. Standardwerte)
    const cost = data.lifestyle.name ? lifestyleCost(parseLifestyles(c.story?.lifestyles), data.lifestyle.name) : null;
    if (cost !== null) data.lifestyle.dailyCost = cost;
    // Nur schreiben, wenn seit dem Lesen niemand sonst gespeichert hat – sonst mit dem neuen Stand wiederholen
    const changes = {
      ...summaryFields(data),
      data: JSON.stringify(data),
      updatedAt: new Date(Math.max(Date.now(), c.updatedAt.getTime() + 1)),
      // Freigegebener Meilenstein ist erledigt, sobald die Stufe erreicht ist
      milestoneLevel: c.milestoneLevel !== null && data.identity.level >= c.milestoneLevel ? null : c.milestoneLevel,
    };
    const { count: written } = await prisma.character.updateMany({ where: { id: c.id, updatedAt: c.updatedAt }, data: changes });
    if (!written) {
      if (attempt >= 20) throw conflict('character_busy', 'Character is being changed, try again');
      continue;
    }
    await autoVersion(c.id, c.data, req.user!.username);
    const updated: Character = { ...c, ...changes };
    // Offene Bögen (Besitzer, Mitbearbeiter, eigene andere Geräte) übernehmen die Änderung
    publishToUsers(editorsOf(c), { type: 'character', characterId: c.id, updatedAt: updated.updatedAt.toISOString() });
    // TP & Co. erscheinen live in laufenden Kämpfen
    await logCompanionHp(c.id, stored, data);
    const fighting = await prisma.combatant.findFirst({ where: { characterId: c.id, encounter: { ended: false } }, select: { encounterId: true, encounter: { select: { storyId: true, round: true } } } });
    if (fighting) {
      // Kampf-Protokoll: Schaden/Heilung aus dem Bogen
      const before = stored.combat.hpCurrent;
      await logHpChange(fighting.encounterId, data.identity.name || c.name, before, data.combat.hpCurrent, { character: true, round: fighting.encounter.round });
      publishToStory(fighting.encounter.storyId, { type: 'combat', storyId: fighting.encounter.storyId });
    }
    res.json({ character: toDto(c, data, updated) });
    return;
  }
});

charactersRouter.post('/:id/duplicate', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (c.userId !== req.user!.id) throw forbidden('read_only', 'Only the owner can duplicate this character');
  await assertCharacterLimit(req.user!.id);
  const sheet = parseSheet(c.data);
  sheet.identity.name = sheet.identity.name ? `${sheet.identity.name} (${req.user!.language === 'en' ? 'Copy' : 'Kopie'})` : '';
  const copy = await prisma.character.create({
    data: { userId: req.user!.id, ...summaryFields(sheet), data: JSON.stringify(sheet), storyId: c.storyId },
    include: { story: { select: { id: true, name: true, lifestyles: true, languages: true, tools: true, gods: true, sources: true, advancement: true } } },
  });
  res.status(201).json({
    character: {
      ...toSummary({ ...copy, story: copy.story ? { id: copy.story.id, name: copy.story.name } : null }),
      data: sheet,
      canEdit: true,
      canManageSettings: true,
      isOwner: true,
      isStoryDm: copy.storyId ? (await storyRole(req.user!, copy.storyId)) === 'dm' : false,
      milestoneLevel: null,
      ...storyOptionLists(copy.story, { languages: await wikiLanguageNames(), gods: await wikiGodNames() }),
    } satisfies CharacterDto,
  });
});

// ---------------------------------------------------------------- Persönliche Notizen

function noteDto(n: CharacterNote): CharacterNoteDto {
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    category: ((NOTE_CATEGORIES as readonly string[]).includes(n.category) ? n.category : 'general') as CharacterNoteDto['category'],
    pinned: n.pinned,
    sharedWithDm: n.sharedWithDm,
    authorName: n.authorName,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  };
}

/** Offene Notizen beim Besitzer und den Mitbearbeitern laden nach */
const notesChanged = (c: Parameters<typeof editorsOf>[0] & { id: string }) => publishToUsers(editorsOf(c), { type: 'character_notes', characterId: c.id });

/**
 * Notizen lesen: Besitzer und Mitbearbeiter sehen alle; DM der Geschichte bzw. Admin/Moderator nur die freigegebenen.
 * Schreiben dürfen nur Besitzer und Mitbearbeiter.
 */
charactersRouter.get('/:id/notes', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  const notes = await prisma.characterNote.findMany({
    where: { characterId: c.id, ...(c.canEdit ? {} : { sharedWithDm: true }) },
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
  });
  res.json({ notes: notes.map(noteDto), canWrite: c.canEdit });
});

charactersRouter.post('/:id/notes', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canEdit) throw forbidden('read_only', 'Only the owner and co-editors can write notes');
  const input = validate(characterNoteSchema, req.body);
  if (!input.title && !input.body.trim()) throw badRequest('note_empty', 'Note is empty');
  if ((await prisma.characterNote.count({ where: { characterId: c.id } })) >= 500) throw forbidden('too_many_notes', 'Note limit reached');
  const n = await prisma.characterNote.create({ data: { characterId: c.id, ...input, authorName: req.user!.username } });
  notesChanged(c);
  res.status(201).json({ note: noteDto(n) });
});

charactersRouter.put('/:id/notes/:noteId', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canEdit) throw forbidden('read_only', 'Only the owner and co-editors can write notes');
  const note = await prisma.characterNote.findFirst({ where: { id: String(req.params.noteId), characterId: c.id } });
  if (!note) throw notFound('note_not_found', 'Note not found');
  const { base, ...mine } = validate(updateCharacterNoteSchema, req.body);
  // gleichzeitig geändert: was man selbst nicht angefasst hat, bleibt wie gespeichert
  const pick = <T,>(b: T | undefined, m: T, now: T) => (b !== undefined && m === b ? now : m);
  const input = {
    title: pick(base?.title, mine.title, note.title),
    category: pick<string>(base?.category, mine.category, note.category),
    pinned: pick(base?.pinned, mine.pinned, note.pinned),
    sharedWithDm: pick(base?.sharedWithDm, mine.sharedWithDm, note.sharedWithDm),
    body: base ? mergeText(base.body, mine.body, note.body).slice(0, 20000) : mine.body,
  };
  if (!input.title && !input.body.trim()) throw badRequest('note_empty', 'Note is empty');
  const n = await prisma.characterNote.update({ where: { id: note.id }, data: input });
  notesChanged(c);
  res.json({ note: noteDto(n) });
});

charactersRouter.delete('/:id/notes/:noteId', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canEdit) throw forbidden('read_only', 'Only the owner and co-editors can write notes');
  const { count } = await prisma.characterNote.deleteMany({ where: { id: String(req.params.noteId), characterId: c.id } });
  if (count === 0) throw notFound('note_not_found', 'Note not found');
  notesChanged(c);
  res.status(204).end();
});

charactersRouter.delete('/:id', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (c.userId !== req.user!.id) throw forbidden('read_only', 'Only the owner can delete this character');
  await moveToTrash('character', c.id, req.user!);
  res.status(204).end();
});

// ---------------------------------------------------------------- Einstellungen (Besitzer, DM, Admin)

async function settingsDto(characterId: string, ownerId: string): Promise<CharacterSettingsDto> {
  const [c, stories, users] = await Promise.all([
    prisma.character.findUniqueOrThrow({ where: { id: characterId }, include: { editors: { include: { user: { select: { id: true, username: true } } } } } }),
    prisma.story.findMany({ where: { archived: false }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({ where: { id: { not: ownerId } }, select: { id: true, username: true }, orderBy: { username: 'asc' } }),
  ]);
  return {
    storyId: c.storyId,
    editors: c.editors.map((e) => ({ id: e.user.id, username: e.user.username })).sort((a, b) => a.username.localeCompare(b.username)),
    options: { stories, users },
  };
}

charactersRouter.get('/:id/settings', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canManageSettings) throw forbidden();
  res.json({ settings: await settingsDto(c.id, c.userId) });
});

/**
 * Mitbearbeiter und Geschichte setzen. Wird eine Geschichte zugeordnet, wird der Besitzer automatisch Mitspieler
 * (beim Entfernen der Zuordnung bleibt die Mitgliedschaft bestehen – der DM verwaltet sie auf der Infotafel).
 */
charactersRouter.put('/:id/settings', async (req, res) => {
  const c = await loadReadable(String(req.params.id), req.user!);
  if (!c.canManageSettings) throw forbidden();
  const input = validate(characterSettingsSchema, req.body);
  if (input.storyId) {
    const story = await prisma.story.findUnique({ where: { id: input.storyId } });
    if (!story || (story.archived && story.id !== c.storyId)) throw badRequest('story_not_found', 'Story not found');
  }
  const editorIds = [...new Set(input.editorIds)].filter((id) => id !== c.userId);
  const valid = await prisma.user.findMany({ where: { id: { in: editorIds } }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    await tx.character.update({ where: { id: c.id }, data: { storyId: input.storyId } });
    await tx.characterEditor.deleteMany({ where: { characterId: c.id } });
    if (valid.length) await tx.characterEditor.createMany({ data: valid.map((u) => ({ characterId: c.id, userId: u.id })) });
    if (input.storyId) {
      await tx.storyMember.upsert({
        where: { storyId_userId: { storyId: input.storyId, userId: c.userId } },
        create: { storyId: input.storyId, userId: c.userId },
        update: {},
      });
    }
  });
  res.json({ settings: await settingsDto(c.id, c.userId) });
});
