import type { MapGrid, MapWall } from './maps';
import { arcPoints, inNook, type Arc } from './rounds';
import { blockerIndex, lineOfSight, toCell } from './vision';

/**
 * Höhenstufen einer Karte. Wer schaut, sieht alles, was gleich hoch oder tiefer liegt; sobald der Boden auf dem Weg
 * über die eigene Stufe steigt, endet der Blick an der Kliffkante. Für Lichtquellen gilt dasselbe.
 */
export const MAX_HEIGHT = 6;
/** Aufgänge an einer Kliffkante; climb = Kletterstelle, der Schritt darüber kostet doppelt (SRD 5.1) */
export const RAMP_KINDS = ['ramp', 'stairs', 'climb'] as const;
export type RampKind = (typeof RAMP_KINDS)[number];
export interface Relief {
  /** eine Ziffer je Feld, zeilenweise; „.“ = unbekannt (Spieler: noch nicht erkundet) */
  heights: string;
  /** Aufgänge als Kanten: „h3,4“ = obere, „v3,4“ = linke Kante des Feldes 3,4 */
  ramps: Record<string, RampKind>;
  /** runde Ecken; fehlt = alle eckig */
  arcs?: CliffArc[];
}
/** runde Ecke eines Kliffs: Im Zwickel gilt statt der Stufe `from` die Stufe `to` */
export interface CliffArc extends Arc {
  from: number;
  to: number;
}
/** Relief einer Karte, null = alles flach */
export const reliefOf = (m: Relief): Relief | null => (/[1-9]/.test(m.heights) ? { heights: m.heights, ramps: m.ramps, arcs: m.arcs } : null);

type P = { x: number; y: number };
const levelAt = (g: MapGrid, r: Relief, i: number, j: number) => (i < 0 || j < 0 || i >= g.cols || j >= g.rows ? NaN : parseInt(r.heights[j * g.cols + i], 10));

/** Stufe an einem Punkt (Rasterkoordinaten); auf einer Kante oder Kreuzung (Mitte großer Figuren) die höchste */
export function heightAt(g: MapGrid, r: Relief | null, p: P): number {
  if (!r) return 0;
  const e = 0.01;
  let best = 0;
  for (const [dx, dy] of [[-e, -e], [e, -e], [-e, e], [e, e]]) {
    const q = { x: p.x + dx, y: p.y + dy }, level = levelAt(g, r, Math.floor(q.x), Math.floor(q.y));
    const arc = r.arcs?.length && !Number.isNaN(level) ? r.arcs.find((a) => a.from === level && inNook(a, q)) : undefined;
    best = Math.max(best, (arc ? arc.to : level) || 0);
  }
  return best;
}

export interface BentEdge {
  key: string;
  dir: 'h' | 'v';
  i: number;
  j: number;
  /** Abschnitte von 0 bis 1; after und before = Stufe rechts bzw. unter und links bzw. über der Kante, wo sie ein Zwickel ändert */
  parts: { from: number; to: number; after?: number; before?: number }[];
}
/** Kliffkanten entlang der Schenkel runder Ecken, dort zerlegt, wo ein Bogen auf die Kante trifft */
export function bentEdges(r: Pick<Relief, 'arcs'>): BentEdge[] {
  const spans = new Map<string, { a: number; b: number; after: boolean; to: number }[]>();
  for (const c of r.arcs ?? [])
    for (const dir of ['h', 'v'] as const) {
      const at = dir === 'h' ? c.x : c.y, s = dir === 'h' ? c.sx : c.sy;
      for (let n = 0; n < c.r; n++) {
        const k = s > 0 ? at + n : at - 1 - n, len = Math.min(1, c.r - n), key = dir === 'h' ? `h${k},${c.y}` : `v${c.x},${k}`;
        if (!spans.has(key)) spans.set(key, []);
        spans.get(key)!.push({ a: s > 0 ? 0 : 1 - len, b: s > 0 ? len : 1, after: (dir === 'h' ? c.sy : c.sx) > 0, to: c.to });
      }
    }
  return [...spans].map(([key, list]) => {
    const [i, j] = key.slice(1).split(',').map(Number), stops = [...new Set([0, 1, ...list.flatMap((l) => [l.a, l.b])])].sort((a, b) => a - b);
    const parts = stops.slice(1).map((to, n) => {
      const from = stops[n], on = (after: boolean) => list.find((l) => l.after === after && l.a <= from && l.b >= to)?.to;
      return { from, to, after: on(true), before: on(false) };
    });
    return { key, dir: key[0] as 'h' | 'v', i, j, parts };
  });
}

