import { createHash } from 'node:crypto';
import type { Response } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import { mapTokenSchema, type CombatantDto, type StoryMapDto } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { notFound } from './errors';

/**
 * Gesichter auf Figuren und in der Kampfliste: Charakterbild aus dem Bogen, Bild aus dem NPC-Verzeichnis oder Bild der
 * Vorlage in der Monster-Datenbank. Adressen nennen nur Teilnehmer oder NPC, nie die Vorlage (die kennt nur der DM).
 */
export const FACE_KINDS = ['combatant', 'npc'] as const;
type FaceKind = (typeof FACE_KINDS)[number];

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,/;
export const hashOf = (data: string) => createHash('sha1').update(data).digest('hex').slice(0, 12);
const npcImageId = (url: string | null | undefined) => /\/api\/dm-notes\/images\/([a-z0-9]+)/.exec(url ?? '')?.[1] ?? null;
const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))];

// ---------------------------------------------------------------- Charaktere

const portraitOf = (raw: string): string | null => {
  try {
    const p = (JSON.parse(raw) as { portrait?: unknown }).portrait;
    return typeof p === 'string' && DATA_URL.test(p) ? p : null;
  } catch {
    return null;
  }
};
/** Bild-Kennung je Charakter mit Bild im Bogen */
async function portraitHashes(ids: string[], storyId?: string): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const chars = await prisma.character.findMany({ where: { id: { in: ids }, ...(storyId && { storyId }), data: { contains: '"portrait":"data:image/' } }, select: { id: true, data: true } });
  return new Map(chars.flatMap((c) => {
    const p = portraitOf(c.data);
    return p ? [[c.id, hashOf(p)] as const] : [];
  }));
}

// ---------------------------------------------------------------- Monster und NPCs

async function npcImages(storyId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const npcs = await prisma.storyNpc.findMany({ where: { storyId, ownerId: null, id: { in: ids }, imageUrl: { not: null } }, select: { id: true, imageUrl: true } });
  return new Map(npcs.flatMap((n) => {
    const img = npcImageId(n.imageUrl);
    return img ? [[n.id, img] as const] : [];
  }));
}
/** Bild-Kennung je Teilnehmer: das Bild des NPCs geht vor, sonst das der Vorlage */
async function combatantImages(storyId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const list = await prisma.combatant.findMany({ where: { id: { in: ids }, encounter: { storyId } }, select: { id: true, npcId: true, template: { select: { image: { select: { hash: true } } } } } });
  const npcs = await npcImages(storyId, unique(list.map((c) => c.npcId)));
  return new Map(list.flatMap((c) => {
    const hash = (c.npcId && npcs.get(c.npcId)) || c.template?.image?.hash;
    return hash ? [[c.id, hash] as const] : [];
  }));
}

/** Bilder der wartenden Monster für den DM */
async function foeFaces(templateIds: string[]): Promise<Record<string, string>> {
  const list = templateIds.length ? await prisma.monsterImage.findMany({ where: { templateId: { in: templateIds } }, select: { templateId: true, hash: true } }) : [];
  return Object.fromEntries(list.map((x) => [x.templateId, monsterImageUrl(x.templateId, x.hash)]));
}
export const monsterImageUrl = (templateId: string, hash: string) => `/api/bestiary/images/${templateId}?v=${hash}`;

/** Figuren mit Bild-Adresse versehen (prefix: /api/maps oder der Pfad der Tisch-Anzeige) */
export async function withTokenFaces(dto: StoryMapDto, storyId: string, prefix: string): Promise<StoryMapDto> {
  const [chars, npcs, fighters, foes] = await Promise.all([
    portraitHashes(unique(dto.tokens.map((t) => t.characterId))),
    npcImages(storyId, unique(dto.tokens.map((t) => t.npcId))),
    combatantImages(storyId, unique(dto.tokens.map((t) => (t.characterId ? null : t.combatantId)))),
    foeFaces(unique(dto.foes.map((f) => f.templateId))),
  ]);
  const face = (t: StoryMapDto['tokens'][number]) => {
    if (t.characterId) return chars.has(t.characterId) ? `${prefix}/portraits/${t.characterId}?v=${chars.get(t.characterId)}` : undefined;
    if (t.npcId && npcs.has(t.npcId)) return `${prefix}/faces/npc/${t.npcId}?v=${npcs.get(t.npcId)}`;
    return t.combatantId && fighters.has(t.combatantId) ? `${prefix}/faces/combatant/${t.combatantId}?v=${fighters.get(t.combatantId)}` : undefined;
  };
  return { ...dto, foeFaces: foes, tokens: dto.tokens.map((t) => {
    const portraitUrl = face(t);
    return portraitUrl ? { ...t, portraitUrl } : t;
  }) };
}

