import type { MapGrid, MapWall } from './maps';
import { METERS_PER_CELL } from './maps';
import { WALL_DEPTH, blockers, lightPolygons, reach, sightPath, type SightPolygon } from './sightArea';
import type { Relief } from './relief';
import { blockerIndex, lineOfSight, toCell, type Lighting, type LightSource } from './vision';

/**
 * Tageslicht in Räumen: Das Licht der Karte gilt draußen. Ein rundum geschlossener Raum hat ein Dach; hell ist es dort
 * nur, wo Licht durch ein Fenster oder eine offene Tür fällt, daneben eine Stufe dunkler, ganz ohne Öffnung dunkel.
 * Über eine offene Tür zwischen zwei Räumen geht es genauso weiter, wieder eine Stufe dunkler.
 */
type P = { x: number; y: number };
const LEVEL: Record<Lighting, number> = { dark: 0, dim: 1, bright: 2 };
const NAMES: Lighting[] = ['dark', 'dim', 'bright'];
/** So weit fällt Tageslicht in einen Raum (Felder, 6 m) */
export const DAYLIGHT_CELLS = 4;
/** Teilstücke je Feld und Richtung, wo eine Mauer quer durchs Feld geht */
const SUB = 8;
/** Prüfpunkt je Feld, knapp neben der Mitte: Schrägen zwischen Rasterecken laufen genau durch Feldmitten */
const PX = 0.517, PY = 0.5071;
export const OUTSIDE = 0;

/**
 * Niedrige Mauern, Ruinen und Zäune aus dem Bauplan stehen wie Fenster in der Liste, tragen aber kein Dach.
 * Echte Fenster, Gitter und Energiewände haben andere Kennungen (siehe derivePlan).
 */
export const isLow = (w: MapWall) => w.kind === 'window' && /^plan-(w\d+|l[\d.]+-([aze]|w\d+))$/.test(w.id);
/** Säulen, Statuen usw. aus dem Bauplan umschließen keinen Raum */
export const isBody = (w: MapWall) => /^plan-[a-z0-9]+-[0-3]$/.test(w.id);

export interface Rooms {
  /** Raum an einem Punkt (Rasterkoordinaten), 0 = draußen */
  at: (p: P) => number;
  /** Raum je Feld */
  cells: Int32Array;
  /** geht eine Mauer quer durch das Feld? */
  split: (i: number, j: number) => boolean;
  /** Anzahl der Räume samt „draußen“ */
  count: number;
}

/** Zusammenhängende, rundum geschlossene Bereiche; Türen zählen als Mauer, auch offene */
export function findRooms(g: MapGrid, walls: MapWall[]): Rooms {
  const idx = blockerIndex(g, walls.filter((w) => !isLow(w) && !isBody(w)).map((w) => ({ ...w, kind: 'wall' as const })));
  const { cols, rows } = g;
  const cells = new Int32Array(cols * rows).fill(-1);
  const mid = (i: number, j: number): P => ({ x: i + PX, y: j + PY });
  const flood = (todo: number[], room: number) => {
    for (const n of todo) cells[n] = room;
    while (todo.length) {
      const n = todo.pop()!, i = n % cols, j = Math.floor(n / cols);
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const m = b * cols + a;
        if (a < 0 || b < 0 || a >= cols || b >= rows || cells[m] >= 0 || !lineOfSight(idx, mid(i, j), mid(a, b))) continue;
        cells[m] = room;
        todo.push(m);
      }
    }
  };
  // draußen ist alles, was ohne Mauer mit dem Kartenrand verbunden ist
  const rim: number[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const out = [i === 0 && [-1, j], i === cols - 1 && [cols, j], j === 0 && [i, -1], j === rows - 1 && [i, rows]].filter((x) => x !== false);
      if (out.some(([a, b]) => lineOfSight(idx, mid(i, j), mid(a, b)))) rim.push(j * cols + i);
    }
  flood(rim, OUTSIDE);
  let count = 1;
  for (let n = 0; n < cells.length; n++) if (cells[n] < 0) flood([n], count++);

  const at = (p: P) => {
    const i = Math.floor(p.x), j = Math.floor(p.y);
    if (i < 0 || j < 0 || i >= cols || j >= rows) return OUTSIDE;
    if (Math.hypot(p.x - i - PX, p.y - j - PY) < 1e-6) return cells[j * cols + i];
    const near: { d: number; a: number; b: number }[] = [];
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) near.push({ a, b, d: Math.hypot(a + PX - p.x, b + PY - p.y) });
    near.sort((s, t) => s.d - t.d);
    for (const { a, b } of near) if (lineOfSight(idx, p, mid(a, b))) return a < 0 || b < 0 || a >= cols || b >= rows ? OUTSIDE : cells[b * cols + a];
    return cells[j * cols + i];
  };
  const split = (i: number, j: number) =>
    (idx.buckets.get(j * 100000 + i) ?? []).some((n) => {
      // Strecke auf das etwas verkleinerte Feld zuschneiden
      const { a, b } = idx.segs[n];
      let t0 = 0, t1 = 1;
      for (const [o, d, lo] of [[a.x, b.x - a.x, i], [a.y, b.y - a.y, j]]) {
        if (Math.abs(d) < 1e-12) {
          if (o <= lo + 0.06 || o >= lo + 0.94) return false;
          continue;
        }
        const u = (lo + 0.06 - o) / d, v = (lo + 0.94 - o) / d;
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
      }
      return t1 - t0 > 1e-9;
    });
  return { at, cells, split, count };
}

