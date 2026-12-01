import { Router, type Request } from 'express';
import type { StoryMap } from '@prisma/client';
import { characterSheetSchema, computeVisibility, darkvisionFromText, encodeFog, type Lighting, cellIndexAt, cellRect, computeGrid, decodeFog, gridOf, mapGridSchema, mapWallSchema, doorToggleSchema, snapToGrid, type MapWall, type MapGrid, mapCreateSchema, mapMarkerSchema, mapPingSchema, mapTokenMoveSchema, mapTokenSchema, mapUpdateSchema, type MapMarker, type MapToken, type StoryMapDto } from '@zauberbuch/shared';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { publishToStory } from '../lib/events';

/**
 * Karten je Geschichte (Infotafel → Karten): DMs laden Karten hoch, setzen Markierungen und decken den Nebel des
 * Krieges auf; Spieler sehen freigegebene Karten mit sichtbaren Markierungen und dem aktuellen Nebel (live).
 */
export const mapsRouter = Router();
mapsRouter.use(requireAuth);

async function access(req: Request, storyId: string, manage = false) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { archived: true } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (manage && role !== 'dm') throw forbidden();
  if (manage && story.archived) throw conflict('story_archived', 'Story is archived');
  return role === 'dm';
}

const markersOf = (m: StoryMap): MapMarker[] => {
  try {
    return z.array(mapMarkerSchema).parse(JSON.parse(m.markers));
  } catch {
    return [];
  }
};

/** Ist das Feld unter einem Punkt (0–1) aufgedeckt? */
const revealedAt = (m: StoryMap, cells: boolean[], x: number, y: number) => {
  const i = cellIndexAt(gridOf(m), x, y);
  return i >= 0 && cells[i] === true;
};

/** Spielerbild: eingebrannter Nebel, versioniert nach Stand */
const playerImageUrl = (m: StoryMap, vis: boolean[] | null = null) => `/api/maps/${m.id}/image?v=${createHash('sha1').update(`${m.updatedAt.getTime()}:${m.fogEnabled}:${m.fog}:${vis ? encodeFog(vis) : ''}`).digest('hex').slice(0, 12)}`;

const wallsOf = (m: StoryMap): MapWall[] => {
  try {
    return z.array(mapWallSchema).parse(JSON.parse(m.walls));
  } catch {
    return [];
  }
};

/** Spieler: keine Mauern, nur Türen, deren Mitte aufgedeckt ist (bei aktivem Nebel) */
function playerWalls(m: StoryMap) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  // Linien liegen meist genau auf einer Zellgrenze: sichtbar, sobald eine der beiden Seiten aufgedeckt ist
  const side = (w: MapWall, d: number) => {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len = Math.hypot(dx, dy) || 1;
    return revealedAt(m, cells, (w.x1 + w.x2) / 2 - (dy / len) * d, (w.y1 + w.y2) / 2 + (dx / len) * d);
  };
  // Spieler bekommen Linien im aufgedeckten Bereich (für die Bewegungsanzeige); gezeichnet werden nur Türen
  return wallsOf(m).filter((w) => !m.fogEnabled || side(w, 0.005) || side(w, -0.005));
}

const tokensOf = (m: StoryMap): MapToken[] => {
  try {
    return z.array(mapTokenSchema).parse(JSON.parse(m.tokens));
  } catch {
    return [];
  }
};

/** Charaktere, deren Figuren der Benutzer bewegen darf (Besitzer oder Mitbearbeiter) */
async function ownCharacterIds(userId: string): Promise<Set<string>> {
  const [own, edit] = await Promise.all([prisma.character.findMany({ where: { userId }, select: { id: true } }), prisma.characterEditor.findMany({ where: { userId }, select: { characterId: true } })]);
  return new Set([...own.map((c) => c.id), ...edit.map((e) => e.characterId)]);
}

function playerMarkers(m: StoryMap) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  return markersOf(m)
    .filter((x) => x.visible && (!m.fogEnabled || revealedAt(m, cells, x.x, x.y)))
    .map((x) => ({ ...x, note: '' }));
}

function tokensFor(m: StoryMap, dm: boolean, own: Set<string>, vis: boolean[] | null) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  const g = gridOf(m);
  return tokensOf(m)
    .map((t) => ({ ...t, mine: !!t.characterId && own.has(t.characterId) }))
    .filter((t) => {
      if (dm || t.mine) return true;
      if (!t.visible) return false;
      // automatischer Nebel: fremde Figuren nur im gerade sichtbaren Bereich
      if (vis) return vis[cellIndexAt(g, t.x, t.y)] === true;
      return !m.fogEnabled || revealedAt(m, cells, t.x, t.y);
    });
}

