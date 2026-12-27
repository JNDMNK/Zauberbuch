import { z } from 'zod';
import { MAX_FOES, mapFoeSchema, type MapFoe } from './foes';
import { blocksSight, encodeFog, MAX_MAP_LETTERS, MAX_STARTS, mapStartSchema, doorLockSchema, type MapSky, type MapStart, type StartSide, cellAt, mapLetterSchema, mapLinkSchema, mapNoteSchema, mapTrapSchema, type MapGrid, type MapLight, type MapLeverDto, type MapBoardDto, type MapLetter, type MapLink, type MapNote, type MapToken, type MapTrap, type MapWall } from './maps';
import { blockerIndex, lineOfSight } from './vision';
import { tokenAnchor } from './tactics';
import { MAX_HEIGHT, RAMP_KINDS, reliefOf, type RampKind, type Relief } from './relief';
import { MAX_ROUND, arcWalls, beyond, cliffArcs, nookAt, nooksIn, tidyRounds, trimRuns, withRounds } from './rounds';
import { HAZARD_KINDS, HAZARDS, hazardDiceSchema, hazardOfFloor, type HazardKind } from './hazards';
import { MAX_CONTAINERS, containerSaveSchema } from './containers';
import { THINGS, isThingType, ownIdOf, ownThingSchema, ownType, type OwnThing, type ThingInfo } from './mapThings';

/**
 * Bauplan einer selbst gebauten Karte. Aus ihm entstehen das Kartenbild (im Browser gezeichnet) und alles, was die
 * Karten schon kennen: Mauern, Türen, Fenster, Lichtquellen und schwieriges Gelände.
 */
export const FLOORS = {
  '.': { key: 'none' },
  // Gebäude
  s: { key: 'slabs' },
  M: { key: 'moss' },
  c: { key: 'cobble' },
  b: { key: 'brick' },
  m: { key: 'marble' },
  k: { key: 'checker' },
  i: { key: 'mosaic' },
  w: { key: 'wood' },
  d: { key: 'darkwood' },
  p: { key: 'parquet' },
  W: { key: 'rotten', hard: true },
  t: { key: 'carpet' },
  q: { key: 'metal' },
  j: { key: 'straw' },
  // Natur
  e: { key: 'earth' },
  g: { key: 'grass' },
  y: { key: 'leaves' },
  a: { key: 'sand' },
  v: { key: 'gravel' },
  h: { key: 'cave' },
  n: { key: 'snow' },
  z: { key: 'ash' },
  // schwieriges Gelände
  r: { key: 'rubble', hard: true },
  x: { key: 'ice', hard: true },
  u: { key: 'swamp', hard: true },
  o: { key: 'water', hard: true },
  O: { key: 'deep', hard: true },
  f: { key: 'acid', hard: true },
  l: { key: 'lava', hard: true },
  N: { key: 'abyss', hard: true },
} as const satisfies Record<string, { key: string; hard?: boolean }>;
export type Floor = keyof typeof FLOORS;

/** Böden, die sich auf der Karte bewegen */
export const LIQUIDS = ['o', 'O', 'l', 'f'] as const satisfies readonly Floor[];
const isLiquid = (f: string) => (LIQUIDS as readonly string[]).includes(f);

/** gate = Gittertor: wie eine Tür, aber man sieht hindurch */
export type EdgeKind = 'wall' | 'door' | 'gate' | 'secret' | 'window';

/** Mauerarten; see = versperrt den Weg, aber nicht die Sicht; roof = trägt trotzdem ein Dach (Raum dahinter ist drinnen) */
export const WALL_STYLES = {
  stone: {},
  darkstone: {},
  sandstone: {},
  brick: {},
  marble: {},
  wood: {},
  timber: {},
  palisade: {},
  cave: {},
  hedge: {},
  ice: {},
  bones: {},
  low: { see: true },
  ruin: { see: true },
  fence: { see: true },
  bars: { see: true, roof: true },
  magic: { see: true, roof: true },
} as const satisfies Record<string, { see?: boolean; roof?: boolean }>;
export type WallStyle = keyof typeof WALL_STYLES;
export const WALL_STYLE_KEYS = Object.keys(WALL_STYLES) as [WallStyle, ...WallStyle[]];
export const seeThrough = (s: WallStyle) => 'see' in WALL_STYLES[s];
/** Gitter und Energiewand: Kennung mit g, daran erkennt daylight.ts, dass sie anders als ein Zaun einen Raum abschließen */
const grille = (s: WallStyle) => (seeThrough(s) && 'roof' in WALL_STYLES[s] ? 'g' : '');
const floorChars = Object.keys(FLOORS).join('');

export const PLAN_MAX = 60;
export const PLAN_MIN = 4;
/** Grenze der Karten (von Hand gesetzte Mauern sollen daneben noch Platz haben) */
export const PLAN_MAX_WALLS = 1800;
/** Übergänge je Karte, wie in mapUpdateSchema */
export const MAX_LINKS = 50;
const pos = z.number().int().min(0).max(PLAN_MAX);
/** targets = Kennungen aus derivePlan (Türen, Gittertore, Lichter), die jedes Umlegen umschaltet; players = Spieler dürfen ihn umlegen */
const partId = z.string().regex(/^plan-[a-z0-9.,-]{1,34}$/);
const planLockSchema = doorLockSchema.omit({ tried: true });
export type PlanLock = z.output<typeof planLockSchema>;
const leverSchema = z.object({ targets: z.array(partId).max(40), players: z.boolean() });
/** id = schwarzes Brett der Geschichte (QuestBoard); players = Spieler dürfen es öffnen, wenn ihre Figur nah genug steht */
const boardSchema = z.object({ id: z.string().regex(/^[a-z0-9]{1,40}$/), players: z.boolean() });
const thingSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,20}$/),
  /** eingebautes Objekt oder „own-<id>“ */
  type: z.string().max(60),
  /** obere linke Ecke in Feldern */
  i: pos,
  j: pos,
  /** Vierteldrehungen im Uhrzeigersinn */
  rot: z.number().int().min(0).max(3),
  /** nur bei Hebeln; fehlt = noch nicht verbunden, reine Dekoration */
  lever: leverSchema.optional(),
  /** nur bei schwarzen Brettern; fehlt = nicht verknüpft, reine Dekoration */
  board: boardSchema.optional(),
});
export type Thing = z.output<typeof thingSchema>;

/** So breit (in Feldern) darf eine Tür, ein Tor oder ein Fenster höchstens sein */
export const MAX_OPENING = 8;
const wide = z.number().int().min(2).max(MAX_OPENING);
/** schräge Mauer zwischen zwei Rasterkreuzungen; holes = Türen und Fenster (Mitte in Feldern ab dem Anfang, w = Breite, fehlt sie: 1 Feld) */
const lineSchema = z.object({
  x1: pos,
  y1: pos,
  x2: pos,
  y2: pos,
  holes: z.array(z.object({ at: z.number().min(0).max(100), kind: z.enum(['door', 'gate', 'secret', 'window']), w: wide.optional() })).max(60),
  style: z.enum(WALL_STYLE_KEYS).default('stone'),
});
export type PlanLine = z.output<typeof lineSchema>;
/** Fallen und Notizen im Editor: wie auf der Karte, aber x und y in Feldern */
const field = z.number().min(0).max(PLAN_MAX);
const planTrapSchema = mapTrapSchema.extend({ x: field, y: field });
const planNoteSchema = mapNoteSchema.extend({ x: field, y: field });
const planLetterSchema = mapLetterSchema.extend({ x: field, y: field });
const planStartSchema = mapStartSchema.extend({ x: field, y: field });
const planFoeSchema = mapFoeSchema.extend({ x: field, y: field });
/** Punkt in einem Raum ohne Dach (siehe roofs.ts) */
const planSkySchema = z.object({ id: z.string().min(1).max(40), x: field, y: field });
export type PlanSky = z.output<typeof planSkySchema>;
/** Übergang im Editor: id = Kennung des Objekts (Treppe, Leiter), das zur Zielkarte führt; back = beim Speichern dort einen Rückweg anlegen */
const planLinkSchema = mapLinkSchema.omit({ id: true, x: true, y: true }).extend({ id: z.string().regex(/^[a-z0-9]{1,20}$/), back: z.boolean().optional() });
export type PlanLink = z.output<typeof planLinkSchema>;
/** Übergang auf freier Strecke im Editor (Wegende, Kartenrand), ohne Treppe: x und y in Feldern */
const planWaySchema = mapLinkSchema.extend({ x: field, y: field, back: z.boolean().optional() });
export type PlanWay = z.output<typeof planWaySchema>;
/** Inhalt eines Behälters im Editor: id = Kennung des Objekts, rev = Stand auf dem Server (null = noch keiner) */
const planLootSchema = containerSaveSchema.pick({ name: true, note: true, coins: true, items: true, rev: true }).extend({ id: z.string().regex(/^[a-z0-9]{1,20}$/) });
export type PlanLoot = z.output<typeof planLootSchema>;
/** schräg geteiltes Feld: b = Boden auf der zweiten Seite der Linie (die erste steht in floor) */
const cutSchema = z.object({ x1: pos, y1: pos, x2: pos, y2: pos, b: z.string().regex(new RegExp(`^[${floorChars}]$`)) });

