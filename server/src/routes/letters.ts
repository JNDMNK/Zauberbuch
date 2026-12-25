import { Router, type Request } from 'express';
import type { Letter } from '@prisma/client';
import { letterGiveSchema, letterInputSchema, letterTakeSchema, type LetterAdminDto, type LetterDto, type LetterKind, type MapLetterViewDto } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory, publishToUsers } from '../lib/events';
import { notifyUsers } from '../lib/notifications';
import { inTurn } from '../lib/inTurn';
import { editableCharacter, parseSheet, saveSheet } from './party';
import { publishImages } from './handouts';
import { lettersOf, openMapLetter } from './maps';

/**
 * Briefe und Zettel: Der DM schreibt sie, legt sie auf Karten oder übergibt sie Charakteren. Lesen darf sie, wer mit
 * seiner Figur davorsteht oder sie im Inventar hat; alle anderen erfahren nichts davon.
 */
export const lettersRouter = Router();
lettersRouter.use(requireAuth);

type Holder = { id: string; name: string; storyId: string | null; data: string };

async function access(req: Request, storyId: string, opts: { dm?: boolean; write?: boolean } = {}) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound();
  if (opts.dm && role !== 'dm') throw forbidden();
  if (opts.write && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}
async function load(req: Request): Promise<Letter> {
  const l = await prisma.letter.findUnique({ where: { id: String(req.params.id) } });
  if (!l) throw notFound();
  return l;
}

const dto = (l: Letter): LetterDto => ({ id: l.id, title: l.title, body: l.body, imageUrl: l.imageUrl, kind: l.kind as LetterKind, sender: l.sender });
const holds = (data: string, letterId: string) => data.includes(letterId) && [...parseSheet(data).inventory, ...parseSheet(data).extraEquipment].some((i) => i.letterId === letterId);
const publish = (l: Letter) => publishImages(l.storyId, l.imageUrl, l.body);

async function toAdmin(storyId: string, list: Letter[]): Promise<LetterAdminDto[]> {
  const [maps, chars] = await Promise.all([
    prisma.storyMap.findMany({ where: { storyId, letters: { not: '[]' } }, select: { id: true, name: true, letters: true }, orderBy: { createdAt: 'asc' } }),
    prisma.character.findMany({ where: { storyId, data: { contains: '"letterId"' } }, select: { id: true, name: true, storyId: true, data: true }, orderBy: { name: 'asc' } }) as Promise<Holder[]>,
  ]);
  const lying = maps.map((m) => ({ id: m.id, name: m.name, ids: new Set(lettersOf(m).map((x) => x.letterId)) }));
  return list.map((l) => ({
    ...dto(l),
    stays: l.stays,
    note: l.note,
    maps: lying.filter((m) => m.ids.has(l.id)).map(({ id, name }) => ({ id, name })),
    holders: chars.filter((c) => holds(c.data, l.id)).map((c) => ({ id: c.id, name: c.name || '—' })),
    updatedAt: l.updatedAt.toISOString(),
  }));
}

/** Brief ins Inventar legen; falsch, wenn der Charakter ihn schon hat */
async function putInSheet(c: Parameters<typeof saveSheet>[0] & { data: string }, l: Letter): Promise<boolean> {
  if (holds(c.data, l.id)) return false;
  const sheet = parseSheet(c.data);
  if (sheet.inventory.length >= 300) throw badRequest('party_inventory_full', 'Inventory is full');
  sheet.inventory.push({ name: l.title, qty: 1, weight: 0, ref: null, letterId: l.id });
  await saveSheet(c, sheet);
  return true;
}

// ---------------------------------------------------------------- Verwaltung (DM)

lettersRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, { dm: true });
  const [list, characters] = await Promise.all([prisma.letter.findMany({ where: { storyId }, orderBy: { createdAt: 'desc' } }), prisma.character.findMany({ where: { storyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } })]);
  res.json({ letters: await toAdmin(storyId, list), characters: characters.map((c) => ({ id: c.id, name: c.name || '—' })) });
});

async function checkImage(storyId: string, url: string | null) {
  if (url && !(await prisma.dmNoteImage.count({ where: { id: url.split('/').pop()!, storyId } }))) throw badRequest('image_not_found', 'Image not found');
}

lettersRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, { dm: true, write: true });
  const input = validate(letterInputSchema, req.body);
  await checkImage(storyId, input.imageUrl);
  const l = await prisma.letter.create({ data: { storyId, ...input } });
  publishToStory(storyId, { type: 'letters', storyId }, 'dm');
  res.status(201).json({ letter: (await toAdmin(storyId, [l]))[0] });
});

/** Text ändern: gilt auch für Briefe, die schon auf Karten liegen oder in Inventaren stecken */
lettersRouter.put('/:id', async (req, res) => {
  const old = await load(req);
  await access(req, old.storyId, { dm: true, write: true });
  const input = validate(letterInputSchema, req.body);
  await checkImage(old.storyId, input.imageUrl);
  const l = await prisma.letter.update({ where: { id: old.id }, data: input });
  const [out] = await toAdmin(l.storyId, [l]);
  publishToStory(l.storyId, { type: 'letters', storyId: l.storyId }, 'dm');
  if (out.maps.length) publishToStory(l.storyId, { type: 'maps', storyId: l.storyId });
  res.json({ letter: out });
});

