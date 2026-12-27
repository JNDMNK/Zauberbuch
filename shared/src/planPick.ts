import { edgeAlong, edgeNear, floorAtPoint, holeWidth, lineNear, onLine, openingKeys, openings, paintAt, parseEdge, setEdges, styleOf, type Floor, type MapPlan, type OpeningKind, type PlanLine, type WallStyle } from './mapPlan';
import { OUTSIDE, type Rooms } from './daylight';
import { arcEdges, arcNear, arcPoints } from './rounds';
import type { WallSpot } from './openings';
import type { PlanRect } from './planPiece';

/**
 * „Auswählen“ im Karten-Editor: findet unter einem Punkt die Tür, das Mauerstück oder den Raum und ändert sie als Ganzes.
 * Gemerkt wird nur der Punkt, nicht das Element: So stimmt die Auswahl auch nach Umbauen und Rückgängig noch.
 */
type XY = { x: number; y: number };
export type PickSeg = [XY, XY];

const segDistance = ([a, b]: PickSeg, q: XY) => {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len)) : 0;
  return Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y);
};
const edgeSeg = (key: string, n = 1): PickSeg => {
  const e = parseEdge(key);
  return [{ x: e.i, y: e.j }, e.dir === 'h' ? { x: e.i + n, y: e.j } : { x: e.i, y: e.j + n }];
};

export interface PickedOpening {
  /** Kennung auf der fertigen Karte, wie in `plan.locked` */
  id: string;
  kind: OpeningKind;
  /** Breite in Feldern */
  n: number;
  seg: PickSeg;
  mid: XY;
  spot: WallSpot;
}
/** nächste Tür, nächstes Tor oder Fenster bis zu diesem Abstand */
export function openingNear(p: MapPlan, q: XY, max: number): PickedOpening | null {
  const list: PickedOpening[] = openings(p).map((o) => {
    const seg = edgeSeg(o.key, o.n), mid = { x: (seg[0].x + seg[1].x) / 2, y: (seg[0].y + seg[1].y) / 2 };
    return { id: `plan-${o.key}`, kind: o.kind, n: o.n, seg, mid, spot: { key: o.key, at: 0 } };
  });
  for (const line of p.lines)
    for (const h of line.holes) {
      const half = holeWidth(h) / 2;
      list.push({ id: `plan-l${line.x1}.${line.y1}.${line.x2}.${line.y2}-h${Math.round(h.at * 100)}`, kind: h.kind, n: holeWidth(h), seg: [onLine(line, h.at - half), onLine(line, h.at + half)], mid: onLine(line, h.at), spot: { line, at: h.at } });
    }
  let best: PickedOpening | null = null, d = max;
  for (const o of list) {
    const far = segDistance(o.seg, q);
    if (far <= d) (best = o), (d = far);
  }
  return best;
}
/** aus der Öffnung wieder Mauer machen */
export const closeOpening = (p: MapPlan, o: PickedOpening): MapPlan =>
  o.spot.line
    ? { ...p, lines: p.lines.map((l) => (l === o.spot.line ? { ...l, holes: l.holes.filter((h) => h.at !== o.spot.at) } : l)) }
    : setEdges(p, openingKeys({ key: o.spot.key!, n: o.n }), 'wall');

export interface PickedWall {
  /** gerade Mauer oder runde Ecke: alle Kanten samt Türen darin */
  keys: string[];
  /** schräge Mauer */
  line: PlanLine | null;
  segs: PickSeg[];
  style: WallStyle;
  /** Stelle für eine neue Tür; null in einer runden Ecke */
  spot: WallSpot | null;
}
/** Mauerstück am Punkt: eine runde Ecke, eine schräge Mauer oder die gerade Mauer bis zu den nächsten Ecken und Abzweigungen */
export function wallNear(p: MapPlan, q: XY, max: number): PickedWall | null {
  const bend = arcNear(p, q, max);
  if (bend) {
    const pts = arcPoints(bend), keys = arcEdges(bend).filter((k) => p.edges[k]);
    return { keys, line: null, segs: pts.slice(1).map((b, n) => [pts[n], b]), style: styleOf(p, keys[0]), spot: null };
  }
  const key = edgeNear(p, q.x, q.y, max, true);
  if (!key) {
    const s = lineNear(p, q.x, q.y, max);
    return s && { keys: [], line: s.line, segs: [[{ x: s.line.x1, y: s.line.y1 }, { x: s.line.x2, y: s.line.y2 }]], style: s.line.style ?? 'stone', spot: { line: s.line, at: s.at } };
  }
  const h = parseEdge(key).dir === 'h';
  /** Ecke oder Abzweigung am Anfang dieser Kante */
  const joint = (k: string) => {
    const { i: x, j: y } = parseEdge(k);
    return !!(h ? p.edges[`v${x},${y - 1}`] || p.edges[`v${x},${y}`] : p.edges[`h${x - 1},${y}`] || p.edges[`h${x},${y}`]) || p.lines.some((l) => (l.x1 === x && l.y1 === y) || (l.x2 === x && l.y2 === y));
  };
  let first = key, n = 1;
  while (!joint(first) && p.edges[edgeAlong(first, -1)]) (first = edgeAlong(first, -1)), n++;
  while (!joint(edgeAlong(first, n)) && p.edges[edgeAlong(first, n)]) n++;
  return { keys: Array.from({ length: n }, (_, k) => edgeAlong(first, k)), line: null, segs: [edgeSeg(first, n)], style: styleOf(p, key), spot: { key, at: 0 } };
}
/** Mauerart ändern, Türen und Fenster bleiben */
export function restyleEdges(p: MapPlan, keys: string[], style: WallStyle): MapPlan {
  const styles = { ...p.styles };
  for (const k of keys) {
    if (!p.edges[k]) continue;
    if (style === 'stone') delete styles[k];
    else styles[k] = style;
  }
  return { ...p, styles };
}
export const restyleWall = (p: MapPlan, w: PickedWall, style: WallStyle): MapPlan => (w.line ? { ...p, lines: p.lines.map((l) => (l === w.line ? { ...l, style } : l)) } : restyleEdges(p, w.keys, style));