const side = z.number().int().min(PLAN_MIN).max(PLAN_MAX);
const planShape = z.object({
  v: z.literal(1),
  cols: side,
  rows: side,
  /** ein Zeichen je Feld, zeilenweise */
  floor: z.string().regex(new RegExp(`^[${floorChars}]+$`)),
  /** „h3,4“ = obere, „v3,4“ = linke Kante des Feldes 3,4 */
  edges: z.record(z.string().regex(/^[hv]\d{1,2},\d{1,2}$/), z.enum(['wall', 'door', 'gate', 'secret', 'window'])),
  /** breite Türen, Tore und Fenster: erste Kante (links bzw. oben) → Breite. In edges steht die Art an jeder ihrer Kanten; lesen über openings() */
  spans: z.record(z.string().regex(/^[hv]\d{1,2},\d{1,2}$/), wide).optional(),
  /** Mauerart je Kante, fehlt sie: Stein */
  styles: z.record(z.string().regex(/^[hv]\d{1,2},\d{1,2}$/), z.enum(WALL_STYLE_KEYS)).default({}),
  lines: z.array(lineSchema).max(300).default([]),
  cuts: z.record(z.string().regex(/^\d{1,2},\d{1,2}$/), cutSchema).default({}),
  /** Höhenstufe je Feld (eine Ziffer, zeilenweise), leer = alles flach */
  heights: z.string().regex(new RegExp(`^[0-${MAX_HEIGHT}]*$`)).default(''),
  /** Aufgänge an Kliffkanten, benannt wie in edges */
  ramps: z.record(z.string().regex(/^[hv]\d{1,2},\d{1,2}$/), z.enum(RAMP_KINDS)).default({}),
  /** runde Ecken von Mauern und Höhenstufen: „3,4“ = Rasterkreuzung → Radius in Feldern; lesen über rounds.ts */
  rounds: z.record(z.string().regex(/^\d{1,2},\d{1,2}$/), z.number().int().min(1).max(MAX_ROUND)).optional(),
  things: z.array(thingSchema).max(500),
  /** eigene Objekte, die auf dieser Karte stehen */
  own: z.record(z.string().regex(/^[a-z0-9]{1,40}$/), ownThingSchema).default({}),
  /**
   * Fallen, Raumnotizen, Briefe, Startplätze, Monster, Räume ohne Dach und Übergänge stehen nur im Editor und beim Speichern im Bauplan. Gespeichert werden sie in
   * StoryMap.traps, notes, letters, starts, foes, skies und links, weil der DM sie auch auf der Karte ändert. Fehlt das Feld, bleiben sie dort, wie sie sind.
   */
  traps: z.array(planTrapSchema).max(100).optional(),
  notes: z.array(planNoteSchema).max(200).optional(),
  letters: z.array(planLetterSchema).max(MAX_MAP_LETTERS).optional(),
  starts: z.array(planStartSchema).max(MAX_STARTS).optional(),
  foes: z.array(planFoeSchema).max(MAX_FOES).optional(),
  skies: z.array(planSkySchema).max(100).optional(),
  links: z.array(planLinkSchema).max(MAX_LINKS).optional(),
  /** Übergänge ohne Treppe; auch sie stehen in StoryMap.links */
  ways: z.array(planWaySchema).max(MAX_LINKS).optional(),
  /** abgeschlossene Türen (Kennungen aus derivePlan); gespeichert wird der Zustand in StoryMap.walls */
  locked: z.array(partId).max(PLAN_MAX_WALLS).optional(),
  /** Schlüssel und SG je Tür; auch sie stehen in StoryMap.walls */
  locks: z.record(partId, planLockSchema).optional(),
  /** nur im Editor: Inhalt der Behälter, gespeichert in MapContainer */
  loot: z.array(planLootSchema).max(MAX_CONTAINERS).optional(),
  /** nur im Editor: um so viele Felder ist die Karte seit dem Öffnen nach rechts und unten gerückt (vergrößern, zuschneiden) */
  shift: z.object({ x: z.number().int(), y: z.number().int() }).optional(),
  /** abweichender Schaden gefährlicher Böden auf dieser Karte, fehlt er: Vorgabe aus HAZARDS */
  hazards: z.partialRecord(z.enum(HAZARD_KINDS), hazardDiceSchema).default({}),
});
const checked = <T extends z.ZodType<z.output<typeof planShape>>>(schema: T) =>
  schema
    .refine((p) => p.things.every((t) => (ownIdOf(t.type) ? Object.hasOwn(p.own, ownIdOf(t.type)!) : isThingType(t.type))), { message: 'Unknown object' })
    .refine((p) => p.floor.length === p.cols * p.rows, { message: 'Floor does not match size' })
    .refine((p) => !p.heights || p.heights.length === p.cols * p.rows, { message: 'Heights do not match size' });
export const mapPlanSchema = checked(planShape);
/** Kartenstück (kopierter Bereich, Raumvorlage): ein Bauplan, der auch kleiner als eine Karte sein darf */
const pieceSide = z.number().int().min(1).max(PLAN_MAX);
export const planPieceSchema = checked(planShape.extend({ cols: pieceSide, rows: pieceSide }));
export type MapPlan = z.output<typeof mapPlanSchema>;
/** Grenze der Karten (von Hand gesetzte Lichter sollen daneben noch Platz haben) */
export const PLAN_MAX_LIGHTS = 90;

/** resize = Größe geändert: so weit ist alles gerückt, ausgehend von der gespeicherten Größe cols × rows */
export const mapPlanSaveSchema = z.object({
  plan: mapPlanSchema,
  imageUrl: z.string().regex(/^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/),
  resize: z.object({ x: z.number().int().min(-PLAN_MAX).max(PLAN_MAX), y: z.number().int().min(-PLAN_MAX).max(PLAN_MAX), cols: side, rows: side }).optional(),
});
export type PlanResize = NonNullable<z.output<typeof mapPlanSaveSchema>['resize']>;

/** Teile, die aus dem Bauplan stammen (alles andere hat der DM von Hand ergänzt) */
export const isPlanPart = (x: { id: string }) => x.id.startsWith('plan-');

type XY = { x: number; y: number };
type Seg = { x1: number; y1: number; x2: number; y2: number };
/** Seite eines Punkts zur Linie: true = erste Seite (floor), false = zweite (cut.b) */
const firstSide = (l: Seg, x: number, y: number) => (l.x2 - l.x1) * (y - l.y1) - (l.y2 - l.y1) * (x - l.x1) >= 0;