lettersRouter.delete('/:id', async (req, res) => {
  const l = await load(req);
  await access(req, l.storyId, { dm: true, write: true });
  await prisma.letter.delete({ where: { id: l.id } });
  publishToStory(l.storyId, { type: 'letters', storyId: l.storyId }, 'dm');
  publishToStory(l.storyId, { type: 'maps', storyId: l.storyId });
  res.status(204).end();
});

/** Übergeben: landet im Inventar und geht beim Spieler sofort auf. Steht nicht im Verlauf der Gruppe, er kann geheim sein */
lettersRouter.post('/:id/give', async (req, res) => {
  const l = await load(req);
  await access(req, l.storyId, { dm: true, write: true });
  const { characterIds, from } = validate(letterGiveSchema, req.body);
  const ids = [...new Set(characterIds)];
  await inTurn(l.storyId, async () => {
    const chars = await prisma.character.findMany({ where: { id: { in: ids }, storyId: l.storyId }, include: { editors: { select: { userId: true } } } });
    if (chars.length !== ids.length) throw badRequest('party_character_invalid', 'Character is not part of this story');
    await publish(l);
    for (const c of chars) {
      await putInSheet(c, l);
      const users = [c.userId, ...c.editors.map((e) => e.userId)].filter((u) => u !== req.user!.id);
      publishToUsers(users, { type: 'letter_given', storyId: l.storyId, letterId: l.id, from });
      await notifyUsers(users, 'letter_given', { character: c.name || '—', title: l.title, link: `/characters/${c.id}?letter=${l.id}` });
    }
  });
  publishToStory(l.storyId, { type: 'letters', storyId: l.storyId }, 'dm');
  res.json({ letter: (await toAdmin(l.storyId, [l]))[0] });
});

// ---------------------------------------------------------------- Auf der Karte

async function onMap(req: Request, write = false) {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.mapId) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId, { write });
  const { letterId, near } = await openMapLetter(m, String(req.params.markId), req.user!.id, dm);
  const letter = await prisma.letter.findFirst({ where: { id: letterId, storyId: m.storyId } });
  if (!letter) throw notFound();
  return { m, letter, near };
}

lettersRouter.get('/maps/:mapId/:markId', async (req, res) => {
  const { letter, near } = await onMap(req);
  await publish(letter);
  const chars = await prisma.character.findMany({ where: { id: { in: near }, storyId: letter.storyId }, select: { id: true, name: true, data: true }, orderBy: { name: 'asc' } });
  const out: MapLetterViewDto = { letter: dto(letter), stays: letter.stays, characters: chars.map((c) => ({ id: c.id, name: c.name || '—', has: holds(c.data, letter.id) })) };
  res.json(out);
});

/** Mitnehmen: ein Brief verschwindet von der Karte, ein Aushang bleibt für die anderen */
lettersRouter.post('/maps/:mapId/:markId/take', async (req, res) => {
  const { characterId } = validate(letterTakeSchema, req.body);
  const first = await onMap(req, true);
  const letter = await inTurn(first.letter.storyId, async () => {
    // erst jetzt zählt, was noch da ist: jemand anders kann schneller gewesen sein
    const { m, letter: l, near } = await onMap(req, true);
    if (!near.includes(characterId)) throw forbidden('letter_too_far', 'Character is not near the letter');
    const c = await editableCharacter(req, l.storyId, characterId);
    if (!(await putInSheet(c, l))) throw conflict('letter_have', 'Character already has this letter');
    if (!l.stays) await prisma.storyMap.update({ where: { id: m.id }, data: { letters: JSON.stringify(lettersOf(m).filter((x) => x.id !== req.params.markId)) } });
    return l;
  });
  const { storyId } = letter;
  if (!letter.stays) publishToStory(storyId, { type: 'maps', storyId });
  publishToStory(storyId, { type: 'letters', storyId }, 'dm');
  res.json({ letter: dto(letter), stays: letter.stays });
});

// ---------------------------------------------------------------- Wieder öffnen

/** DM; sonst nur, wer ihn im Inventar eines eigenen Charakters oder in der Gruppenkasse hat */
lettersRouter.get('/:id', async (req, res) => {
  const l = await load(req);
  const me = req.user!.id;
  const role = await storyRole(req.user!, l.storyId);
  const mine = async () => (await prisma.character.findMany({ where: { OR: [{ userId: me }, { editors: { some: { userId: me } } }], data: { contains: l.id } }, select: { data: true } })).some((c) => holds(c.data, l.id));
  const inStash = async () => !!role && (await prisma.partyItem.count({ where: { storyId: l.storyId, letterId: l.id } })) > 0;
  if (role !== 'dm' && !(await mine()) && !(await inStash())) throw notFound();
  res.json({ letter: dto(l) });
});
