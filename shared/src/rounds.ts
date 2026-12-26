import { floorAt, levelOf, type Floor, type MapPlan } from './mapPlan';
import type { CliffArc } from './relief';

/**
 * Runde Ecken im Bauplan. Gespeichert ist nur, an welcher Rasterkreuzung mit welchem Radius gerundet werden soll
 * (`plan.rounds`); Mauern und Höhenstufen bleiben, wie sie sind. Den Bogen rechnen diese Funktionen aus, und zwar nur so
 * groß, wie neben Türen, Abzweigungen und Nachbarecken Platz ist. Alles, was Mauern, Kliffkanten oder Böden liest, geht
 * hierüber, damit Bild, Sicht, Licht und Bewegung zusammenpassen.
 */
export const MAX_ROUND = 8;
type XY = { x: number; y: number };
/** Viertelkreis an der Kreuzung x,y; sx und sy (1 oder -1) zeigen in das Viertel, durch das er läuft */
export interface Arc {
  x: number;
  y: number;
  sx: number;
  sy: number;
  r: number;
}

/** Liegt der Punkt im abgerundeten Zwickel zwischen Ecke und Bogen? */
export function inNook(a: Arc, p: XY): boolean {
  const u = (p.x - a.x) * a.sx, v = (p.y - a.y) * a.sy;
  return u >= 0 && v >= 0 && u <= a.r && v <= a.r && Math.hypot(a.r - u, a.r - v) > a.r;
}
/**
 * Bogen als Streckenzug, vom waagerechten zum senkrechten Schenkel. Er weicht höchstens 0,02 Felder nach innen ab und
 * kommt so keiner Feldmitte nahe; Radien sind Vielfache von 0,5, auch der Kreis selbst trifft dann keine.
 */
export function arcPoints(a: Arc): XY[] {
  // gerade Anzahl, damit jeder Schenkel genau die Hälfte bekommt
  const steps = 2 * Math.ceil(Math.PI / 8 / Math.acos(1 - 0.02 / a.r));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = (k / steps) * (Math.PI / 2);
    if (k === 0) return { x: a.x + a.sx * a.r, y: a.y };
    if (k === steps) return { x: a.x, y: a.y + a.sy * a.r };
    return { x: a.x + a.sx * a.r * (1 - Math.sin(t)), y: a.y + a.sy * a.r * (1 - Math.cos(t)) };
  });
}
/** Felder, die der Zwickel berührt, als Abstände von der Ecke */
function* nookCells(r: number) {
  for (let b = 0; b < r; b++) for (let a = 0; a < r; a++) if (Math.hypot(r - a, r - b) > r) yield [a, b] as const;
}
/** Feld im Abstand a, b von der Ecke */
const cellFrom = (c: Pick<Arc, 'x' | 'y' | 'sx' | 'sy'>, a: number, b: number) => [c.sx > 0 ? c.x + a : c.x - 1 - a, c.sy > 0 ? c.y + b : c.y - 1 - b] as const;

/** zwei Bögen auf derselben Strecke teilen sie sich im Verhältnis ihrer Radien */
function share<T extends Arc>(list: T[]): T[] {
  // immer mit den ursprünglichen Radien, damit die Reihenfolge nichts ausmacht
  const fair = list.map((a) => {
    let r = a.r;
    for (const b of list) {
      const gap = a.y === b.y && a.sx !== b.sx ? (b.x - a.x) * a.sx : 0, drop = a.x === b.x && a.sy !== b.sy ? (b.y - a.y) * a.sy : 0;
      for (const d of [gap, drop]) if (d > 0 && a.r + b.r > d) r = Math.min(r, Math.floor((d * a.r * 2) / (a.r + b.r) + 1e-9) / 2);
    }
    return { ...a, r };
  });
  return fair.filter((a) => a.r >= 0.5);
}

