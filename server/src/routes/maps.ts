import { Router, type Request } from 'express';
import type { StoryMap } from '@prisma/client';
import { MAX_LINKS, arrivesAt, bindLinks, planPassages, wayPassage, type Passage, type PlacedLink, characterSheetSchema, computeVisibility, computeSightArea, addExplored, encodeFogDetail, decodeFogDetail, exploredMask, sightPath, FOG_SUB, type SightArea, computeDaylight, type Daylight, type LightSource, type MapSky, mapSkySchema, lightAt, sightBetween, type SightDto, gridDistance, cellAt, tokenDistanceM, tokenCells, letterBoard, letterSpot, LETTER_REACH, mapLetterSchema, type LetterKind, type MapLetter, type MapLetterDto, mapTrapSchema, mapNoteSchema, type MapTrap, type MapNote, METERS_PER_CELL, darkvisionFromText, encodeFog, type Lighting, cellIndexAt, cellRect, computeGrid, decodeFog, gridOf, mapGridSchema, mapWallSchema, doorToggleSchema, snapToGrid, type MapWall, type MapGrid, mapCreateSchema, mapMarkerSchema, mapPingSchema, mapTokenMoveSchema, mapTokenSchema, mapUpdateSchema, mapLinkSchema, mapLightSchema, MAX_ZONES, mapTemplateShareSchema, mapTemplateEditSchema, veilOf, inVeil, veiledBetween, zoneCells, mapPinInputSchema, type MapPinDto, mapTravelSchema, type MapLink, type MapLight, type MapTemplateDto, type MapMarker, type MapToken, type StoryMapDto, type MapPlan, PLAN_MAX_LIGHTS, PLAN_MAX_WALLS, derivePlan, isPlanPart, parseEdge, planLiquids, planRelief, planLevers, splitMarks, pullLever, canReach, type MapLeverDto, type PlanLock, type DoorLock, atDoor, doorLockSchema, doorLockUpdateSchema, doorUnlockSchema, holdsKey, lockpicking, type DoorLockViewDto, type DoorUnlockResult, type MapBoardDto, BOARD_REACH, planBoards, type Relief, mapPlanSaveSchema, mapDuplicateSchema, mapPlanSchema, reframe, resizePlan, type PlanResize, type CombatNotice, hazardApplySchema } from '@zauberbuch/shared';
import { createHash, randomInt } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { applyMapAmbience, mapAmbienceChanged } from '../lib/ambience';
import { withSheetValues } from '../lib/companions';
import { requestTrapSave } from './rollRequests';
import { requestedWidth, sizedImage } from '../lib/imageSizes';
import { validate } from '../lib/validate';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { moveToTrash } from '../lib/trash';
import { publishToDisplays, publishToStory, showRollOnDisplay } from '../lib/events';
import { inTurn } from '../lib/inTurn';
import { foesOf, freeSpot, occupy, startsOf } from '../lib/mapCombat';
import { damageCharacter, hazardOnMove, hazardTarget, hazardsOf, takeHazard } from '../lib/hazards';
import { withUndo } from '../lib/combatUndo';
import { applyHp, setHidden } from './combat';
import { syncContainers } from '../lib/containers';
import { attached, changeZones, placedZones, storedZones, travellingZones, zoneClock, zoneDto, type StoredZone } from '../lib/mapZones';
import { randomBytes } from 'node:crypto';
import { lightImage, remember, roofOverlay, type ClosedRoof } from '../lib/mapMood';
import { DEFAULT_TV_VIEW, tvViewSchema, type TvView, buildingsOf, glowOf, glowRadius, natureOf, roofedCells, roofedRooms, roughFloor, toCell, type MapGlow, type Roofed } from '@zauberbuch/shared';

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
const playerImageUrl = (m: StoryMap, vis: Sight | null = null) => `/api/maps/${m.id}/image?v=${createHash('sha1').update(playerKey(m, vis)).digest('hex').slice(0, 12)}`;

const wallsOf = (m: StoryMap): MapWall[] => {
  try {
    return z.array(mapWallSchema).parse(JSON.parse(m.walls));
  } catch {
    return [];
  }
};

