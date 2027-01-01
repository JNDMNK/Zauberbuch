import type { MapGrid, MapWall } from './maps';
import { METERS_PER_CELL, blocksSight } from './maps';
import type { Daylight } from './daylight';
import { perHeight, type Relief } from './relief';
import type { Veil } from './mapZones';

/**
 * Sicht auf Karten (SRD 5.1): helles und dämmriges Licht → sichtbar, soweit die Sichtlinie reicht; Dunkelheit → nur mit
 * Dunkelsicht (Reichweite) oder in beleuchteten Bereichen. Mauern und geschlossene Türen blockieren die Sicht,
 * Fenster und offene Türen nicht. Ergebnis: je Feld sichtbar ja/nein.
 */
export const LIGHTING_LEVELS = ['bright', 'dim', 'dark'] as const;
export type Lighting = (typeof LIGHTING_LEVELS)[number];

export interface Viewer {
  x: number;
  y: number;
  /** Dunkelsicht in Metern (0 = keine) */
  darkvision: number;
}
export interface LightSource {
  x: number;
  y: number;
  /** helles Licht in Metern; dämmriges Licht reicht noch einmal so weit */
  bright: number;
}

const MAX_RANGE_CELLS = 120;

type P = { x: number; y: number };

/** Strecken-Schnitt (ohne Endpunkte des Sichtstrahls) */
function crosses(a: P, b: P, c: P, d: P) {
  const d1x = b.x - a.x;
  const d1y = b.y - a.y;
  const d2x = d.x - c.x;
  const d2y = d.y - c.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-12) return false;
  const t = ((c.x - a.x) * d2y - (c.y - a.y) * d2x) / den;
  const u = ((c.x - a.x) * d1y - (c.y - a.y) * d1x) / den;
  return t > 1e-6 && t < 1 - 1e-6 && u >= -1e-9 && u <= 1 + 1e-9;
}

/** Sichtblockierende Strecken in Rasterkoordinaten (Felder), nach Feldern einsortiert */
export function blockerIndex(g: MapGrid, walls: MapWall[]) {
  const segs = walls
    .filter(blocksSight)
    .map((w) => ({ a: toCell(g, w.x1, w.y1), b: toCell(g, w.x2, w.y2) }));
  const buckets = new Map<number, number[]>();
  segs.forEach((s, i) => {
    const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    const steps = Math.max(1, Math.ceil(len * 4));
    const seen = new Set<number>();
    for (let k = 0; k <= steps; k++) {
      const x = s.a.x + ((s.b.x - s.a.x) * k) / steps;
      const y = s.a.y + ((s.b.y - s.a.y) * k) / steps;
      // großzügig einsortieren: der Sichtstrahl wird nur alle halbe Felder abgetastet und kann eine Feldecke überspringen
      for (const [dx, dy] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]]) {
        const key = Math.floor(y + dy) * 100000 + Math.floor(x + dx);
        if (seen.has(key)) continue;
        seen.add(key);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(i);
      }
    }
  });
  return { segs, buckets };
}
type Index = ReturnType<typeof blockerIndex>;

/** Punkt (Bild-Anteile) → Rasterkoordinaten (in Feldern, 0 = erste Feldkante) */
export function toCell(g: MapGrid, x: number, y: number): P {
  return { x: (x - g.gridX0) / g.cell, y: (y * g.aspect - g.gridY0) / g.cell };
}

/** Freie Sichtlinie zwischen zwei Punkten (Rasterkoordinaten)? */
export function lineOfSight(idx: Index, a: P, b: P): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(len * 2));
  const tested = new Set<number>();
  for (let k = 0; k <= steps; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps;
    const y = a.y + ((b.y - a.y) * k) / steps;
    const list = idx.buckets.get(Math.floor(y) * 100000 + Math.floor(x));
    if (!list) continue;
    for (const i of list) {
      if (tested.has(i)) continue;
      tested.add(i);
      const s = idx.segs[i];
      if (crosses(a, b, s.a, s.b)) return false;
    }
  }
  return true;
}

/**
 * Punkte jenseits schräger Mauern: Teilt eine Schräge das Feld, liegt seine Mitte nur auf einer Seite. Von der anderen
 * Seite aus soll das angeschnittene Stück trotzdem zu sehen sein. Gerade Mauern liegen auf den Feldkanten und zählen nicht.
 */
function beyondSlants(idx: Index, i: number, j: number): P[] {
  const out: P[] = [];
  const c = { x: i + 0.5, y: j + 0.5 };
  for (const n of idx.buckets.get(j * 100000 + i) ?? []) {
    const { a, b } = idx.segs[n];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    if (Math.abs(dx) < 0.05 || Math.abs(dy) < 0.05) continue;
    const u = ((c.x - a.x) * dx + (c.y - a.y) * dy) / l2;
    if (u < 0 || u > 1) continue;
    const len = Math.sqrt(l2);
    const d = ((c.x - a.x) * dy - (c.y - a.y) * dx) / len;
    const k = (d + (d >= 0 ? 0.15 : -0.15)) / len;
    const p = { x: c.x - dy * k, y: c.y + dx * k };
    if (Math.floor(p.x) === i && Math.floor(p.y) === j) out.push(p);
  }
  return out;
}

