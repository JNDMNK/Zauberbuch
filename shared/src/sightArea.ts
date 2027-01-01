import type { MapGrid, MapWall } from './maps';
import { METERS_PER_CELL, blocksSight } from './maps';
import type { Daylight } from './daylight';
import { perHeight, type Relief } from './relief';
import type { Veil } from './mapZones';
import { blockerIndex, toCell, type Lighting, type LightSource, type Viewer } from './vision';

/**
 * Sichtbereich mit geraden Kanten: Vom Betrachter gehen Strahlen zu allen Mauerenden, daraus entsteht ein Vieleck.
 * Durch ein Fenster oder eine Tür fällt die Sicht so als Kegel, statt in ganzen Feldern. Für Regeln (welche Figur ist
 * zu sehen, was gilt als erkundet) zählt weiter das Feld, siehe `computeVisibility`.
 */
type P = { x: number; y: number };
export type SightPolygon = [number, number][];

/** Sichtbar ist `near` und dazu, was in `far` UND `lit` liegt (alles in Rasterkoordinaten, 1 = ein Feld) */
export interface SightArea {
  /** freie Sicht bzw. Reichweite der Dunkelsicht */
  near: SightPolygon[];
  /** bei Dunkelheit: Sichtlinie ohne Reichweite … */
  far: SightPolygon[];
  /** … gilt nur im Schein der Lichtquellen und wo Tageslicht hinkommt */
  lit: SightPolygon[];
}

/** So weit reicht die Sicht in eine Mauer hinein, damit ihre gezeichnete Dicke nicht im Dunkeln liegt */
export const WALL_DEPTH = 0.12;
/** Mauern minimal verlängern: Rundungslücken zwischen zwei Stücken sollen kein Licht durchlassen */
const OVERLAP = 1e-3;
const ANGLE = 1e-5;

export interface Blockers {
  segs: { a: P; b: P; body: number }[];
  buckets: Map<number, number[]>;
  corners: P[];
  stamp: Int32Array;
  round: number;
}

/** Sichtblockierende Strecken samt Ecken; Säulen, Statuen usw. (geschlossene Vierecke) sind ein Körper */
export function blockers(g: MapGrid, walls: MapWall[]): Blockers {
  const solid = walls.filter(blocksSight);
  const { segs: raw, buckets } = blockerIndex(g, solid);
  const byBase = new Map<string, number[]>();
  solid.forEach((w, i) => {
    const m = /^(plan-.+)-[0-3]$/.exec(w.id);
    if (m) byBase.set(m[1], [...(byBase.get(m[1]) ?? []), i]);
  });
  const body = new Int32Array(raw.length).fill(-1);
  for (const list of byBase.values()) {
    const closed = list.length === 4 && list.every((n, k) => Math.hypot(raw[n].b.x - raw[list[(k + 1) % 4]].a.x, raw[n].b.y - raw[list[(k + 1) % 4]].a.y) < 1e-6);
    if (closed) list.forEach((n) => (body[n] = list[0]));
  }
  const segs = raw.map(({ a, b }, i) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ex = ((b.x - a.x) / len) * OVERLAP, ey = ((b.y - a.y) / len) * OVERLAP;
    return { a: { x: a.x - ex, y: a.y - ey }, b: { x: b.x + ex, y: b.y + ey }, body: body[i] };
  });
  const corners = segs.flatMap((s) => [s.a, s.b]);
  // Kreuzungen mitten in zwei Mauern sind ebenfalls Ecken des Sichtbereichs
  const done = new Set<number>();
  for (const list of buckets.values())
    for (let m = 0; m < list.length; m++)
      for (let n = m + 1; n < list.length; n++) {
        const key = list[m] * segs.length + list[n];
        if (done.has(key)) continue;
        done.add(key);
        const { a, b } = segs[list[m]], { a: c, b: d } = segs[list[n]];
        const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
        const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
        if (t > 0 && t < 1 && u > 0 && u < 1) corners.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
  return { segs, buckets, corners, stamp: new Int32Array(segs.length), round: 0 };
}