/** Spieler: keine Mauern, nur Türen, deren Mitte aufgedeckt ist (bei aktivem Nebel) */
const jsonList = <S extends z.ZodType>(raw: string, schema: S): z.output<S>[] => {
  try {
    return z.array(schema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};
const linksOf = (m: StoryMap): MapLink[] => jsonList(m.links, mapLinkSchema);
const lightsOf = (m: StoryMap): MapLight[] => jsonList(m.lights, mapLightSchema);
const skiesOf = (m: StoryMap): MapSky[] => jsonList(m.skies, mapSkySchema);
/** unlesbar oder leer: automatisch folgen */
const tvViewOf = (m: StoryMap): TvView => tvViewSchema.safeParse(safeParse(m.tvView)).data ?? DEFAULT_TV_VIEW;
const trapsOf = (m: StoryMap): MapTrap[] => jsonList(m.traps, mapTrapSchema);
const notesOf = (m: StoryMap): MapNote[] => jsonList(m.notes, mapNoteSchema);
export const lettersOf = (m: Pick<StoryMap, 'letters'>): MapLetter[] => jsonList(m.letters, mapLetterSchema);
const planOf = (m: StoryMap): MapPlan | null => {
  if (!m.plan) return null;
  try {
    return mapPlanSchema.parse(JSON.parse(m.plan));
  } catch {
    return null;
  }
};
/** geteilte Schablonen an ihrem jetzigen Ort (wandernde stehen bei ihrer Figur) */
const zonesOf = (m: StoryMap): StoredZone[] => (m.templates.length > 2 ? placedZones(storedZones(m.templates), tokensOf(m)) : []);
/** Nebel und Dunkelheit, die die Sicht nehmen; verborgene Figuren verrät auch ihre Fläche nicht */
const sightZones = (m: StoryMap) => {
  const zones = zonesOf(m).filter((zn) => zn.sight !== 'clear');
  const hidden = new Set(zones.some((zn) => zn.follow) ? tokensOf(m).filter((t) => !t.visible).map((t) => t.id) : []);
  return zones.filter((zn) => !zn.follow || !hidden.has(zn.follow));
};
/** Felder in magischer Dunkelheit: gewöhnliches Licht geht darin aus */
const darkCells = (m: StoryMap) => veilOf(gridOf(m), sightZones(m).filter((zn) => zn.sight === 'dark'));
/** Spieler: eine wandernde Fläche nur, wenn ihre Figur nicht verborgen ist und die Spieler bis an ihren Rand sehen */
function templatesFor(m: StoryMap, dm: boolean, own: Set<string>, vis: Sight | null): MapTemplateDto[] {
  const all = zonesOf(m);
  if (dm || !all.some((zn) => zn.follow)) return all.map(zoneDto);
  const g = gridOf(m), tokens = new Map(tokensOf(m).map((t) => [t.id, t]));
  const seen = new Set(tokensFor(m, false, own, vis).map((t) => t.id));
  const open = vis?.cells ?? (m.fogEnabled ? decodeFog(m.fog, m.cols * m.rows) : null);
  const reaches = (zn: StoredZone) =>
    !open || [...zoneCells(g, zn)].some((n) => {
      const i = n % g.cols, j = Math.floor(n / g.cols);
      for (let y = Math.max(0, j - 1); y <= Math.min(g.rows - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(g.cols - 1, i + 1); x++) if (open[y * g.cols + x]) return true;
      return false;
    });
  return all.filter((zn) => !zn.follow || seen.has(zn.follow) || (tokens.get(zn.follow)!.visible && reaches(zn))).map((zn) => zoneDto(zn.follow && !seen.has(zn.follow) ? { ...zn, follow: null } : zn));
}

/** Spieler: nur Übergänge und Gelände im aufgedeckten Bereich */
function playerLinks(m: StoryMap) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  return linksOf(m).filter((l) => !m.fogEnabled || revealedAt(m, cells, l.x, l.y));
}
function playerTerrain(m: StoryMap) {
  if (!m.fogEnabled || !m.terrain) return m.terrain;
  const n = m.cols * m.rows;
  const fog = decodeFog(m.fog, n);
  return encodeFog(decodeFog(m.terrain, n).map((v, i) => v && fog[i]));
}

/** Spieler: nur (auch teilweise) erkundete Felder, das Übrige verriete Räume hinter dem Nebel */
function liquidsOf(m: StoryMap, dm: boolean) {
  const plan = planOf(m);
  if (!plan) return '';
  if (dm || !m.fogEnabled) return planLiquids(plan);
  const fog = decodeFog(m.fog, m.cols * m.rows), parts = decodeFogDetail(m.fogDetail);
  return planLiquids(plan, (n) => fog[n] || parts.has(n));
}

/** Höhenstufen der Karte (null = flach); der Bauplan wird nur gelesen, wenn er welche hat */
const reliefIn = (m: StoryMap): Relief | null => {
  const plan = /"heights":"\d/.test(m.plan ?? '') ? planOf(m) : null;
  return plan && planRelief(plan);
};
/** Spieler: nur erkundete Felder und Aufgänge daran, das Übrige verriete Berge hinter dem Nebel */
function reliefFor(m: StoryMap, dm: boolean): Relief {
  const r = reliefIn(m);
  if (!r || dm || !m.fogEnabled) return r ?? { heights: '', ramps: {} };
  const fog = decodeFog(m.fog, m.cols * m.rows);
  const open = (i: number, j: number) => i >= 0 && j >= 0 && fog[j * m.cols + i];
  const ramps = Object.entries(r.ramps).filter(([k]) => {
    const { dir, i, j } = parseEdge(k);
    return open(i, j) || (dir === 'h' ? open(i, j - 1) : open(i - 1, j));
  });
  // runde Ecken nur, wo alle Felder drumherum erkundet sind; bis dahin rechnet der Browser mit der eckigen Kante
  const arcs = r.arcs?.filter((a) => {
    const n = Math.ceil(a.r);
    for (let v = -1; v < n; v++) for (let u = -1; u < n; u++) if (!open(a.sx > 0 ? a.x + u : a.x - 1 - u, a.sy > 0 ? a.y + v : a.y - 1 - v)) return false;
    return true;
  });
  return { heights: Array.from(r.heights, (h, n) => (fog[n] ? h : '.')).join(''), ramps: Object.fromEntries(ramps), arcs };
}

const leversOf = (m: StoryMap): MapLeverDto[] => {
  const plan = m.plan.includes('"lever":{') ? planOf(m) : null;
  return plan ? planLevers(plan) : [];
};
/** Spieler: nur Hebel, die sie umlegen dürfen, im aufgedeckten Bereich; was daran hängt, bleibt verborgen */
function playerLevers(m: StoryMap): MapLeverDto[] {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  return leversOf(m).filter((l) => l.players && (!m.fogEnabled || revealedAt(m, cells, l.x, l.y))).map((l) => ({ ...l, targets: [] }));
}

/** verknüpfte schwarze Bretter; Spieler: nur freigegebene im aufgedeckten Bereich */
function boardsOf(m: StoryMap, dm: boolean): MapBoardDto[] {
  const plan = m.plan.includes('"board":{') ? planOf(m) : null;
  if (!plan) return [];
  const cells = decodeFog(m.fog, m.cols * m.rows);
  return planBoards(plan).filter((b) => dm || (b.players && (!m.fogEnabled || revealedAt(m, cells, b.x, b.y))));
}
/** Steht eine eigene Figur nah genug an diesem Brett? */
const standsAtBoard = (m: StoryMap, own: Set<string>, b: MapBoardDto) => tokensOf(m).some((t) => t.characterId && own.has(t.characterId) && canReach(gridOf(m), wallsOf(m), t, b, BOARD_REACH));
/** Schwarzes Brett, das der Betrachter auf einer Karte öffnet; Spieler müssen mit ihrer Figur davor stehen */
export async function openMapBoard(m: StoryMap, thingId: string, userId: string, dm: boolean): Promise<string> {
  const b = dm || m.shown ? boardsOf(m, dm).find((x) => x.id === thingId) : undefined;
  if (!b) throw notFound();
  if (!dm && !standsAtBoard(m, await ownCharacterIds(userId), b)) throw forbidden('board_too_far', 'No own token near the board');
  return b.boardId;
}
/** Briefe und Zettel; Spieler: nur im aufgedeckten Bereich. Überschrift und Art ergänzt withLetterTitles */
function mapLetters(m: StoryMap, dm: boolean): MapLetterDto[] {
  const all = lettersOf(m);
  if (!all.length) return [];
  const cells = decodeFog(m.fog, m.cols * m.rows), boards = boardsOf(m, dm);
  return all.filter((l) => dm || !m.fogEnabled || revealedAt(m, cells, l.x, l.y)).map((l) => ({ ...l, title: '', kind: 'letter', board: letterBoard(m, boards, l) }));
}
/** Brief auf einer Karte öffnen: Stelle und die eigenen Charaktere, deren Figur nah genug steht (Spieler brauchen mindestens eine) */
export async function openMapLetter(m: StoryMap, id: string, userId: string, dm: boolean): Promise<{ letterId: string; near: string[] }> {
  const l = dm || m.shown ? mapLetters(m, dm).find((x) => x.id === id) : undefined;
  if (!l) throw notFound();
  const own = await ownCharacterIds(userId), g = gridOf(m), walls = wallsOf(m), spot = letterSpot(g, l);
  const board = boardsOf(m, false).find((b) => b.id === l.board);
  const near = tokensOf(m).filter((t) => t.characterId && own.has(t.characterId) && (canReach(g, walls, t, spot, LETTER_REACH) || (board && canReach(g, walls, t, board, BOARD_REACH)))).map((t) => t.characterId!);
  if (!dm && !near.length) throw forbidden('letter_too_far', 'No own token near the letter');
  return { letterId: l.letterId, near: [...new Set(near)] };
}
/** Briefe an einem Brett, das der Betrachter gerade lesen darf */
export const lettersOnBoard = (m: StoryMap, thingId: string) => mapLetters(m, false).filter((l) => l.board === thingId);
/**
 * Briefe an einem Brett, das der DM auf der Tisch-Anzeige zeigt: von der Karte, von der aus er es geöffnet hat, sonst von
 * allen freigegebenen Karten. Nebel und „Spieler dürfen es selbst öffnen“ zählen nicht, denn der DM zeigt es ja gerade.
 */
export async function lettersForDisplay(storyId: string, boardId: string, mapId: string | null): Promise<string[]> {
  const maps = await prisma.storyMap.findMany({ where: { storyId, ...(mapId ? { id: mapId } : { shown: true }), letters: { not: '[]' }, plan: { contains: `"board":{"id":"${boardId}"` } }, orderBy: { createdAt: 'asc' } });
  const ids = maps.flatMap((m) => {
    const boards = boardsOf(m, true).filter((b) => b.boardId === boardId).map((b) => ({ ...b, players: true }));
    return lettersOf(m).filter((l) => letterBoard(m, boards, l)).map((l) => l.letterId);
  });
  return [...new Set(ids)];
}
/** Steht der Spieler auf irgendeiner freigegebenen Karte vor diesem Brett? */
export async function readsBoard(storyId: string, boardId: string, userId: string): Promise<boolean> {
  const maps = await prisma.storyMap.findMany({ where: { storyId, shown: true, plan: { contains: `"board":{"id":"${boardId}"` } } });
  if (!maps.length) return false;
  const own = await ownCharacterIds(userId);
  return maps.some((m) => boardsOf(m, false).some((b) => b.boardId === boardId && standsAtBoard(m, own, b)));
}

function playerWalls(m: StoryMap) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  // Linien liegen meist genau auf einer Zellgrenze: sichtbar, sobald eine der beiden Seiten aufgedeckt ist
  const side = (w: MapWall, d: number) => {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len = Math.hypot(dx, dy) || 1;
    return revealedAt(m, cells, (w.x1 + w.x2) / 2 - (dy / len) * d, (w.y1 + w.y2) / 2 + (dx / len) * d);
  };
  // Spieler bekommen Linien im aufgedeckten Bereich (für die Bewegungsanzeige); gezeichnet werden nur Türen
  // Geheimtüren sind für Spieler Wände, bis sie geöffnet (entdeckt) werden
  return wallsOf(m)
    .filter((w) => !m.fogEnabled || side(w, 0.005) || side(w, -0.005))
    .map(({ lock: _lock, ...w }) => (w.secret && !w.open ? { ...w, kind: 'wall' as const, locked: false, secret: false } : { ...w, secret: false }));
}

/** Charakter, dessen Spieler die Figur zieht: er selbst oder der, zu dem der Begleiter gehört */
const playedBy = (t: MapToken) => t.characterId ?? t.companion?.characterId ?? null;
const ownToken = (t: MapToken, own: Set<string>) => own.has(playedBy(t) ?? '');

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

type StoredPin = Omit<MapPinDto, 'mine'>;
const pinsOf = (m: StoryMap): StoredPin[] => {
  try {
    const v = JSON.parse(m.pins);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
/** eigene Nadeln + geteilte der anderen (auch für den DM bleiben private Nadeln privat) */
const pinsFor = (m: StoryMap, userId: string): MapPinDto[] => pinsOf(m).filter((p) => p.shared || p.userId === userId).map((p) => ({ ...p, mine: !!userId && p.userId === userId }));

function playerMarkers(m: StoryMap) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  return markersOf(m)
    .filter((x) => x.visible && (!m.fogEnabled || revealedAt(m, cells, x.x, x.y)))
    .map((x) => ({ ...x, note: '' }));
}

function tokensFor(m: StoryMap, dm: boolean, own: Set<string>, vis: Sight | null) {
  const cells = decodeFog(m.fog, m.cols * m.rows);
  const g = gridOf(m);
  return tokensOf(m)
    .map((t) => ({ ...t, mine: ownToken(t, own) }))
    .filter((t) => {
      if (dm || t.mine) return true;
      if (!t.visible) return false;
      // automatischer Nebel: fremde Figuren nur im gerade sichtbaren Bereich
      if (vis) return vis.cells[cellIndexAt(g, t.x, t.y)] === true;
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

/** Was gerade zu sehen ist: Felder (für Figuren und Regeln) und der Bereich mit geraden Kanten (fürs Bild) */
interface Sight {
  cells: boolean[];
  area: SightArea;
}

/** Tageslicht in Räumen, falls die Karte überdachte Räume hat (immer mit allen Mauern, auch unentdeckten) */
const daylightOf = (m: StoryMap): Daylight | null => (m.indoor ? days(version(m), () => computeDaylight(gridOf(m), wallsOf(m), (m.lighting as Lighting) || 'bright', skiesOf(m))) : null);
const days = remember<Daylight | null>(60);
/** Schlüssel für alles, was nur an Mauern, Licht und Raster der Karte hängt */
const version = (m: StoryMap) => sha([m.id, m.walls, m.lighting, m.skies, m.cols, m.rows, m.cell, m.gridX0, m.gridY0].join('|'));
const sha = (s: string) => createHash('sha1').update(s).digest('hex');

// ---------------------------------------------------------------- Stimmung: Licht, Dächer, Natur

const roomSets = remember<Roofed>(60);
const roofedOf = (m: StoryMap): Roofed | null => (m.indoor ? roomSets(version(m), () => roofedRooms(gridOf(m), wallsOf(m), skiesOf(m))) : null);

/** Dächer, die gerade zu sind: Die Gruppe steht auf der Karte, aber niemand im Gebäude, und jemand war schon in seiner Nähe */
function closedRoofs(m: StoryMap, vis: Sight | null): ClosedRoof[] {
  if (!m.roofs || !vis) return [];
  const plan = planOf(m), roofed = plan && roofedOf(m), g = gridOf(m);
  const party = new Set(tokensOf(m).filter((t) => t.characterId).map((t) => cellIndexAt(g, t.x, t.y)));
  if (!roofed || !party.size) return [];
  const fog = decodeFog(m.fog, m.cols * m.rows);
  return buildingsOf(plan, roofed)
    .filter((b) => !b.cells.some((n) => party.has(n)) && b.around.some((n) => fog[n]))
    .map((building) => ({ building, now: building.around.some((n) => vis.cells[n]) }));
}
/** Felder unter geschlossenen Dächern, in die gerade niemand hineinsieht */
const coveredBy = (closed: ClosedRoof[], vis: Sight | null) => new Set(closed.flatMap((r) => r.building.cells).filter((n) => !vis?.cells[n]));

/** Leuchtendes: brennende Lichter und getragene Fackeln */
function glowsOf(m: StoryMap): MapGlow[] {
  const dark = darkCells(m), lit = (l: { x: number; y: number }) => !inVeil(g, dark, l);
  const g = gridOf(m), plan = planOf(m), day = daylightOf(m), sky = (m.lighting || 'bright') === 'bright';
  const at = (x: number, y: number, bright: number, type: string, rot = 0): MapGlow => {
    const p = toCell(g, x, y);
    return { x: p.x, y: p.y, r: glowRadius(bright), type, rot, ...((day ? day.at(p) === 'bright' : sky) && { day: true }) };
  };
  return [
    ...lightsOf(m).filter((l) => l.on && l.bright > 0 && lit(l)).map((l) => { const { type, rot } = glowOf(plan, l.id); return at(l.x, l.y, l.bright, type, rot); }),
    ...tokensOf(m).filter((t) => (t.light ?? 0) > 0 && lit(t)).map((t) => at(t.x, t.y, t.light, 'token')),
  ];
}
const needsLight = (m: StoryMap) => (m.lighting || 'bright') !== 'bright' || (m.indoor && wallsOf(m).length > 0);
const lightKey = (m: StoryMap, dm: boolean, vis: Sight | null) =>
  sha([version(m), m.indoor, m.roofs, m.lights, sha(m.plan ?? ''), JSON.stringify(tokensOf(m).filter((t) => t.light || playedBy(t)).map((t) => [t.x, t.y, t.light, !!playedBy(t)])), JSON.stringify(sightZones(m).filter((zn) => zn.sight === 'dark')), dm ? 'dm' : `${m.fogEnabled}:${m.fog}:${m.fogDetail}:${vis ? JSON.stringify(vis.area) : ''}`].join('|'));
const lightImages = remember<Promise<Buffer>>(60);
const lightFor = (m: StoryMap, dm: boolean, vis: Sight | null) =>
  lightImages(lightKey(m, dm, vis), () => {
    const parts = decodeFogDetail(m.fogDetail);
    return lightImage({
      g: gridOf(m), walls: wallsOf(m), lighting: (m.lighting as Lighting) || 'bright', day: daylightOf(m), glows: glowsOf(m), relief: reliefIn(m), dm,
      only: dm || !m.fogEnabled ? null : vis ? { cells: vis.cells, area: vis.area } : { cells: decodeFog(m.fog, m.cols * m.rows).map((v, n) => v || parts.has(n)) },
      roofed: roofedOf(m), roofs: dm ? [] : closedRoofs(m, vis),
    });
  });

function moodFor(m: StoryMap, dm: boolean, vis: Sight | null, covered: Set<number>): Pick<StoryMapDto, 'lightUrl' | 'glows' | 'nature' | 'dry' | 'covered' | 'roughFloor'> {
  const plan = planOf(m), roofed = roofedOf(m), g = gridOf(m), count = m.cols * m.rows;
  const fog = decodeFog(m.fog, count), parts = decodeFogDetail(m.fogDetail);
  const known = (n: number) => dm || !m.fogEnabled || fog[n] || parts.has(n);
  const inside = roofed && roofedCells(roofed);
  // im automatischen Nebel nur, was gerade zu sehen ist: sonst verriete die Flamme, dass anderswo ein Licht anging
  const seen = (x: number, y: number) => { const n = Math.floor(y) * m.cols + Math.floor(x); return dm || (vis ? vis.cells[n] : known(n)); };
  const dry = inside && Array.from({ length: count }, (_, n) => (inside[n] || plan?.floor[n] === '.') && known(n) && !covered.has(n));
  return {
    lightUrl: needsLight(m) ? `/api/maps/${m.id}/light?v=${lightKey(m, dm, vis).slice(0, 16)}` : '',
    glows: glowsOf(m).filter((l) => l.x >= 0 && l.y >= 0 && l.x < g.cols && l.y < g.rows && seen(l.x, l.y)),
    nature: plan && natureOf(plan, inside, known),
    dry: !dm && dry?.some(Boolean) ? encodeFog(dry) : '',
    covered: covered.size ? encodeFog(Array.from({ length: count }, (_, n) => covered.has(n))) : '',
    roughFloor: plan && m.terrain ? roughFloor(plan, dm ? m.terrain : playerTerrain(m)) : '',
  };
}
/** brennende Lichtquellen: getragene und feste */
const lampsOf = (m: StoryMap): LightSource[] => {
  const g = gridOf(m), dark = darkCells(m);
  return [...tokensOf(m).filter((t) => (t.light ?? 0) > 0).map((t) => ({ x: t.x, y: t.y, bright: t.light })), ...lightsOf(m).filter((l) => l.on).map((l) => ({ x: l.x, y: l.y, bright: l.bright }))].filter((l) => !inVeil(g, dark, l));
};

/** Sicht: who = 'party' (alle Charakterfiguren) oder die eigenen Charaktere eines Spielers */
async function visibilityOf(m: StoryMap, who: 'party' | Set<string>): Promise<Sight> {
  const tokens = tokensOf(m);
  // Begleiter sehen mit, Dunkelsicht haben sie nur laut Figur
  const viewers = tokens.filter((t) => playedBy(t) && (who === 'party' || ownToken(t, who)));
  const dv = await darkvisionOf([...new Set(viewers.flatMap((t) => (t.characterId ? [t.characterId] : [])))]);
  const args: Parameters<typeof computeVisibility> = [
    gridOf(m),
    wallsOf(m),
    (m.lighting as Lighting) || 'bright',
    viewers.map((t) => ({ x: t.x, y: t.y, darkvision: Math.max(dv.get(t.characterId ?? '') ?? 0, t.darkvision ?? 0) })),
    lampsOf(m),
    daylightOf(m),
    reliefIn(m),
    veilOf(gridOf(m), sightZones(m)),
  ];
  return { cells: computeVisibility(...args), area: computeSightArea(...args) };
}

/** Automatischer Nebel: was die Gruppe gerade sieht, gilt als erkundet (wird im Nebel aufgedeckt) */
export async function updateExplored(m: StoryMap): Promise<StoryMap> {
  if (!m.autoFog || !m.fogEnabled) return m;
  const vis = await visibilityOf(m, 'party');
  const cells = decodeFog(m.fog, m.cols * m.rows);
  const detail = decodeFogDetail(m.fogDetail);
  if (!addExplored(gridOf(m), cells, detail, vis.area, vis.cells)) return m;
  return prisma.storyMap.update({ where: { id: m.id }, data: { fog: encodeFog(cells), fogDetail: encodeFogDetail(detail) } });
}

/** Beim Start: was die Gruppe von ihrem Platz aus sieht, gilt als erkundet, auch wenn der automatische Nebel erst durch das Update anging */
export async function exploreAllMaps(): Promise<void> {
  for (const { id } of await prisma.storyMap.findMany({ where: { autoFog: true, fogEnabled: true, tokens: { contains: '"characterId":"' } }, select: { id: true } })) {
    try {
      const m = await prisma.storyMap.findUnique({ where: { id } });
      if (m) await updateExplored(m);
    } catch (err) {
      logger.error(`Erkundeter Bereich der Karte ${id} nicht aktualisiert`, err);
    }
  }
}

/** DTO für den Anfragenden (Spieler mit automatischem Nebel: eigene Sicht) */
async function dtoFor(req: Request, m: StoryMap, dm: boolean, own?: Set<string>): Promise<StoryMapDto> {
  const mine = own ?? (await ownCharacterIds(req.user!.id));
  if (!m.autoFog || !m.fogEnabled) return await toDto(m, dm, mine, null, req.user!.id);
  // DM: Sicht der ganzen Gruppe (Vorschau), Spieler: eigene Sicht
  if (dm) {
    const party = await visibilityOf(m, 'party');
    return { ...(await toDto(m, true, mine, null, req.user!.id)), visible: encodeFog(party.cells), sight: party.area };
  }
  return await toDto(m, false, mine, await visibilityOf(m, mine), req.user!.id);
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

/** Namen der Zielkarten für Übergänge (Spieler: nur Übergänge zu freigegebenen Karten) */
async function withLinkNames(dto: StoryMapDto, storyId: string, dm: boolean): Promise<StoryMapDto> {
  if (!dto.links.length) return dto;
  const targets = await prisma.storyMap.findMany({ where: { storyId, id: { in: dto.links.map((l) => l.targetMapId) } }, select: { id: true, name: true, shown: true } });
  const byId = new Map(targets.map((t) => [t.id, t]));
  return { ...dto, links: dto.links.filter((l) => byId.has(l.targetMapId) && (dm || byId.get(l.targetMapId)!.shown)).map((l) => ({ ...l, targetName: byId.get(l.targetMapId)!.name })) };
}

/** Namen der schwarzen Bretter; gelöschte fallen weg */
async function withBoardNames(dto: StoryMapDto, storyId: string): Promise<StoryMapDto> {
  if (!dto.boards.length) return dto;
  const names = new Map((await prisma.questBoard.findMany({ where: { storyId, id: { in: dto.boards.map((b) => b.boardId) } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));
  return { ...dto, boards: dto.boards.filter((b) => names.has(b.boardId)).map((b) => ({ ...b, name: names.get(b.boardId)! })) };
}

/** Überschrift und Art der Briefe; gelöschte fallen weg. Spieler erfahren nur, dass dort etwas liegt */
async function withLetterTitles(dto: StoryMapDto, storyId: string, dm: boolean): Promise<StoryMapDto> {
  if (!dto.letters.length) return dto;
  const byId = new Map((await prisma.letter.findMany({ where: { storyId, id: { in: dto.letters.map((l) => l.letterId) } }, select: { id: true, title: true, kind: true } })).map((l) => [l.id, l]));
  return { ...dto, letters: dto.letters.filter((l) => byId.has(l.letterId)).map((l) => ({ ...l, kind: byId.get(l.letterId)!.kind as LetterKind, ...(dm ? { title: byId.get(l.letterId)!.title } : { letterId: '' }) })) };
}

const toDto = async (m: StoryMap, dm: boolean, own: Set<string> = new Set(), vis: Sight | null = null, userId = '') => withLetterTitles(await withBoardNames(await withLinkNames(await withPortraits(baseDto(m, dm, own, vis, userId), '/api/maps'), m.storyId, dm), m.storyId), m.storyId, dm);

const baseDto = (m: StoryMap, dm: boolean, own: Set<string> = new Set(), vis: Sight | null = null, userId = ''): StoryMapDto => {
  const covered = dm ? new Set<number>() : coveredBy(closedRoofs(m, vis), vis);
  // unter einem geschlossenen Dach steht für Spieler nichts mehr herum, auch wenn sie den Raum schon kennen
  const outside = covered.size ? { ...m, fog: encodeFog(decodeFog(m.fog, m.cols * m.rows).map((v, n) => v && !covered.has(n))), fogDetail: encodeFogDetail(new Map([...decodeFogDetail(m.fogDetail)].filter(([n]) => !covered.has(n)))) } : m;
  return {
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
  fogDetail: m.fogDetail,
  // Spieler: nur sichtbare Markierungen in aufgedeckten Bereichen, ohne DM-Notiz
  markers: dm ? markersOf(m) : playerMarkers(outside),
  tokens: tokensFor(m, dm, own, vis),
  walls: dm ? wallsOf(m) : playerWalls(outside),
  autoFog: m.autoFog,
  lighting: (m.lighting as Lighting) || 'bright',
  indoor: dm && m.indoor,
  skies: dm ? skiesOf(m) : [],
  roofs: dm && m.roofs,
  tvView: dm ? tvViewOf(m) : DEFAULT_TV_VIEW,
  ...moodFor(m, dm, vis, covered),
  visible: vis ? encodeFog(vis.cells) : '',
  // Spieler: steckt schon im Bild
  sight: null,
  links: (dm ? linksOf(m) : playerLinks(outside)).map((l) => ({ ...l, targetName: '' })),
  templates: templatesFor(m, dm, own, vis),
  terrain: dm ? m.terrain : playerTerrain(outside),
  liquids: liquidsOf(outside, dm),
  ...reliefFor(m, dm),
  lights: dm ? lightsOf(m) : [],
  traps: dm ? trapsOf(m) : [],
  notes: dm ? notesOf(m) : [],
  letters: mapLetters(outside, dm),
  starts: dm ? startsOf(m) : [],
  foes: dm ? foesOf(m) : [],
  levers: dm ? leversOf(m) : playerLevers(outside),
  boards: boardsOf(outside, dm),
  hazards: dm ? hazardsOf(m).filter((h) => tokensOf(m).some((t) => t.id === h.tokenId)) : [],
  pins: pinsFor(m, userId),
  building: m.building,
  floor: m.floor,
  floorLabel: m.floorLabel,
  soundId: dm ? m.soundId : null,
  weather: dm ? ((m.weather || 'keep') as StoryMapDto['weather']) : 'keep',
  plan: dm ? planOf(m) : null,
  updatedAt: m.updatedAt.toISOString(),
  };
};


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
  const m = await prisma.storyMap.create({ data: { storyId, ...input, aspect: input.aspect ?? 0, indoor: true, autoFog: true } });
  publishToStory(storyId, { type: 'maps', storyId });
  res.status(201).json({ map: await toDto(m, true, undefined, null, req.user!.id) });
});

// ---------------------------------------------------------------- Selbst gebaute Karten

/** Mauern, Türen, Lichter und Gelände aus dem Bauplan; das Raster steht damit genau fest */
function fromPlan(edited: MapPlan) {
  const { plan, traps, notes, letters, starts, foes, skies, links, ways, locked, locks } = splitMarks(edited);
  const d = derivePlan(plan);
  if (d.walls.length > PLAN_MAX_WALLS || d.lights.length > PLAN_MAX_LIGHTS) throw badRequest('map_plan_too_big', 'Map plan has too many walls or lights');
  // Fallen, Notizen, Briefe, Startplätze, Monster und Räume ohne Dach fehlen bei Seiten, die noch mit der vorigen Fassung offen sind: dann bleiben sie unverändert
  const marks = { ...(traps && { traps: JSON.stringify(traps) }), ...(notes && { notes: JSON.stringify(notes) }), ...(letters && { letters: JSON.stringify(letters) }), ...(starts && { starts: JSON.stringify(starts) }), ...(foes && { foes: JSON.stringify(foes) }), ...(skies && { skies: JSON.stringify(skies) }) };
  return { ...d, links, ways, locked: locked && new Set(locked), locks, base: { ...marks, plan: JSON.stringify(plan), cols: plan.cols, rows: plan.rows, gridX0: 0, gridY0: 0, cell: 1 / plan.cols, aspect: plan.rows / plan.cols } };
}
const imageIdOf = (url: string) => /\/api\/dm-notes\/images\/([a-z0-9]+)/.exec(url)?.[1] ?? '';
async function requireImage(storyId: string, url: string) {
  if (!(await prisma.dmNoteImage.count({ where: { id: imageIdOf(url), storyId } }))) throw badRequest('image_not_found', 'Image not found');
}

/** neue Karte aus einem Bauplan; das Bild dazu hat der Editor gezeichnet und hochgeladen */
mapsRouter.post('/stories/:storyId/built', async (req, res) => {
  const storyId = String(req.params.storyId);
  await access(req, storyId, true);
  const { name } = validate(mapCreateSchema.pick({ name: true }), req.body);
  const { plan, imageUrl } = validate(mapPlanSaveSchema, req.body);
  await requireImage(storyId, imageUrl);
  const d = fromPlan(plan);
  const links = (d.links || d.ways) && (await withTarget(storyId, null, [...(d.links ?? []), ...(d.ways ?? [])]));
  if (links) requireRoom(links);
  const walls = d.walls.map((w) => (w.kind === 'door' && (d.locked?.has(w.id) || d.locks?.[w.id]) ? { ...w, locked: !!d.locked?.has(w.id), ...lockState(undefined, d.locks, w.id) } : w));
  const m = await prisma.storyMap.create({ data: { storyId, name, imageUrl, ...d.base, ...(links && { links: linksJson(links) }), indoor: true, roofs: true, autoFog: true, walls: JSON.stringify(walls), lights: JSON.stringify(d.lights), terrain: d.terrain } });
  if (links?.length) await connectBack(m, plan, links);
  publishToStory(storyId, { type: 'maps', storyId });
  res.status(201).json({ map: await toDto(m, true, undefined, null, req.user!.id) });
});

const linksJson = (l: PlacedLink[]) => JSON.stringify(l.map(({ back: _b, ...k }) => k));
/** nur Übergänge zu anderen Karten dieser Geschichte (das Ziel kann während des Bauens gelöscht worden sein) */
async function withTarget<L extends MapLink>(storyId: string, self: string | null, links: L[]): Promise<L[]> {
  const ids = new Set((await prisma.storyMap.findMany({ where: { storyId, id: { in: links.map((l) => l.targetMapId) } }, select: { id: true } })).map((x) => x.id));
  return links.filter((l) => l.targetMapId !== self && ids.has(l.targetMapId));
}
const requireRoom = (links: MapLink[]) => {
  if (links.length > MAX_LINKS) throw badRequest('map_links_full', 'Too many transitions on this map');
};
/**
 * Übergänge nach dem Weiterbauen. An Treppen: von Hand verschobene bleiben, wo sie sind, solange ihre Treppe es auch tut.
 * Freie (ways) gibt der Editor ganz vor; fehlt eine der beiden Angaben (ältere Seite), bleiben diese Übergänge unverändert.
 */
async function mergeLinks(m: StoryMap, old: MapPlan, plan: MapPlan, edited: PlacedLink[] | undefined, ways: PlacedLink[] | undefined): Promise<PlacedLink[]> {
  const before = bindLinks(old, linksOf(m));
  const was = new Map(planPassages(old).map((q) => [q.id, q])), now = new Map(planPassages(plan).map((q) => [q.id, q]));
  const mine = (await withTarget(m.storyId, m.id, edited ?? before.filter((l) => isPlanPart(l) && now.has(l.id.slice(5))))).map((l) => {
    const b = before.find((x) => x.id === l.id), o = was.get(l.id.slice(5)), n = now.get(l.id.slice(5));
    return b && o && n && o.x === n.x && o.y === n.y ? { ...l, x: b.x, y: b.y } : l;
  });
  const reachable = new Set((await withTarget(m.storyId, m.id, before)).map((l) => l.id));
  // liegt die Zielkarte im Papierkorb, sieht der Editor den Übergang nicht: er bleibt für den Fall, dass sie zurückkommt
  const asleep = before.filter((l) => isPlanPart(l) && !reachable.has(l.id) && now.has(l.id.slice(5)) && !mine.some((x) => x.id === l.id));
  const hand = before.filter((l) => !isPlanPart(l));
  const free = ways ? await withTarget(m.storyId, m.id, ways) : hand;
  const links = [...mine, ...asleep, ...free, ...hand.filter((l) => !reachable.has(l.id) && !free.some((x) => x.id === l.id))];
  requireRoom(links);
  return links;
}
/** Orte, an denen Wege anderer Karten ankommen können: Treppen und freie Übergänge, benannt wie in links */
const arrivals = (plan: MapPlan, links: MapLink[]) => new Map([...planPassages(plan).map((q) => ({ ...q, id: `plan-${q.id}` })), ...links.filter((l) => !isPlanPart(l)).map(wayPassage)].map((q) => [q.id, q]));
const elsewhere = (a: Passage, b: Passage) => Math.abs(a.x - b.x) > 1e-6 || Math.abs(a.y - b.y) > 1e-6;
/** Andere Karten nachziehen: Wege, die an einer verschobenen Treppe oder einem verschobenen Übergang ankamen, und gewünschte Rückwege */
async function connectBack(m: StoryMap, plan: MapPlan, links: PlacedLink[], old?: { plan: MapPlan; links: MapLink[] }) {
  const now = arrivals(plan, links);
  const moved = old ? [...arrivals(old.plan, old.links).values()].flatMap((o) => (now.has(o.id) && elsewhere(now.get(o.id)!, o) ? [{ from: o, at: old.links.find((l) => l.id === o.id), to: now.get(o.id)! }] : [])) : [];
  if (!moved.length && !links.some((l) => l.back)) return;
  for (const other of await prisma.storyMap.findMany({ where: { storyId: m.storyId, id: { not: m.id } } })) {
    let changed = false;
    const next = linksOf(other).map((k) => {
      const hit = k.targetMapId === m.id ? moved.find((x) => arrivesAt(old!.plan, x.from, k, x.at)) : undefined;
      if (!hit) return k;
      changed = true;
      return { ...k, tx: hit.to.x, ty: hit.to.y };
    });
    for (const l of links) {
      const q = now.get(l.id);
      if (!l.back || !q || l.targetMapId !== other.id || next.length >= MAX_LINKS || next.some((k) => k.targetMapId === m.id && arrivesAt(plan, q, k, l))) continue;
      changed = true;
      next.push({ id: `l${Date.now().toString(36)}${next.length}b`, x: l.tx, y: l.ty, label: m.name.slice(0, 60), targetMapId: m.id, tx: l.x, ty: l.y });
    }
    if (changed) await prisma.storyMap.update({ where: { id: other.id }, data: { links: JSON.stringify(next) } });
  }
}

/** Zustand einer Tür nach dem Weiterbauen; ohne Angabe aus dem Editor (ältere Seite) bleibt ihr Schloss, wie es ist. Neu abgeschlossene Türen sind zu */
const doorState = (was: MapWall | undefined, locked = was?.locked ?? false) => ({ locked, open: (was?.open ?? false) && (!locked || was!.locked) });
/** Schlüssel und SG nach dem Weiterbauen; misslungene Versuche bleiben gezählt */
const lockState = (was: MapWall | undefined, locks: Record<string, PlanLock> | undefined, id: string): { lock?: DoorLock } => {
  const lock = locks ? locks[id] && { ...locks[id], tried: was?.lock?.tried ?? [] } : was?.lock;
  return lock ? { lock } : {};
};
/** Kopien teilen sich das Kartenbild; eine davon kann auch im Papierkorb liegen */
const imageUsed = async (url: string) => (await prisma.storyMap.count({ where: { imageUrl: url } })) + (await prisma.trashRow.count({ where: { tableName: 'StoryMap', data: { contains: imageIdOf(url) } } })) > 0;

/**
 * Größe ändern: die gespeicherte Karte so, als hätte sie schon immer die neue Größe. Alles darauf rückt mit; was wegfiele
 * und Texte oder Figuren trägt, kommt an den Rand. others zieht Behälter und Wege anderer Karten nach.
 */
function resizeMap(m: StoryMap, old: MapPlan, to: MapPlan, by: PlanResize) {
  const f = reframe(by, to), view = tvViewOf(m), moved = f.tokens(tokensOf(m));
  const plan = resizePlan(old, { left: by.x, top: by.y, right: to.cols - by.cols - by.x, bottom: to.rows - by.rows - by.y });
  const columns = {
    cols: to.cols,
    rows: to.rows,
    cell: 1 / to.cols,
    aspect: to.rows / to.cols,
    fog: f.cells(m.fog),
    fogDetail: f.detail(m.fogDetail),
    terrain: f.cells(m.terrain),
    tokens: JSON.stringify(moved),
    markers: JSON.stringify(f.pull(markersOf(m))),
    pins: JSON.stringify(f.pull(pinsOf(m))),
    links: JSON.stringify(f.pull(linksOf(m))),
    traps: JSON.stringify(f.drop(trapsOf(m))),
    notes: JSON.stringify(f.pull(notesOf(m))),
    letters: JSON.stringify(f.pull(lettersOf(m))),
    starts: JSON.stringify(f.drop(startsOf(m))),
    foes: JSON.stringify(f.drop(foesOf(m))),
    skies: JSON.stringify(f.drop(skiesOf(m))),
    ...(view.frame && { tvView: JSON.stringify({ ...view, frame: f.frame(view.frame) }) }),
    templates: JSON.stringify(f.templates(zonesOf(m)).map((zn) => { const t = zn.follow ? moved.find((x) => x.id === zn.follow) : undefined; return t ? { ...zn, fx: t.x, fy: t.y } : zn; })),
    walls: JSON.stringify(f.walls(wallsOf(m))),
    lights: JSON.stringify(f.drop(lightsOf(m))),
  };
  const others = async () => {
    for (const c of await prisma.mapContainer.findMany({ where: { mapId: m.id }, select: { id: true, x: true, y: true, updatedAt: true } })) {
      const [{ x, y }] = f.pull([c]);
      await prisma.mapContainer.update({ where: { id: c.id }, data: { x, y, updatedAt: c.updatedAt } });
    }
    for (const other of await prisma.storyMap.findMany({ where: { storyId: m.storyId, id: { not: m.id }, links: { contains: m.id } } })) {
      const next = linksOf(other).map((k) => {
        if (k.targetMapId !== m.id) return k;
        const [{ x, y }] = f.pull([{ x: k.tx, y: k.ty }]);
        return { ...k, tx: x, ty: y };
      });
      await prisma.storyMap.update({ where: { id: other.id }, data: { links: JSON.stringify(next) } });
    }
  };
  return { map: { ...m, ...columns }, plan, columns, others };
}

/** Bauplan ändern: von Hand ergänzte Mauern, Lichter und Gelände bleiben, ebenso der Zustand der Türen */
mapsRouter.put('/:id/plan', async (req, res) => {
  const stored = await loadMap(req);
  const storedPlan = planOf(stored);
  if (!storedPlan) throw conflict('map_not_built', 'Map was not built in the editor');
  const { plan, imageUrl, resize } = validate(mapPlanSaveSchema, req.body);
  // eine andere Größe als die gespeicherte nur mit Angabe, wohin alles rückt (sonst stammt der Plan von einem alten Stand)
  const from = resize ?? plan;
  if (from.cols !== storedPlan.cols || from.rows !== storedPlan.rows) throw badRequest('map_plan_size', 'Map size has changed meanwhile');
  const moved = resize && resizeMap(stored, storedPlan, plan, resize);
  const m = moved?.map ?? stored, old = moved?.plan ?? storedPlan;
  await requireImage(m.storyId, imageUrl);
  const d = fromPlan(plan);
  const doors = new Map(wallsOf(m).map((w) => [w.id, w]));
  const walls = [...d.walls.map((w) => (w.kind === 'door' ? { ...w, ...doorState(doors.get(w.id), d.locked?.has(w.id)), ...lockState(doors.get(w.id), d.locks, w.id) } : w)), ...wallsOf(m).filter((w) => !isPlanPart(w))];
  const lamps = new Map(lightsOf(m).map((l) => [l.id, l]));
  const lights = [...d.lights.map((l) => ({ ...l, on: lamps.get(l.id)?.on ?? true })), ...lightsOf(m).filter((l) => !isPlanPart(l))];
  const n = plan.cols * plan.rows;
  const before = decodeFog(derivePlan(old).terrain, n);
  const hard = decodeFog(d.terrain, n);
  const terrain = encodeFog(decodeFog(m.terrain, n).map((v, i) => hard[i] || (v && !before[i])));
  const links = (d.links || d.ways) && (await mergeLinks(m, old, plan, d.links, d.ways));
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { ...moved?.columns, ...d.base, ...(links && { links: linksJson(links) }), imageUrl, walls: JSON.stringify(walls), lights: JSON.stringify(lights), terrain } });
  if (moved) await moved.others();
  await syncContainers(m.id, plan);
  if (links) await connectBack(m, plan, links, { plan: old, links: bindLinks(old, linksOf(m)) });
  // das vorige Bild hat der Editor selbst erzeugt; ohne Aufräumen wüchse die Datenbank mit jedem Speichern
  if (imageUrl !== m.imageUrl && !(await imageUsed(m.imageUrl))) await prisma.dmNoteImage.deleteMany({ where: { id: imageIdOf(m.imageUrl), storyId: m.storyId, public: false } });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await toDto(explored, true, undefined, null, req.user!.id) });
});

/** Karte kopieren: alles Vorbereitete, aber ohne Figuren, Nadeln und Erkundetes; Spieler sehen die Kopie erst nach der Freigabe */
mapsRouter.post('/:id/duplicate', async (req, res) => {
  const m = await loadMap(req);
  const { name, loot } = validate(mapDuplicateSchema, req.body);
  const { id: _id, createdAt: _c, updatedAt: _u, ...data } = m;
  const containers = await prisma.mapContainer.findMany({ where: { mapId: m.id }, include: { items: { orderBy: { position: 'asc' } } } });
  const copy = await prisma.storyMap.create({
    data: {
      ...data,
      name,
      shown: false,
      fog: '',
      fogDetail: '',
      tokens: '[]',
      pins: '[]',
      templates: '[]',
      hazards: '[]',
      // auf der Kopie hat noch kein Kampf stattgefunden
      foes: JSON.stringify(foesOf(m).map((f) => ({ ...f, combatantId: null }))),
      walls: JSON.stringify(wallsOf(m).map((w) => (w.lock ? { ...w, lock: { ...w.lock, tried: [] } } : w))),
      // im Gebäude des Originals stünde sie sonst doppelt auf derselben Ebene
      building: '',
      floor: 0,
      floorLabel: '',
      containers: loot
        ? {
            create: containers.map(({ thingId, name: n, x, y, note, pp, gp, ep, sp, cp, items }) => ({
              thingId, name: n, x, y, note, pp, gp, ep, sp, cp,
              items: { create: items.map((i) => ({ position: i.position, name: i.name, qty: i.qty, magicItemId: i.magicItemId, catalogId: i.catalogId, keyId: i.keyId })) },
            })),
          }
        : undefined,
    },
  });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(201).json({ map: await toDto(copy, true, undefined, null, req.user!.id) });
});

async function loadMap(req: Request) {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  await access(req, m.storyId, true);
  return m;
}

/** Vom DM übermalte Felder sind danach ganz offen oder ganz verdeckt; ohne Angabe gilt der neue Nebel überall */
function keptDetail(m: StoryMap, fog: string, painted: string | undefined): string {
  if (painted === undefined || !m.fogDetail) return '';
  const n = m.cols * m.rows;
  const before = decodeFog(m.fog, n), after = decodeFog(fog, n), touched = decodeFog(painted, n);
  const detail = decodeFogDetail(m.fogDetail);
  for (const k of [...detail.keys()]) if (touched[k] || before[k] !== after[k]) detail.delete(k);
  return encodeFogDetail(detail);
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
      ...(input.fog !== undefined ? { fog: input.fog, fogDetail: keptDetail(m, input.fog, input.fogPainted) } : {}),
      ...(input.markers !== undefined ? { markers: JSON.stringify(input.markers) } : {}),
      ...(input.tokens !== undefined ? { tokens: JSON.stringify(input.tokens) } : {}),
      ...(input.walls !== undefined ? { walls: JSON.stringify(input.walls) } : {}),
      ...(input.autoFog !== undefined ? { autoFog: input.autoFog } : {}),
      ...(input.lighting !== undefined ? { lighting: input.lighting } : {}),
      ...(input.indoor !== undefined ? { indoor: input.indoor } : {}),
      ...(input.roofs !== undefined ? { roofs: input.roofs } : {}),
      ...(input.tvView !== undefined ? { tvView: JSON.stringify(input.tvView) } : {}),
      ...(input.skies !== undefined ? { skies: JSON.stringify(input.skies) } : {}),
      ...(input.links !== undefined ? { links: JSON.stringify(input.links) } : {}),
      ...(input.lights !== undefined ? { lights: JSON.stringify(input.lights) } : {}),
      ...(input.traps !== undefined ? { traps: JSON.stringify(input.traps) } : {}),
      ...(input.notes !== undefined ? { notes: JSON.stringify(input.notes) } : {}),
      ...(input.letters !== undefined ? { letters: JSON.stringify(input.letters) } : {}),
      ...(input.starts !== undefined ? { starts: JSON.stringify(input.starts) } : {}),
      ...(input.terrain !== undefined ? { terrain: input.terrain } : {}),
      ...(input.building !== undefined ? { building: input.building } : {}),
      ...(input.floor !== undefined ? { floor: input.floor } : {}),
      ...(input.floorLabel !== undefined ? { floorLabel: input.floorLabel } : {}),
      ...(input.soundId !== undefined ? { soundId: input.soundId } : {}),
      ...(input.weather !== undefined ? { weather: input.weather } : {}),
    },
  });
  await mapAmbienceChanged(m, input);
  if (input.tokens) await syncHidden(m, input.tokens);
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await toDto(explored, true, undefined, null, req.user!.id) });
});