export const inPolygon = (poly: SightPolygon, p: P) => {
  let odd = false;
  for (let n = 0, m = poly.length - 1; n < poly.length; m = n++) {
    const [x1, y1] = poly[n], [x2, y2] = poly[m];
    if (y1 > p.y !== y2 > p.y && p.x < ((x2 - x1) * (p.y - y1)) / (y2 - y1) + x1) odd = !odd;
  }
  return odd;
};

export interface Daylight {
  /** Helligkeit an einem Punkt (Rasterkoordinaten), ohne Lichtquellen */
  at: (p: P) => Lighting;
  /** alles, was ohne Lichtquelle zu sehen ist (nicht dunkel) */
  lit: SightPolygon[];
  /** Raumflächen je Helligkeit, ohne die Lichtkegel */
  dimRooms: SightPolygon[];
  darkRooms: SightPolygon[];
  /** Lichtkegel hinter Fenstern und offenen Türen */
  beams: { level: Lighting; shape: SightPolygon }[];
}

/**
 * Tageslicht für eine Karte. `skies` = Punkte in Räumen ohne Dach (Innenhöfe), als Anteile des Bildes.
 * null, wenn überall dasselbe Licht gilt: draußen ist es dunkel oder die Karte hat keinen geschlossenen Raum.
 */
export function computeDaylight(g: MapGrid, walls: MapWall[], lighting: Lighting, skies: P[]): Daylight | null {
  if (lighting === 'dark' || walls.length === 0) return null;
  const rooms = findRooms(g, walls);
  const open = new Set([OUTSIDE, ...skies.map((s) => rooms.at(toCell(g, s.x, s.y)))]);
  if (open.size >= rooms.count) return null;
  const level = Array.from({ length: rooms.count }, (_, n) => (open.has(n) ? LEVEL[lighting] : 0));

  // Öffnungen mit dem Raum auf jeder Seite
  const gaps = walls
    .filter((w) => (w.kind === 'window' && !isLow(w)) || (w.kind === 'door' && (w.open || w.gate)))
    .flatMap((w) => {
      const a = toCell(g, w.x1, w.y1), b = toCell(g, w.x2, w.y2), len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.05) return [];
      const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
      const side = (s: number) => rooms.at({ x: (a.x + b.x) / 2 + n.x * s, y: (a.y + b.y) / 2 + n.y * s });
      return [{ a, b, n, len, plus: side(0.2), minus: side(-0.2) }];
    })
    .filter((o) => o.plus !== o.minus);
  for (let changed = true; changed; ) {
    changed = false;
    for (const { plus, minus } of gaps)
      for (const [from, to] of [[plus, minus], [minus, plus]])
        if (level[from] - 1 > level[to]) ((level[to] = level[from] - 1), (changed = true));
  }

  // Lichtkegel: von der helleren Seite, leicht auseinanderlaufend, bis zur nächsten Mauer
  const bl = blockers(g, walls);
  const beams: Daylight['beams'] = [];
  for (const o of gaps) {
    if (level[o.plus] === level[o.minus]) continue;
    const s = level[o.plus] < level[o.minus] ? 1 : -1;
    const n = { x: o.n.x * s, y: o.n.y * s };
    const u = { x: (o.b.x - o.a.x) / o.len, y: (o.b.y - o.a.y) / o.len };
    const back = Math.max(1, o.len);
    const src = { x: (o.a.x + o.b.x) / 2 - n.x * back, y: (o.a.y + o.b.y) / 2 - n.y * back };
    const half = o.len / 2 - 0.01;
    // Stellen in der Öffnung, durch die ein Strahl geht (Abstand von ihrer Mitte)
    const spots = Array.from({ length: 25 }, (_, k) => -half + (2 * half * k) / 24);
    for (const c of bl.corners) {
      const x = c.x - src.x, y = c.y - src.y, depth = x * n.x + y * n.y;
      if (depth <= back || depth > back + DAYLIGHT_CELLS + 1) continue;
      const at = ((x * u.x + y * u.y) * back) / depth;
      for (const q of [at - 1e-4, at + 1e-4]) if (Math.abs(q) < half) spots.push(q);
    }
    spots.sort((p, q) => p - q);
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const near: [number, number][] = [], far: [number, number][] = [];
    for (const q of spots) {
      const e = { x: src.x + n.x * back + u.x * q, y: src.y + n.y * back + u.y * q };
      const len = Math.hypot(back, q), dx = (e.x - src.x) / len, dy = (e.y - src.y) / len;
      const d = reach(bl, { x: e.x + dx * 1e-3, y: e.y + dy * 1e-3 }, dx, dy, DAYLIGHT_CELLS);
      near.push([r(e.x), r(e.y)]);
      far.push([r(e.x + dx * d), r(e.y + dy * d)]);
    }
    beams.push({ level: NAMES[Math.max(level[o.plus], level[o.minus])], shape: clockwise([near[0], ...far, near[near.length - 1]]) });
  }

  const area = (want: (room: number) => boolean, grow: number) => roomArea(g, rooms, want, grow);
  return {
    at: (p) => {
      let best = level[rooms.at(p)];
      for (const b of beams) if (LEVEL[b.level] > best && inPolygon(b.shape, p)) best = LEVEL[b.level];
      return NAMES[best];
    },
    // etwas in die Mauern hinein, damit ihre gezeichnete Dicke nicht halb im Dunkeln liegt
    lit: [...area((n) => level[n] > 0, WALL_DEPTH), ...beams.map((b) => b.shape)],
    dimRooms: area((n) => !open.has(n) && level[n] === 1, 0),
    darkRooms: area((n) => !open.has(n) && level[n] === 0, 0),
    beams,
  };
}

