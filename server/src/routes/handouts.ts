import { Router, type Request } from 'express';
import type { Handout, User } from '@prisma/client';
import { handoutInputSchema, type HandoutDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToUsers } from '../lib/events';
import { notifyUsers } from '../lib/notifications';

/**
 * Handouts je Geschichte: DMs zeigen Bild und/oder Text, bei den Empfängern öffnet es sich sofort groß
 * (Live-Ereignis „handout“). Empfänger und DMs können frühere Handouts jederzeit wieder ansehen.
 */
export const handoutsRouter = Router();
handoutsRouter.use(requireAuth);

type HandoutFull = Handout & { createdBy: Pick<User, 'username'> | null };
const include = { createdBy: { select: { username: true } } } as const;

const recipientsOf = (h: Pick<Handout, 'recipientIds'>): string[] => {
  try {
    const v = JSON.parse(h.recipientIds);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

async function toDtos(list: HandoutFull[], userId?: string): Promise<HandoutDto[]> {
  const pinned = new Set(userId ? (await prisma.handoutPin.findMany({ where: { userId, handoutId: { in: list.map((h) => h.id) } }, select: { handoutId: true } })).map((p) => p.handoutId) : []);
  const ids = [...new Set(list.flatMap(recipientsOf))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } })).map((u) => [u.id, u.username]));
  return list.map((h) => ({
    id: h.id,
    storyId: h.storyId,
    title: h.title,
    body: h.body,
    imageUrl: h.imageUrl,
    recipients: recipientsOf(h).map((id) => names.get(id) ?? '?'),
    createdBy: h.createdBy?.username ?? null,
    createdAt: h.createdAt.toISOString(),
    shownAt: h.shownAt.toISOString(),
    pinned: pinned.has(h.id),
  }));
}

/** Darf der Benutzer dieses Handout sehen? DMs immer, sonst nur Empfänger (leere Liste = alle Mitglieder) */
const canSee = (h: Pick<Handout, 'recipientIds'>, userId: string, isDm: boolean) => {
  if (isDm) return true;
  const r = recipientsOf(h);
  return r.length === 0 || r.includes(userId);
};

async function role(req: Request, storyId: string) {
  const r = await storyRole(req.user!, storyId);
  if (!r) throw notFound('story_not_found', 'Story not found');
  return r;
}

/** Wer bekommt das Handout angezeigt: Empfänger bzw. alle Mitglieder, ohne den zeigenden DM */
async function audience(storyId: string, recipientIds: string[], senderId: string) {
  const members = (await prisma.storyMember.findMany({ where: { storyId }, select: { userId: true } })).map((m) => m.userId);
  const list = recipientIds.length ? recipientIds.filter((id) => members.includes(id)) : members;
  return [...new Set(list)].filter((id) => id !== senderId);
}

/** Bilder im Handout (Titelbild und Bilder im Text) für Mitglieder freigeben */
export async function publishImages(storyId: string, imageUrl: string | null, body: string) {
  const ids = [imageUrl ?? '', body].flatMap((s) => [...s.matchAll(/\/api\/dm-notes\/images\/([a-z0-9]+)/g)].map((m) => m[1]));
  if (ids.length) await prisma.dmNoteImage.updateMany({ where: { id: { in: ids }, storyId }, data: { public: true } });
}

/** Handout an die Empfänger senden: Live-Anzeige und Benachrichtigung (Glocke/Push) */
async function present(h: Handout, sender: { id: string; username: string }) {
  const targets = await audience(h.storyId, recipientsOf(h), sender.id);
  const story = await prisma.story.findUniqueOrThrow({ where: { id: h.storyId }, select: { name: true } });
  publishToUsers([...targets, sender.id], { type: 'handout', storyId: h.storyId, handoutId: h.id, by: sender.id });
  await notifyUsers(targets, 'handout', { author: sender.username, story: story.name, title: h.title, link: `/board/${h.storyId}?tab=handouts&handout=${h.id}` });
  return targets.length;
}