/** Figur eines Gegners auf der Karte aus- oder eingeblendet: Er ist damit auch im Kampf verborgen bzw. aufgedeckt */
async function syncHidden(m: StoryMap, tokens: MapToken[]) {
  const before = new Map(tokensOf(m).map((t) => [t.id, t.visible]));
  const changed = new Map(tokens.flatMap((t) => (t.combatantId && before.has(t.id) && before.get(t.id) !== t.visible ? [[t.combatantId, !t.visible] as const] : [])));
  if (!changed.size) return;
  const rows = (await prisma.combatant.findMany({ where: { id: { in: [...changed.keys()] }, kind: { not: 'character' }, encounter: { storyId: m.storyId } } })).filter((c) => c.hidden !== changed.get(c.id));
  for (const c of rows) await withUndo(c.encounterId, 'edit', c.name, () => setHidden(c.encounterId, [c], !c.hidden));
  if (rows.length) publishToStory(m.storyId, { type: 'combat', storyId: m.storyId });
}

/** Karte bei allen Mitgliedern groß öffnen (gibt sie dabei frei) */
mapsRouter.post('/:id/present', async (req, res) => {
  const m = await loadMap(req);
  const updated = m.shown ? m : await prisma.storyMap.update({ where: { id: m.id }, data: { shown: true } });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  publishToStory(m.storyId, { type: 'map_show', storyId: m.storyId, mapId: m.id, by: req.user!.id });
  res.json({ map: await toDto(updated, true, undefined, null, req.user!.id) });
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

const FOG_COLOR = '#0b0806';
/** Deckkraft über Erkundetem, das gerade nicht zu sehen ist */
const FOG_DIM = 0.72;

/** Verdeckte Felder schwarz einbrennen (benachbarte Felder einer Zeile als ein Rechteck) */
export async function bakeFog(image: Buffer, g: MapGrid, fog: string, area: SightArea | null = null, detail = '', roof: Buffer | null = null): Promise<Buffer> {
  if (area || detail) return bakeSight(image, g, fog, area, detail, roof);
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
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" shape-rendering="crispEdges"><g fill="${FOG_COLOR}">${rects.join('')}</g></svg>`);
  return burnIn(image, svg);
}
const burnIn = (image: Buffer, ...svgs: Buffer[]) => sharp(image).composite(svgs.map((input) => ({ input, top: 0, left: 0 }))).flatten({ background: FOG_COLOR }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();

/**
 * Automatischer Nebel: Unerkundetes schwarz, Erkundetes abgedunkelt, der Sichtbereich frei – mit geraden Kanten statt
 * ganzer Felder. Das Erkundete liegt in Teilfeldern vor und wird beim Vergrößern geglättet.
 */
async function bakeSight(image: Buffer, g: MapGrid, fog: string, area: SightArea | null, detail: string, roof: Buffer | null): Promise<Buffer> {
  const { width: w = 0, height: h = 0 } = await sharp(image).metadata();
  const W = g.cols * FOG_SUB, H = g.rows * FOG_SUB;
  const seen = exploredMask(g, decodeFog(fog, g.cols * g.rows), decodeFogDetail(detail));
  // ein Teilfeld Rand, damit das Glätten am Kartenrand nichts durchscheinen lässt
  const px = Buffer.alloc((W + 2) * (H + 2) * 4);
  const [r, gr, b] = [1, 3, 5].map((k) => parseInt(FOG_COLOR.slice(k, k + 2), 16));
  const seenAlpha = area ? Math.round(FOG_DIM * 255) : 0;
  for (let y = 0; y < H + 2; y++)
    for (let x = 0; x < W + 2; x++) {
      const k = (y * (W + 2) + x) * 4;
      const open = seen[Math.min(H - 1, Math.max(0, y - 1)) * W + Math.min(W - 1, Math.max(0, x - 1))];
      px[k] = r;
      px[k + 1] = gr;
      px[k + 2] = b;
      px[k + 3] = open ? seenAlpha : 255;
    }
  const png = (await sharp(px, { raw: { width: W + 2, height: H + 2, channels: 4 } }).blur(1).png().toBuffer()).toString('base64');
  const fx = (x: number) => (g.gridX0 + x * g.cell) * w;
  const fy = (y: number) => ((g.gridY0 + y * g.cell) / g.aspect) * h;
  const e = 1 / FOG_SUB;
  const veil = `<image x="${fx(-e)}" y="${fy(-e)}" width="${fx(g.cols + e) - fx(-e)}" height="${fy(g.rows + e) - fy(-e)}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${png}"/>`;
  const both = area && area.far.length > 0 && area.lit.length > 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs>${both ? `<clipPath id="lit"><path d="${sightPath(area.lit, fx, fy)}"/></clipPath>` : ''}<mask id="unseen" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/>${area ? `<path d="${sightPath(area.near, fx, fy)}"/>` : ''}${both ? `<path clip-path="url(#lit)" d="${sightPath(area.far, fx, fy)}"/>` : ''}</mask></defs><g mask="url(#unseen)">${veil}</g></svg>`;
  return burnIn(image, Buffer.from(svg), ...(roof ? [roof] : []));
}

/** Spielerbild mit eingebranntem Nebel und Dächern; das Licht kommt als eigenes Bild darüber (vis = aktuelle Sicht bei automatischem Nebel) */
async function playerImage(m: StoryMap, vis: Sight | null): Promise<{ type: string; data: Buffer } | null> {
  const original = await originalImage(m);
  if (!original) return null;
  const key = `${m.id}:${m.updatedAt.getTime()}:${playerKey(m, vis)}`;
  let baked = cache.get(key);
  if (!baked) {
    if (!m.fogEnabled) return original;
    const closed = closedRoofs(m, vis);
    let roof: Buffer | null = null;
    if (closed.length && vis) {
      const { width = 0, height = 0 } = await sharp(original.data).metadata();
      roof = await roofOverlay(`${version(m)}:${sha(m.plan ?? '')}`, planOf(m)!, wallsOf(m), roofedOf(m)!, closed, vis.area, width, height);
    }
    baked = await bakeFog(original.data, gridOf(m), m.fog, vis?.area, m.fogDetail, roof);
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
  const dto = await withLetterTitles(await withLinkNames(await withPortraits(baseDto(m, false, new Set(), vis), base), m.storyId, false), m.storyId, false);
  return { ...dto, tvView: tvViewOf(m), boards: [], lightUrl: dto.lightUrl && `${base}/maps/${m.id}/light${dto.lightUrl.slice(dto.lightUrl.indexOf('?'))}`, imageUrl: `${base}/maps/${m.id}/image${dto.imageUrl.slice(dto.imageUrl.indexOf('?'))}` };
}

export async function displayMapImage(m: StoryMap, width?: number) {
  const vis = m.autoFog && m.fogEnabled ? await visibilityOf(m, 'party') : null;
  return sizedImage(playerKey(m, vis), width, () => playerImage(m, vis));
}

export async function displayMapLight(m: StoryMap) {
  return lightFor(m, false, m.autoFog && m.fogEnabled ? await visibilityOf(m, 'party') : null);
}

const playerKey = (m: StoryMap, vis: Sight | null) => `p:${m.id}:${m.updatedAt.getTime()}:${createHash('sha1').update(`${m.fogEnabled}:${m.fog}:${m.fogDetail}:${vis ? JSON.stringify(vis.area) : ''}`).digest('hex')}`;

mapsRouter.get('/:id/image', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const vis = !dm && m.autoFog && m.fogEnabled ? await visibilityOf(m, await ownCharacterIds(req.user!.id)) : null;
  const img = await sizedImage(dm ? `o:${m.imageUrl.split('/').pop()}` : playerKey(m, vis), requestedWidth(req.query.w), () => (dm ? originalImage(m) : playerImage(m, vis)));
  if (!img) throw notFound();
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Type', img.type);
  res.send(img.data);
});

/** Lichtstimmung als kleines Bild; Spielern nur dort, wo sie gerade hinsehen */
mapsRouter.get('/:id/light', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const img = await lightFor(m, dm, !dm && m.autoFog && m.fogEnabled ? await visibilityOf(m, await ownCharacterIds(req.user!.id)) : null);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Type', 'image/png');
  res.send(img);
});

/** Raster an die aufgedruckte Karte anpassen (DM); der Nebel wird dabei zurückgesetzt, Figuren rasten neu ein */
mapsRouter.put('/:id/grid', async (req, res) => {
  const m = await loadMap(req);
  if (m.plan) throw conflict('map_built_grid', 'The grid of a built map is fixed');
  const input = validate(mapGridSchema, req.body);
  const g = computeGrid(input.cell, input.offsetX, input.offsetY, input.aspect);
  const tokens = tokensOf(m).map((t) => ({ ...t, ...snapToGrid(g, t.x, t.y, t.size) }));
  const updated = await prisma.storyMap.update({
    where: { id: m.id },
    data: { cols: g.cols, rows: g.rows, gridX0: g.gridX0, gridY0: g.gridY0, cell: g.cell, aspect: g.aspect, fog: '', fogDetail: '', tokens: JSON.stringify(tokens), starts: JSON.stringify(startsOf(m).map((s) => ({ ...s, ...snapToGrid(g, s.x, s.y, 1) }))) },
  });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await toDto(explored, true, await ownCharacterIds(req.user!.id), null, req.user!.id) });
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
  if (!dm && !ownToken(token, own)) throw forbidden();
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { tokens: JSON.stringify(tokens.map((t) => (t.id === token.id ? { ...t, x, y } : t))) } });
  const explored = await updateExplored(updated);
  // Zug-Tracker: Bewegung des Teilnehmers, der gerade am Zug ist, mitzählen
  if (token.combatantId) {
    const c = await prisma.combatant.findFirst({ where: { id: token.combatantId, encounter: { turnCombatantId: token.combatantId, ended: false } }, select: { id: true, turnState: true, encounter: { select: { storyId: true } } } });
    if (c) {
      let st: Record<string, unknown> = {};
      try {
        st = JSON.parse(c.turnState) as Record<string, unknown>;
      } catch {
        st = {};
      }
      const moved = (Number(st.moved) || 0) + gridDistance(gridOf(m), token, { x, y }) * METERS_PER_CELL;
      await prisma.combatant.update({ where: { id: c.id }, data: { turnState: JSON.stringify({ ...st, moved }) } });
      publishToStory(m.storyId, { type: 'combat', storyId: m.storyId });
    }
  }
  // Fallen: betritt die Figur den Bereich einer scharfen Falle, Meldung an den DM (und ggf. Rettungswurf)
  await triggerTraps(m, token, { x, y });
  // Lava und Säure: Schadensvorschlag für den DM
  await hazardOnMove(m, token, { x, y });
  // Gelegenheitsangriff: verlässt die Figur die Reichweite (Nachbarfeld) eines Gegners, Hinweis an alle
  const opportunity = token.combatantId ? await opportunityAttackers(m, tokens, token, { x, y }) : [];
  // wen die Spieler nicht sehen, den verrät auch der Hinweis nicht
  const known = opportunity.filter((a) => tokens.find((t) => t.id === a.tokenId)?.visible);
  const hint = (attackers: typeof opportunity) => ({ type: 'opportunity' as const, storyId: m.storyId, mapId: m.id, tokenId: token.id, mover: token.label, attackers });
  if (opportunity.length) publishToStory(m.storyId, hint(opportunity), 'dm');
  if (known.length && token.visible) publishToStory(m.storyId, hint(known), 'player');
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  // Fallen und Schadensvorschläge haben die Karte inzwischen womöglich geändert
  res.json({ map: await dtoFor(req, dm ? await prisma.storyMap.findUniqueOrThrow({ where: { id: m.id } }) : explored, dm, own), opportunity: dm ? opportunity : known });
});

/** Schadensvorschlag (Lava, Säure) anwenden: im Kampf wie jeder Schaden (Protokoll, Rückgängig), sonst im Bogen */
mapsRouter.post('/:id/hazards/:hazardId/apply', async (req, res) => {
  const m = await loadMap(req);
  const { amount } = validate(hazardApplySchema, req.body);
  const h = hazardsOf(m).find((x) => x.id === req.params.hazardId);
  const token = h && tokensOf(m).find((t) => t.id === h.tokenId);
  if (!token || !(await takeHazard(m.id, h.id))) throw notFound('hazard_done', 'Suggestion is already done');
  const target = await hazardTarget(m.storyId, m.id, token);
  let notices: CombatNotice[] = [];
  if (amount > 0 && target?.combatant) {
    const { id, encounterId } = target.combatant;
    notices = await withUndo(encounterId, 'hp', token.label, async () => applyHp(await prisma.combatant.findUniqueOrThrow({ where: { id } }), -amount));
    await prisma.encounter.update({ where: { id: encounterId }, data: { updatedAt: new Date() } });
    publishToStory(m.storyId, { type: 'combat', storyId: m.storyId });
  } else if (amount > 0 && target?.characterId) {
    notices = await damageCharacter(target.characterId, amount);
    publishToStory(m.storyId, { type: 'party', storyId: m.storyId });
  }
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId }, 'dm');
  res.json({ map: await dtoFor(req, await prisma.storyMap.findUniqueOrThrow({ where: { id: m.id } }), true), notices });
});

mapsRouter.delete('/:id/hazards/:hazardId', async (req, res) => {
  const m = await loadMap(req);
  await takeHazard(m.id, String(req.params.hazardId));
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId }, 'dm');
  res.json({ map: await dtoFor(req, await prisma.storyMap.findUniqueOrThrow({ where: { id: m.id } }), true) });
});

/** Hebel umlegen: DM jeden, Spieler nur freigegebene, neben denen eine eigene Figur steht */
mapsRouter.post('/:id/levers/:leverId/pull', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const lever = leversOf(m).find((l) => l.id === req.params.leverId);
  if (!lever || (!dm && !playerLevers(m).some((l) => l.id === lever.id))) throw notFound();
  const own = await ownCharacterIds(req.user!.id);
  const puller = tokensOf(m).find((t) => t.characterId && own.has(t.characterId) && canReach(gridOf(m), wallsOf(m), t, lever));
  if (!dm && !puller) throw forbidden('lever_too_far', 'No own token next to the lever');
  const next = pullLever(lever.targets, wallsOf(m), lightsOf(m));
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { walls: JSON.stringify(next.walls), lights: JSON.stringify(next.lights) } });
  const explored = await updateExplored(updated);
  if (!dm) publishToStory(m.storyId, { type: 'lever_pulled', storyId: m.storyId, mapId: m.id, name: lever.name, token: puller!.label, x: lever.x, y: lever.y }, 'dm');
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, explored, dm, own) });
});

async function triggerTraps(m: StoryMap, token: MapToken, to: { x: number; y: number }) {
  const traps = trapsOf(m).filter((t) => t.armed);
  if (!traps.length) return;
  const g = gridOf(m);
  const near = (cells: number[], tr: MapTrap) => {
    const c = cellAt(g, tr.x, tr.y);
    if (!c) return false;
    return cells.some((i) => Math.max(Math.abs((i % g.cols) - c.i), Math.abs(Math.floor(i / g.cols) - c.j)) <= tr.radius);
  };
  const before = tokenCells(g, token);
  const after = tokenCells(g, { ...token, ...to });
  const hit = traps.filter((tr) => near(after, tr) && !near(before, tr));
  if (!hit.length) return;
  const fresh = await prisma.storyMap.findUniqueOrThrow({ where: { id: m.id }, select: { traps: true } });
  const all = jsonList(fresh.traps, mapTrapSchema);
  await prisma.storyMap.update({ where: { id: m.id }, data: { traps: JSON.stringify(all.map((tr) => (hit.some((h) => h.id === tr.id && h.once) ? { ...tr, armed: false } : tr))) } });
  for (const tr of hit) {
    publishToStory(m.storyId, { type: 'trap_triggered', storyId: m.storyId, mapId: m.id, trapId: tr.id, label: tr.label, note: tr.note, token: token.label, x: tr.x, y: tr.y }, 'dm');
    if (tr.ability && tr.dc && token.characterId) await requestTrapSave(m.storyId, token.characterId, tr.ability, tr.dc, tr.label);
  }
}

/** Gegner, deren Reichweite (1,5 m) die Figur gerade verlassen hat – ohne Besiegte und ohne verbrauchte Reaktion */
async function opportunityAttackers(m: StoryMap, tokens: MapToken[], mover: MapToken, to: { x: number; y: number }) {
  const enc = await prisma.encounter.findFirst({ where: { mapId: m.id, ended: false, combatants: { some: { id: mover.combatantId! } } }, select: { combatants: { include: { master: { select: { data: true } } } } } });
  if (!enc) return [];
  const g = gridOf(m);
  const byId = new Map(enc.combatants.map((c) => [c.id, withSheetValues(c)]));
  const me = byId.get(mover.combatantId!);
  if (!me) return [];
  const side = (k: string) => (k === 'monster' ? 'foe' : 'friend');
  const reach = METERS_PER_CELL;
  return tokens
    .filter((t) => t.id !== mover.id && t.combatantId && byId.has(t.combatantId))
    .filter((t) => {
      const c = byId.get(t.combatantId!)!;
      if (side(c.kind) === side(me.kind)) return false;
      if (c.kind !== 'character' && c.hpCurrent <= 0) return false;
      try {
        if ((JSON.parse(c.turnState) as { reaction?: boolean }).reaction) return false;
      } catch {
        /* kein Zug-Status */
      }
      return tokenDistanceM(g, t, mover) <= reach && tokenDistanceM(g, t, { ...mover, ...to }) > reach;
    })
    .map((t) => ({ tokenId: t.id, name: t.label }));
}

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
  if (!dm && door.secret && !door.open) throw notFound();
  if (!dm && (door.locked || input.locked !== undefined)) throw forbidden('door_locked', 'The door is locked');
  // was an einem Hebel hängt, bewegen Spieler nicht von Hand
  if (!dm && leversOf(m).some((l) => l.targets.includes(door.id))) throw forbidden('door_lever', 'The door is moved by a lever');
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { walls: JSON.stringify(walls.map((w) => (w.id === door.id ? { ...w, open: input.open, ...(dm && input.locked !== undefined ? { locked: input.locked, ...(w.lock && input.locked && !w.locked ? { lock: { ...w.lock, tried: [] } } : {}) } : {}) } : w))) } });
  const explored = await updateExplored(updated);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, explored, dm) });
});

/** Verschlossene Tür, vor der ein Spieler stehen könnte; Hebeltüren und unentdeckte Geheimtüren zählen nicht */
async function lockedDoor(req: Request) {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const door = wallsOf(m).find((w) => w.id === req.params.wallId && w.kind === 'door');
  if (!door || (!dm && (!playerWalls(m).some((w) => w.id === door.id) || (door.secret && !door.open)))) throw notFound();
  if (leversOf(m).some((l) => l.targets.includes(door.id))) throw forbidden('door_lever', 'The door is moved by a lever');
  if (!door.locked) throw conflict('door_unlocked', 'The door is not locked');
  const own = await ownCharacterIds(req.user!.id);
  const tokens = tokensOf(m).filter((t) => t.characterId && own.has(t.characterId));
  const near = new Set(tokens.filter((t) => atDoor(gridOf(m), wallsOf(m), t, door)).map((t) => t.characterId!));
  const rows = await prisma.character.findMany({ where: { id: { in: tokens.map((t) => t.characterId!) }, storyId: m.storyId }, select: { id: true, name: true, data: true }, orderBy: { name: 'asc' } });
  const lock = door.lock ?? doorLockSchema.parse({});
  const chars = rows.map((c) => ({ id: c.id, name: c.name || '—', near: near.has(c.id), sheet: characterSheetSchema.parse(safeParse(c.data)) }));
  return { m, dm, door, lock, own, chars };
}

/** Spieler: was die eigenen Figuren an diesem Schloss tun können */
mapsRouter.get('/:id/doors/:wallId/lock', async (req, res) => {
  const { lock, chars } = await lockedDoor(req);
  const view: DoorLockViewDto = {
    pickable: lock.dc !== null,
    characters: chars.map(({ sheet, ...c }) => ({ ...c, key: c.near && !!lock.keyId && holdsKey(sheet, lock.keyId), ...lockpicking(sheet), tried: !lock.retry && lock.tried.includes(c.id) })),
  };
  res.json(view);
});

/** DM: Schlüssel und SG einer Tür festlegen, neue Versuche erlauben */
mapsRouter.put('/:id/doors/:wallId/lock', async (req, res) => {
  const { storyId } = await loadMap(req);
  const { reset, ...input } = validate(doorLockUpdateSchema, req.body);
  if (input.keyId && !(await prisma.doorKey.count({ where: { id: input.keyId, storyId } }))) throw badRequest('key_not_found', 'Key not found');
  const updated = await inTurn(storyId, async () => {
    const m = await loadMap(req);
    if (!wallsOf(m).some((w) => w.id === req.params.wallId && w.kind === 'door')) throw notFound();
    const walls = wallsOf(m).map((w) => (w.id === req.params.wallId ? { ...w, lock: { ...doorLockSchema.parse({}), ...w.lock, ...input, ...(reset && { tried: [] }) } } : w));
    return prisma.storyMap.update({ where: { id: m.id }, data: { walls: JSON.stringify(walls) } });
  });
  publishToStory(storyId, { type: 'maps', storyId });
  res.json({ map: await dtoFor(req, updated, true) });
});

/** Spieler: mit dem Schlüssel aufschließen oder das Schloss knacken (Server: W20 + Bonus, sonst der eigene Wurf) */
mapsRouter.post('/:id/doors/:wallId/unlock', async (req, res) => {
  const { characterId, how, total: rolled } = validate(doorUnlockSchema, req.body);
  const { storyId } = (await lockedDoor(req)).m;
  const done = await inTurn(storyId, async () => {
    // erst jetzt zählt, was gilt: jemand anders kann schneller gewesen sein
    const { m, dm, door, lock, own, chars } = await lockedDoor(req);
    const c = chars.find((x) => x.id === characterId);
    if (!c) throw forbidden();
    if (!c.near) throw forbidden('door_too_far', 'No own token next to the door');
    const result: DoorUnlockResult = { success: true, roll: null, bonus: null, total: null };
    if (how === 'key') {
      if (!lock.keyId || !holdsKey(c.sheet, lock.keyId)) throw conflict('door_no_key', 'No matching key');
    } else {
      const { tool, bonus } = lockpicking(c.sheet);
      if (lock.dc === null) throw conflict('lock_unpickable', 'This lock cannot be picked');
      if (!tool) throw conflict('lock_no_tool', 'Needs thieves’ tools');
      if (!lock.retry && lock.tried.includes(c.id)) throw conflict('lock_tried', 'Already tried');
      if (rolled !== undefined) result.total = rolled;
      else {
        result.roll = randomInt(1, 21);
        result.bonus = bonus;
        result.total = result.roll + bonus;
      }
      result.success = result.total >= lock.dc;
    }
    const next: MapWall = result.success ? { ...door, open: true, locked: false } : { ...door, lock: { ...lock, tried: [...new Set([...lock.tried, c.id])] } };
    const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { walls: JSON.stringify(wallsOf(m).map((w) => (w.id === door.id ? next : w))) } });
    return { m: await updateExplored(updated), dm, own, name: c.sheet.identity.name || c.name, result };
  });
  const { m, name, result } = done;
  publishToStory(storyId, { type: 'door_tried', storyId, mapId: m.id, name, how, success: result.success, total: result.total }, 'dm');
  publishToStory(storyId, { type: 'maps', storyId });
  if (result.roll !== null)
    void showRollOnDisplay(storyId, { id: `lock${Date.now()}`, name, label: 'Schloss knacken', expression: `1W20 ${result.bonus! >= 0 ? '+' : '−'} ${Math.abs(result.bonus!)}`, mode: 'normal', dice: [{ sides: 20, value: result.roll }], total: result.total!, success: result.success });
  res.json({ map: await dtoFor(req, m, done.dm, done.own), result });
});

/**
 * Sichtlinie und Deckung zwischen zwei Figuren. Spieler: nur Figuren, die sie selbst sehen, gerechnet mit den Mauern,
 * die sie kennen (Geheimtüren als Wand); die Dunkelsicht fremder Figuren bleibt verborgen.
 */
mapsRouter.get('/:id/sight', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const own = await ownCharacterIds(req.user!.id);
  const vis = !dm && m.autoFog && m.fogEnabled ? await visibilityOf(m, own) : null;
  const tokens = tokensFor(m, dm, own, vis);
  const from = tokens.find((t) => t.id === String(req.query.from ?? ''));
  const to = tokens.find((t) => t.id === String(req.query.to ?? ''));
  if (!from || !to || from.id === to.id) throw notFound('token_not_found', 'Token not found');
  // besiegte Gegner liegen am Boden und geben keine Deckung
  const downed = await prisma.combatant.findMany({ where: { id: { in: tokens.flatMap((t) => (t.combatantId ? [t.combatantId] : [])) }, kind: { not: 'character' }, hpMax: { gt: 0 }, hpCurrent: { lte: 0 } }, select: { id: true } });
  const lying = new Set(downed.map((c) => c.id));
  const others = tokens.filter((t) => !t.combatantId || !lying.has(t.combatantId));
  const g = gridOf(m);
  const walls = dm ? wallsOf(m) : playerWalls(m);
  const lighting = (m.lighting as Lighting) || 'bright';
  const lights = lampsOf(m), day = daylightOf(m);
  const dv = await darkvisionOf([from, to].flatMap((t) => (t.characterId ? [t.characterId] : [])));
  const darkvision = (t: typeof from) => (dm || t.characterId ? Math.max(t.characterId ? (dv.get(t.characterId) ?? 0) : 0, t.darkvision ?? 0) : null);
  const relief = reliefIn(m), veil = veilOf(g, sightZones(m));
  const look = (a: typeof from, b: typeof from) => sightBetween(g, walls, a, b, others, lightAt(g, walls, lighting, lights, b, day, relief), darkvision(a), relief, veiledBetween(g, veil, a, b));
  const sight: SightDto = { fromId: from.id, toId: to.id, distanceM: tokenDistanceM(g, from, to), forth: look(from, to), back: look(to, from) };
  res.json({ sight });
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

// ---------------------------------------------------------------- geteilte Schablonen

/** Figur, an die eine Fläche geheftet werden soll; Spieler können nur Figuren wählen, die sie sehen */
async function carrierOf(req: Request, m: StoryMap, dm: boolean, id: string): Promise<MapToken> {
  const own = await ownCharacterIds(req.user!.id);
  const vis = !dm && m.autoFog && m.fogEnabled ? await visibilityOf(m, own) : null;
  const t = tokensFor(m, dm, own, vis).find((x) => x.id === id);
  if (!t) throw notFound('token_not_found', 'Token not found');
  return t;
}

/** Schablone für alle sichtbar machen (jedes Mitglied, das die Karte sieht) */
mapsRouter.post('/:id/templates', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const input = validate(mapTemplateShareSchema, req.body);
  const carrier = input.follow ? await carrierOf(req, m, dm, input.follow) : null;
  const zone = attached({ id: randomBytes(6).toString('hex'), ...input, by: req.user!.id, byName: req.user!.username, ...(await zoneClock(m.id)) }, carrier);
  const updated = await changeZones(m.id, (all, tokens) => {
    const list = placedZones(all, tokens);
    if (list.length >= MAX_ZONES) throw conflict('too_many_templates', 'Too many templates');
    return [...list, zone];
  });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(201).json({ map: await dtoFor(req, updated ?? m, dm) });
});

/** Name, Dauer, Figur oder Sicht einer geteilten Schablone ändern (DM: jede, Spieler: eigene) */
mapsRouter.put('/:id/templates/:templateId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const { follow, ...input } = validate(mapTemplateEditSchema, req.body);
  const old = zonesOf(m).find((x) => x.id === req.params.templateId);
  if (!old) throw notFound();
  if (!dm && old.by !== req.user!.id) throw forbidden();
  const carrier = follow && follow !== old.follow ? await carrierOf(req, m, dm, follow) : null;
  const clock = input.rounds ? await zoneClock(m.id) : {};
  const updated = await changeZones(m.id, (all, tokens) => {
    if (!all.some((x) => x.id === old.id)) throw notFound();
    return all.map((x) => {
      if (x.id !== old.id) return x;
      // eine neue Dauer zählt ab jetzt
      const next = { ...x, ...input, ...clock };
      if (follow === undefined || follow === x.follow) return next;
      return attached(placedZones([next], tokens)[0] ?? next, carrier);
    });
  });
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, updated ?? m, dm) });
});

/** Schablone entfernen (DM: jede, Spieler: eigene); ohne ID entfernt der DM alle */
mapsRouter.delete('/:id/templates{/:templateId}', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  const id = (req.params as Record<string, string | undefined>).templateId;
  if (!id && !dm) throw forbidden();
  const t = id ? zonesOf(m).find((x) => x.id === id) : null;
  if (id && !t) throw notFound();
  if (t && !dm && t.by !== req.user!.id) throw forbidden();
  const updated = await changeZones(m.id, (all) => (id ? all.filter((x) => x.id !== id) : []));
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, updated ?? m, dm) });
});

// ---------------------------------------------------------------- Notiz-Nadeln der Spieler

/** Nadel setzen (jedes Mitglied, das die Karte sieht) */
mapsRouter.post('/:id/pins', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const input = validate(mapPinInputSchema, req.body);
  const list = pinsOf(m);
  if (list.filter((p) => p.userId === req.user!.id).length >= 50) throw conflict('too_many_pins', 'Too many pins');
  const pin: StoredPin = { id: randomBytes(6).toString('hex'), ...input, userId: req.user!.id, username: req.user!.username };
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { pins: JSON.stringify([...list, pin]) } });
  if (pin.shared) publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(201).json({ map: await dtoFor(req, updated, dm) });
});

/** eigene Nadel ändern */
mapsRouter.put('/:id/pins/:pinId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const list = pinsOf(m);
  const old = list.find((p) => p.id === String(req.params.pinId) && (p.shared || p.userId === req.user!.id));
  if (!old) throw notFound();
  if (old.userId !== req.user!.id) throw forbidden();
  const input = validate(mapPinInputSchema, req.body);
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { pins: JSON.stringify(list.map((p) => (p.id === old.id ? { ...p, ...input } : p))) } });
  if (old.shared || input.shared) publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, updated, dm) });
});

/** Nadel entfernen (eigene; der DM darf auch geteilte Nadeln anderer entfernen) */
mapsRouter.delete('/:id/pins/:pinId', async (req, res) => {
  const m = await prisma.storyMap.findUnique({ where: { id: String(req.params.id) } });
  if (!m) throw notFound();
  const dm = await access(req, m.storyId);
  if (!dm && !m.shown) throw notFound();
  const list = pinsOf(m);
  const old = list.find((p) => p.id === String(req.params.pinId) && (p.shared || p.userId === req.user!.id));
  if (!old) throw notFound();
  if (old.userId !== req.user!.id && !dm) throw forbidden();
  const updated = await prisma.storyMap.update({ where: { id: m.id }, data: { pins: JSON.stringify(list.filter((p) => p.id !== old.id)) } });
  if (old.shared) publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.json({ map: await dtoFor(req, updated, dm) });
});

// ---------------------------------------------------------------- Übergänge zwischen Karten

/**
 * Über einen Übergang reisen (DM): Figuren der Spielercharaktere (und auf Wunsch die eines Kampfs) wechseln auf die
 * Zielkarte, rund um den Ankunftspunkt. Die Zielkarte wird freigegeben, ein verknüpfter Kampf zieht mit, und eine
 * Tisch-Anzeige, die die bisherige Karte zeigt, wechselt mit.
 */
mapsRouter.post('/:id/links/:linkId/travel', async (req, res) => {
  const m = await loadMap(req);
  const link = linksOf(m).find((l) => l.id === req.params.linkId);
  if (!link) throw notFound();
  const target = await prisma.storyMap.findFirst({ where: { id: link.targetMapId, storyId: m.storyId } });
  if (!target) throw notFound('map_not_found', 'Target map not found');
  const { party, encounterId } = validate(mapTravelSchema, req.body);
  const enc = encounterId ? await prisma.encounter.findFirst({ where: { id: encounterId, storyId: m.storyId }, select: { id: true, combatants: { select: { id: true } } } }) : null;
  if (encounterId && !enc) throw notFound();
  const encIds = new Set(enc?.combatants.map((c) => c.id) ?? []);
  const moves = (t: MapToken) => (party && !!playedBy(t)) || (!!t.combatantId && encIds.has(t.combatantId));
  const source = tokensOf(m);
  const moving = source.filter(moves);
  // auf der Zielkarte: frühere Figuren derselben Charaktere/Teilnehmer ersetzen
  const sameAs = (a: MapToken, b: MapToken) => (a.characterId && a.characterId === b.characterId) || (a.combatantId && a.combatantId === b.combatantId) || (a.companion && a.companion.characterId === b.companion?.characterId && a.companion.rid === b.companion.rid);
  const kept = tokensOf(target).filter((t) => !moving.some((mv) => sameAs(t, mv)));
  const g = gridOf(target);
  const taken = new Set<string>();
  kept.forEach((t) => occupy(g, t, taken));
  const arrived = moving.map((t) => ({ ...t, ...freeSpot(g, taken, t.size ?? 1, { x: link.tx, y: link.ty }) }));
  const zones = zonesOf(m), leaving = new Set(moving.map((t) => t.id));
  await prisma.storyMap.update({ where: { id: m.id }, data: { tokens: JSON.stringify(source.filter((t) => !moves(t))), templates: JSON.stringify(zones.filter((zn) => !zn.follow || !leaving.has(zn.follow))) } });
  let updated = await prisma.storyMap.update({ where: { id: target.id }, data: { tokens: JSON.stringify([...kept, ...arrived]), templates: JSON.stringify([...placedZones(storedZones(target.templates), kept), ...travellingZones(m, target, zones, arrived)].slice(-MAX_ZONES)), ...(party || enc || m.shown ? { shown: true } : {}) } });
  updated = await updateExplored(updated);
  if (enc) await prisma.encounter.update({ where: { id: enc.id }, data: { mapId: target.id } });
  // Tisch-Anzeige folgt, wenn sie die bisherige Karte zeigt
  const story = await prisma.story.findUnique({ where: { id: m.storyId }, select: { displayState: true } });
  if (story?.displayState.includes(`"kind":"map"`) && story.displayState.includes(`"id":"${m.id}"`)) {
    await applyMapAmbience(m.storyId, target.id, false);
    await prisma.story.update({ where: { id: m.storyId }, data: { displayState: JSON.stringify({ kind: 'map', id: target.id }) } });
    publishToDisplays(m.storyId, { type: 'display', storyId: m.storyId });
  } else if (enc && story?.displayState.includes(`"kind":"combat"`) && story.displayState.includes(`"id":"${enc.id}"`)) {
    // zeigt die Anzeige diesen Kampf, lädt sie mit der neuen Karte neu
    await applyMapAmbience(m.storyId, target.id, false);
    publishToDisplays(m.storyId, { type: 'display', storyId: m.storyId });
  }
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  if (enc) publishToStory(m.storyId, { type: 'combat', storyId: m.storyId });
  res.json({ map: await toDto(updated, true, undefined, null, req.user!.id), moved: arrived.length });
});

mapsRouter.delete('/:id', async (req, res) => {
  const m = await loadMap(req);
  await moveToTrash('map', m.id, req.user!);
  publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  res.status(204).end();
});