// ---------------------------------------------------------------- Räume

/** Punkte, mit denen ein Feld (auch ein schräg geteiltes) seinem Raum zugeordnet wird */
const PROBES: XY[] = [{ x: 0.5, y: 0.12 }, { x: 0.88, y: 0.5 }, { x: 0.5, y: 0.88 }, { x: 0.12, y: 0.5 }];
const spotsOf = (p: MapPlan, rooms: Rooms, room: number): XY[] => {
  const out: XY[] = [];
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++)
      if (!rooms.split(i, j)) rooms.cells[j * p.cols + i] === room && out.push({ x: i + 0.5, y: j + 0.5 });
      else for (const c of PROBES) rooms.at({ x: i + c.x, y: j + c.y }) === room && out.push({ x: i + c.x, y: j + c.y });
  return out;
};
/** Boden des ganzen Raums, an schrägen und runden Wänden nur bis zur Mauer */
export const paintRoom = (p: MapPlan, rooms: Rooms, room: number, f: Floor): MapPlan => spotsOf(p, rooms, room).reduce((q, c) => paintAt(q, c.x, c.y, f), p);

const most = <T,>(list: T[]): T | null => {
  const count = new Map<T, number>();
  for (const x of list) count.set(x, (count.get(x) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
export interface PickedRoom {
  id: number;
  floor: Floor;
  style: WallStyle;
  /** Kanten und schräge Mauern rundherum */
  keys: string[];
  lines: PlanLine[];
  /** kleinstes Rechteck, in dem der Raum liegt */
  rect: PlanRect;
}
/** umschlossener Raum am Punkt; null = draußen */
export function roomNear(p: MapPlan, rooms: Rooms, q: XY): PickedRoom | null {
  const id = rooms.at(q);
  if (id === OUTSIDE) return null;
  const spots = spotsOf(p, rooms, id), on = (x: number, y: number) => rooms.at({ x, y }) === id;
  const keys = Object.keys(p.edges).filter((k) => {
    const e = parseEdge(k);
    return e.dir === 'h' ? on(e.i + 0.5, e.j - 0.12) || on(e.i + 0.5, e.j + 0.12) : on(e.i - 0.12, e.j + 0.5) || on(e.i + 0.12, e.j + 0.5);
  });
  const lines = p.lines.filter((l) => {
    const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1), nx = (-(l.y2 - l.y1) / len) * 0.12, ny = ((l.x2 - l.x1) / len) * 0.12, m = onLine(l, len / 2);
    return on(m.x + nx, m.y + ny) || on(m.x - nx, m.y - ny);
  });
  const xs = spots.map((c) => Math.floor(c.x)), ys = spots.map((c) => Math.floor(c.y));
  const i = Math.min(...xs), j = Math.min(...ys);
  return {
    id, keys, lines,
    floor: most(spots.map((c) => floorAtPoint(p, c.x, c.y))) ?? '.',
    style: most([...keys.map((k) => styleOf(p, k)), ...lines.map((l) => l.style ?? 'stone')]) ?? 'stone',
    rect: { i, j, w: Math.max(...xs) - i + 1, h: Math.max(...ys) - j + 1 },
  };
}
export const restyleRoom = (p: MapPlan, r: PickedRoom, style: WallStyle): MapPlan => restyleEdges({ ...p, lines: p.lines.map((l) => (r.lines.includes(l) ? { ...l, style } : l)) }, r.keys, style);
