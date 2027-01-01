import type { MapJourneyDto } from './route';
import { tvViewSchema, type TvView } from './tvView';
import { z } from 'zod';
import type { MapHazard } from './hazards';
import type { SightArea } from './sightArea';
import type { MapPlan } from './mapPlan';
import type { Relief } from './relief';
import type { MapGlow, MapNature } from './mood';
import type { LetterKind } from './letters';
import type { MapFoe } from './foes';
import type { ZoneSight } from './mapZones';

/**
 * Karten je Geschichte: Bild (aus den DM-Notizen hochgeladen), Markierungen und Nebel des Krieges als Raster
 * (cols × rows Zellen, aufgedeckt = 1). Spieler erhalten ein Bild mit eingebranntem Nebel. Dazu Spielfiguren und Pings.
 */
export const MAP_COLORS = ['red', 'blue', 'green', 'amber', 'purple', 'black'] as const;

export const mapMarkerSchema = z.object({
  id: z.string().min(1).max(40),
  /** Position relativ zur Bildgröße (0–1) */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().trim().max(80),
  color: z.enum(MAP_COLORS).default('red'),
  /** für Spieler sichtbar */
  visible: z.boolean().default(true),
  /** nur für den DM */
  note: z.string().max(1000).default(''),
});
export type MapMarker = z.output<typeof mapMarkerSchema>;

/** Notiz-Nadel eines Spielers (z. B. „hier war die Falle“) – für alle oder nur für sich */
export const mapPinInputSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().trim().min(1).max(80),
  color: z.enum(MAP_COLORS).default('blue'),
  shared: z.boolean().default(true),
});
export interface MapPinDto {
  id: string;
  x: number;
  y: number;
  label: string;
  color: (typeof MAP_COLORS)[number];
  shared: boolean;
  userId: string;
  username: string;
  mine: boolean;
}

/** Spielfigur: Charakter der Gruppe (Besitzer darf sie bewegen) oder freie Figur (Monster, NPC) */
export const mapTokenSchema = z.object({
  id: z.string().min(1).max(40),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().trim().min(1).max(40),
  color: z.enum(MAP_COLORS).default('blue'),
  characterId: z.string().min(1).max(64).nullable().default(null),
  /** für Spieler sichtbar */
  visible: z.boolean().default(true),
  /** Größe in Feldern (SRD: winzig/klein/mittelgroß 1, groß 2, riesig 3, gigantisch 4) */
  size: z.number().int().min(1).max(4).default(1),
  /** Teilnehmer eines verknüpften Kampfs */
  combatantId: z.string().min(1).max(64).nullable().default(null),
  /** NPC aus dem Verzeichnis, dessen Bild die Figur trägt */
  npcId: z.string().min(1).max(64).nullable().default(null),
  /** Begleiter eines Charakters: dessen Spieler zieht die Figur (rid = Zeile im Bogen) */
  companion: z.object({ characterId: z.string().min(1).max(64), rid: z.string().min(1).max(40) }).optional(),
  /** Lichtquelle: helles Licht in Metern (dämmriges reicht noch einmal so weit), 0 = keine */
  light: z.number().min(0).max(36).default(0),
  /** Dunkelsicht in Metern für freie Figuren (Charaktere: aus dem Bogen) */
  darkvision: z.number().min(0).max(300).default(0),
});
export type MapToken = z.output<typeof mapTokenSchema>;
/** Mauer, Tür oder Fenster als Strecke (Anteile des Bildes); Türen öffnen/schließen, optional abgeschlossen */
export const WALL_KINDS = ['wall', 'door', 'window'] as const;
/** Schloss einer Tür: passender Schlüssel (DoorKey.id) und SG zum Knacken; beides leer = nur der DM öffnet */
export const doorLockSchema = z.object({
  keyId: z.string().min(1).max(64).nullable().default(null),
  dc: z.number().int().min(1).max(40).nullable().default(null),
  /** nach einem Fehlschlag darf derselbe Charakter gleich wieder würfeln */
  retry: z.boolean().default(false),
  /** Charaktere, deren Versuch misslungen ist */
  tried: z.array(z.string().min(1).max(64)).max(200).default([]),
});
export type DoorLock = z.output<typeof doorLockSchema>;
export const mapWallSchema = z.object({
  id: z.string().min(1).max(40),
  x1: z.number().min(0).max(1),
  y1: z.number().min(0).max(1),
  x2: z.number().min(0).max(1),
  y2: z.number().min(0).max(1),
  kind: z.enum(WALL_KINDS).default('wall'),
  open: z.boolean().default(false),
  locked: z.boolean().default(false),
  /** Geheimtür: für Spieler eine Wand, bis sie geöffnet (entdeckt) wird */
  secret: z.boolean().default(false),
  /** Gittertor (kind = door): geschlossen versperrt es den Weg, aber nicht die Sicht */
  gate: z.boolean().default(false),
  /** nur für den DM, Spieler erfahren davon nichts */
  lock: doorLockSchema.optional(),
});
export type MapWall = z.output<typeof mapWallSchema>;
type Barrier = Pick<MapWall, 'kind' | 'open' | 'gate'>;
export const blocksSight = (w: Barrier) => w.kind === 'wall' || (w.kind === 'door' && !w.open && !w.gate);
export const blocksStep = (w: Barrier) => w.kind !== 'door' || !w.open;
export const doorToggleSchema = z.object({ open: z.boolean(), locked: z.boolean().optional() });