/** Teil eines Feldes auf einer Seite der Linie als Vieleck */
export function halfCell(i: number, j: number, l: Seg, first: boolean): XY[] {
  const box = [{ x: i, y: j }, { x: i + 1, y: j }, { x: i + 1, y: j + 1 }, { x: i, y: j + 1 }];
  const d = (p: XY) => ((l.x2 - l.x1) * (p.y - l.y1) - (l.y2 - l.y1) * (p.x - l.x1)) * (first ? 1 : -1);
  const out: XY[] = [];
  box.forEach((a, n) => {
    const b = box[(n + 1) % 4], da = d(a), db = d(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push({ x: a.x + ((b.x - a.x) * da) / (da - db), y: a.y + ((b.y - a.y) * da) / (da - db) });
  });
  return out;
}
const area = (p: XY[]) => Math.abs(p.reduce((s, a, n) => s + a.x * p[(n + 1) % p.length].y - p[(n + 1) % p.length].x * a.y, 0)) / 2;

/** Felder, die eine schräge Linie zerteilt */
function cellsCut(p: MapPlan, l: Seg): [number, number][] {
  const out: [number, number][] = [];
  for (let j = Math.min(l.y1, l.y2); j < Math.max(l.y1, l.y2); j++)
    for (let i = Math.min(l.x1, l.x2); i < Math.max(l.x1, l.x2); i++) {
      const a = area(halfCell(i, j, l, true));
      if (i < p.cols && j < p.rows && a > 0.02 && a < 0.98) out.push([i, j]);
    }
  return out;
}

let seq = 0;
export const newThingId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptyPlan = (cols: number, rows: number, floor: Floor = '.'): MapPlan => ({ v: 1, cols, rows, floor: floor.repeat(cols * rows), edges: {}, styles: {}, lines: [], cuts: {}, heights: '', ramps: {}, things: [], own: {}, hazards: {} });

export const floorAt = (p: MapPlan, i: number, j: number): Floor => (i < 0 || j < 0 || i >= p.cols || j >= p.rows ? '.' : (p.floor[j * p.cols + i] as Floor));

/** Boden an einem genauen Punkt (in Feldern), auch in schräg geteilten Feldern und an runden Ecken */
export function floorAtPoint(p: MapPlan, x: number, y: number): Floor {
  const nook = nookAt(p, { x, y });
  if (nook) return nook.floor;
  const i = Math.floor(x), j = Math.floor(y), cut = p.cuts[`${i},${j}`];
  return cut && !firstSide(cut, x, y) ? (cut.b as Floor) : floorAt(p, i, j);
}

/** Flüssigkeit je Feld (ein Zeichen, sonst „.“), nur für Felder, die show zulässt; leer = keine. In schräg geteilten Feldern zählt die größere flüssige Seite */
export function planLiquids(p: MapPlan, show: (n: number) => boolean = () => true): string {
  const out = Array.from(p.floor, (f, n) => {
    if (!show(n)) return '.';
    const i = n % p.cols, j = Math.floor(n / p.cols), cut = p.cuts[`${i},${j}`];
    const main = nookAt(p, { x: i + 0.5, y: j + 0.5 }), wet = nooksIn(p, i, j).find((k) => isLiquid(k.floor));
    if (main && isLiquid(main.floor)) return main.floor;
    if (wet && !isLiquid(f)) return wet.floor;
    if (!cut || !isLiquid(cut.b)) return isLiquid(f) ? f : '.';
    return isLiquid(f) && area(halfCell(i, j, cut, true)) >= 0.5 ? f : cut.b;
  }).join('');
  return /[^.]/.test(out) ? out : '';
}

/** Boden eines Feldes; bei schräg geteilten Feldern der Boden der größeren Seite */
export function mainFloor(p: MapPlan, n: number): Floor {
  const nook = nookAt(p, { x: (n % p.cols) + 0.5, y: Math.floor(n / p.cols) + 0.5 });
  if (nook) return nook.floor;
  const i = n % p.cols, j = Math.floor(n / p.cols), cut = p.cuts[`${i},${j}`];
  return (cut && area(halfCell(i, j, cut, true)) < 0.499 ? cut.b : p.floor[n]) as Floor;
}

export const planHazardAt = (p: MapPlan) => (n: number): HazardKind | null => (n >= 0 && n < p.floor.length ? hazardOfFloor(mainFloor(p, n)) : null);
export const hazardDice = (p: MapPlan, kind: HazardKind): string => p.hazards[kind] ?? HAZARDS[kind].dice;
/** Schaden für diese Karte festlegen; die Vorgabe wird nicht gespeichert */
export function setHazardDice(p: MapPlan, kind: HazardKind, dice: string): MapPlan {
  if (hazardDice(p, kind) === dice) return p;
  const { [kind]: _old, ...rest } = p.hazards;
  return { ...p, hazards: dice === HAZARDS[kind].dice ? rest : { ...rest, [kind]: dice } };
}

type Owned = Pick<MapPlan, 'own'>;
/** Eigenschaften eines eingebauten oder eigenen Objekts */
export function thingInfo(p: Owned, type: string): ThingInfo {
  const id = ownIdOf(type);
  return (id ? p.own[id] : isThingType(type) ? THINGS[type] : null) ?? { w: 1, h: 1 };
}
/** Größe eines Objekts in Feldern nach der Drehung */
export function sizeOf(p: Owned, t: Pick<Thing, 'type' | 'rot'>) {
  const { w, h } = thingInfo(p, t.type);
  return t.rot % 2 ? { w: h, h: w } : { w, h };
}

export function paintFloor(p: MapPlan, i0: number, j0: number, w: number, h: number, f: Floor): MapPlan {
  const a = p.floor.split('');
  let cuts = p.cuts;
  for (let j = Math.max(0, j0); j < Math.min(p.rows, j0 + h); j++)
    for (let i = Math.max(0, i0); i < Math.min(p.cols, i0 + w); i++) {
      a[j * p.cols + i] = f;
      const c = cuts[`${i},${j}`];
      if (c && c.b !== f) cuts = { ...cuts, [`${i},${j}`]: { ...c, b: f } };
    }
  const floor = a.join('');
  return floor === p.floor && cuts === p.cuts ? p : { ...p, floor, cuts };
}
/** ein Feld füllen; ist es schräg geteilt, nur die Seite unter dem Punkt */
export function paintAt(p: MapPlan, x: number, y: number, f: Floor): MapPlan {
  const i = Math.floor(x), j = Math.floor(y), key = `${i},${j}`, cut = p.cuts[key];
  if (i < 0 || j < 0 || i >= p.cols || j >= p.rows || floorAtPoint(p, x, y) === f) return p;
  // jenseits einer runden Ecke liegt der Boden von der anderen Seite
  const nook = nookAt(p, { x, y });
  if (nook) return paintFloor(p, ...beyond(nook.arc), 1, 1, f);
  if (!cut) return paintFloor(p, i, j, 1, 1, f);
  if (!firstSide(cut, x, y)) return { ...p, cuts: { ...p.cuts, [key]: { ...cut, b: f } } };
  const n = j * p.cols + i;
  return { ...p, floor: p.floor.slice(0, n) + f + p.floor.slice(n + 1) };
}

// ---------------------------------------------------------------- Höhenstufen

export const levelOf = (p: MapPlan, i: number, j: number): number => (i < 0 || j < 0 || i >= p.cols || j >= p.rows ? 0 : Number(p.heights[j * p.cols + i] ?? 0));
export const planRelief = (p: MapPlan): Relief | null => reliefOf({ heights: p.heights, ramps: p.ramps, arcs: cliffArcs(p) });
/** Stufen auf beiden Seiten einer Kante; null am Kartenrand oder wenn beide gleich hoch sind */
export function cliffAt(p: MapPlan, key: string): { low: number; high: number; /** liegt die tiefere Seite rechts bzw. unten? */ after: boolean } | null {
  const e = parseEdge(key);
  if (e.dir === 'h' ? e.j < 1 || e.j >= p.rows : e.i < 1 || e.i >= p.cols) return null;
  const a = e.dir === 'h' ? levelOf(p, e.i, e.j - 1) : levelOf(p, e.i - 1, e.j), b = levelOf(p, e.i, e.j);
  return a === b ? null : { low: Math.min(a, b), high: Math.max(a, b), after: b < a };
}
/** Felder auf eine Stufe bringen; Aufgänge ohne Höhenunterschied fallen weg */
export function setHeight(p: MapPlan, i0: number, j0: number, w: number, h: number, level: number): MapPlan {
  const a = (p.heights || '0'.repeat(p.cols * p.rows)).split('');
  for (let j = Math.max(0, j0); j < Math.min(p.rows, j0 + h); j++) for (let i = Math.max(0, i0); i < Math.min(p.cols, i0 + w); i++) a[j * p.cols + i] = String(level);
  const joined = a.join(''), heights = /[^0]/.test(joined) ? joined : '';
  if (heights === p.heights) return p;
  const next = { ...p, heights };
  return { ...next, ramps: Object.fromEntries(Object.entries(p.ramps).filter(([k]) => cliffAt(next, k))) };
}
/** Aufgang setzen (null = entfernen); ohne Kliffkante an dieser Stelle ändert sich nichts */
export function setRamp(p: MapPlan, key: string, kind: RampKind | null): MapPlan {
  if ((p.ramps[key] ?? null) === kind || (kind && !cliffAt(p, key))) return p;
  const { [key]: _old, ...rest } = p.ramps;
  return { ...p, ramps: kind ? { ...rest, [key]: kind } : rest };
}
/** nächste Kliffkante zu einem Punkt (in Feldern) */
export function cliffNear(p: MapPlan, x: number, y: number, max = 0.5): string | null {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const list = ([[`h${i},${j}`, v], [`h${i},${j + 1}`, 1 - v], [`v${i},${j}`, u], [`v${i + 1},${j}`, 1 - u]] as [string, number][]).filter(([k, d]) => d <= max && cliffAt(p, k));
  return list.sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
}

export const sameSeg = (a: Seg, b: Seg) => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;
/** Mauer zwischen zwei Rasterkreuzungen: gerade entlang der Felder oder schräg quer hindurch; über einer vorhandenen Mauer ändert sich deren Art */
export function addWall(p: MapPlan, a: XY, b: XY, style: WallStyle = 'stone'): MapPlan {
  if (a.x === b.x || a.y === b.y) return a.x === b.x && a.y === b.y ? p : setEdges(p, lineEdges(a, b), 'wall', style);
  const [s, e] = a.x < b.x ? [a, b] : [b, a];
  const l: PlanLine = { x1: s.x, y1: s.y, x2: e.x, y2: e.y, holes: [], style };
  if (p.lines.some((x) => sameSeg(x, l))) return { ...p, lines: p.lines.map((x) => (sameSeg(x, l) ? { ...x, style } : x)) };
  const cuts = { ...p.cuts };
  for (const [i, j] of cellsCut(p, l)) cuts[`${i},${j}`] = { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, b: floorAt(p, i, j) };
  return { ...p, lines: [...p.lines, l], cuts };
}
/** schräge Mauer entfernen; unterschiedliche Böden auf beiden Seiten bleiben stehen */
export function removeLine(p: MapPlan, l: PlanLine): MapPlan {
  const cuts = Object.fromEntries(Object.entries(p.cuts).filter(([k, c]) => !sameSeg(c, l) || c.b !== floorAt(p, Number(k.split(',')[0]), Number(k.split(',')[1]))));
  return { ...p, lines: p.lines.filter((x) => !sameSeg(x, l)), cuts };
}
export const lineLength = (l: Seg) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
/** Punkt auf der Linie, d Felder nach dem Anfang */
export const onLine = (l: Seg, d: number): XY => ({ x: l.x1 + ((l.x2 - l.x1) * d) / lineLength(l), y: l.y1 + ((l.y2 - l.y1) * d) / lineLength(l) });
/** nächste schräge Mauer; at = Mitte einer Öffnung an dieser Stelle */
export function lineNear(p: MapPlan, x: number, y: number, max = 0.4): { line: PlanLine; at: number; dist: number } | null {
  let best: { line: PlanLine; at: number; dist: number } | null = null;
  for (const line of p.lines) {
    const len = lineLength(line);
    const d = Math.max(0, Math.min(len, ((x - line.x1) * (line.x2 - line.x1) + (y - line.y1) * (line.y2 - line.y1)) / len));
    const q = onLine(line, d);
    const dist = Math.hypot(q.x - x, q.y - y);
    if (dist <= max && (!best || dist < best.dist)) best = { line, at: Math.round(Math.max(0.7, Math.min(len - 0.7, d)) * 100) / 100, dist };
  }
  return best;
}
/** Raum: Boden füllen, innere Kanten räumen, Mauern ringsum (vorhandene Türen bleiben); bevel = Ecken abschrägen, eine Zahl rundet sie mit diesem Radius */
export function addRoom(p: MapPlan, i0: number, j0: number, w: number, h: number, f: Floor, bevel: boolean | number = false, style: WallStyle = 'stone'): MapPlan {
  const edges = { ...p.edges }, styles = { ...p.styles };
  const clear = (k: string) => (delete edges[k], delete styles[k]);
  for (let j = j0; j < j0 + h; j++)
    for (let i = i0; i < i0 + w; i++) {
      if (i > i0) clear(`v${i},${j}`);
      if (j > j0) clear(`h${i},${j}`);
    }
  const c = bevel === true ? Math.min(Math.min(w, h) >= 7 ? 2 : 1, Math.floor((Math.min(w, h) - 1) / 2)) : 0;
  // an abgeschrägten Ecken keine neuen Mauern entlang der Felder
  const wall = (k: string, n: number, len: number) => {
    if (n < c || n >= len - c || edges[k]) return;
    edges[k] = 'wall';
    if (style !== 'stone') styles[k] = style;
  };
  for (let i = 0; i < w; i++) (wall(`h${i0 + i},${j0}`, i, w), wall(`h${i0 + i},${j0 + h}`, i, w));
  for (let j = 0; j < h; j++) (wall(`v${i0},${j0 + j}`, j, h), wall(`v${i0 + w},${j0 + j}`, j, h));
  // schräge Mauern und Teilungen, die ganz im neuen Raum liegen, fallen weg
  const within = (l: Seg) => Math.min(l.x1, l.x2) >= i0 && Math.max(l.x1, l.x2) <= i0 + w && Math.min(l.y1, l.y2) >= j0 && Math.max(l.y1, l.y2) <= j0 + h;
  const cuts = Object.fromEntries(Object.entries(p.cuts).filter(([, x]) => !within(x)));
  const x2 = i0 + w, y2 = j0 + h;
  // alte Rundungen im Raum und an seinen Ecken gelten nicht mehr
  const rounds = Object.fromEntries(Object.entries(p.rounds ?? {}).filter(([k]) => {
    const [x, y] = k.split(',').map(Number);
    return !(x > i0 && x < x2 && y > j0 && y < y2) && !((x === i0 || x === x2) && (y === j0 || y === y2));
  }));
  if (typeof bevel === 'number') for (const x of [i0, x2]) for (const y of [j0, y2]) rounds[`${x},${y}`] = bevel;
  let out = paintFloor(keepSpans(p, withRounds({ ...p, edges, styles, cuts, lines: p.lines.filter((l) => !within(l)) }, rounds)), i0, j0, w, h, f);
  if (!c) return tidyRounds(out);
  const corners: [XY, XY, number, number][] = [
    [{ x: i0, y: j0 + c }, { x: i0 + c, y: j0 }, i0, j0],
    [{ x: x2 - c, y: j0 }, { x: x2, y: j0 + c }, x2 - 1, j0],
    [{ x: i0, y: y2 - c }, { x: i0 + c, y: y2 }, i0, y2 - 1],
    [{ x: x2 - c, y: y2 }, { x: x2, y: y2 - c }, x2 - 1, y2 - 1],
  ];
  for (const [a, b, ci, cj] of corners) {
    out = addWall(out, a, b, style);
    // außerhalb der Schräge bleibt, was vorher da war
    for (let dj = 0; dj < c; dj++)
      for (let di = 0; di + dj < c; di++) {
        const i = ci === i0 ? ci + di : ci - di, j = cj === j0 ? cj + dj : cj - dj;
        const old = floorAt(p, i, j);
        out = di + dj < c - 1 ? paintFloor(out, i, j, 1, 1, old) : paintAt(out, i + (ci === i0 ? 0.1 : 0.9), j + (cj === j0 ? 0.1 : 0.9), old);
      }
  }
  return tidyRounds(out);
}

/** gerade Linie zwischen zwei Rasterkreuzungen (waagerecht oder senkrecht) */
export function lineEdges(a: { x: number; y: number }, b: { x: number; y: number }): string[] {
  const out: string[] = [];
  if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) for (let i = Math.min(a.x, b.x); i < Math.max(a.x, b.x); i++) out.push(`h${i},${a.y}`);
  else for (let j = Math.min(a.y, b.y); j < Math.max(a.y, b.y); j++) out.push(`v${a.x},${j}`);
  return out;
}

