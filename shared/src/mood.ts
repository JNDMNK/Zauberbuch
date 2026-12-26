import { FLOORS, planGrid, sizeOf, thingInfo, mainFloor, type MapPlan } from './mapPlan';
import { THINGS, isThingType } from './mapThings';
import { METERS_PER_CELL, decodeFog, encodeFog, type MapGrid, type MapWall } from './maps';
import { OUTSIDE, findRooms, isBody, isLow, roomArea, type Daylight, type Rooms } from './daylight';
import { lightPolygons, sightPath, type SightPolygon } from './sightArea';
import type { Relief } from './relief';
import { toCell, type Lighting } from './vision';

/**
 * Stimmung auf Karten: Lichtfarben, der Lichtschein als kleines Bild zum Übermalen (Multiplizieren), Dächer über
 * Gebäuden und was sich draußen bewegt. Der Server rechnet und gibt Spielern nur, was sie sehen dürfen.
 */
type P = { x: number; y: number };
type RGB = readonly [number, number, number];

/** Farbe des Lichts je Objekt; alles andere leuchtet wie Feuer */
const FIRE: RGB = [255, 186, 122];
const TINTS: Record<string, RGB> = { crystals: [130, 190, 255], glowshrooms: [110, 240, 205], portal: [190, 135, 255], teleporter: [185, 145, 255], wisp: [160, 225, 255], cauldron: [190, 230, 120], lantern: [255, 205, 140], streetlamp: [255, 212, 150] };
export const lightTint = (type: string): RGB => TINTS[type] ?? FIRE;

/** Leuchtendes auf der Karte; Spieler bekommen nur, was gerade zu sehen ist */
export interface MapGlow {
  /** Mitte in Rasterfeldern */
  x: number;
  y: number;
  /** Reichweite in Feldern */
  r: number;
  /** Objekt aus dem Bauplan, 'light' = von Hand gesetzt, 'token' = getragen */
  type: string;
  rot: number;
  /** steht in hellem Tageslicht: die Flamme bewegt sich, das Licht flackert nicht */
  day?: boolean;
}
/** Natur auf selbst gebauten Karten; Felder als Bitfolge wie der Nebel */
export interface MapNature {
  /** unter freiem Himmel */
  sky: string;
  /** Wiese, Laub und Sumpf unter freiem Himmel */
  green: string;
  /** Baumkronen: Mitte und Halbmesser in Feldern */
  trees: [number, number, number][];
}

/** Räume mit Dach: alles Umschlossene außer Innenhöfen */
export interface Roofed {
  rooms: Rooms;
  closed: (room: number) => boolean;
}
export function roofedRooms(g: MapGrid, walls: MapWall[], skies: P[]): Roofed {
  const rooms = findRooms(g, walls);
  const open = new Set([OUTSIDE, ...skies.map((s) => rooms.at(toCell(g, s.x, s.y)))]);
  return { rooms, closed: (n) => !open.has(n) };
}
export const roofedCells = (r: Roofed): boolean[] => Array.from(r.rooms.cells, (n) => r.closed(n));

const swaying = (type: string) => isThingType(type) && THINGS[type].group === 'nature' && 'tall' in THINGS[type] && type !== 'bigshroom' && type !== 'deadtree';
/** `show` = Felder, die der Betrachter kennt */
export function natureOf(p: MapPlan, roofed: boolean[] | null, show: (n: number) => boolean): MapNature {
  const sky = Array.from(p.floor, (f, n) => f !== '.' && f !== 'N' && !roofed?.[n] && show(n));
  const trees = p.things.filter((t) => swaying(t.type)).map((t) => ({ t, s: sizeOf(p, t) }));
  return {
    sky: encodeFog(sky),
    green: encodeFog(sky.map((v, n) => v && 'gyu'.includes(p.floor[n]))),
    trees: trees
      .filter(({ t, s }) => Array.from({ length: s.w * s.h }, (_, k) => (t.j + Math.floor(k / s.w)) * p.cols + t.i + (k % s.w)).every(show))
      .map(({ t, s }) => [t.i + s.w / 2, t.j + s.h / 2, Math.min(s.w, s.h) * 0.52]),
  };
}