/** Wie weit reicht der Blick von `o` in Richtung (dx, dy)? */
export function reach(bl: Blockers, o: P, dx: number, dy: number, max: number): number {
  bl.round++;
  let first = Infinity, body = -1, other = Infinity, exit = 0;
  const hits: { t: number; body: number }[] = [];
  for (let d = 0; d <= max + 0.5; d += 0.5) {
    // hinter dem ersten Treffer nur noch so weit, wie ein Gegenstand tief sein kann
    if (d > first + (body < 0 ? 1 : 5)) break;
    const list = bl.buckets.get(Math.floor(o.y + dy * d) * 100000 + Math.floor(o.x + dx * d));
    if (!list) continue;
    for (const i of list) {
      if (bl.stamp[i] === bl.round) continue;
      bl.stamp[i] = bl.round;
      const { a, b, body: k } = bl.segs[i];
      const ex = b.x - a.x, ey = b.y - a.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den;
      const u = ((a.x - o.x) * dy - (a.y - o.y) * dx) / den;
      if (t < 1e-4 || u < 0 || u > 1) continue;
      hits.push({ t, body: k });
      if (t < first) ((first = t), (body = k));
    }
  }
  if (first >= max) return max;
  // Säule oder Statue: ganz zu sehen, der Schatten beginnt dahinter
  if (body >= 0) {
    for (const h of hits) {
      if (h.body === body) exit = Math.max(exit, h.t);
      else other = Math.min(other, h.t);
    }
    return Math.min(max, exit, other + WALL_DEPTH);
  }
  return Math.min(max, first + WALL_DEPTH);
}