/** style fehlt = Mauerart bleibt, wie sie ist */
export function setEdges(p: MapPlan, keys: string[], kind: EdgeKind | null, style?: WallStyle): MapPlan {
  const edges = { ...p.edges }, styles = { ...p.styles };
  for (const k of keys) {
    if (kind) edges[k] = kind;
    else delete edges[k];
    if (!kind || style === 'stone') delete styles[k];
    else if (style) styles[k] = style;
  }
  return keepSpans(p, { ...p, edges, styles });
}
export const styleOf = (p: MapPlan, key: string): WallStyle => p.styles[key] ?? 'stone';

/** nächstgelegene Kante zu einem Punkt (in Feldern) */
export function edgeNear(p: MapPlan, x: number, y: number, max = 0.5, onlyExisting = false): string | null {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const list = [
    { k: `h${i},${j}`, d: v },
    { k: `h${i},${j + 1}`, d: 1 - v },
    { k: `v${i},${j}`, d: u },
    { k: `v${i + 1},${j}`, d: 1 - u },
  ].filter((e) => e.d <= max && (!onlyExisting || p.edges[e.k]));
  // vorhandene Mauern bevorzugen, damit eine Tür leicht zu treffen ist
  list.sort((a, b) => a.d - (p.edges[a.k] ? 0.35 : 0) - (b.d - (p.edges[b.k] ? 0.35 : 0)));
  return i < 0 || j < 0 || i >= p.cols || j >= p.rows ? null : (list[0]?.k ?? null);
}

export function thingAt(p: MapPlan, x: number, y: number): Thing | null {
  const hit = p.things.filter((t) => {
    const s = sizeOf(p, t);
    return x >= t.i && y >= t.j && x < t.i + s.w && y < t.j + s.h;
  });
  return hit.filter((t) => !thingInfo(p, t.type).flat).pop() ?? hit.pop() ?? null;
}

const clampThing = (p: MapPlan, t: Thing): Thing => {
  const s = sizeOf(p, t);
  return { ...t, i: Math.max(0, Math.min(p.cols - s.w, t.i)), j: Math.max(0, Math.min(p.rows - s.h, t.j)) };
};
export function addThing(p: MapPlan, type: string, i: number, j: number, rot = 0): MapPlan {
  return { ...p, things: [...p.things, clampThing(p, { id: newThingId(), type, i, j, rot })] };
}
export const changeThing = (p: MapPlan, id: string, c: Partial<Thing>): MapPlan => ({ ...p, things: p.things.map((t) => (t.id === id ? clampThing(p, { ...t, ...c }) : t)) });
export const removeThing = (p: MapPlan, id: string): MapPlan => ({ ...p, things: p.things.filter((t) => t.id !== id) });