// ---------------------------------------------------------------- Sicht (automatischer Nebel)

/** Dunkelsicht der Charaktere (Feld im Bogen, sonst aus Sinne/Volksmerkmalen) */
async function darkvisionOf(characterIds: string[]): Promise<Map<string, number>> {
  const chars = characterIds.length ? await prisma.character.findMany({ where: { id: { in: characterIds } }, select: { id: true, data: true } }) : [];
  return new Map(
    chars.map((c) => {
      const parsed = characterSheetSchema.safeParse(safeParse(c.data));
      const sheet = parsed.success ? parsed.data : null;
      return [c.id, sheet ? sheet.combat.darkvision || darkvisionFromText(sheet.features.senses, sheet.features.racialTraits) : 0];
    }),
  );
}
const safeParse = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

/** Sichtbare Felder: who = 'party' (alle Charakterfiguren) oder die eigenen Charaktere eines Spielers */
async function visibilityOf(m: StoryMap, who: 'party' | Set<string>): Promise<boolean[]> {
  const tokens = tokensOf(m);
  const viewers = tokens.filter((t) => t.characterId && (who === 'party' || who.has(t.characterId)));
  const dv = await darkvisionOf([...new Set(viewers.map((t) => t.characterId!))]);
  return computeVisibility(
    gridOf(m),
    wallsOf(m),
    (m.lighting as Lighting) || 'bright',
    viewers.map((t) => ({ x: t.x, y: t.y, darkvision: Math.max(dv.get(t.characterId!) ?? 0, t.darkvision ?? 0) })),
    tokens.filter((t) => (t.light ?? 0) > 0).map((t) => ({ x: t.x, y: t.y, bright: t.light })),
  );
}

/** Automatischer Nebel: was die Gruppe gerade sieht, gilt als erkundet (wird im Nebel aufgedeckt) */
async function updateExplored(m: StoryMap): Promise<StoryMap> {
  if (!m.autoFog || !m.fogEnabled) return m;
  const vis = await visibilityOf(m, 'party');
  const cells = decodeFog(m.fog, m.cols * m.rows);
  let changed = false;
  vis.forEach((v, i) => {
    if (v && !cells[i]) ((cells[i] = true), (changed = true));
  });
  return changed ? prisma.storyMap.update({ where: { id: m.id }, data: { fog: encodeFog(cells) } }) : m;
}

/** DTO für den Anfragenden (Spieler mit automatischem Nebel: eigene Sicht) */
async function dtoFor(req: Request, m: StoryMap, dm: boolean, own?: Set<string>): Promise<StoryMapDto> {
  const mine = own ?? (await ownCharacterIds(req.user!.id));
  if (!m.autoFog || !m.fogEnabled) return await toDto(m, dm, mine, null);
  // DM: Sicht der ganzen Gruppe (Vorschau), Spieler: eigene Sicht
  if (dm) return { ...(await toDto(m, true, mine, null)), visible: encodeFog(await visibilityOf(m, 'party')) };
  return await toDto(m, false, mine, await visibilityOf(m, mine));
}

// ---------------------------------------------------------------- Charakterbilder auf den Figuren

/** Bild-Kennung (Hash) je Charakter mit Bild im Bogen */
async function portraitHashes(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const chars = await prisma.character.findMany({ where: { id: { in: ids }, data: { contains: '"portrait":"data:image/' } }, select: { id: true, data: true } });
  for (const c of chars) {
    const p = portraitOf(c.data);
    if (p) out.set(c.id, createHash('sha1').update(p).digest('hex').slice(0, 12));
  }
  return out;
}
const portraitOf = (raw: string): string | null => {
  const p = (safeParse(raw) as { portrait?: unknown }).portrait;
  return typeof p === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(p) ? p : null;
};

/** Figuren mit Bild-Adresse versehen (prefix: /api/maps oder der Pfad der Tisch-Anzeige) */
export async function withPortraits(dto: StoryMapDto, prefix: string): Promise<StoryMapDto> {
  const hashes = await portraitHashes([...new Set(dto.tokens.map((t) => t.characterId).filter((x): x is string => !!x))]);
  if (!hashes.size) return dto;
  return { ...dto, tokens: dto.tokens.map((t) => (t.characterId && hashes.has(t.characterId) ? { ...t, portraitUrl: `${prefix}/portraits/${t.characterId}?v=${hashes.get(t.characterId)}` } : t)) };
}