export const mapTokenMoveSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const mapPingSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

const unit = z.number().min(0).max(1);
/** Übergang zu einer anderen Karte (Treppe, Tür, Höhleneingang) mit Ankunftspunkt tx/ty auf der Zielkarte */
export const mapLinkSchema = z.object({
  id: z.string().min(1).max(40),
  x: unit,
  y: unit,
  label: z.string().trim().max(60).default(''),
  targetMapId: z.string().min(1).max(64),
  tx: unit.default(0.5),
  ty: unit.default(0.5),
});
export type MapLink = z.infer<typeof mapLinkSchema>;

/** feste Lichtquelle (Fackel an der Wand, Lagerfeuer): helles Licht in Metern, dämmriges noch einmal so weit */
export const mapLightSchema = z.object({
  id: z.string().min(1).max(40),
  x: unit,
  y: unit,
  bright: z.number().min(0.5).max(60).default(6),
  on: z.boolean().default(true),
  label: z.string().trim().max(40).default(''),
});
export type MapLight = z.infer<typeof mapLightSchema>;

/** Falle / Auslöser (nur DM): betritt eine Figur den Bereich, wird der DM benachrichtigt, optional Rettungswurf */
export const mapTrapSchema = z.object({
  id: z.string().min(1).max(40),
  x: unit,
  y: unit,
  /** Radius in Feldern um das Feld der Falle (0 = nur dieses Feld) */
  radius: z.number().int().min(0).max(6).default(0),
  label: z.string().trim().max(60).default(''),
  note: z.string().trim().max(500).default(''),
  armed: z.boolean().default(true),
  /** nach dem Auslösen entschärft */
  once: z.boolean().default(true),
  ability: z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']).nullable().default(null),
  dc: z.number().int().min(1).max(40).nullable().default(null),
});
export type MapTrap = z.infer<typeof mapTrapSchema>;

/** Raumnotiz (nur DM): Nadel mit Titel und Text, z. B. Vorlesetext eines Raums */
export const mapNoteSchema = z.object({
  id: z.string().min(1).max(40),
  x: unit,
  y: unit,
  title: z.string().trim().max(80).default(''),
  text: z.string().trim().max(3000).default(''),
});
export type MapNote = z.infer<typeof mapNoteSchema>;

/** Startplatz (nur DM): hier stellt ein Kampf auf dieser Karte seine Figuren auf, die Gruppe (mit Verbündeten) oder die Gegner */
export const START_SIDES = ['party', 'foe'] as const;
export type StartSide = (typeof START_SIDES)[number];
export const MAX_STARTS = 60;
export const mapStartSchema = z.object({ id: z.string().min(1).max(40), x: unit, y: unit, side: z.enum(START_SIDES) });
export type MapStart = z.infer<typeof mapStartSchema>;