/** eigenes Objekt in den Bauplan aufnehmen oder dort ändern (alle aufgestellten ändern sich mit) */
export function setOwn(p: MapPlan, id: string, def: OwnThing): MapPlan {
  const n = { ...p, own: { ...p.own, [id]: def } };
  return { ...n, things: n.things.map((t) => (t.type === ownType(id) ? clampThing(n, t) : t)) };
}
/** eigenes Objekt gegen einen neuen Eintrag tauschen (z. B. wenn es in der Sammlung nicht mehr steht) */
export function swapOwn(p: MapPlan, from: string, to: string, def: OwnThing): MapPlan {
  const n = setOwn(p, to, def);
  return tidyPlan({ ...n, things: n.things.map((t) => (t.type === ownType(from) ? clampThing(n, { ...t, type: ownType(to) }) : t)) });
}
/** Kopien eigener Objekte entfernen, die nirgends mehr stehen, und Verbindungen lösen, die es nicht mehr gibt (Hebel zu Türen und Lichtern, Bretter) */
export function tidyPlan(p: MapPlan): MapPlan {
  const used = new Set(p.things.map((t) => t.type));
  const alive = new Set(p.things.some((t) => t.lever) ? leverTargets(p).map((x) => x.id) : []);
  const things = p.things.map((t) => (t.lever ? { ...t, lever: thingInfo(p, t.type).lever ? { ...t.lever, targets: t.lever.targets.filter((x) => alive.has(x)) } : undefined } : t.board && !thingInfo(p, t.type).board ? { ...t, board: undefined } : t));
  return { ...p, things, own: Object.fromEntries(Object.entries(p.own).filter(([id]) => used.has(ownType(id)))) };
}