/** Neues Handout anlegen und sofort zeigen (auch aus den DM-Notizen) */
export async function createHandout(storyId: string, sender: { id: string; username: string }, input: { title: string; body: string; imageUrl: string | null; recipientIds: string[] }) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  if (!story) throw notFound();
  if (story.archived) throw conflict('story_archived', 'Story is archived');
  if (input.recipientIds.length) {
    const members = new Set((await prisma.storyMember.findMany({ where: { storyId }, select: { userId: true } })).map((m) => m.userId));
    const valid = input.recipientIds.filter((id) => members.has(id) && id !== sender.id);
    if (valid.length === 0) throw badRequest('handout_no_recipients', 'No valid recipients');
    input = { ...input, recipientIds: [...new Set(valid)] };
  }
  await publishImages(storyId, input.imageUrl, input.body);
  const h = await prisma.handout.create({ data: { storyId, title: input.title, body: input.body, imageUrl: input.imageUrl, recipientIds: JSON.stringify(input.recipientIds), createdById: sender.id } });
  const shownTo = await present(h, sender);
  return { handout: h, shownTo };
}

handoutsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const isDm = (await role(req, storyId)) === 'dm';
  const list = await prisma.handout.findMany({ where: { storyId }, include, orderBy: { shownAt: 'desc' }, take: 100 });
  res.json({ handouts: await toDtos(list.filter((h) => canSee(h, req.user!.id, isDm)), req.user!.id), canManage: isDm });
});

handoutsRouter.get('/:id', async (req, res) => {
  const h = await prisma.handout.findUnique({ where: { id: String(req.params.id) }, include });
  if (!h) throw notFound();
  const isDm = (await role(req, h.storyId)) === 'dm';
  if (!canSee(h, req.user!.id, isDm)) throw notFound();
  res.json({ handout: (await toDtos([h], req.user!.id))[0] });
});

/** Handout merken / nicht mehr merken (jeder für sich) */
handoutsRouter.post('/:id/pin', async (req, res) => {
  const h = await prisma.handout.findUnique({ where: { id: String(req.params.id) }, include });
  if (!h) throw notFound();
  const isDm = (await role(req, h.storyId)) === 'dm';
  if (!canSee(h, req.user!.id, isDm)) throw notFound();
  const pinned = (req.body as { pinned?: unknown })?.pinned !== false;
  if (pinned) await prisma.handoutPin.upsert({ where: { handoutId_userId: { handoutId: h.id, userId: req.user!.id } }, create: { handoutId: h.id, userId: req.user!.id }, update: {} });
  else await prisma.handoutPin.deleteMany({ where: { handoutId: h.id, userId: req.user!.id } });
  res.json({ handout: (await toDtos([h], req.user!.id))[0] });
});

handoutsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  if ((await role(req, storyId)) !== 'dm') throw forbidden();
  const input = validate(handoutInputSchema, req.body);
  const { handout, shownTo } = await createHandout(storyId, req.user!, input);
  res.status(201).json({ handout: (await toDtos([{ ...handout, createdBy: { username: req.user!.username } }]))[0], shownTo });
});

/** Erneut zeigen (öffnet sich bei den Empfängern wieder) */
handoutsRouter.post('/:id/show', async (req, res) => {
  const h = await prisma.handout.findUnique({ where: { id: String(req.params.id) } });
  if (!h) throw notFound();
  if ((await role(req, h.storyId)) !== 'dm') throw forbidden();
  const updated = await prisma.handout.update({ where: { id: h.id }, data: { shownAt: new Date() }, include });
  const shownTo = await present(updated, req.user!);
  res.json({ handout: (await toDtos([updated]))[0], shownTo });
});

handoutsRouter.delete('/:id', async (req, res) => {
  const h = await prisma.handout.findUnique({ where: { id: String(req.params.id) } });
  if (!h) throw notFound();
  if ((await role(req, h.storyId)) !== 'dm') throw forbidden();
  await prisma.handout.delete({ where: { id: h.id } });
  res.status(204).end();
});