/** Sichtbare Felder für eine Gruppe von Betrachtern; `day` = Tageslicht in Räumen (daylight.ts), sonst gilt `lighting` überall; `relief` = Höhenstufen (relief.ts); `veil` = Nebelwolken und Dunkelheit (mapZones.ts) */
export function computeVisibility(g: MapGrid, walls: MapWall[], lighting: Lighting, viewers: Viewer[], lights: LightSource[], day: Daylight | null = null, relief: Relief | null = null, veil: Veil | null = null): boolean[] {
  const out = new Array<boolean>(g.cols * g.rows).fill(false);
  if (viewers.length === 0) return out;
  const idxAt = perHeight(g, walls, relief, (w) => blockerIndex(g, w));
  // Nebel hält nur Blicke auf, nicht das Licht
  const eyeAt = veil ? perHeight(g, [...walls, ...veil.walls], relief, (w) => blockerIndex(g, w)) : idxAt;
  const vs = viewers.map((v) => ({ p: toCell(g, v.x, v.y), dv: v.darkvision / METERS_PER_CELL }));
  const blind = (p: P) => !!veil?.cells.has(Math.floor(p.y) * g.cols + Math.floor(p.x));
  const ls = lights.filter((l) => l.bright > 0).map((l) => ({ p: toCell(g, l.x, l.y), r: (l.bright * 2) / METERS_PER_CELL }));
  // Beleuchtung je Feld (nur nötig, wo es dunkel sein kann)
  const canBeDark = lighting === 'dark' || !!day;
  const litCache = new Map<number, boolean>();
  const lit = (c: P) => (!!day && day.at(c) !== 'dark') || ls.some((l) => Math.hypot(c.x - l.p.x, c.y - l.p.y) <= l.r + 0.5 && lineOfSight(idxAt(l.p), l.p, c));
  const litCentre = (i: number, c: P) => {
    if (!litCache.has(i)) litCache.set(i, lit(c));
    return litCache.get(i)!;
  };
  const slantCache = new Map<number, P[]>();
  for (const v of vs) {
    const idx = eyeAt(v.p);
    const range = blind(v.p) ? 0 : lighting === 'dark' && !day ? Math.max(v.dv, ...ls.map((l) => Math.hypot(l.p.x - v.p.x, l.p.y - v.p.y) + l.r)) : MAX_RANGE_CELLS;
    const r = Math.min(MAX_RANGE_CELLS, Math.ceil(range) + 1);
    const i0 = Math.max(0, Math.floor(v.p.x - r));
    const i1 = Math.min(g.cols - 1, Math.ceil(v.p.x + r));
    const j0 = Math.max(0, Math.floor(v.p.y - r));
    const j1 = Math.min(g.rows - 1, Math.ceil(v.p.y + r));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const idxCell = j * g.cols + i;
        if (out[idxCell]) continue;
        const c = { x: i + 0.5, y: j + 0.5 };
        const dist = Math.hypot(c.x - v.p.x, c.y - v.p.y);
        if (dist > r) continue;
        // eigenes Feld immer sichtbar
        if (dist < 0.75) {
          out[idxCell] = true;
          continue;
        }
        if (veil && (veil.cells.has(idxCell) || blind(v.p))) continue;
        const needsLight = canBeDark && dist > v.dv + 0.5;
        if ((!needsLight || litCentre(idxCell, c)) && lineOfSight(idx, v.p, c)) {
          out[idxCell] = true;
          continue;
        }
        if (!slantCache.has(idxCell)) slantCache.set(idxCell, beyondSlants(idx, i, j));
        if (slantCache.get(idxCell)!.some((q) => (!needsLight || lit(q)) && lineOfSight(idx, v.p, q))) out[idxCell] = true;
      }
  }
  return out;
}

/** Dunkelsicht aus dem Bogen: eigenes Feld, sonst „Dunkelsicht 18 m / 60 ft“ in Sinne bzw. Volksmerkmalen */
export function darkvisionFromText(...texts: string[]): number {
  const text = texts.join('\n');
  const m = /(dunkelsicht|darkvision|überlegene dunkelsicht|superior darkvision)[^\d\n]{0,30}(\d{1,3}(?:[.,]\d)?)\s*(m\b|meter|ft|feet|fuß)/i.exec(text);
  if (m) {
    const n = Number(m[2].replace(',', '.'));
    return /ft|feet|fuß/i.test(m[3]) ? Math.round(n * 0.3) : n;
  }
  return /dunkelsicht|darkvision/i.test(text) ? 18 : 0;
}