/** Objekte, in die Gegenstände passen; id bleibt beim Verschieben und Weiterbauen gleich, x und y = Mitte als Anteil 0–1 */
export interface PlanContainer {
  id: string;
  type: string;
  /** Name eines eigenen Objekts, bei eingebauten leer (dann maps.builder.things.<type>) */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Abgeschlossene Türen, die es nicht mehr gibt, vergessen */
export function tidyLocks(p: MapPlan): MapPlan {
  const set = Object.keys(p.locks ?? {});
  if (!p.locked?.length && !set.length) return p;
  const doors = new Set(planDoors(p).map((d) => d.id)), gone = (id: string) => !doors.has(id);
  if (!p.locked?.some(gone) && !set.some(gone)) return p;
  return { ...p, ...(p.locked && { locked: p.locked.filter((id) => doors.has(id)) }), ...(p.locks && { locks: Object.fromEntries(Object.entries(p.locks).filter(([id]) => doors.has(id))) }) };
}
/** alle Türen, Gittertore und Geheimtüren mit ihrer Mitte in Feldern */
export const planDoors = (p: MapPlan) => leverTargets(p).filter((x) => x.kind !== 'light');
export const toggleLock = (p: MapPlan, id: string): MapPlan => ({ ...p, locked: p.locked?.includes(id) ? p.locked.filter((x) => x !== id) : [...(p.locked ?? []), id] });
/** Schlüssel und SG einer Tür */
export const setLock = (p: MapPlan, id: string, lock: PlanLock): MapPlan => ({ ...p, locks: { ...p.locks, [id]: lock } });
export const setLoot = (p: MapPlan, loot: PlanLoot): MapPlan => ({ ...p, loot: [...(p.loot ?? []).filter((l) => l.id !== loot.id), loot] });

export const planContainers = (p: MapPlan): PlanContainer[] =>
  p.things.filter((t) => thingInfo(p, t.type).container).map((t) => {
    const s = sizeOf(p, t);
    return { id: t.id, type: t.type, name: p.own[ownIdOf(t.type) ?? '']?.name ?? '', x: (t.i + s.w / 2) / p.cols, y: (t.j + s.h / 2) / p.rows, ...s };
  });

// ---------------------------------------------------------------- Hebel

export interface LeverTarget {
  /** Kennung der Mauer bzw. Lichtquelle auf der Karte */
  id: string;
  kind: 'door' | 'gate' | 'secret' | 'light';
  /** Mitte in Feldern */
  x: number;
  y: number;
  /** nur Türen: halbe Breite in x- und y-Richtung */
  half?: XY;
}
/** alles, was ein Hebel auf dieser Karte schalten kann */
export function leverTargets(p: MapPlan): LeverTarget[] {
  const d = derivePlan(p);
  return [
    ...d.walls.filter((w) => w.kind === 'door').map((w) => ({ id: w.id, kind: w.secret ? ('secret' as const) : w.gate ? ('gate' as const) : ('door' as const), x: ((w.x1 + w.x2) / 2) * p.cols, y: ((w.y1 + w.y2) / 2) * p.rows, half: { x: ((w.x2 - w.x1) / 2) * p.cols, y: ((w.y2 - w.y1) / 2) * p.rows } })),
    ...d.lights.map((l) => ({ id: l.id, kind: 'light' as const, x: l.x * p.cols, y: l.y * p.rows })),
  ];
}
export const setLever = (p: MapPlan, id: string, lever: Partial<NonNullable<Thing['lever']>>): MapPlan => ({ ...p, things: p.things.map((t) => (t.id === id ? { ...t, lever: { targets: [], players: true, ...t.lever, ...lever } } : t)) });
/** Ziel mit einem Hebel verbinden oder wieder lösen */
export function toggleTarget(p: MapPlan, id: string, target: string): MapPlan {
  const now = p.things.find((t) => t.id === id)?.lever?.targets ?? [];
  return now.includes(target) ? setLever(p, id, { targets: now.filter((x) => x !== target) }) : now.length < 40 ? setLever(p, id, { targets: [...now, target] }) : p;
}
export const planLevers = (p: MapPlan): MapLeverDto[] =>
  p.things.flatMap((t) => {
    if (!t.lever || !thingInfo(p, t.type).lever) return [];
    const s = sizeOf(p, t);
    return [{ id: t.id, type: t.type, name: p.own[ownIdOf(t.type) ?? '']?.name ?? '', x: (t.i + s.w / 2) / p.cols, y: (t.j + s.h / 2) / p.rows, ...s, ...t.lever }];
  });
/** Hebel umlegen: jede verbundene Tür und jedes Licht wechselt den Zustand */
export function pullLever(targets: string[], walls: MapWall[], lights: MapLight[]): { walls: MapWall[]; lights: MapLight[] } {
  const hit = new Set(targets);
  return { walls: walls.map((w) => (w.kind === 'door' && hit.has(w.id) ? { ...w, open: !w.open } : w)), lights: lights.map((l) => (hit.has(l.id) ? { ...l, on: !l.on } : l)) };
}
/** Kommt eine Figur an den Hebel (oder ein anderes Objekt)? Sie steht auf seinem Feld oder höchstens reach Felder entfernt, ohne Mauer oder geschlossene Tür dazwischen */
export function canReach(g: MapGrid, walls: MapWall[], token: Pick<MapToken, 'x' | 'y' | 'size'>, lever: Pick<MapLeverDto, 'id' | 'x' | 'y' | 'w' | 'h'>, reach = 1): boolean {
  // versperrt der Hebel selbst den Weg (z. B. eine Statue), zählen seine eigenen Seiten nicht
  const idx = blockerIndex(g, walls.filter((w) => blocksSight(w) && !(w.id.startsWith(`plan-${lever.id}-`))));
  const a = tokenAnchor(g, token), n = token.size ?? 1;
  const i0 = Math.round(lever.x * g.cols - lever.w / 2), j0 = Math.round(lever.y * g.rows - lever.h / 2);
  for (let j = a.j; j < a.j + n; j++)
    for (let i = a.i; i < a.i + n; i++)
      for (let q = Math.max(j0, j - reach); q <= Math.min(j0 + lever.h - 1, j + reach); q++)
        for (let k = Math.max(i0, i - reach); k <= Math.min(i0 + lever.w - 1, i + reach); k++) if ((k === i && q === j) || lineOfSight(idx, { x: i + 0.5, y: j + 0.5 }, { x: k + 0.5, y: q + 0.5 })) return true;
  return false;
}

// ---------------------------------------------------------------- Schwarze Bretter

/** So viele Felder darf eine Figur höchstens entfernt stehen, damit ihr Spieler das Brett lesen kann */
export const BOARD_REACH = 2;
/** Objekt mit einem schwarzen Brett verknüpfen; null löst die Verknüpfung */
export const setBoard = (p: MapPlan, id: string, board: Thing['board'] | null): MapPlan => ({ ...p, things: p.things.map((t) => (t.id === id ? { ...t, board: board ?? undefined } : t)) });
/** verknüpfte Bretter; den Namen kennt nur der Server */
export const planBoards = (p: MapPlan): MapBoardDto[] =>
  p.things.flatMap((t) => {
    if (!t.board || !thingInfo(p, t.type).board) return [];
    const s = sizeOf(p, t);
    return [{ id: t.id, boardId: t.board.id, players: t.board.players, name: '', x: (t.i + s.w / 2) / p.cols, y: (t.j + s.h / 2) / p.rows, ...s }];
  });

// ---------------------------------------------------------------- Briefe und Zettel

/** So viele Felder darf eine Figur höchstens entfernt stehen, um einen Brief zu lesen oder mitzunehmen */
export const LETTER_REACH = 2;
/** Feld eines Briefs als Ziel für canReach */
export function letterSpot(g: MapGrid, l: Pick<MapLetter, 'id' | 'x' | 'y'>) {
  const c = cellAt(g, Math.min(l.x, 1 - 1e-9), Math.min(l.y, 1 - 1e-9)) ?? { i: 0, j: 0 };
  return { id: l.id, x: (c.i + 0.5) / g.cols, y: (c.j + 0.5) / g.rows, w: 1, h: 1 };
}
const onBox = (g: Pick<MapGrid, 'cols' | 'rows'>, b: Pick<MapBoardDto, 'x' | 'y' | 'w' | 'h'>, l: { x: number; y: number }) => Math.abs(l.x - b.x) * g.cols <= b.w / 2 + 1e-6 && Math.abs(l.y - b.y) * g.rows <= b.h / 2 + 1e-6;
/** Brett, das Spieler öffnen dürfen und an dem dieser Brief hängt */
export const letterBoard = (g: Pick<MapGrid, 'cols' | 'rows'>, boards: MapBoardDto[], l: { x: number; y: number }): string | null => boards.find((b) => b.players && onBox(g, b, l))?.id ?? null;
/** Objekt im Editor ziehen: Briefe, die darauf liegen oder daran hängen, kommen mit */
export function dragThing(p: MapPlan, id: string, at: { i: number; j: number }): MapPlan {
  const next = changeThing(p, id, at), a = p.things.find((t) => t.id === id), b = next.things.find((t) => t.id === id);
  if (!a || !b || !p.letters?.length) return next;
  const s = sizeOf(p, a);
  return { ...next, letters: p.letters.map((l) => (l.x >= a.i && l.y >= a.j && l.x <= a.i + s.w && l.y <= a.j + s.h ? { ...l, x: l.x + b.i - a.i, y: l.y + b.j - a.j } : l)) };
}

// ---------------------------------------------------------------- Treppen und Leitern zu anderen Karten

/** Objekt, das auf eine andere Karte führen kann; x und y = Mitte als Anteil 0–1, w und h in Feldern */
export type Passage = { id: string; type: string; x: number; y: number; w: number; h: number };
export const planPassages = (p: MapPlan): Passage[] =>
  p.things.filter((t) => thingInfo(p, t.type).passage).map((t) => {
    const s = sizeOf(p, t);
    return { id: t.id, type: t.type, x: (t.i + s.w / 2) / p.cols, y: (t.j + s.h / 2) / p.rows, ...s };
  });
/** Liegt der Punkt (Anteil 0–1) auf dem Objekt? */
export const onPassage = (p: Pick<MapPlan, 'cols' | 'rows'>, q: Passage, x: number, y: number) => Math.abs(x - q.x) * p.cols <= q.w / 2 + 1e-6 && Math.abs(y - q.y) * p.rows <= q.h / 2 + 1e-6;
/** Übergänge ihren Treppen zuordnen (Kennung „plan-<Objekt>“), auch solche, die in der Kartenansicht auf eine Treppe gesetzt wurden */
export function bindLinks<L extends MapLink>(p: MapPlan, links: L[]): L[] {
  const out = [...links];
  for (const q of planPassages(p)) {
    if (out.some((l) => l.id === `plan-${q.id}`)) continue;
    const n = out.findIndex((l) => !isPlanPart(l) && onPassage(p, q, l.x, l.y));
    if (n >= 0) out[n] = { ...out[n], id: `plan-${q.id}` };
  }
  return out;
}
/** Kommt ein Weg von einer anderen Karte an diesem Objekt an? at = Ort seines Übergangs, falls er von Hand verschoben wurde */
export const arrivesAt = (p: MapPlan, q: Passage, k: Pick<MapLink, 'tx' | 'ty'>, at?: { x: number; y: number }) => onPassage(p, q, k.tx, k.ty) || (!!at && Math.hypot(k.tx - at.x, k.ty - at.y) < 0.005);
/** Feld um einen Übergang ohne Treppe, damit für ihn dasselbe gilt wie für eine Treppe */
export const wayPassage = ({ id, x, y }: Pick<MapLink, 'id' | 'x' | 'y'>): Passage => ({ id, type: 'way', x, y, w: 1, h: 1 });
/** Ziel eines Objekts festlegen; null löst die Verbindung */
export const setLink = (p: MapPlan, id: string, link: Omit<PlanLink, 'id'> | null): MapPlan => ({ ...p, links: [...(p.links ?? []).filter((l) => l.id !== id), ...(link ? [{ ...link, id }] : [])] });

// ---------------------------------------------------------------- Fallen und Raumnotizen im Editor

/** Übergang aus dem Bauplan, fertig für die Karte */
export type PlacedLink = MapLink & { back?: boolean };
export type PlanMarks = { traps: MapTrap[]; notes: MapNote[]; letters: MapLetter[]; starts: MapStart[]; foes: MapFoe[]; skies: MapSky[] };
const scaled = <T extends { x: number; y: number }>(l: T[], x: number, y: number, max: number) => l.map((m) => ({ ...m, x: Math.min(max, m.x * x), y: Math.min(max, m.y * y) }));
/** Bauplan zum Bearbeiten öffnen: mit den Fallen, Notizen und Übergängen, die auf der Karte stehen */
export const withMarks = (p: MapPlan, m: Omit<PlanMarks, 'letters' | 'starts' | 'foes' | 'skies'> & { letters?: MapLetter[]; starts?: MapStart[]; foes?: MapFoe[]; skies?: MapSky[]; links?: MapLink[]; walls?: MapWall[] }): MapPlan => ({
  ...p,
  traps: scaled(m.traps, p.cols, p.rows, PLAN_MAX),
  notes: scaled(m.notes, p.cols, p.rows, PLAN_MAX),
  letters: scaled((m.letters ?? []).map(({ id, x, y, letterId }) => ({ id, x, y, letterId })), p.cols, p.rows, PLAN_MAX),
  starts: scaled(m.starts ?? [], p.cols, p.rows, PLAN_MAX),
  foes: scaled(m.foes ?? [], p.cols, p.rows, PLAN_MAX),
  // gespeichert ohne Kennung; aus der Lage gebildet bleibt sie gleich, bis der DM etwas ändert
  ...(m.skies && { skies: scaled(m.skies.map(({ x, y }) => ({ id: `at${Math.round(x * 1e5)}-${Math.round(y * 1e5)}`, x, y })), p.cols, p.rows, PLAN_MAX) }),
  ...(m.links && { ways: scaled(bindLinks(p, m.links).filter((l) => !isPlanPart(l)).map(({ id, x, y, targetMapId, tx, ty, label }) => ({ id, x, y, targetMapId, tx, ty, label })), p.cols, p.rows, PLAN_MAX) }),
  ...(m.links && { links: bindLinks(p, m.links).filter(isPlanPart).map(({ id, targetMapId, tx, ty, label }) => ({ id: id.slice(5), targetMapId, tx, ty, label })) }),
  ...(m.walls && { locked: m.walls.filter((w) => w.locked && isPlanPart(w)).map((w) => w.id), locks: Object.fromEntries(m.walls.flatMap((w) => (w.lock && isPlanPart(w) ? [[w.id, { keyId: w.lock.keyId, dc: w.lock.dc, retry: w.lock.retry }]] : []))) }),
});
/** Gegenstück beim Speichern: Bauplan ohne Fallen, Notizen, Übergänge und Schlösser, diese wieder in Anteilen des Bildes */
export function splitMarks({ traps, notes, letters, starts, foes, skies, links, ways, locked, locks, loot: _loot, shift: _shift, ...plan }: MapPlan): { plan: MapPlan; links?: PlacedLink[]; ways?: PlacedLink[]; locked?: string[]; locks?: Record<string, PlanLock> } & Partial<PlanMarks> {
  const at = new Map(links && planPassages(plan).map((q) => [q.id, q]));
  // Übergänge gelöschter Treppen fallen weg
  const placed = links?.flatMap((l) => (at.has(l.id) ? [{ ...l, id: `plan-${l.id}`, x: at.get(l.id)!.x, y: at.get(l.id)!.y }] : []));
  return { plan, ...(placed && { links: placed }), ...(ways && { ways: scaled(ways.filter((l) => !isPlanPart(l)), 1 / plan.cols, 1 / plan.rows, 1) }), ...(locked && { locked }), ...(locks && { locks }), ...(traps && { traps: scaled(traps, 1 / plan.cols, 1 / plan.rows, 1) }), ...(notes && { notes: scaled(notes, 1 / plan.cols, 1 / plan.rows, 1) }), ...(letters && { letters: scaled(letters, 1 / plan.cols, 1 / plan.rows, 1) }), ...(starts && { starts: scaled(starts, 1 / plan.cols, 1 / plan.rows, 1) }), ...(foes && { foes: scaled(foes, 1 / plan.cols, 1 / plan.rows, 1) }), ...(skies && { skies: scaled(skies.map(({ x, y }) => ({ x, y })), 1 / plan.cols, 1 / plan.rows, 1) }) };
}
/** Was sich auf der Karte geändert hat, während der Editor offen war (z. B. eine ausgelöste Falle), bleibt erhalten */
export function mergeMarks<T extends { id: string }>(before: T[], mine: T[], live: T[]): T[] {
  const old = new Map(before.map((x) => [x.id, x])), there = new Map(live.map((x) => [x.id, x])), own = new Set(mine.map((x) => x.id));
  const kept = mine.flatMap((m) => {
    const b = old.get(m.id), l = there.get(m.id);
    if (!b) return [m];
    const changed = (Object.keys(m) as (keyof T)[]).filter((k) => m[k] !== b[k]);
    // auf der Karte gelöscht: nur behalten, wenn sie hier bearbeitet wurde
    if (!l) return changed.length ? [m] : [];
    return [{ ...l, ...Object.fromEntries(changed.map((k) => [k, m[k]])) }];
  });
  return [...kept, ...live.filter((x) => !old.has(x.id) && !own.has(x.id))];
}

export const parseEdge = (k: string) => {
  const [i, j] = k.slice(1).split(',').map(Number);
  return { dir: k[0] as 'h' | 'v', i, j };
};

// ---------------------------------------------------------------- Türen, Tore und Fenster in geraden Mauern

export type OpeningKind = Exclude<EdgeKind, 'wall'>;
/** Tür, Tor oder Fenster in einer geraden Mauer: key = erste Kante (links bzw. oben), n = Breite in Feldern */
export interface Opening {
  key: string;
  n: number;
  kind: OpeningKind;
}
/** Kante n Felder weiter in derselben Mauer */
export const edgeAlong = (key: string, n: number) => {
  const e = parseEdge(key);
  return e.dir === 'h' ? `h${e.i + n},${e.j}` : `v${e.i},${e.j + n}`;
};
export const openingKeys = (o: Pick<Opening, 'key' | 'n'>) => Array.from({ length: o.n }, (_, k) => edgeAlong(o.key, k));
/** alle Öffnungen in geraden Mauern, breite als ein Stück */
export function openings(p: Pick<MapPlan, 'edges' | 'spans'>): Opening[] {
  const width = new Map<string, number>(), covered = new Set<string>();
  for (const [key, max] of Object.entries(p.spans ?? {})) {
    const kind = p.edges[key];
    if (!kind || kind === 'wall' || covered.has(key)) continue;
    let n = 1;
    for (let k = edgeAlong(key, 1); n < max && p.edges[k] === kind && !covered.has(k) && !width.has(k); k = edgeAlong(key, n)) (covered.add(k), n++);
    width.set(key, n);
  }
  return Object.entries(p.edges).flatMap(([key, kind]) => (kind === 'wall' || covered.has(key) ? [] : [{ key, kind, n: width.get(key) ?? 1 }]));
}
export const openingAt = (p: Pick<MapPlan, 'edges' | 'spans'>, key: string): Opening | null => (!p.edges[key] || p.edges[key] === 'wall' ? null : (openings(p).find((o) => openingKeys(o).includes(key)) ?? null));
export function withSpans(p: MapPlan, spans: Record<string, number>): MapPlan {
  const { spans: _old, ...rest } = p;
  return Object.keys(spans).length ? { ...rest, spans } : rest;
}
/** Breiten aus old übernehmen, soweit die Kanten in next noch dieselbe Art haben (und nicht in fresh neu gesetzt wurden); angeschnittene Öffnungen werden schmaler */
export function keepSpans(old: Pick<MapPlan, 'edges' | 'spans'>, next: MapPlan, fresh?: Set<string>): MapPlan {
  if (!old.spans) return next;
  const spans: Record<string, number> = {};
  for (const o of openings(old)) {
    let first = '', n = 0;
    for (const k of o.n > 1 ? [...openingKeys(o), ''] : []) {
      if (k && next.edges[k] === o.kind && !fresh?.has(k)) n++ || (first = k);
      else (n > 1 && (spans[first] = n), (n = 0));
    }
  }
  return withSpans(next, spans);
}
/** nebeneinanderliegende Türen und Tore aus keys zu je einer breiten Öffnung verbinden */
export function joinOpenings(p: MapPlan, keys: string[]): MapPlan {
  const set = new Set(keys.filter((k) => p.edges[k] === 'door' || p.edges[k] === 'gate')), spans = { ...p.spans };
  for (const k of set) {
    if (set.has(edgeAlong(k, -1))) continue;
    let n = 1;
    while (n < MAX_OPENING && set.has(edgeAlong(k, n)) && p.edges[edgeAlong(k, n)] === p.edges[k]) n++;
    if (n > 1) spans[k] = n;
  }
  return withSpans(p, spans);
}
/** Breite einer Öffnung in einer schrägen Mauer */
export const holeWidth = (h: PlanLine['holes'][number]) => h.w ?? 1;

/** aneinanderliegende Mauerstücke zu langen Strecken zusammenfassen, getrennt nach group (z. B. der Mauerart) */
export function wallRuns<G>(p: MapPlan, kinds: EdgeKind[], group: (key: string) => G): { x1: number; y1: number; x2: number; y2: number; group: G }[] {
  const out: { x1: number; y1: number; x2: number; y2: number; group: G }[] = [];
  const has = (k: string) => kinds.includes(p.edges[k]);
  for (let j = 0; j <= p.rows; j++)
    for (let i = 0; i < p.cols; ) {
      const s = i, g = group(`h${i},${j}`);
      while (i < p.cols && has(`h${i},${j}`) && group(`h${i},${j}`) === g) i++;
      if (i > s) out.push({ x1: s, y1: j, x2: i, y2: j, group: g });
      else i++;
    }
  for (let i = 0; i <= p.cols; i++)
    for (let j = 0; j < p.rows; ) {
      const s = j, g = group(`v${i},${j}`);
      while (j < p.rows && has(`v${i},${j}`) && group(`v${i},${j}`) === g) j++;
      if (j > s) out.push({ x1: i, y1: s, x2: i, y2: j, group: g });
      else j++;
    }
  return out;
}

export const planGrid = (p: MapPlan): MapGrid => ({ cols: p.cols, rows: p.rows, gridX0: 0, gridY0: 0, cell: 1 / p.cols, aspect: p.rows / p.cols });

/**
 * Schräge Mauer in Stücken. Schrägen laufen oft genau durch Feldmitten; dort stünde eine Figur „auf“ der Mauer und sähe
 * nach beiden Seiten. Deshalb rückt die Linie zwischen ihren Enden ein kleines Stück von der begehbaren Seite weg.
 */
function derivedLine(p: MapPlan, l: PlanLine): { id: string; x1: number; y1: number; x2: number; y2: number; kind: MapWall['kind']; secret: boolean; gate: boolean }[] {
  const len = lineLength(l);
  let empty = 0;
  for (const [i, j] of cellsCut(p, l)) {
    const mid = (first: boolean) => {
      const h = halfCell(i, j, l, first);
      return floorAtPoint(p, h.reduce((s, q) => s + q.x, 0) / h.length, h.reduce((s, q) => s + q.y, 0) / h.length) === '.';
    };
    empty += (mid(true) ? 1 : 0) - (mid(false) ? 1 : 0);
  }
  const dir = (empty > 0 ? 0.04 : -0.04) / len;
  const at = (d: number) => {
    const q = onLine(l, d);
    return d <= 0 || d >= len ? q : { x: q.x - (l.y2 - l.y1) * dir, y: q.y + (l.x2 - l.x1) * dir };
  };
  const id = `plan-l${l.x1}.${l.y1}.${l.x2}.${l.y2}`;
  const out: ReturnType<typeof derivedLine> = [];
  const piece = (a: number, b: number, kind: MapWall['kind'], secret: boolean, key: string, gate = false) => {
    const s = at(a), e = at(b);
    if (b - a > 1e-6) out.push({ id: `${id}-${key}`, x1: s.x, y1: s.y, x2: e.x, y2: e.y, kind, secret, gate });
  };
  const solid: MapWall['kind'] = seeThrough(l.style) ? 'window' : 'wall', gr = grille(l.style);
  let from = 0.2;
  piece(0, from, solid, false, `${gr}a`);
  l.holes.forEach((h, n) => {
    const half = holeWidth(h) / 2;
    piece(from, h.at - half, solid, false, `${gr}w${n}`);
    piece(h.at - half, h.at + half, h.kind === 'window' ? 'window' : 'door', h.kind === 'secret', `h${Math.round(h.at * 100)}`, h.kind === 'gate');
    from = h.at + half;
  });
  piece(from, len - 0.2, solid, false, `${gr}z`);
  piece(len - 0.2, len, solid, false, `${gr}e`);
  return out;
}

/** Was die fertige Karte aus dem Bauplan übernimmt – im selben Format wie von Hand gesetzte Mauern und Lichter */
export function derivePlan(p: MapPlan): { walls: MapWall[]; lights: MapLight[]; terrain: string; hardCells: number } {
  const X = (x: number) => Math.max(0, Math.min(1, x / p.cols));
  const Y = (y: number) => Math.max(0, Math.min(1, y / p.rows));
  const walls: MapWall[] = [];
  const push = (id: string, x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'], secret = false, gate = false) =>
    walls.push({ id, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), kind, open: false, locked: false, secret, gate });
  // Gitter, Zäune und niedrige Mauern wirken wie Fenster: Sicht frei, Weg versperrt
  const group = (k: string) => (seeThrough(styleOf(p, k)) ? grille(styleOf(p, k)) || 'w' : '');
  [...trimRuns(p, wallRuns(p, ['wall'], group)), ...arcWalls(p, group)].forEach((r, n) => push(`plan-${r.group || 'w'}${n}`, r.x1, r.y1, r.x2, r.y2, r.group ? 'window' : 'wall'));
  for (const { key, n, kind } of openings(p)) {
    const e = parseEdge(key);
    push(`plan-${key}`, e.i, e.j, e.dir === 'h' ? e.i + n : e.i, e.dir === 'h' ? e.j : e.j + n, kind === 'window' ? 'window' : 'door', kind === 'secret', kind === 'gate');
  }
  for (const l of p.lines) derivedLine(p, l).forEach((w) => push(w.id, w.x1, w.y1, w.x2, w.y2, w.kind, w.secret, w.gate));
  const lights: MapLight[] = [];
  for (const t of p.things) {
    const info = thingInfo(p, t.type);
    const s = sizeOf(p, t);
    const cx = t.i + s.w / 2, cy = t.j + s.h / 2;
    if (info.light) lights.push({ id: `plan-${t.id}`, x: X(cx), y: Y(cy), bright: info.light, on: true, label: '' });
    if (info.blocks) {
      const rx = s.w / 2 - 0.2, ry = s.h / 2 - 0.2;
      const c: [number, number][] = [[cx - rx, cy - ry], [cx + rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry]];
      c.forEach((a, n) => push(`plan-${t.id}-${n}`, a[0], a[1], c[(n + 1) % 4][0], c[(n + 1) % 4][1], 'wall'));
    }
  }
  const hard = Array.from(p.floor, (_f, n) => !!(FLOORS[mainFloor(p, n)] as { hard?: boolean }).hard);
  return { walls, lights, terrain: encodeFog(hard), hardCells: hard.filter(Boolean).length };
}

// ---------------------------------------------------------------- Beispiele

type Step = (p: MapPlan) => MapPlan;
const run = (p: MapPlan, steps: Step[]) => steps.reduce((x, f) => f(x), p);
const room = (i: number, j: number, w: number, h: number, f: Floor, bevel = false): Step => (p) => addRoom(p, i, j, w, h, f, bevel);
const fill = (i: number, j: number, w: number, h: number, f: Floor): Step => (p) => paintFloor(p, i, j, w, h, f);
const edge = (kind: EdgeKind | null, ...k: string[]): Step => (p) => joinOpenings(setEdges(p, k, kind), k);
const put = (type: string, i: number, j: number, rot = 0): Step => (p) => addThing(p, type, i, j, rot);
const lift = (i: number, j: number, w: number, h: number, level: number): Step => (p) => setHeight(p, i, j, w, h, level);
const begin = (side: StartSide, ...at: [number, number][]): Step => (p) => ({ ...p, starts: [...(p.starts ?? []), ...at.map(([i, j], n) => ({ id: `s${side}${n}`, x: i + 0.5, y: j + 0.5, side }))] });
const climb = (kind: RampKind, ...k: string[]): Step => (p) => k.reduce((q, x) => setRamp(q, x, kind), p);

/** Beispiele zum Start */
export const samplePlans: Record<'tavern' | 'crypt' | 'pass', () => MapPlan> = {
  tavern: () =>
    run(emptyPlan(24, 17, 'g'), [
      fill(0, 14, 24, 2, 'e'), fill(9, 12, 2, 2, 'e'), fill(20, 1, 3, 4, 'o'), fill(19, 2, 1, 2, 'o'), fill(21, 5, 2, 1, 'o'),
      room(3, 2, 10, 10, 'w'), room(13, 2, 5, 4, 'c'), room(13, 6, 5, 6, 'w'),
      edge('door', 'h9,12', 'h10,12', 'v13,4', 'v13,9', 'v18,3'),
      edge('window', 'h5,12', 'h6,12', 'v3,5', 'v3,6', 'v18,8', 'h15,12'),
      put('rug', 7, 8), put('counter', 9, 3, 1), put('barrel', 11, 2), put('barrel', 12, 2), put('shelf', 9, 2),
      put('table', 4, 4), put('chair', 4, 3, 2), put('chair', 5, 5), put('round', 5, 8), put('chair', 4, 8, 1), put('chair', 6, 8, 3), put('chair', 5, 7, 2),
      put('fire', 3, 10), put('candles', 7, 5), put('stairs', 12, 10),
      put('fire', 15, 2), put('crate', 17, 5), put('crate', 16, 5), put('table', 14, 4),
      put('bed', 14, 6), put('bed', 16, 6), put('chest', 17, 9), put('candles', 15, 11), put('rug', 14, 9),
      put('tree', 0, 1), put('tree', 1, 10), put('tree', 19, 10), put('bush', 19, 7), put('bush', 22, 8), put('well', 20, 12), put('rock', 23, 6), put('barrel', 18, 5), put('tree', 0, 5), put('bush', 7, 13),
      begin('party', [8, 13], [9, 13], [10, 13], [11, 13]), begin('foe', [6, 6], [8, 6], [4, 6], [11, 9]),
    ]),
  crypt: () =>
    // der Hebel an der Ostwand öffnet die Geheimtür zur Schatzkammer
    ((p) => toggleTarget(p, p.things.find((t) => t.type === 'lever')!.id, 'plan-h14,4'))(run(emptyPlan(24, 17), [
      room(1, 6, 5, 5, 's'), room(6, 8, 4, 1, 's'), room(10, 4, 8, 9, 's', true), room(12, 1, 4, 3, 'c'), room(18, 8, 2, 1, 's'), room(20, 5, 3, 7, 's'), room(3, 13, 8, 3, 'e'), room(3, 11, 1, 2, 's'),
      edge('door', 'v6,8', 'v10,8', 'v18,8', 'v20,8', 'h3,11', 'h3,13'), edge('secret', 'h14,4'),
      fill(12, 9, 4, 2, 'o'), fill(6, 14, 2, 2, 'r'), fill(9, 13, 1, 1, 'r'),
      put('stairs', 1, 8), put('torch', 1, 6), put('torch', 5, 10), put('pillar', 11, 5), put('pillar', 16, 5), put('pillar', 11, 8), put('pillar', 16, 8),
      put('altar', 13, 6), put('candles', 12, 6), put('candles', 15, 6), put('statue', 13, 4), put('torch', 12, 12), put('torch', 15, 12),
      put('chest', 13, 1), put('chest', 14, 1), put('candles', 12, 3),
      put('tomb', 20, 5), put('tomb', 22, 5), put('tomb', 20, 10), put('tomb', 22, 10), put('bones', 21, 7), put('torch', 21, 11),
      put('bones', 5, 14), put('bones', 9, 15), put('rock', 10, 13), put('lever', 17, 9),
      begin('party', [2, 8], [2, 7], [2, 9], [3, 8], [3, 7], [3, 9]), begin('foe', [21, 8], [16, 6], [11, 11], [16, 11], [21, 9], [11, 6]),
    ])),
  pass: () =>
    run(emptyPlan(24, 17, 'g'), [
      fill(0, 7, 24, 2, 'e'), fill(17, 0, 2, 7, 'o'), fill(17, 9, 2, 8, 'o'), fill(17, 7, 2, 2, 'w'),
      lift(1, 0, 14, 6, 1), lift(3, 0, 10, 5, 2), lift(5, 0, 6, 3, 3), lift(2, 11, 12, 6, 1), lift(4, 13, 7, 4, 2), lift(21, 0, 3, 5, 1), lift(20, 12, 4, 5, 1),
      fill(3, 0, 10, 5, 'v'), fill(5, 0, 6, 3, 'n'), fill(4, 13, 7, 4, 'v'),
      climb('ramp', 'h13,6', 'h14,6', 'h12,11', 'h13,11'), climb('stairs', 'v13,2', 'h7,3', 'v11,14'), climb('climb', 'v5,1', 'h22,5'),
      put('fire', 7, 1), put('tent', 5, 14), put('bush', 1, 3), put('rock', 14, 1), put('tree', 2, 14), put('tree', 12, 15), put('tree', 22, 2), put('bush', 21, 14), put('tree', 15, 10), put('rock', 16, 4), put('bush', 0, 9), put('tree', 20, 9),
      begin('party', [1, 7], [1, 8], [2, 7], [2, 8], [3, 7], [3, 8]), begin('foe', [20, 7], [20, 8], [7, 2], [10, 14], [21, 7], [22, 2]),
    ]),
};
