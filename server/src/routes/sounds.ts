import express, { Router, type Request, type Response } from 'express';
import type { SoundDto, SoundKind } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToDisplays, publishToStory } from '../lib/events';

/** Audiodateien einer Geschichte (Geräuschkulisse für die Tisch-Anzeige) – nur für DMs */
export const soundsRouter = Router();
soundsRouter.use(requireAuth);

const MAX_BYTES = 20 * 1024 * 1024;
/** kurze Geräusche lädt der Fernseher vor dem Abspielen ganz, sie bleiben deshalb klein */
const MAX_EFFECT_BYTES = 5 * 1024 * 1024;
const MAX_PER_STORY = 60;
const AUDIO_TYPES = /^audio\/(mpeg|mp3|ogg|wav|x-wav|wave|webm|mp4|aac|x-m4a|flac)$/;
const rawAudio = express.raw({ type: () => true, limit: MAX_BYTES });

async function dmOf(req: Request, storyId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { id: true, archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (role !== 'dm') throw forbidden();
  return story;
}

const kindOf = (kind: unknown): SoundKind => (kind === 'effect' ? 'effect' : 'music');
const dto = (s: { id: string; name: string; size: number; kind: string }): SoundDto => ({ id: s.id, kind: kindOf(s.kind), name: s.name, size: s.size, url: `/api/sounds/${s.id}/file` });

soundsRouter.get('/stories/:storyId', async (req, res) => {
  const story = await dmOf(req, String(req.params.storyId));
  const list = await prisma.storySound.findMany({ where: { storyId: story.id }, select: { id: true, name: true, size: true, kind: true }, orderBy: { name: 'asc' } });
  res.json({ sounds: list.map(dto) });
});

/** Hochladen: Rohdaten im Body (Content-Type audio/…), Name per `?name=`, `?kind=effect` = kurzes Geräusch */
soundsRouter.post('/stories/:storyId', async (req, res, next) => {
  const story = await dmOf(req, String(req.params.storyId));
  if (story.archived) throw conflict('story_archived', 'Story is archived');
  const mime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (!AUDIO_TYPES.test(mime)) throw badRequest('sound_type', 'Unsupported audio type');
  const kind = kindOf(req.query.kind);
  if ((await prisma.storySound.count({ where: { storyId: story.id, kind } })) >= MAX_PER_STORY) throw badRequest('sound_limit', 'Too many sounds');
  rawAudio(req, res, (err?: unknown) => {
    if (err) return next(err);
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || data.length < 100) return next(badRequest('sound_empty', 'Empty file'));
    if (kind === 'effect' && data.length > MAX_EFFECT_BYTES) return next(badRequest('sound_effect_size', 'Sound effects may be up to 5 MB'));
    const name = String(req.query.name ?? '').trim().slice(0, 80) || 'Sound';
    prisma.storySound
      .create({ data: { storyId: story.id, name, kind, mime, size: data.length, data: new Uint8Array(data) }, select: { id: true, name: true, size: true, kind: true } })
      .then((s) => res.status(201).json({ sound: dto(s) }), next);
  });
});

soundsRouter.patch('/:id', async (req, res) => {
  const s = await prisma.storySound.findUnique({ where: { id: String(req.params.id) }, select: { id: true, storyId: true } });
  if (!s) throw notFound();
  await dmOf(req, s.storyId);
  const name = String((req.body as { name?: unknown })?.name ?? '').trim().slice(0, 80);
  if (!name) throw badRequest('sound_name', 'Name required');
  res.json({ sound: dto(await prisma.storySound.update({ where: { id: s.id }, data: { name }, select: { id: true, name: true, size: true, kind: true } })) });
});

soundsRouter.delete('/:id', async (req, res) => {
  const s = await prisma.storySound.findUnique({ where: { id: String(req.params.id) }, select: { id: true, storyId: true } });
  if (!s) throw notFound();
  await dmOf(req, s.storyId);
  await prisma.storySound.delete({ where: { id: s.id } });
  // läuft sie gerade auf der Anzeige: anhalten
  const story = await prisma.story.findUnique({ where: { id: s.storyId }, select: { displayAmbience: true } });
  if (story?.displayAmbience.includes(`"soundId":"${s.id}"`)) {
    const amb = { ...JSON.parse(story.displayAmbience), soundId: null, playing: false };
    await prisma.story.update({ where: { id: s.storyId }, data: { displayAmbience: JSON.stringify(amb) } });
    publishToDisplays(s.storyId, { type: 'display', storyId: s.storyId });
    publishToStory(s.storyId, { type: 'display', storyId: s.storyId }, 'dm');
  }
  res.status(204).end();
});

/** Vorhören für den DM */
soundsRouter.get('/:id/file', async (req, res) => {
  const s = await prisma.storySound.findUnique({ where: { id: String(req.params.id) }, select: { storyId: true } });
  if (!s) throw notFound();
  await dmOf(req, s.storyId);
  await sendSound(req, res, s.storyId, String(req.params.id));
});

/** Audiodatei ausliefern, mit HTTP-Range (Safari/iOS spielen sonst nicht ab) */
export async function sendSound(req: Request, res: Response, storyId: string, id: string) {
  const s = await prisma.storySound.findFirst({ where: { id, storyId }, select: { mime: true, data: true } });
  if (!s) throw notFound();
  const buf = Buffer.from(s.data);
  res.setHeader('Content-Type', s.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (m) {
    const start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
    if (start >= buf.length || start > end) return void res.status(416).setHeader('Content-Range', `bytes */${buf.length}`).end();
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`);
    return void res.send(buf.subarray(start, end + 1));
  }
  res.send(buf);
}