const nodes = (p: MapPlan) => Object.entries(p.rounds ?? {}).map(([k, r]) => [...k.split(',').map(Number), r] as [number, number, number]);
const memo = <T>(make: (p: MapPlan) => T) => {
  const known = new WeakMap<MapPlan, T>();
  return (p: MapPlan): T => {
    if (!known.has(p)) known.set(p, make(p));
    return known.get(p)!;
  };
};

const NONE: never[] = [];
/** gerundete Mauerecken: genau zwei gerade Mauern treffen sich im rechten Winkel */
export const wallArcs: (p: MapPlan) => Arc[] = memo((p) => {
  if (!p.rounds) return NONE;
  const ends = new Set(p.lines.flatMap((l) => [`${l.x1},${l.y1}`, `${l.x2},${l.y2}`]));
  const H = (x: number, y: number) => p.edges[`h${x},${y}`], V = (x: number, y: number) => p.edges[`v${x},${y}`];
  const out: Arc[] = [];
  for (const [x, y, want] of nodes(p)) {
    const left = H(x - 1, y), right = H(x, y), above = V(x, y - 1), below = V(x, y);
    if (!left === !right || !above === !below || ends.has(`${x},${y}`)) continue;
    const c = { x, y, sx: right ? 1 : -1, sy: below ? 1 : -1 };
    // so weit reichen die beiden Mauern ohne Tür, Fenster oder Abzweigung
    const arm = (across: boolean) => {
      for (let n = 0; n < want; ) {
        const [i, j] = cellFrom(c, across ? n : 0, across ? 0 : n);
        if ((across ? H(i, y) : V(x, j)) !== 'wall') return n;
        n++;
        const a = across ? x + c.sx * n : x, b = across ? y : y + c.sy * n;
        if (ends.has(`${a},${b}`) || (across ? V(a, b - 1) || V(a, b) : H(a - 1, b) || H(a, b))) return n;
      }
      return want;
    };
    let r = Math.min(want, arm(true), arm(false));
    // nichts anderes darf im Zwickel stehen
    const free = (k: number) => {
      const a = { ...c, r: k };
      for (let v = 1; v < k; v++)
        for (let u = 1; u < k; u++) {
          const q = { x: x + c.sx * u, y: y + c.sy * v };
          if (inNook(a, q) && (H(q.x - 1, q.y) || H(q.x, q.y) || V(q.x, q.y - 1) || V(q.x, q.y))) return false;
        }
      return !p.lines.some((l) => {
        const n = Math.ceil(Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * 8);
        return Array.from({ length: n + 1 }, (_, m) => m / n).some((t) => inNook(a, { x: l.x1 + (l.x2 - l.x1) * t, y: l.y1 + (l.y2 - l.y1) * t }));
      });
    };
    while (r >= 0.5 && !free(r)) r -= 0.5;
    if (r >= 0.5) out.push({ ...c, r });
  }
  return share(out);
});

/** gerundete Ecken der Höhenstufen: ein Viertel ist höher (oder tiefer) als alle drei anderen */
export const cliffArcs: (p: MapPlan) => CliffArc[] = memo((p) => {
  if (!p.rounds || !p.heights) return NONE;
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < p.cols && j < p.rows;
  const out: CliffArc[] = [];
  for (const [x, y, want] of nodes(p)) {
    if (x < 1 || y < 1 || x >= p.cols || y >= p.rows) continue;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const c = { x, y, sx, sy };
      const from = levelOf(p, ...cellFrom(c, 0, 0));
      const others = [levelOf(p, ...cellFrom(c, -1, 0)), levelOf(p, ...cellFrom(c, 0, -1)), levelOf(p, ...cellFrom(c, -1, -1))];
      const lo = Math.min(...others), hi = Math.max(...others);
      if (from >= lo && from <= hi) continue;
      const to = from > hi ? hi : lo;
      const arm = (across: boolean) => {
        for (let n = 0; n < want; n++) {
          const a = cellFrom(c, across ? n : 0, across ? 0 : n), b = cellFrom(c, across ? n : -1, across ? -1 : n);
          if (!inside(...a) || !inside(...b) || levelOf(p, ...a) !== from || p.ramps[across ? `h${a[0]},${y}` : `v${x},${a[1]}`]) return n;
          if (from > to ? levelOf(p, ...b) > to : levelOf(p, ...b) < to) return n;
        }
        return want;
      };
      let r = Math.min(want, arm(true), arm(false));
      // im Zwickel darf keine weitere Stufe beginnen
      const even = (k: number) => {
        for (const [a, b] of nookCells(k)) if (levelOf(p, ...cellFrom(c, a, b)) !== from) return false;
        return true;
      };
      while (r >= 0.5 && !even(r)) r -= 0.5;
      if (r >= 0.5) out.push({ ...c, r, from, to });
    }
  }
  return share(out);
});