const thumbs = new Map<string, Buffer>();
/** Rundes Vorschaubild (WebP, 160 px) des Charakterbilds */
export async function portraitThumb(characterId: string): Promise<Buffer | null> {
  const c = await prisma.character.findUnique({ where: { id: characterId }, select: { data: true } });
  const p = c ? portraitOf(c.data) : null;
  if (!p) return null;
  const key = `${characterId}:${createHash('sha1').update(p).digest('hex')}`;
  let buf = thumbs.get(key);
  if (!buf) {
    buf = await sharp(Buffer.from(p.slice(p.indexOf(',') + 1), 'base64')).resize(160, 160, { fit: 'cover', position: 'attention' }).webp({ quality: 80 }).toBuffer();
    for (const k of thumbs.keys()) if (k.startsWith(`${characterId}:`)) thumbs.delete(k);
    thumbs.set(key, buf);
    while (thumbs.size > 200) thumbs.delete(thumbs.keys().next().value!);
  }
  return buf;
}

const toDto = async (m: StoryMap, dm: boolean, own: Set<string> = new Set(), vis: boolean[] | null = null) => withPortraits(baseDto(m, dm, own, vis), '/api/maps');

const baseDto = (m: StoryMap, dm: boolean, own: Set<string> = new Set(), vis: boolean[] | null = null): StoryMapDto => ({
  id: m.id,
  name: m.name,
  // DMs sehen das Original, Spieler ein Bild mit eingebranntem Nebel (das Original bleibt verborgen)
  imageUrl: dm ? m.imageUrl : playerImageUrl(m, vis),
  cols: m.cols,
  rows: m.rows,
  ...(() => {
    const g = gridOf(m);
    return { gridX0: g.gridX0, gridY0: g.gridY0, cell: g.cell, aspect: g.aspect, calibrated: m.cell > 0 };
  })(),
  shown: m.shown,
  fogEnabled: m.fogEnabled,
  fog: m.fog,
  // Spieler: nur sichtbare Markierungen in aufgedeckten Bereichen, ohne DM-Notiz
  markers: dm ? markersOf(m) : playerMarkers(m),
  tokens: tokensFor(m, dm, own, vis),
  walls: dm ? wallsOf(m) : playerWalls(m),
  autoFog: m.autoFog,
  lighting: (m.lighting as Lighting) || 'bright',
  visible: vis ? encodeFog(vis) : '',
  updatedAt: m.updatedAt.toISOString(),
});


mapsRouter.get('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  const dm = await access(req, storyId);
  const maps = await prisma.storyMap.findMany({ where: { storyId, ...(dm ? {} : { shown: true }) }, orderBy: { createdAt: 'asc' } });
  const own = await ownCharacterIds(req.user!.id);
  // DMs: Charaktere der Geschichte zum Aufstellen als Figuren
  const characters = dm ? await prisma.character.findMany({ where: { storyId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  res.json({ maps: await Promise.all(maps.map((m) => dtoFor(req, m, dm, own))), canManage: dm, characters });
});

/** Charakterbild einer Figur: für Mitglieder der Geschichte des Charakters */
mapsRouter.get('/portraits/:characterId', async (req, res) => {
  const c = await prisma.character.findUnique({ where: { id: String(req.params.characterId) }, select: { storyId: true } });
  if (!c?.storyId || !(await storyRole(req.user!, c.storyId))) throw notFound();
  const buf = await portraitThumb(String(req.params.characterId));
  if (!buf) throw notFound();
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(buf);
});

mapsRouter.post('/stories/:storyId', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const input = validate(mapCreateSchema, req.body);
  const m = await prisma.storyMap.create({ data: { storyId, ...input, aspect: input.aspect ?? 0 } });
  publishToStory(storyId, { type: 'maps', storyId });
  res.status(201).json({ map: await toDto(m, true) });
});

async function loadMap(req: Request) {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  await access(req, m.storyId, true);
  return m;
}

mapsRouter.put('/:id', async (req, res) => {
  const m = await loadMap(req);
  const input = validate(mapUpdateSchema, req.body);
  const updated = await prisma.storyMap.update({
    where: { id: m.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.shown !== undefined ? { shown: input.shown } : {}),
      ...(input.fogEnabled !== undefined ? { fogEnabled: input.fogEnabled } : {}),
      ...(input.fog !== undefined ? { fog: input.fog } : {}),
      ...(input.markers !== undefined ? { markers: JSON.stringify(input.markers) } : {}),
      ...(input.tokens !== undefined ? { tokens: JSON.stringify(input.tokens) } : {}),
      ...(input.walls !== undefined ? { walls: JSON.stringify(input.walls) } : {}),
      ...(input.autoFog !== undefined ? { autoFog: input.autoFog } : {}),
      ...(input.lighting !== undefined ? { lighting: input.lighting } : {}),
    },
  });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await toDto(explored, true) });
});

