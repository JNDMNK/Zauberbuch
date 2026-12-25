import type { MapGrid, MapWall } from './maps';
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
}
/** Relief einer Karte, null = alles flach */
export const reliefOf = (m: Relief): Relief | null => (/[1-9]/.test(m.heights) ? { heights: m.heights, ramps: m.ramps } : null);

type P = { x: number; y: number };
const levelAt = (g: MapGrid, r: Relief, i: number, j: number) => (i < 0 || j < 0 || i >= g.cols || j >= g.rows ? NaN : parseInt(r.heights[j * g.cols + i], 10));

/** Stufe an einem Punkt (Rasterkoordinaten); auf einer Kante oder Kreuzung (Mitte großer Figuren) die höchste */
export function heightAt(g: MapGrid, r: Relief | null, p: P): number {
  if (!r) return 0;
  const e = 0.01;
  let best = 0;
  for (const [dx, dy] of [[-e, -e], [e, -e], [-e, e], [e, e]]) best = Math.max(best, levelAt(g, r, Math.floor(p.x + dx), Math.floor(p.y + dy)) || 0);
  return best;
}

/** Kanten zwischen verschieden hohen Feldern, für die `want` gilt, als Mauern (aneinanderliegende zusammengefasst) */
function cliffs(g: MapGrid, r: Relief, want: (low: number, high: number, key: string) => boolean): MapWall[] {
  const out: MapWall[] = [];
  const is = (dir: 'h' | 'v', i: number, j: number) => {
    const a = levelAt(g, r, i, j), b = dir === 'h' ? levelAt(g, r, i, j - 1) : levelAt(g, r, i - 1, j);
    return a !== b && !Number.isNaN(a) && !Number.isNaN(b) && want(Math.min(a, b), Math.max(a, b), `${dir}${i},${j}`);
  };
  const push = (x1: number, y1: number, x2: number, y2: number) => {
    const X = (x: number) => g.gridX0 + x * g.cell, Y = (y: number) => (g.gridY0 + y * g.cell) / g.aspect;
    out.push({ id: `cliff-${out.length}`, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), kind: 'wall', open: false, locked: false, secret: false, gate: false });
  };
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