/** Zwickel je Feld mit dem Boden, der dort zu sehen ist: Er gehört zur anderen Seite der Mauer oder des Kliffs */
const nooks = memo((p) => {
  const out = new Map<number, { arc: Arc; floor: Floor }[]>();
  for (const arc of [...wallArcs(p), ...cliffArcs(p)]) {
    const floor = floorAt(p, ...cellFrom(arc, -1, -1));
    for (const [a, b] of nookCells(arc.r)) {
      const [i, j] = cellFrom(arc, a, b), n = j * p.cols + i;
      if (!out.has(n)) out.set(n, []);
      out.get(n)!.push({ arc, floor });
    }
  }
  return out;
});
export const nooksIn = (p: MapPlan, i: number, j: number): { arc: Arc; floor: Floor }[] => (p.rounds ? (nooks(p).get(j * p.cols + i) ?? NONE) : NONE);
export const nookAt = (p: MapPlan, q: XY) => nooksIn(p, Math.floor(q.x), Math.floor(q.y)).find((n) => inNook(n.arc, q)) ?? null;
/** alle Zwickel, zum Zeichnen */
export const allNooks = (p: MapPlan) => [...wallArcs(p), ...cliffArcs(p)].map((arc) => ({ arc, floor: floorAt(p, ...cellFrom(arc, -1, -1)) }));
/** Feld auf der anderen Seite der Ecke */
export const beyond = (a: Arc) => cellFrom(a, -1, -1);

export interface WallPiece<G> {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  group: G;
}
/** Mauerstrecken (aus wallRuns) ohne die Stücke, die ein Bogen ersetzt */
export function trimRuns<G>(p: MapPlan, runs: WallPiece<G>[]): WallPiece<G>[] {
  const arcs = wallArcs(p);
  if (!arcs.length) return runs;
  return runs.flatMap((w) => {
    const flat = w.y1 === w.y2, on = arcs.filter((a) => (flat ? a.y === w.y1 : a.x === w.x1));
    let from = flat ? w.x1 : w.y1, to = flat ? w.x2 : w.y2;
    for (const a of on) {
      const n = flat ? a.x : a.y, s = flat ? a.sx : a.sy;
      // ein Bogen ersetzt immer das Ende einer Mauer, nie ihre Mitte
      if (s > 0 && n <= from && n + a.r > from) from = n + a.r;
      if (s < 0 && n >= to && n - a.r < to) to = n - a.r;
    }
    if (to - from < 1e-6) return [];
    return [flat ? { ...w, x1: from, x2: to } : { ...w, y1: from, y2: to }];
  });
}
/** Bögen als kurze Strecken; jede Hälfte gehört zur Art der Mauer, an die sie anschließt */
export const arcWalls = <G>(p: MapPlan, group: (key: string) => G): WallPiece<G>[] =>
  wallArcs(p).flatMap((a) => {
    const pts = arcPoints(a), [i, j] = cellFrom(a, 0, 0), h = group(`h${i},${a.y}`), v = group(`v${a.x},${j}`);
    return pts.slice(1).map((q, n) => ({ x1: pts[n].x, y1: pts[n].y, x2: q.x, y2: q.y, group: n < (pts.length - 1) / 2 ? h : v }));
  });