function polygon(g: MapGrid, bl: Blockers, from: P, radius: number): SightPolygon {
  const o = { x: Math.min(g.cols - 1e-6, Math.max(1e-6, from.x)), y: Math.min(g.rows - 1e-6, Math.max(1e-6, from.y)) };
  const angles: number[] = [];
  for (const [x, y] of [[0, 0], [g.cols, 0], [g.cols, g.rows], [0, g.rows]]) angles.push(Math.atan2(y - o.y, x - o.x));
  for (const c of bl.corners) {
    const x = c.x - o.x, y = c.y - o.y;
    if (x * x + y * y > (radius + 1) ** 2 || (Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6)) continue;
    const mid = Math.atan2(y, x);
    for (const a of [mid - ANGLE, mid + ANGLE]) angles.push(a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
  }
  if (Number.isFinite(radius)) for (let k = 0; k < 360; k++) angles.push(((k - 180) * Math.PI) / 180);
  angles.sort((a, b) => a - b);
  const out: SightPolygon = [];
  let last = -Infinity;
  for (const a of angles) {
    if (a - last < 1e-9) continue;
    last = a;
    const dx = Math.cos(a), dy = Math.sin(a);
    // Kartenrand
    const edge = Math.min(dx > 0 ? (g.cols - o.x) / dx : dx < 0 ? -o.x / dx : Infinity, dy > 0 ? (g.rows - o.y) / dy : dy < 0 ? -o.y / dy : Infinity);
    const d = reach(bl, o, dx, dy, Math.min(edge, radius));
    const p: [number, number] = [Math.round((o.x + dx * d) * 1000) / 1000, Math.round((o.y + dy * d) * 1000) / 1000];
    const q = out[out.length - 1];
    if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
  }
  return out;
}

/** Sichtbereich einer Gruppe von Betrachtern – dieselben Regeln für Licht, Tageslicht und Dunkelsicht wie `computeVisibility` */
export function computeSightArea(g: MapGrid, walls: MapWall[], lighting: Lighting, viewers: Viewer[], lights: LightSource[], day: Daylight | null = null, relief: Relief | null = null, veil: Veil | null = null): SightArea {
  const area: SightArea = { near: [], far: [], lit: [] };
  if (viewers.length === 0) return area;
  const blAt = perHeight(g, walls, relief, (w) => blockers(g, w));
  const eyeAt = veil ? perHeight(g, [...walls, ...veil.walls], relief, (w) => blockers(g, w)) : blAt;
  // wer selbst in Nebel oder Dunkelheit steht, sieht nur sein eigenes Feld
  const eyes = viewers.map((v) => ({ p: toCell(g, v.x, v.y), dv: v.darkvision / METERS_PER_CELL })).map((v) => ({ ...v, blind: !!veil?.cells.has(Math.floor(v.p.y) * g.cols + Math.floor(v.p.x)) }));
  if (lighting !== 'dark' && !day) {
    area.near = eyes.map((v) => polygon(g, eyeAt(v.p), v.p, v.blind ? 0.75 : Infinity));
    return area;
  }
  // das eigene Feld sieht man immer
  area.near = eyes.map((v) => polygon(g, eyeAt(v.p), v.p, v.blind ? 0.75 : Math.max(v.dv + 0.5, 0.75)));
  const lamps = lights.filter((l) => l.bright > 0);
  if (lamps.length || day) {
    area.far = eyes.filter((v) => !v.blind).map((v) => polygon(g, eyeAt(v.p), v.p, Infinity));
    area.lit = [...lamps.map((l) => ({ p: toCell(g, l.x, l.y), r: (l.bright * 2) / METERS_PER_CELL + 0.5 })).map(({ p, r }) => polygon(g, blAt(p), p, r)), ...(day?.lit ?? [])];
  }
  return area;
}

/** Wohin der Schein einzelner Lichter fällt: je Licht ein Vieleck, begrenzt durch Reichweite (in Feldern), Mauern und Kliffs */
export function lightPolygons(g: MapGrid, walls: MapWall[], lights: { x: number; y: number; radius: number }[], relief: Relief | null = null): SightPolygon[] {
  if (!lights.length) return [];
  const blAt = perHeight(g, walls, relief, (w) => blockers(g, w));
  return lights.map((l) => ({ p: toCell(g, l.x, l.y), r: l.radius })).map(({ p, r }) => polygon(g, blAt(p), p, r));
}

/** Vielecke als ein SVG-Pfad (auch für Path2D); überlappende Vielecke gelten zusammen als eine Fläche */
export const sightPath = (polys: SightPolygon[], fx: (x: number) => number = (x) => x, fy: (y: number) => number = (y) => y): string =>
  polys.map((p) => `M${p.map(([x, y]) => `${+fx(x).toFixed(3)} ${+fy(y).toFixed(3)}`).join('L')}Z`).join('');

// ---------------------------------------------------------------- Erkundetes in Teilfeldern

/** Teilfelder je Feld und Richtung */
export const FOG_SUB = 8;
/**
 * Nur teilweise erkundete Felder: Feldnummer → 8 × 8 Teilfelder (ein Byte je Zeile). Felder ohne Eintrag sind ganz
 * offen oder ganz verdeckt, wie es der Nebel sagt; Karten von früher haben keine Einträge und sehen aus wie bisher.
 */
export type FogDetail = Map<number, Uint8Array>;

export function encodeFogDetail(d: FogDetail): string {
  let bin = '';
  for (const [n, rows] of [...d].sort((a, b) => a[0] - b[0])) bin += String.fromCharCode(n & 255, (n >> 8) & 255, ...rows);
  return bin && btoa(bin);
}
export function decodeFogDetail(s: string): FogDetail {
  const out: FogDetail = new Map();
  let bin = '';
  try {
    bin = atob(s);
  } catch {
    return out;
  }
  for (let k = 0; k + 10 <= bin.length; k += 10) out.set(bin.charCodeAt(k) | (bin.charCodeAt(k + 1) << 8), Uint8Array.from({ length: FOG_SUB }, (_, r) => bin.charCodeAt(k + 2 + r)));
  return out;
}

/** Vielecke auf Teilfelder rastern (Mitte des Teilfelds zählt) */
function raster(g: MapGrid, polys: SightPolygon[]): Uint8Array {
  const W = g.cols * FOG_SUB, H = g.rows * FOG_SUB;
  const out = new Uint8Array(W * H);
  for (const poly of polys) {
    const rows = new Map<number, number[]>();
    poly.forEach(([x1, y1], n) => {
      const [x2, y2] = poly[(n + 1) % poly.length];
      if (y1 === y2) return;
      const lo = Math.min(y1, y2) * FOG_SUB - 0.5, hi = Math.max(y1, y2) * FOG_SUB - 0.5;
      for (let r = Math.max(0, Math.ceil(lo)); r < Math.min(H, hi); r++) {
        const x = x1 + (((r + 0.5) / FOG_SUB - y1) / (y2 - y1)) * (x2 - x1);
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r)!.push(x * FOG_SUB - 0.5);
      }
    });
    for (const [r, xs] of rows) {
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) out.fill(1, r * W + Math.max(0, Math.ceil(xs[k])), r * W + Math.max(0, Math.min(W, Math.ceil(xs[k + 1]))));
    }
  }
  return out;
}