/** Brief oder Zettel, der auf der Karte liegt oder hängt; der Text steht im Brief selbst (letters.ts) */
export const mapLetterSchema = z.object({
  id: z.string().min(1).max(40),
  x: unit,
  y: unit,
  letterId: z.string().min(1).max(64),
});
export type MapLetter = z.infer<typeof mapLetterSchema>;
export const MAX_MAP_LETTERS = 100;
export interface MapLetterDto extends MapLetter {
  /** Überschrift – nur für den DM, sonst leer (ebenso letterId) */
  title: string;
  kind: LetterKind;
  /** Kennung des Bretts, an dem er für Spieler hängt; sie lesen ihn dort */
  board: string | null;
}

/** Hebel einer selbst gebauten Karte; x und y = Mitte, w × h in Feldern */
export interface MapLeverDto {
  id: string;
  type: string;
  /** Name eines eigenen Objekts, bei eingebauten leer */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Spieler dürfen ihn umlegen, wenn ihre Figur direkt daneben steht */
  players: boolean;
  /** Kennungen der geschalteten Türen und Lichter – nur für den DM */
  targets: string[];
}

/** Objekt einer selbst gebauten Karte, das ein schwarzes Brett der Quests zeigt; x und y = Mitte, w × h in Feldern */
export interface MapBoardDto {
  /** Kennung des Objekts */
  id: string;
  boardId: string;
  /** Name des schwarzen Bretts */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Spieler dürfen es öffnen, wenn ihre Figur nah genug steht */
  players: boolean;
}

/** für alle sichtbare Zauber-Schablone (Ursprung/Ziel in Bildkoordinaten), Regeln in mapZones.ts */
export interface MapTemplateDto {
  id: string;
  shape: 'sphere' | 'cone' | 'line' | 'cube';
  size: number;
  ox: number;
  oy: number;
  tx: number;
  ty: number;
  label: string;
  /** verbleibende Runden im Kampf, null = bis sie jemand entfernt */
  rounds: number | null;
  /** Figur, mit der die Fläche wandert (Spieler: nur, wenn sie die Figur sehen) */
  follow: string | null;
  /** nimmt sie die Sicht? */
  sight: ZoneSight;
  by: string;
  byName: string;
}

/** Reise über einen Übergang: Spielerfiguren (und optional die Figuren eines Kampfs) wechseln die Karte */
export const mapTravelSchema = z.object({
  party: z.boolean().default(true),
  encounterId: z.string().min(1).max(64).nullable().default(null),
});

export const mapCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  imageUrl: z.string().regex(/^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/),
  cols: z.number().int().min(4).max(200),
  rows: z.number().int().min(4).max(200),
  /** Seitenverhältnis Höhe/Breite des Bildes */
  aspect: z.number().min(0.05).max(20).optional(),
});

export const mapDuplicateSchema = z.object({ name: z.string().trim().min(1).max(100), /** Inhalt der Behälter mitnehmen */ loot: z.boolean().default(true) });

/** Raster kalibrieren: Feldbreite und Lage einer Rasterlinie in Bildbreiten (x und y) */
export const mapGridSchema = z.object({
  cell: z.number().min(1 / 150).max(0.5),
  offsetX: z.number().min(-10).max(10),
  offsetY: z.number().min(-10).max(10),
  aspect: z.number().min(0.05).max(20),
});

export const mapSkySchema = z.object({ x: unit, y: unit });
export type MapSky = z.infer<typeof mapSkySchema>;