/** gleiche Umlaufrichtung wie die Rechtecke, sonst höben sich überlappende Flächen in einem Pfad auf */
function clockwise(p: SightPolygon): SightPolygon {
  const twice = p.reduce((s, [x, y], n) => s + x * p[(n + 1) % p.length][1] - p[(n + 1) % p.length][0] * y, 0);
  return twice < 0 ? [...p].reverse() : p;
}

/** Fläche von Räumen als Rechtecke; Felder, durch die eine Mauer geht, in Teilstücken */
export function roomArea(g: MapGrid, rooms: Rooms, want: (room: number) => boolean, grow: number): SightPolygon[] {
  const out: SightPolygon[] = [];
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b, c, d] = [Math.max(0, x0 - grow), Math.max(0, y0 - grow), Math.min(g.cols, x1 + grow), Math.min(g.rows, y1 + grow)];
    out.push([[a, b], [c, b], [c, d], [a, d]]);
  };
  // gleich lange Stücke untereinander zu einem Rechteck zusammenfassen
  let above = new Map<string, number>();
  for (let j = 0; j <= g.rows; j++) {
    const now = new Map<string, number>();
    for (let i = 0; j < g.rows && i < g.cols; i++) {
      if (rooms.split(i, j)) {
        for (let r = 0; r < SUB; r++)
          for (let c = 0; c < SUB; ) {
            const s = c;
            while (c < SUB && want(rooms.at({ x: i + (c + 0.5) / SUB, y: j + (r + 0.5) / SUB }))) c++;
            if (c > s) rect(i + s / SUB, j + r / SUB, i + c / SUB, j + (r + 1) / SUB);
            else c++;
          }
        continue;
      }
      const s = i;
      while (i < g.cols && !rooms.split(i, j) && want(rooms.cells[j * g.cols + i])) i++;
      if (i > s) now.set(`${s}:${i}`, above.get(`${s}:${i}`) ?? j);
      // das Feld, das den Lauf beendet hat, noch einmal ansehen, wenn es geteilt ist
      if (i > s && i < g.cols && rooms.split(i, j)) i--;
    }
    for (const [k, top] of above) {
      if (now.has(k)) continue;
      const [a, b] = k.split(':').map(Number);
      rect(a, top, b, j);
    }
    above = now;
  }
  return out;
}

/** Eine Schicht Schatten: `area` abdunkeln, außer in `cut` */
export interface ShadeLayer {
  area: SightPolygon[];
  cut: SightPolygon[];
  /** Deckkraft (0–1), Schwarz */
  alpha: number;
}

/** Schatten fürs Kartenbild: dämmrige und dunkle Räume, ausgespart Lichtkegel und der Schein der Lichtquellen */
export function roomShade(g: MapGrid, walls: MapWall[], day: Daylight, lights: LightSource[], relief: Relief | null = null): ShadeLayer[] {
  const on = lights.filter((l) => l.bright > 0);
  const glow = (k: number) => lightPolygons(g, walls, on.map((l) => ({ x: l.x, y: l.y, radius: (l.bright * k) / METERS_PER_CELL })), relief).map(clockwise);
  return [
    { area: [...day.dimRooms, ...day.darkRooms], cut: [...day.beams.filter((b) => b.level === 'bright').map((b) => b.shape), ...glow(1)], alpha: 0.34 },
    { area: day.darkRooms, cut: [...day.beams.map((b) => b.shape), ...glow(2)], alpha: 0.4 },
  ].filter((l) => l.area.length > 0);
}

/** Schatten als SVG-Teile; `id` hält die Masken mehrerer Karten auseinander */
export function shadeSvg(layers: ShadeLayer[], id: string, fx?: (x: number) => number, fy?: (y: number) => number): string {
  return layers
    .map((l, n) => {
      const d = sightPath(l.area, fx, fy);
      return `<mask id="${id}${n}" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><path d="${d}" fill="#fff"/><path d="${sightPath(l.cut, fx, fy)}" fill="#000"/></mask><g mask="url(#${id}${n})"><path d="${d}" fill="#000" fill-opacity="${l.alpha}"/></g>`;
    })
    .join('');
}