/** Karte bei allen Mitgliedern groß öffnen (gibt sie dabei frei) */
mapsRouter.post('/:id/present', async (req, res) => {
  const m = await loadMap(req);
  const updated = m.shown ? m : await prisma.storyMap.update({ where: { id: m.id }, data: { shown: true } });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  publishToStory(m.storyId, { type: 'map_show', storyId: m.storyId, mapId: m.id, by: req.user!.id });
  res.json({ map: await toDto(updated, true) });
});

// ---------------------------------------------------------------- Kartenbild mit eingebranntem Nebel

const cache = new Map<string, Buffer>();
const CACHE_MAX = 30;

/** Originalbild (Data-URL aus den DM-Notizen) laden */
async function originalImage(m: StoryMap): Promise<{ type: string; data: Buffer } | null> {
  const id = /\/api\/dm-notes\/images\/([a-z0-9]+)/.exec(m.imageUrl)?.[1];
  const img = id ? await prisma.dmNoteImage.findFirst({ where: { id, storyId: m.storyId } }) : null;
  const match = img?.data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  return match ? { type: match[1], data: Buffer.from(match[2], 'base64') } : null;
}

/** Verdeckte Felder schwarz einbrennen (benachbarte Felder einer Zeile als ein Rechteck) */
export async function bakeFog(image: Buffer, g: MapGrid, fog: string, vis: boolean[] | null = null): Promise<Buffer> {
  const meta = await sharp(image).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const cells = decodeFog(fog, g.cols * g.rows);
  const rects: string[] = [];
  for (let j = 0; j < g.rows; j++) {
    let i = 0;
    while (i < g.cols) {
      if (cells[j * g.cols + i]) {
        i++;
        continue;
      }
      const start = i;
      while (i < g.cols && !cells[j * g.cols + i]) i++;
      const a = cellRect(g, start, j);
      const b = cellRect(g, i - 1, j);
      // Kanten aufrunden, damit keine hellen Haarlinien zwischen Feldern bleiben
      const x0 = Math.max(0, Math.floor(a.x0 * w));
      const x1 = Math.min(w, Math.ceil(b.x1 * w));
      const y0 = Math.max(0, Math.floor(a.y0 * h));
      const y1 = Math.min(h, Math.ceil(a.y1 * h));
      if (x1 > x0 && y1 > y0) rects.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`);
    }
  }
  // automatischer Nebel: erkundet, aber gerade nicht sichtbar → abgedunkelt
  const dim: string[] = [];
  if (vis)
    for (let j = 0; j < g.rows; j++)
      for (let i = 0; i < g.cols; i++) {
        if (!cells[j * g.cols + i] || vis[j * g.cols + i]) continue;
        const r = cellRect(g, i, j);
        const x0 = Math.max(0, Math.floor(r.x0 * w));
        const x1 = Math.min(w, Math.ceil(r.x1 * w));
        const y0 = Math.max(0, Math.floor(r.y0 * h));
        const y1 = Math.min(h, Math.ceil(r.y1 * h));
        if (x1 > x0 && y1 > y0) dim.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`);
      }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" shape-rendering="crispEdges"><g fill="#0b0806">${rects.join('')}</g><g fill="#0b0806" fill-opacity="0.6">${dim.join('')}</g></svg>`);
  return sharp(image).composite([{ input: svg, top: 0, left: 0 }]).flatten({ background: '#0b0806' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

/** Spielerbild mit eingebranntem Nebel (vis = gerade sichtbare Felder bei automatischem Nebel) */
async function playerImage(m: StoryMap, vis: boolean[] | null): Promise<{ type: string; data: Buffer } | null> {
  const original = await originalImage(m);
  if (!original) return null;
  if (!m.fogEnabled) return original;
  const key = `${m.id}:${m.updatedAt.getTime()}:${m.fog}:${vis ? encodeFog(vis) : ''}`;
  let baked = cache.get(key);
  if (!baked) {
    baked = await bakeFog(original.data, gridOf(m), m.fog, vis);
    for (const k of cache.keys()) if (k.startsWith(`${m.id}:`) && !k.startsWith(`${m.id}:${m.updatedAt.getTime()}:`)) cache.delete(k);
    cache.set(key, baked);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  }
  return { type: 'image/jpeg', data: baked };
}

// ---------------------------------------------------------------- Tisch-Anzeige (Sicht der ganzen Gruppe)

/** Karte für die Tisch-Anzeige: wie für Spieler, Sicht aller Spielerfiguren; Bild über den Anzeige-Link */
export async function displayMapDto(m: StoryMap, base: string): Promise<StoryMapDto> {
  const vis = m.autoFog && m.fogEnabled ? await visibilityOf(m, 'party') : null;
  const dto = await withPortraits(baseDto(m, false, new Set(), vis), base);
  return { ...dto, imageUrl: `${base}/maps/${m.id}/image${dto.imageUrl.slice(dto.imageUrl.indexOf('?'))}` };
}

export async function displayMapImage(m: StoryMap) {
  return playerImage(m, m.autoFog && m.fogEnabled ? await visibilityOf(m, 'party') : null);
}

mapsRouter.get('/:id/image', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const img = dm ? await originalImage(m) : await playerImage(m, m.autoFog && m.fogEnabled ? await visibilityOf(m, await ownCharacterIds(req.user!.id)) : null);
  if (!img) throw notFound();
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Type', img.type);
  res.send(img.data);
});

/** Raster an die aufgedruckte Karte anpassen (DM); der Nebel wird dabei zurückgesetzt, Figuren rasten neu ein */
mapsRouter.put('/:id/grid', async (req, res) => {
  const m = await loadMap(req);
  const input = validate(mapGridSchema, req.body);
  const g = computeGrid(input.cell, input.offsetX, input.offsetY, input.aspect);
  const tokens = tokensOf(m).map((t) => ({ ...t, ...snapToGrid(g, t.x, t.y, t.size) }));
  const updated = await prisma.storyMap.update({
    where: { id: m.id },
    data: { cols: g.cols, rows: g.rows, gridX0: g.gridX0, gridY0: g.gridY0, cell: g.cell, aspect: g.aspect, fog: '', tokens: JSON.stringify(tokens) },
  });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await toDto(updated, true, await ownCharacterIds(req.user!.id)) });
});