export const mapUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    shown: z.boolean().optional(),
    fogEnabled: z.boolean().optional(),
    markers: z.array(mapMarkerSchema).max(200).optional(),
    tokens: z.array(mapTokenSchema).max(100).optional(),
    walls: z.array(mapWallSchema).max(2000).optional(),
    /** automatischer Nebel aus der Sicht der Spielerfiguren */
    autoFog: z.boolean().optional(),
    lighting: z.enum(['bright', 'dim', 'dark']).optional(),
    /** geschlossene Räume haben ein Dach: Tageslicht nur durch Fenster und offene Türen (daylight.ts) */
    indoor: z.boolean().optional(),
    roofs: z.boolean().optional(),
    /** Ausschnitt auf der Tisch-Anzeige */
    tvView: tvViewSchema.optional(),
    /** Innenhöfe: je ein Punkt in einem geschlossenen Bereich ohne Dach */
    skies: z.array(mapSkySchema).max(100).optional(),
    /** Nebel: aufgedeckte Zellen als Base64-Bitfolge */
    fog: z.string().max(8000).optional(),
    /** mit dem Pinsel übermalte Zellen: sie sind danach ganz offen bzw. verdeckt, andere behalten ihre Sichtkanten */
    fogPainted: z.string().max(8000).optional(),
    links: z.array(mapLinkSchema).max(50).optional(),
    lights: z.array(mapLightSchema).max(100).optional(),
    traps: z.array(mapTrapSchema).max(100).optional(),
    notes: z.array(mapNoteSchema).max(200).optional(),
    letters: z.array(mapLetterSchema).max(MAX_MAP_LETTERS).optional(),
    starts: z.array(mapStartSchema).max(MAX_STARTS).optional(),
    /** schwieriges Gelände: Zellen als Base64-Bitfolge */
    terrain: z.string().max(8000).optional(),
    /** Stockwerke: gleicher Gebäudename = eine Karte mit Ebenen */
    building: z.string().trim().max(60).optional(),
    floor: z.number().int().min(-20).max(50).optional(),
    floorLabel: z.string().trim().max(40).optional(),
    /** Geräuschkulisse (Audiodatei der Geschichte) und Wetter, sobald die Karte auf der Tisch-Anzeige erscheint */
    soundId: z.string().min(1).max(64).nullable().optional(),
    weather: z.enum(['keep', 'none', 'rain', 'storm', 'snow', 'fog', 'flicker', 'embers']).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export interface StoryMapDto {
  id: string;
  name: string;
  imageUrl: string;
  cols: number;
  rows: number;
  /** Raster (in Bildbreiten): Lage der ersten Feldkante (≤ 0), Feldbreite, Seitenverhältnis */
  gridX0: number;
  gridY0: number;
  cell: number;
  aspect: number;
  /** Raster an die aufgedruckte Karte angepasst */
  calibrated: boolean;
  /** für Spieler freigegeben */
  shown: boolean;
  fogEnabled: boolean;
  fog: string;
  /** nur teilweise erkundete Felder (siehe sightArea.ts), sonst leer */
  fogDetail: string;
  markers: MapMarker[];
  /** mine = gehört einem eigenen Charakter (darf bewegt werden) */
  /** portraitUrl: Vorschaubild aus Bogen, NPC-Verzeichnis oder Monster-Datenbank (falls vorhanden) */
  tokens: (MapToken & { mine: boolean; portraitUrl?: string })[];
  /** DMs: alle; Spieler: nur Türen im aufgedeckten Bereich */
  walls: MapWall[];
  autoFog: boolean;
  lighting: 'bright' | 'dim' | 'dark';
  /** Räume sind überdacht; Innenhöfe ohne Dach – nur für den DM (Spielern sind die Schatten ins Bild eingebrannt) */
  indoor: boolean;
  skies: MapSky[];
  /** Dächer über Gebäuden, solange die Gruppe draußen ist – nur für den DM (Spielern stecken sie im Bild) */
  roofs: boolean;
  /** Ausschnitt auf der Tisch-Anzeige – nur für den DM und die Anzeige selbst */
  tvView: TvView;
  /** Bild mit Lichtstimmung zum Multiplizieren über das Raster, leer = überall gleich hell */
  lightUrl: string;
  /** Leuchtendes für Flammen und Flackern (Spieler: nur, was gerade zu sehen ist) */
  glows: MapGlow[];
  /** selbst gebaute Karten: Bäume, freier Himmel und Wiese (Spieler: nur erkundete Felder) */
  nature: MapNature | null;
  /** Felder, auf die kein Regen fällt (Spieler: nur erkundete), leer = überall freier Himmel */
  dry: string;
  /** Spieler: Felder unter einem geschlossenen Dach, dort stehen keine Symbole */
  covered: string;
  /** automatischer Nebel: gerade sichtbare Felder des Betrachters (Base64-Bitfolge), sonst leer */
  visible: string;
  /** nur DM: Sichtbereich der Gruppe mit geraden Kanten (Spielern ist er ins Bild eingebrannt) */
  sight: SightArea | null;
  /** Übergänge (Spieler: nur im aufgedeckten Bereich, mit Name der Zielkarte, falls freigegeben) */
  links: (MapLink & { targetName: string })[];
  /** für alle geteilte Schablonen */
  templates: MapTemplateDto[];
  /** schwieriges Gelände (Spieler: nur im aufgedeckten Bereich) */
  terrain: string;
  /** davon: sieht man dem Boden schon an, ohne Schraffur */
  roughFloor: string;
  /** selbst gebaute Karten: Flüssigkeit je Feld für die Bewegung (planLiquids; Spieler: nur erkundete Felder), sonst leer */
  liquids: string;
  /** Höhenstufen und Aufgänge selbst gebauter Karten, siehe Relief (Spieler: nur erkundete Felder), leer = flach */
  heights: string;
  ramps: Relief['ramps'];
  arcs?: Relief['arcs'];
  /** feste Lichtquellen – nur für den DM */
  lights: MapLight[];
  /** Notiz-Nadeln der Spieler (eigene + geteilte) */
  pins: MapPinDto[];
  /** Fallen und Raumnotizen – nur für den DM */
  traps: MapTrap[];
  notes: MapNote[];
  /** Startplätze für den Kampf – nur für den DM */
  starts: MapStart[];
  /** beim Bauen aufgestellte Monster – nur für den DM */
  foes: MapFoe[];
  /** nur DM: Bilder der wartenden Monster (Vorlage → Adresse) */
  foeFaces: Record<string, string>;
  /** Briefe und Zettel (Spieler: nur im aufgedeckten Bereich, ohne Überschrift) */
  letters: MapLetterDto[];
  /** verbundene Hebel (Spieler: nur solche, die sie umlegen dürfen, im aufgedeckten Bereich) */
  levers: MapLeverDto[];
  /** verknüpfte schwarze Bretter (Spieler: nur solche, die sie öffnen dürfen, im aufgedeckten Bereich) */
  boards: MapBoardDto[];
  /** offene Schadensvorschläge durch Lava und Säure – nur für den DM */
  hazards: MapHazard[];
  /** laufende Reise, deren Weg auf dieser Karte eingezeichnet ist */
  journey: MapJourneyDto | null;
  building: string;
  floor: number;
  floorLabel: string;
  /** Geräuschkulisse und Wetter auf der Tisch-Anzeige (nur für den DM; Spieler: null/'keep') */
  soundId: string | null;
  weather: 'keep' | 'none' | 'rain' | 'storm' | 'snow' | 'fog' | 'flicker' | 'embers';
  /** Bauplan einer selbst gebauten Karte – nur für den DM, sonst null */
  plan: MapPlan | null;
  updatedAt: string;
}

