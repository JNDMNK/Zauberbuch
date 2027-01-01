import { Router, type Request } from 'express';
import type { BestiaryEntry, MonsterTemplate, Prisma, User } from '@prisma/client';
import {
  bestiaryEntrySchema,
  monsterStatsSchema,
  monsterTemplateSchema,
  type BestiaryEntryDto,
  type DamageType,
  type BestiaryUserRef,
  type MonsterTemplateDto,
} from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { dmStoryIds, storyRole } from '../lib/stories';
import { requestedWidth, sizedImage } from '../lib/imageSizes';
import { hashOf, monsterImageUrl } from '../lib/faces';

/**
 * Monster-Datenbanken.
 * - /dm: Vorlagen – gemeinsam für alle, die in einer Geschichte Dungeon Master sind (und den Admin).
 * - /stories/:storyId: Spieler-Datenbank je Geschichte – Spieler der Geschichte lesen und bearbeiten,
 *   Dungeon Master der Geschichte (und der Admin ohne Spielerrolle) nur lesen.
 */
export const bestiaryRouter = Router();
bestiaryRouter.use(requireAuth);

const refSelect = { select: { id: true, username: true } } as const;
const include = { createdBy: refSelect, updatedBy: refSelect } satisfies Prisma.MonsterTemplateInclude;
type WithRefs<T> = T & { createdBy: Pick<User, 'id' | 'username'> | null; updatedBy: Pick<User, 'id' | 'username'> | null };
const ref = (u: Pick<User, 'id' | 'username'> | null): BestiaryUserRef | null => (u ? { id: u.id, username: u.username } : null);

function common(e: WithRefs<MonsterTemplate | BestiaryEntry>) {
  return {
    id: e.id,
    name: e.name,
    ac: e.ac,
    attack: e.attack,
    description: e.description,
    damageDice: e.damageDice,
    damageType: (e.damageType as DamageType | null) ?? null,
    stats: parseStats(e.stats),
    createdBy: ref(e.createdBy),
    updatedBy: ref(e.updatedBy),
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}
const tplInclude = { ...include, image: { select: { hash: true } } } satisfies Prisma.MonsterTemplateInclude;
const toTemplateDto = (t: WithRefs<MonsterTemplate> & { image: { hash: string } | null }): MonsterTemplateDto => ({ ...common(t), hp: t.hp, imageUrl: t.image ? monsterImageUrl(t.id, t.image.hash) : null });

/** Bild setzen, entfernen (null) oder lassen (undefined) */
async function saveImage(templateId: string, image: string | null | undefined) {
  if (image === null) await prisma.monsterImage.deleteMany({ where: { templateId } });
  if (!image) return;
  const row = { data: image, hash: hashOf(image) };
  await prisma.monsterImage.upsert({ where: { templateId }, create: { templateId, ...row }, update: row });
}
const toEntryDto = (e: WithRefs<BestiaryEntry>): BestiaryEntryDto => ({ ...common(e), hp: e.hp, storyId: e.storyId });

/** Werteblock aus der Datenbank lesen (fehlerhaftes JSON → leerer Block) */
function parseStats(raw: string) {
  try {
    return monsterStatsSchema.parse(JSON.parse(raw));
  } catch {
    return monsterStatsSchema.parse({});
  }
}
/** Eingabe → Datenbankfelder (Werteblock als JSON) */
const dbData = <T extends { stats?: unknown }>(input: T) => ({ ...input, stats: JSON.stringify(input.stats) });

const search = (q: unknown): Prisma.StringFilter | undefined => (typeof q === 'string' && q.trim() ? { contains: q.trim() } : undefined);

// ---------------------------------------------------------------- DM-Datenbank

bestiaryRouter.get('/dm', requireStoryDm, async (req, res) => {
  const name = search(req.query.q);
  const list = await prisma.monsterTemplate.findMany({ where: name ? { name } : {}, include: tplInclude, orderBy: { name: 'asc' } });
  res.json({ templates: list.map(toTemplateDto) });
});

bestiaryRouter.post('/dm', requireStoryDm, async (req, res) => {
  const { image, imageFrom, ...input } = validate(monsterTemplateSchema, req.body);
  const copied = image === undefined && imageFrom ? (await prisma.monsterImage.findUnique({ where: { templateId: imageFrom } }))?.data : image;
  const { id } = await prisma.monsterTemplate.create({ data: { ...dbData(input), createdById: req.user!.id, updatedById: req.user!.id } });
  await saveImage(id, copied);
  res.status(201).json({ template: toTemplateDto(await prisma.monsterTemplate.findUniqueOrThrow({ where: { id }, include: tplInclude })) });
});

bestiaryRouter.get('/dm/:id', requireStoryDm, async (req, res) => {
  const t = await prisma.monsterTemplate.findUnique({ where: { id: String(req.params.id) }, include: tplInclude });
  if (!t) throw notFound();
  res.json({ template: toTemplateDto(t) });
});

bestiaryRouter.put('/dm/:id', requireStoryDm, async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.monsterTemplate.findUnique({ where: { id } }))) throw notFound();
  const { image, imageFrom: _from, ...input } = validate(monsterTemplateSchema, req.body);
  await saveImage(id, image);
  const t = await prisma.monsterTemplate.update({ where: { id }, data: { ...dbData(input), updatedById: req.user!.id }, include: tplInclude });
  res.json({ template: toTemplateDto(t) });
});