/** Figur bewegen: DM jede, Spieler nur die ihres eigenen Charakters (auf freigegebenen Karten) */
mapsRouter.put('/:id/tokens/:tokenId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const { x, y } = validate(mapTokenMoveSchema, req.body);
  const tokens = tokensOf(m);
  const token = tokens.find((t) => t.id === req.params.tokenId);
  if (!token) throw notFound();
  const own = await ownCharacterIds(req.user!.id);
  if (!dm && !(token.characterId && own.has(token.characterId))) throw forbidden();
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { tokens: JSON.stringify(tokens.map((t) => (t.id === token.id ? { ...t, x, y } : t))) } });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, explored, dm, own) });
});

/** Tür öffnen/schließen: DM jede (auch ab-/aufschließen), Spieler nur unverschlossene, sichtbare Türen */
mapsRouter.put('/:id/doors/:wallId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const input = validate(doorToggleSchema, req.body);
  const walls = wallsOf(m);
  const door = walls.find((w) => w.id === req.params.wallId && w.kind === 'door');
  if (!door || (!dm && !playerWalls(m).some((w) => w.id === door.id))) throw notFound();
  if (!dm && (door.locked || input.locked !== undefined)) throw forbidden('door_locked', 'The door is locked');
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { walls: JSON.stringify(walls.map((w) => (w.id === door.id ? { ...w, open: input.open, ...(dm && input.locked !== undefined ? { locked: input.locked } : {}) } : w))) } });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, explored, dm) });
});

/** Ping: kurz eine Stelle für alle hervorheben (nichts wird gespeichert) */
mapsRouter.post('/:id/ping', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const { x, y } = validate(mapPingSchema, req.body);
  // nicht freigegebene Karte: nur an DMs
  const event = { type: 'map_ping' as const, storyId: m.storyId, mapId: m.id, x, y, by: req.user!.username, userId: req.user!.id };
  if (m.shown) publishToStory(m.storyId, event);
  else publishToStory(m.storyId, event, 'dm');
  res.status(204).end();
});

mapsRouter.delete('/:id', async (req, res) => {
  const m = await loadMap(req);
  await prisma.storyMap.delete({ where: { id: m.id } });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(204).end();
});