/** Zellen (true = aufgedeckt) ↔ Base64-Bitfolge */
export function encodeFog(cells: boolean[]): string {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  cells.forEach((v, i) => {
    if (v) bytes[i >> 3] |= 1 << (i & 7);
  });
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
}

export function decodeFog(fog: string, count: number): boolean[] {
  let bin = '';
  try {
    bin = typeof atob === 'function' ? atob(fog) : Buffer.from(fog, 'base64').toString('binary');
  } catch {
    bin = '';
  }
  return Array.from({ length: count }, (_, i) => ((bin.charCodeAt(i >> 3) || 0) >> (i & 7)) & 1).map(Boolean);
}

// ---------------------------------------------------------------- Raster (1 Feld = 1,5 m)

export const FEET_PER_CELL = 5;
export const METERS_PER_CELL = 1.5;

/** Raster einer Karte; Koordinaten x, y sind Anteile der Bildbreite bzw. -höhe (0–1) */
export interface MapGrid {
  cols: number;
  rows: number;
  gridX0: number;
  gridY0: number;
  cell: number;
  aspect: number;
}

/** Raster aus gespeicherten Werten; alte Karten (ohne Kalibrierung) teilen das Bild gleichmäßig */
export function gridOf(m: { cols: number; rows: number; gridX0?: number | null; gridY0?: number | null; cell?: number | null; aspect?: number | null }): MapGrid {
  const aspect = m.aspect && m.aspect > 0 ? m.aspect : m.rows / m.cols;
  if (!m.cell || m.cell <= 0) return { cols: m.cols, rows: m.rows, gridX0: 0, gridY0: 0, cell: 1 / m.cols, aspect: m.rows / m.cols };
  return { cols: m.cols, rows: m.rows, gridX0: m.gridX0 ?? 0, gridY0: m.gridY0 ?? 0, cell: m.cell, aspect };
}