/** Teilnehmer eines Kampfs mit Bild-Adresse versehen; characters = Teilnehmer → Charakter */
export async function withCombatFaces(list: CombatantDto[], characters: Map<string, string>, storyId: string, prefix: string): Promise<CombatantDto[]> {
  // Bögen anderer Geschichten sehen die Mitglieder nicht, also auch ihr Bild nicht
  const [chars, fighters] = await Promise.all([portraitHashes(unique(list.map((c) => characters.get(c.id))), storyId), combatantImages(storyId, list.filter((c) => c.kind !== 'character').map((c) => c.id))]);
  return list.map((c) => {
    const cid = characters.get(c.id);
    if (cid && chars.has(cid)) return { ...c, portraitUrl: `${prefix}/portraits/${cid}?v=${chars.get(cid)}` };
    return fighters.has(c.id) ? { ...c, portraitUrl: `${prefix}/faces/combatant/${c.id}?v=${fighters.get(c.id)}` } : c;
  });
}

/** Trägt eine Figur, die Spieler sehen dürfen, das Bild dieses NPCs? */
export async function npcOnShownMap(storyId: string, npcId: string, mapId?: string | null): Promise<boolean> {
  const maps = await prisma.storyMap.findMany({ where: { storyId, ...(mapId ? { id: mapId } : { shown: true }), tokens: { contains: `"npcId":"${npcId}"` } }, select: { tokens: true } });
  return maps.some((m) => z.array(mapTokenSchema).catch([]).parse(JSON.parse(m.tokens)).some((t) => t.npcId === npcId && t.visible));
}

// ---------------------------------------------------------------- Vorschaubilder

const thumbs = new Map<string, Buffer>();
/** Quadratisches Vorschaubild (WebP) aus einer Data-URL */
async function thumb(data: string | null | undefined, size: number): Promise<Buffer | null> {
  if (!data || !DATA_URL.test(data)) return null;
  const key = `${hashOf(data)}:${size}`;
  let buf = thumbs.get(key);
  if (!buf) {
    try {
      buf = await sharp(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')).resize(size, size, { fit: 'cover', position: 'attention' }).webp({ quality: 80 }).toBuffer();
    } catch {
      return null;
    }
    thumbs.set(key, buf);
    while (thumbs.size > 300) thumbs.delete(thumbs.keys().next().value!);
  }
  return buf;
}
export async function portraitThumb(characterId: string): Promise<Buffer | null> {
  const c = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } });
  return c ? thumb(portraitOf(c.data), 160) : null;
}
/** Monster und NPCs: größer, weil sie auf der Karte bis zu 4 × 4 Felder füllen */
export async function faceThumb(storyId: string, kind: FaceKind, id: string): Promise<Buffer | null> {
  const c = kind === 'combatant' ? await prisma.combatant.findFirst({ where: { id, encounter: { storyId } }, select: { npcId: true, templateId: true } }) : null;
  const npcId = kind === 'npc' ? id : c?.npcId;
  const img = npcId ? (await npcImages(storyId, [npcId])).get(npcId) : undefined;
  const own = img ? await prisma.dmNoteImage.findFirst({ where: { id: img, storyId }, select: { data: true } }) : null;
  if (own) return thumb(own.data, 320);
  return c?.templateId ? thumb((await prisma.monsterImage.findUnique({ where: { templateId: c.templateId } }))?.data, 320) : null;
}
export function sendFace(res: Response, buf: Buffer | null) {
  if (!buf) throw notFound();
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(buf);
}