// ---------------------------------------------------------------- Bearbeiten

export type RoundKind = 'wall' | 'cliff';
const arcsOf = (p: MapPlan, kind: RoundKind): Arc[] => (kind === 'wall' ? wallArcs(p) : cliffArcs(p));
export function withRounds(p: MapPlan, rounds: Record<string, number>): MapPlan {
  const { rounds: _old, ...rest } = p;
  return Object.keys(rounds).length ? { ...rest, rounds } : rest;
}
/** Ecke runden, r = null macht sie wieder eckig */
export function setRound(p: MapPlan, key: string, r: number | null): MapPlan {
  if ((p.rounds?.[key] ?? null) === r) return p;
  const { [key]: _old, ...rest } = p.rounds ?? {};
  return withRounds(p, r ? { ...rest, [key]: r } : rest);
}
/** Rundungen vergessen, zu denen es keine Ecke mehr gibt; sonst würde eine neue Ecke dort überraschend rund */
export function tidyRounds(p: MapPlan): MapPlan {
  if (!p.rounds) return p;
  const live = new Set([...wallArcs(p), ...cliffArcs(p)].map((a) => `${a.x},${a.y}`));
  const kept = Object.entries(p.rounds).filter(([k]) => live.has(k));
  return kept.length === Object.keys(p.rounds).length ? p : withRounds(p, Object.fromEntries(kept));
}
/** Abstand eines Punkts zum Bogen, nur innerhalb seines Viertels */
export function arcDistance(a: Arc, q: XY): number {
  const u = (q.x - a.x) * a.sx, v = (q.y - a.y) * a.sy;
  return u < -0.2 || v < -0.2 || u > a.r || v > a.r ? Infinity : Math.abs(Math.hypot(a.r - u, a.r - v) - a.r);
}
/** gerundete Mauerecke unter dem Zeiger */
export function arcNear(p: MapPlan, q: XY, max: number, kind: RoundKind = 'wall'): Arc | null {
  const list = arcsOf(p, kind).map((a) => ({ a, d: arcDistance(a, q) })).filter((x) => x.d <= max);
  return list.sort((a, b) => a.d - b.d)[0]?.a ?? null;
}
/** Ecke unter dem Zeiger, die sich mit Radius r runden lässt oder schon rund ist; arcs = so sähe sie aus */
export function cornerNear(p: MapPlan, q: XY, kind: RoundKind, r: number, max = 0.7): { key: string; arcs: Arc[] } | null {
  const look = (key: string) => arcsOf(setRound(p, key, r), kind).filter((a) => `${a.x},${a.y}` === key);
  const near: { key: string; d: number }[] = [];
  for (let y = Math.max(0, Math.ceil(q.y - max)); y <= Math.min(p.rows, q.y + max); y++) for (let x = Math.max(0, Math.ceil(q.x - max)); x <= Math.min(p.cols, q.x + max); x++) near.push({ key: `${x},${y}`, d: Math.hypot(x - q.x, y - q.y) });
  const arc = arcNear(p, q, 0.35, kind);
  if (arc) near.push({ key: `${arc.x},${arc.y}`, d: arcDistance(arc, q) });
  for (const { key, d } of near.sort((a, b) => a.d - b.d)) {
    const arcs = d <= max ? look(key) : [];
    if (arcs.length) return { key, arcs };
  }
  return null;
}
/** Mauerkanten, die der Bogen ganz oder teilweise ersetzt */
export const arcEdges = (a: Arc): string[] =>
  Array.from({ length: Math.ceil(a.r) }, (_, n) => [`h${cellFrom(a, n, 0)[0]},${a.y}`, `v${a.x},${cellFrom(a, 0, n)[1]}`]).flat();