bestiaryRouter.delete('/dm/:id', requireStoryDm, async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.monsterTemplate.findUnique({ where: { id } }))) throw notFound();
  await prisma.monsterTemplate.delete({ where: { id } });
  res.status(204).end();
});

/** Bild eines Monsters: nur für Dungeon Master, Spieler bekommen es über Figur und Kampf */
bestiaryRouter.get('/images/:templateId', async (req, res) => {
  const templateId = String(req.params.templateId);
  if (!(await dmStoryIds(req.user!)).length) throw notFound();
  const meta = await prisma.monsterImage.findUnique({ where: { templateId }, select: { hash: true } });
  const out = meta && (await sizedImage(`m:${meta.hash}`, requestedWidth(req.query.w), async () => {
    const m = (await prisma.monsterImage.findUnique({ where: { templateId } }))?.data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    return m ? { type: m[1], data: Buffer.from(m[2], 'base64') } : null;
  }));
  if (!out) throw notFound();
  res.setHeader('Content-Type', out.type);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(out.data);
});

// ---------------------------------------------------------------- Spieler-Datenbank je Geschichte

/** Zugriff auf die Spieler-Datenbank einer Geschichte; ohne Leserecht 404 */
async function storyAccess(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId } });
  if (!story) throw notFound();
  // Rolle in der Geschichte: Spieler lesen und schreiben, Dungeon Master (und Admin ohne Spielerrolle) nur lesen
  const role = await storyRole(req.user!, storyId);
  if (!role) throw notFound();
  return { story, canWrite: role === 'player' };
}

/**
 * DM-Datenbank: gemeinsam für alle Dungeon Master, aber nur im Kontext einer Geschichte sichtbar, in der man DM ist
 * (?storyId=…). Wer in dieser Geschichte Spieler ist – auch der Admin mit Spielerrolle –, sieht sie nicht.
 */
export async function requireStoryDm(req: Request, _res: unknown, next: (err?: unknown) => void) {
  try {
    const storyId = typeof req.query.storyId === 'string' ? req.query.storyId : '';
    if (!storyId || (await storyRole(req.user!, storyId)) !== 'dm') return next(forbidden());
    next();
  } catch (err) {
    next(err);
  }
}

bestiaryRouter.get('/stories/:storyId', async (req, res) => {
  const { story, canWrite } = await storyAccess(req, String(req.params.storyId));
  const name = search(req.query.q);
  const list = await prisma.bestiaryEntry.findMany({ where: { storyId: story.id, ...(name ? { name } : {}) }, include, orderBy: { name: 'asc' } });
  res.json({ entries: list.map(toEntryDto), canWrite });
});

bestiaryRouter.post('/stories/:storyId', async (req, res) => {
  const { story, canWrite } = await storyAccess(req, String(req.params.storyId));
  if (!canWrite) throw forbidden();
  const input = validate(bestiaryEntrySchema, req.body);
  const e = await prisma.bestiaryEntry.create({ data: { ...dbData(input), storyId: story.id, createdById: req.user!.id, updatedById: req.user!.id }, include });
  res.status(201).json({ entry: toEntryDto(e) });
});

async function loadEntry(req: Request, id: string) {
  const entry = await prisma.bestiaryEntry.findUnique({ where: { id } });
  if (!entry) throw notFound();
  const { canWrite } = await storyAccess(req, entry.storyId);
  if (!canWrite) throw forbidden();
  return entry;
}

bestiaryRouter.put('/entries/:id', async (req, res) => {
  const entry = await loadEntry(req, String(req.params.id));
  const input = validate(bestiaryEntrySchema, req.body);
  const e = await prisma.bestiaryEntry.update({ where: { id: entry.id }, data: { ...dbData(input), updatedById: req.user!.id }, include });
  res.json({ entry: toEntryDto(e) });
});

bestiaryRouter.delete('/entries/:id', async (req, res) => {
  const entry = await loadEntry(req, String(req.params.id));
  await prisma.bestiaryEntry.delete({ where: { id: entry.id } });
  res.status(204).end();
});