/** schwieriges Gelände, das man dem Boden schon ansieht (Wasser, Eis, Geröll …): dort entfällt die Schraffur */
export const roughFloor = (p: MapPlan, terrain: string): string => encodeFog(decodeFog(terrain, p.floor.length).map((v, n) => v && 'hard' in FLOORS[mainFloor(p, n)]));

// ---------------------------------------------------------------- Licht

/** Pixel je Feld im Lichtbild; der Browser vergrößert es weich */
export const LIGHT_PX = 12;
const rgb = (c: RGB) => `rgb(${c.join(',')})`;
/** Grundhelligkeit draußen und in Räumen; der DM sieht im Dunkeln mehr */
const OUTDOORS: Record<Lighting, RGB> = { bright: [255, 255, 255], dim: [176, 180, 212], dark: [78, 80, 112] };
const DM_DARK: RGB = [128, 130, 156];
const DIM_ROOM: RGB = [172, 166, 162], DARK_ROOM: RGB = [104, 100, 112];

/** Lampe in Anteilen am Kartenbild, wie `lightPolygons` sie erwartet */
export const glowLamp = (g: MapGrid, l: MapGlow) => ({ x: g.gridX0 + l.x * g.cell, y: (g.gridY0 + l.y * g.cell) / g.aspect, radius: l.r });