/** Kalibrierung → Raster: Feldbreite und eine Rasterlinie (Bildbreiten); Felder am Rand dürfen angeschnitten sein */
export function computeGrid(cell: number, offsetX: number, offsetY: number, aspect: number): MapGrid {
  const start = (off: number) => {
    const r = ((off % cell) + cell) % cell;
    return r > 1e-9 && cell - r > 1e-9 ? r - cell : 0;
  };
  const gridX0 = start(offsetX);
  const gridY0 = start(offsetY);
  const cols = Math.min(200, Math.max(1, Math.ceil((1 - gridX0) / cell - 1e-9)));
  const rows = Math.min(200, Math.max(1, Math.ceil((aspect - gridY0) / cell - 1e-9)));
  return { cols, rows, gridX0, gridY0, cell, aspect };
}

/** Feld (Spalte, Zeile) unter einem Punkt oder null außerhalb */
export function cellAt(g: MapGrid, x: number, y: number): { i: number; j: number } | null {
  const i = Math.floor((x - g.gridX0) / g.cell);
  const j = Math.floor((y * g.aspect - g.gridY0) / g.cell);
  return i < 0 || j < 0 || i >= g.cols || j >= g.rows ? null : { i, j };
}
export const cellIndexAt = (g: MapGrid, x: number, y: number) => {
  const c = cellAt(g, x, y);
  return c ? c.j * g.cols + c.i : -1;
};

/** Rechteck eines Feldes als Anteile des Bildes */
export function cellRect(g: MapGrid, i: number, j: number) {
  return { x0: g.gridX0 + i * g.cell, x1: g.gridX0 + (i + 1) * g.cell, y0: (g.gridY0 + j * g.cell) / g.aspect, y1: (g.gridY0 + (j + 1) * g.cell) / g.aspect };
}

/** Figur einrasten: ungerade Größe → Feldmitte, gerade Größe → Rasterkreuzung */
export function snapToGrid(g: MapGrid, x: number, y: number, size = 1): { x: number; y: number } {
  const snap = (u: number, o: number) => (size % 2 === 1 ? o + (Math.floor((u - o) / g.cell) + 0.5) * g.cell : o + Math.round((u - o) / g.cell) * g.cell);
  const u = snap(x, g.gridX0);
  const v = snap(y * g.aspect, g.gridY0);
  return { x: Math.min(1, Math.max(0, u)), y: Math.min(1, Math.max(0, v / g.aspect)) };
}

/** Entfernung zweier Punkte in Feldern (SRD-Standard: jedes Feld zählt, auch diagonal) */
export function gridDistance(g: MapGrid, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const di = Math.abs(Math.round((b.x - a.x) / g.cell));
  const dj = Math.abs(Math.round(((b.y - a.y) * g.aspect) / g.cell));
  return Math.max(di, dj);
}

/**
 * Bewegungsrate aus Freitext in Metern („9 m“, „30 ft.“, „9 m, Fliegen 18 m“ → erste Angabe). Reine Zahlen bis 24
 * gelten als Meter, größere als Fuß. null = nicht erkennbar.
 */
export function speedMeters(text: string | null | undefined): number | null {
  const m = /(\d{1,3}(?:[.,]\d)?)\s*(m\b|meter|ft|feet|fuß)?/i.exec(text ?? '');
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  if (!n) return null;
  const feet = m[2] ? /ft|feet|fuß/i.test(m[2]) : n > 24;
  return feet ? Math.round(n * 0.3 * 2) / 2 : n;
}

/** Größenklasse (SRD) → Felder */
export const sizeToCells = (size: string | null | undefined) => (size === 'large' ? 2 : size === 'huge' ? 3 : size === 'gargantuan' ? 4 : 1);