/** Sichtbereich in Teilfeldern (cols × 8 breit, rows × 8 hoch) */
export function areaMask(g: MapGrid, area: SightArea): Uint8Array {
  const out = raster(g, area.near);
  if (area.far.length && area.lit.length) {
    const far = raster(g, area.far), lit = raster(g, area.lit);
    for (let i = 0; i < out.length; i++) if (far[i] && lit[i]) out[i] = 1;
  }
  return out;
}

/** Erkundete Teilfelder aus Nebel und Teilfeld-Einträgen (1 = erkundet) */
export function exploredMask(g: MapGrid, cells: boolean[], detail: FogDetail): Uint8Array {
  const W = g.cols * FOG_SUB;
  const out = new Uint8Array(W * g.rows * FOG_SUB);
  for (let n = 0; n < g.cols * g.rows; n++) {
    const part = detail.get(n);
    if (!part && !cells[n]) continue;
    const x = (n % g.cols) * FOG_SUB, y = Math.floor(n / g.cols) * FOG_SUB;
    for (let r = 0; r < FOG_SUB; r++)
      if (!part) out.fill(1, (y + r) * W + x, (y + r) * W + x + FOG_SUB);
      else for (let c = 0; c < FOG_SUB; c++) if ((part[r] >> c) & 1) out[(y + r) * W + x + c] = 1;
  }
  return out;
}

/** Gesehenes zum Erkundeten hinzufügen; ändert `cells` und `detail`, Ergebnis: hat sich etwas geändert? */
export function addExplored(g: MapGrid, cells: boolean[], detail: FogDetail, area: SightArea, visible: boolean[]): boolean {
  const mask = areaMask(g, area);
  const W = g.cols * FOG_SUB;
  let changed = false;
  for (let n = 0; n < g.cols * g.rows; n++) {
    const old = detail.get(n);
    if (cells[n] && !old) continue;
    const x = (n % g.cols) * FOG_SUB, y = Math.floor(n / g.cols) * FOG_SUB;
    const next = new Uint8Array(FOG_SUB);
    let any = false, full = true, differs = false;
    for (let r = 0; r < FOG_SUB; r++) {
      let byte = old?.[r] ?? 0;
      for (let c = 0; c < FOG_SUB; c++) if (mask[(y + r) * W + x + c]) byte |= 1 << c;
      next[r] = byte;
      any ||= byte > 0;
      full &&= byte === 255;
      differs ||= byte !== (old?.[r] ?? 0);
    }
    const open = cells[n] || visible[n] || full;
    if (!open && !any) continue;
    if (!differs && open === !!cells[n]) continue;
    changed = true;
    cells[n] = open;
    if (full) detail.delete(n);
    else detail.set(n, next);
  }
  return changed;
}