/** Kanten zwischen verschieden hohen Feldern, für die `want` gilt, als Mauern (aneinanderliegende zusammengefasst) */
function cliffs(g: MapGrid, r: Relief, want: (low: number, high: number, key: string) => boolean): MapWall[] {
  const out: MapWall[] = [];
  const is = (dir: 'h' | 'v', i: number, j: number) => {
    if (beside.has(`${dir}${i},${j}`)) return false;
    const a = levelAt(g, r, i, j), b = dir === 'h' ? levelAt(g, r, i, j - 1) : levelAt(g, r, i - 1, j);
    return a !== b && !Number.isNaN(a) && !Number.isNaN(b) && want(Math.min(a, b), Math.max(a, b), `${dir}${i},${j}`);
  };
  const push = (x1: number, y1: number, x2: number, y2: number) => {
    const X = (x: number) => g.gridX0 + x * g.cell, Y = (y: number) => (g.gridY0 + y * g.cell) / g.aspect;
    out.push({ id: `cliff-${out.length}`, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), kind: 'wall', open: false, locked: false, secret: false, gate: false });
  };
  // Kanten neben einer runden Ecke einzeln: Dort gilt auf einer Seite schon die Stufe aus dem Zwickel
  const beside = new Set<string>();
  for (const e of bentEdges(r)) {
    beside.add(e.key);
    const a = levelAt(g, r, e.i, e.j), b = e.dir === 'h' ? levelAt(g, r, e.i, e.j - 1) : levelAt(g, r, e.i - 1, e.j);
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    for (const { from, to, after, before } of e.parts) {
      const x = after ?? a, y = before ?? b;
      if (x === y || !want(Math.min(x, y), Math.max(x, y), e.key)) continue;
      if (e.dir === 'h') push(e.i + from, e.j, e.i + to, e.j);
      else push(e.i, e.j + from, e.i, e.j + to);
    }
  }
  for (let j = 1; j < g.rows; j++)
    for (let i = 0; i < g.cols; i++) {
      const s = i;
      while (i < g.cols && is('h', i, j)) i++;
      if (i > s) push(s, j, i, j);
    }
  for (let i = 1; i < g.cols; i++)
    for (let j = 0; j < g.rows; j++) {
      const s = j;
      while (j < g.rows && is('v', i, j)) j++;
      if (j > s) push(i, s, i, j);
    }
  for (const a of r.arcs ?? []) {
    if (!want(Math.min(a.from, a.to), Math.max(a.from, a.to), '')) continue;
    const pts = arcPoints(a);
    for (let n = 1; n < pts.length; n++) push(pts[n - 1].x, pts[n - 1].y, pts[n].x, pts[n].y);
  }
  return out;
}

/** Mauern samt der Kliffkanten, die den Blick von `height` aus aufhalten */
export const sightWalls = (g: MapGrid, walls: MapWall[], r: Relief | null, height: number): MapWall[] => (r ? [...walls, ...cliffs(g, r, (low, high) => low <= height && height < high)] : walls);

/** Mauern samt aller Kliffkanten ohne Aufgang: Hier geht es zu Fuß weder hinauf noch hinunter */
export function stepWalls(g: MapGrid, walls: MapWall[], r: Relief | null): MapWall[] {
  if (!r) return walls;
  return [...walls, ...cliffs(g, r, (_low, _high, key) => !Object.hasOwn(r.ramps, key))];
}

/** Führt der Schritt zwischen zwei Feldern (linke obere Ecke der Figur) über eine Kletterstelle? */
export function climbs(r: Relief, size: number): (i: number, j: number, di: number, dj: number) => boolean {
  if (!Object.values(r.ramps).includes('climb')) return () => false;
  return (i, j, di, dj) => {
    for (let k = 0; k < size; k++) {
      if (di && r.ramps[`v${di > 0 ? i + size : i},${j + k}`] === 'climb') return true;
      if (dj && r.ramps[`h${i + k},${dj > 0 ? j + size : j}`] === 'climb') return true;
    }
    return false;
  };
}

/** Etwas je Höhenstufe berechnen und merken (Hindernisse sehen von jeder Stufe anders aus) */
export function perHeight<T>(g: MapGrid, walls: MapWall[], r: Relief | null, make: (walls: MapWall[]) => T): (p: P) => T {
  const known = new Map<number, T>();
  return (p) => {
    const h = heightAt(g, r, p);
    if (!known.has(h)) known.set(h, make(sightWalls(g, walls, r, h)));
    return known.get(h)!;
  };
}

/** Passt eine große Figur hier hin, ohne dass eine Kliffkante unter ihr verläuft? */
export function levelGround(g: MapGrid, r: Relief, size: number): (i: number, j: number) => boolean {
  if (size === 1) return () => true;
  const idx = blockerIndex(g, stepWalls(g, [], r));
  return (i, j) => {
    for (let dj = 0; dj < size; dj++)
      for (let di = 0; di < size; di++) {
        const c = { x: i + di + 0.5, y: j + dj + 0.5 };
        if (di + 1 < size && !lineOfSight(idx, c, { x: c.x + 1, y: c.y })) return false;
        if (dj + 1 < size && !lineOfSight(idx, c, { x: c.x, y: c.y + 1 })) return false;
      }
    return true;
  };
}

/** Stufe einer Figur (Bildanteile) */
export const tokenHeight = (g: MapGrid, r: Relief | null, t: P): number => heightAt(g, r, toCell(g, t.x, t.y));