/** Licht einer Karte als SVG in Rasterfeldern × LIGHT_PX: Grundton, Räume, Lichtkegel, Lampen mit weichem Verlauf */
export function lightSvg(g: MapGrid, walls: MapWall[], lighting: Lighting, day: Daylight | null, glows: MapGlow[], relief: Relief | null, dm: boolean): string {
  const k = LIGHT_PX, W = g.cols * k, H = g.rows * k, f = (v: number) => v * k;
  const path = (polys: SightPolygon[], col: string) => (polys.length ? `<path d="${sightPath(polys, f, f)}" fill="${col}"/>` : '');
  const sky = rgb(dm && lighting === 'dark' ? DM_DARK : OUTDOORS[lighting]);
  const on = glows.filter((l) => l.r > 0);
  const shapes = lightPolygons(g, walls, on.map((l) => glowLamp(g, l)), relief);
  const lamps = on.map((l, n) => {
    const c = lightTint(l.type).join(',');
    const stops = [[0, 0.96], [0.2, 0.82], [0.45, 0.54], [0.75, 0.2], [1, 0]].map(([o, a]) => `<stop offset="${o}" stop-color="rgb(${c})" stop-opacity="${a}"/>`).join('');
    return {
      defs: `<radialGradient id="g${n}" gradientUnits="userSpaceOnUse" cx="${f(l.x)}" cy="${f(l.y)}" r="${f(l.r)}">${stops}</radialGradient>`,
      // das Vieleck selbst mit dem Verlauf füllen: eine Beschneidung würde das Aufhellen vom Untergrund trennen
      draw: `<path d="${sightPath([shapes[n]], f, f)}" fill="url(#g${n})" style="mix-blend-mode:screen"/>`,
    };
  });
  const rooms = day ? path(day.dimRooms, rgb(DIM_ROOM)) + path(day.darkRooms, rgb(DARK_ROOM)) + path(day.beams.filter((b) => b.level === 'dim').map((b) => b.shape), rgb(DIM_ROOM)) + path(day.beams.filter((b) => b.level === 'bright').map((b) => b.shape), sky) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${lamps.map((l) => l.defs).join('')}</defs><rect width="${W}" height="${H}" fill="${sky}"/>${rooms}${lamps.map((l) => l.draw).join('')}</svg>`;
}
export const glowRadius = (bright: number) => (bright * 2) / METERS_PER_CELL + 0.5;

// ---------------------------------------------------------------- Dächer

export interface Building {
  /** Feldnummern */
  cells: number[];
  /** Felder draußen, die daran grenzen */
  around: number[];
}
/** Gebäude: aneinandergrenzende Räume mit Dach. Was überwiegend im Fels liegt (Verlies, Höhle), ist keins */
export function buildingsOf(p: MapPlan, r: Roofed): Building[] {
  const { cols, rows } = p, { cells } = r.rooms, seen = new Set<number>(), out: Building[] = [];
  const next = (n: number) => {
    const i = n % cols, j = Math.floor(n / cols);
    return [i > 0 && n - 1, i < cols - 1 && n + 1, j > 0 && n - cols, j < rows - 1 && n + cols].filter((x) => x !== false);
  };
  for (let n = 0; n < cells.length; n++) {
    if (seen.has(n) || !r.closed(cells[n])) continue;
    const list = [n], around = new Set<number>();
    seen.add(n);
    for (const a of list) for (const b of next(a)) if (!r.closed(cells[b])) around.add(b); else if (!seen.has(b)) (seen.add(b), list.push(b));
    const rock = [...around].filter((a) => p.floor[a] === '.').length;
    if (around.size && rock <= around.size * 0.4) out.push({ cells: list, around: [...around] });
  }
  return out;
}

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Ziegel, Holzschindeln, Schiefer, Stroh: Farbe, Reihenhöhe und Ziegelbreite in Feldern */
const ROOFS = { tile: [[146, 78, 55], 0.23, 0.27], shingle: [[122, 88, 56], 0.26, 0.2], slate: [[92, 100, 114], 0.2, 0.25], thatch: [[186, 152, 88], 0.42, 0.07] } as const satisfies Record<string, readonly [RGB, number, number]>;
const ROOF_FOR: Partial<Record<string, keyof typeof ROOFS>> = { wood: 'shingle', palisade: 'thatch', timber: 'thatch', darkstone: 'slate', marble: 'slate', ice: 'slate' };
function roofKind(p: MapPlan, b: Building): keyof typeof ROOFS {
  const votes = new Map<string, number>(), inn = new Set(b.cells);
  for (const n of b.cells) {
    const i = n % p.cols, j = Math.floor(n / p.cols);
    for (const [e, m] of [[`v${i},${j}`, n - 1], [`v${i + 1},${j}`, n + 1], [`h${i},${j}`, n - p.cols], [`h${i},${j + 1}`, n + p.cols]] as const) if (p.edges[e] && !inn.has(m)) votes.set(p.styles[e] ?? 'stone', (votes.get(p.styles[e] ?? 'stone') ?? 0) + 1);
  }
  const style = [...votes].sort((a, c) => c[1] - a[1])[0]?.[0] ?? 'stone';
  return ROOF_FOR[style] ?? 'tile';
}

/** Dach eines Gebäudes als Bildpunkte (RGBA); x, y, w, h in Feldern */
export interface RoofImage {
  x: number;
  y: number;
  w: number;
  h: number;
  px: number;
  data: Uint8ClampedArray;
  /** Außenkanten in Feldern */
  sides: [number, number, number, number][];
}
/** So weit steht das Dach über die Mauermitte hinaus */
const EAVES = 0.15;

/**
 * Walmdach über einem beliebigen Grundriss: Jeder Punkt gehört zur nächsten Außenmauer, von dort steigt das Dach an.
 * Vor Türen und Fenstern bleibt es ausgespart, damit man sie von außen erkennt (Geheimtüren verrät es nicht).
 */
export function drawRoof(p: MapPlan, r: Roofed, b: Building, walls: MapWall[]): RoofImage {
  const { cols, rows } = p, inn = new Set(b.cells);
  const is = b.cells.map((n) => n % cols), js = b.cells.map((n) => Math.floor(n / cols));
  const x0 = Math.min(...is) - 1, y0 = Math.min(...js) - 1, w = Math.max(...is) + 2 - x0, h = Math.max(...js) + 2 - y0;
  const px = Math.max(12, Math.min(44, Math.floor(Math.sqrt(1_600_000 / (w * h)))));
  /** je Feld: ganz drinnen, ganz draußen oder von einer Schräge geteilt (null) */
  const whole = new Map<number, boolean | null>();
  const inside = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), n = j * cols + i;
    if (i < 0 || j < 0 || i >= cols || j >= rows) return false;
    let v = whole.get(n);
    if (v === undefined) whole.set(n, (v = r.rooms.split(i, j) ? null : inn.has(n)));
    return v ?? r.closed(r.rooms.at({ x, y }));
  };
  // Außenmauern: Stücke, an denen genau eine Seite zum Gebäude gehört, auf einer Linie wieder zusammengefasst
  type Side = { ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; len: number; line: number };
  const sides: Side[] = [], gaps: Side[] = [];
  for (const wall of walls) {
    if (isBody(wall) || isLow(wall)) continue;
    const ax = wall.x1 * cols, ay = wall.y1 * rows, dx = wall.x2 * cols - ax, dy = wall.y2 * rows - ay, len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const ux = dx / len, uy = dy / len, parts = Math.max(1, Math.round(len * 2));
    let from = -1, dir = 0;
    const close = (to: number) => {
      if (from < 0) return;
      const [nx, ny] = [-uy * dir, ux * dir];
      const line = Math.round((Math.atan2(ny, nx) * 100) / 5) * 4096 + Math.round((ax * nx + ay * ny) * 8);
      const s = { ax: ax + (ux * len * from) / parts, ay: ay + (uy * len * from) / parts, ux, uy, nx, ny, len: (len * (to - from)) / parts, line };
      sides.push(s);
      if (wall.kind !== 'wall' && !wall.secret) gaps.push(s);
      from = -1;
    };
    for (let n = 0; n < parts; n++) {
      const mx = ax + (dx * (n + 0.5)) / parts, my = ay + (dy * (n + 0.5)) / parts, q = 0.12;
      const plus = inside(mx - uy * q, my + ux * q), minus = inside(mx + uy * q, my - ux * q);
      const d = plus === minus ? 0 : plus ? -1 : 1;
      if (d !== dir || !d) (close(n), (dir = d));
      if (d && from < 0) from = n;
    }
    close(parts);
  }
  const [base, row, tile] = ROOFS[roofKind(p, b)], thatch = tile < 0.1;
  const W = Math.round(w * px), H = Math.round(h * px), data = new Uint8ClampedArray(W * H * 4);
  /** Eigene Dachfläche mit Grat dazwischen? Die kurzen Stücke einer runden Mauer gehen dagegen fließend ineinander über */
  const apart = (a: Side, c: Side) => a.line !== c.line && a.nx * c.nx + a.ny * c.ny < 0.75;
  /** Seiten, die für ein Feld überhaupt in Frage kommen: höchstens eine Felddiagonale weiter weg als die zweitnächste Linie */
  const near = Array.from({ length: w * h }, (_, n) => {
    const mx = x0 + (n % w) + 0.5, my = y0 + Math.floor(n / w) + 0.5;
    const list = sides.map((s) => { const t = Math.max(0, Math.min(s.len, (mx - s.ax) * s.ux + (my - s.ay) * s.uy)); return { s, d: Math.hypot(mx - s.ax - s.ux * t, my - s.ay - s.uy * t) }; }).sort((a, c) => a.d - c.d);
    const far = (list.find((x) => apart(x.s, list[0].s))?.d ?? Infinity) + 1.45;
    return list.filter((x) => x.d <= far).map((x) => x.s);
  });
  const dist = new Float64Array(sides.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sidesHere = near[Math.min(h - 1, Math.floor((y + 0.5) / px)) * w + Math.min(w - 1, Math.floor((x + 0.5) / px))];
      const X = x0 + (x + 0.5) / px, Y = y0 + (y + 0.5) / px;
      let d1 = Infinity, d2 = Infinity, s1: Side | null = null, t1 = 0;
      for (let n = 0; n < sidesHere.length; n++) {
        const s = sidesHere[n], rx = X - s.ax, ry = Y - s.ay, t = rx * s.ux + ry * s.uy, c = Math.max(0, Math.min(s.len, t));
        const d = Math.hypot(rx - s.ux * c, ry - s.uy * c);
        // an Ecken entscheidet, vor welcher Mauer der Punkt wirklich liegt
        const e = d + (t < 0 || t > s.len ? 1e-3 : 0);
        dist[n] = e;
        if (e < d1) [d1, s1, t1] = [e, s, t];
      }
      if (!s1) continue;
      for (let n = 0; n < sidesHere.length; n++) if (dist[n] < d2 && apart(sidesHere[n], s1)) d2 = dist[n];
      const ins = inside(X, Y);
      const up = (ins ? d1 : -d1) + EAVES;
      if (up <= 0) continue;
      if (d1 < 0.2 && gaps.some((s) => { const rx = X - s.ax, ry = Y - s.ay, t = rx * s.ux + ry * s.uy; return t > 0.04 && t < s.len - 0.04 && Math.abs(rx * s.nx + ry * s.ny) < 0.2; })) continue;
      const nRow = Math.floor(up / row), fr = up / row - nRow;
      const along = t1 / tile + (nRow % 2 ? 0.5 : 0) + 1000, col = Math.floor(along), u = along - col;
      const face = s1.line % 9973;
      let v = 0.98 - (s1.nx * 0.64 + s1.ny * 0.76) * 0.2;
      v *= thatch ? 0.82 + hash(col, nRow >> 1, face) * 0.36 : 0.88 + hash(col, nRow, face) * 0.24;
      const lip = (thatch ? 0.05 + hash(col, nRow, 5) * 0.12 : 0.06 + 0.2 * (2 * u - 1) ** 2);
      if (fr < lip) v *= 0.58;
      else if (!thatch && u < 0.07 && fr < 0.75) v *= 0.72;
      // First und Grate
      const ridge = ins && d2 - d1 < 0.1;
      if (ridge) v = d2 - d1 < 0.06 ? 1.18 : 0.55;
      if (up < 0.05) v *= 0.4;
      const m = hash(Math.floor(X * 5), Math.floor(Y * 5), 3) * hash(Math.floor(X / 1.7), Math.floor(Y / 1.7), 8);
      const moss = !ridge && m > 0.62 ? 0.4 : 0;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) data[o + c] = (base[c] * (1 - moss) + [92, 108, 54][c] * moss) * v;
      data[o + 3] = 255;
    }
  return { x: x0, y: y0, w, h, px, data, sides: sides.map((s) => [s.ax, s.ay, s.ax + s.ux * s.len, s.ay + s.uy * s.len]) };
}
/** Grundfläche für das Licht auf dem Dach */
export const roofArea = (g: MapGrid, r: Roofed, b: Building): SightPolygon[] => {
  const inn = new Set(b.cells.map((n) => r.rooms.cells[n]));
  return roomArea(g, r.rooms, (n) => inn.has(n), EAVES);
};
export const planRoofed = (p: MapPlan, walls: MapWall[], skies: P[]) => roofedRooms(planGrid(p), walls, skies);
export const glowOf = (p: MapPlan | null, lightId: string): { type: string; rot: number } => {
  const t = p && lightId.startsWith('plan-') ? p.things.find((x) => `plan-${x.id}` === lightId) : undefined;
  return t && thingInfo(p!, t.type).light ? { type: t.type, rot: t.rot } : { type: 'light', rot: 0 };
};
