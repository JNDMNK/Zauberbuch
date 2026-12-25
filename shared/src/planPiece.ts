import { z } from 'zod';
import { cliffAt, floorAt, lineLength, newThingId, parseEdge, planPieceSchema, sameSeg, samplePlans, sizeOf, tidyPlan, type Floor, type MapPlan, type PlanLine } from './mapPlan';

/**
 * Stücke eines Bauplans: ausschneiden, drehen, einsetzen. Ein Stück ist selbst ein (kleiner) Bauplan und nimmt alles mit,
 * was ganz im gewählten Rechteck liegt. Leerer Fels („.“) ist darin durchsichtig, dort bleibt die Karte, wie sie ist.
 */
export type PlanRect = { i: number; j: number; w: number; h: number };
type Seg = { x1: number; y1: number; x2: number; y2: number };

/** Größe der gemeinsamen Sammlung von Raumvorlagen */
export const ROOM_MAX_COUNT = 200;
export const PIECE_MAX_THINGS = 500;
export const PIECE_MAX_LINES = 300;
export const roomTemplateSchema = z.object({ name: z.string().trim().min(1).max(60), plan: planPieceSchema });
export const roomRenameSchema = roomTemplateSchema.pick({ name: true });
export type RoomTemplate = z.output<typeof roomTemplateSchema>;
export type RoomTemplateDto = RoomTemplate & { id: string };

const segIn = (l: Seg, r: PlanRect) => Math.min(l.x1, l.x2) >= r.i && Math.max(l.x1, l.x2) <= r.i + r.w && Math.min(l.y1, l.y2) >= r.j && Math.max(l.y1, l.y2) <= r.j + r.h;
const edgeIn = (k: string, r: PlanRect) => {
  const e = parseEdge(k);
  return e.i >= r.i && e.j >= r.j && (e.dir === 'h' ? e.i < r.i + r.w && e.j <= r.j + r.h : e.i <= r.i + r.w && e.j < r.j + r.h);
};
const cellOf = (k: string) => k.split(',').map(Number) as [number, number];
const cellIn = (k: string, r: PlanRect) => {
  const [i, j] = cellOf(k);
  return i >= r.i && j >= r.j && i < r.i + r.w && j < r.j + r.h;
};
const thingsIn = (p: MapPlan, r: PlanRect) =>
  p.things.filter((t) => {
    const s = sizeOf(p, t);
    return t.i >= r.i && t.j >= r.j && t.i + s.w <= r.i + r.w && t.j + s.h <= r.j + r.h;
  });
const shiftSeg = <T extends Seg>(l: T, x: number, y: number): T => ({ ...l, x1: l.x1 + x, y1: l.y1 + y, x2: l.x2 + x, y2: l.y2 + y });
const mapKeys = <V>(o: Record<string, V>, f: (k: string) => string) => Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v]));
const pick = <V>(o: Record<string, V>, f: (k: string, v: V) => boolean) => Object.fromEntries(Object.entries(o).filter(([k, v]) => f(k, v)));

/** Bereich als eigenes Stück, samt den Mauern an seinem Rand */
export function cutPiece(p: MapPlan, r: PlanRect): MapPlan {
  const rows = (s: string) => Array.from({ length: r.h }, (_, j) => s.slice((r.j + j) * p.cols + r.i, (r.j + j) * p.cols + r.i + r.w)).join('');
  const edge = (k: string) => {
    const e = parseEdge(k);
    return `${e.dir}${e.i - r.i},${e.j - r.j}`;
  };
  const heights = p.heights ? rows(p.heights) : '';
  return tidyPlan({
    ...p,
    cols: r.w,
    rows: r.h,
    floor: rows(p.floor),
    heights: /[^0]/.test(heights) ? heights : '',
    edges: mapKeys(pick(p.edges, (k) => edgeIn(k, r)), edge),
    styles: mapKeys(pick(p.styles, (k) => edgeIn(k, r)), edge),
    ramps: mapKeys(pick(p.ramps, (k) => edgeIn(k, r)), edge),
    lines: p.lines.filter((l) => segIn(l, r)).map((l) => shiftSeg(l, -r.i, -r.j)),
    cuts: Object.fromEntries(
      Object.entries(p.cuts).filter(([k, c]) => cellIn(k, r) && segIn(c, r)).map(([k, c]) => {
        const [i, j] = cellOf(k);
        return [`${i - r.i},${j - r.j}`, shiftSeg(c, -r.i, -r.j)];
      }),
    ),
    things: thingsIn(p, r).map((t) => ({ ...t, i: t.i - r.i, j: t.j - r.j })),
  });
}

/** Bereich leeren: Der Boden wird wie die Umgebung, Mauern zu Nachbarräumen bleiben stehen */
export function clearPiece(p: MapPlan, r: PlanRect): MapPlan {
  const ring: number[] = [];
  for (let j = r.j - 1; j <= r.j + r.h; j++)
    for (let i = r.i - 1; i <= r.i + r.w; i++)
      if ((i < r.i || j < r.j || i === r.i + r.w || j === r.j + r.h) && i >= 0 && j >= 0 && i < p.cols && j < p.rows) ring.push(j * p.cols + i);
  const most = (s: string, none: string) => {
    const n = new Map<string, number>();
    for (const c of ring) n.set(s[c], (n.get(s[c]) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? none;
  };
  const ground = most(p.floor, '.') as Floor;
  const fill = (s: string, c: string) => Array.from(s, (x, n) => (cellIn(`${n % p.cols},${Math.floor(n / p.cols)}`, r) ? c : x)).join('');
  const goes = (k: string) => {
    if (!edgeIn(k, r)) return false;
    const e = parseEdge(k);
    const [a, b] = [[e.dir === 'v' ? e.i - 1 : e.i, e.dir === 'h' ? e.j - 1 : e.j], [e.i, e.j]];
    const outside = [a, b].find(([i, j]) => !cellIn(`${i},${j}`, r));
    return !outside || floorAt(p, outside[0], outside[1]) === '.' || floorAt(p, outside[0], outside[1]) === ground;
  };
  const gone = new Set(thingsIn(p, r).map((t) => t.id));
  const heights = p.heights ? fill(p.heights, most(p.heights, '0')) : '';
  const next: MapPlan = {
    ...p,
    floor: fill(p.floor, ground),
    heights: /[^0]/.test(heights) ? heights : '',
    edges: pick(p.edges, (k) => !goes(k)),
    styles: pick(p.styles, (k) => !goes(k)),
    lines: p.lines.filter((l) => !segIn(l, r)),
    cuts: Object.fromEntries(Object.entries(p.cuts).filter(([k, c]) => !(cellIn(k, r) && segIn(c, r))).map(([k, c]) => [k, cellIn(k, r) ? { ...c, b: ground } : c])),
    things: p.things.filter((t) => !gone.has(t.id)),
  };
  return { ...next, ramps: pick(p.ramps, (k) => !!cliffAt(next, k)) };
}

/** Stück um 90 Grad im Uhrzeigersinn drehen */
export function rotatePiece(p: MapPlan): MapPlan {
  const R = p.rows;
  const turn = (s: string) => {
    let out = '';
    for (let j = 0; j < p.cols; j++) for (let i = 0; i < R; i++) out += s[(R - 1 - i) * p.cols + j];
    return out;
  };
  const edge = (k: string) => {
    const e = parseEdge(k);
    return e.dir === 'h' ? `v${R - e.j},${e.i}` : `h${R - 1 - e.j},${e.i}`;
  };
  // Linien laufen immer von links nach rechts; dreht sich die Richtung um, tauschen auch die Seiten
  const seg = (l: Seg) => {
    const q = { x1: R - l.y1, y1: l.x1, x2: R - l.y2, y2: l.x2 };
    return q.x1 < q.x2 ? { ...q, swap: false } : { x1: q.x2, y1: q.y2, x2: q.x1, y2: q.y1, swap: true };
  };
  const floor = turn(p.floor).split('');
  const cuts: MapPlan['cuts'] = {};
  for (const [k, c] of Object.entries(p.cuts)) {
    const [i, j] = cellOf(k);
    const { swap, ...s } = seg(c);
    const ni = R - 1 - j, nj = i;
    cuts[`${ni},${nj}`] = { ...s, b: swap ? floor[nj * R + ni] : c.b };
    if (swap) floor[nj * R + ni] = c.b;
  }
  return {
    ...p,
    cols: R,
    rows: p.cols,
    floor: floor.join(''),
    heights: p.heights ? turn(p.heights) : '',
    edges: mapKeys(p.edges, edge),
    styles: mapKeys(p.styles, edge),
    ramps: mapKeys(p.ramps, edge),
    cuts,
    lines: p.lines.map((l): PlanLine => {
      const { swap, ...s } = seg(l);
      const len = lineLength(l);
      return { ...l, ...s, holes: swap ? l.holes.map((h) => ({ ...h, at: Math.round((len - h.at) * 100) / 100 })).reverse() : l.holes };
    }),
    things: p.things.map((t) => ({ ...t, i: R - t.j - sizeOf(p, t).h, j: t.i, rot: (t.rot + 1) % 4 })),
  };
}

export const pieceFits = (p: MapPlan, piece: MapPlan) => piece.cols <= p.cols && piece.rows <= p.rows;
/** nächste Stelle, an der das Stück ganz auf der Karte liegt */
export const clampPiece = (p: MapPlan, piece: MapPlan, at: { i: number; j: number }) => ({ i: Math.max(0, Math.min(p.cols - piece.cols, at.i)), j: Math.max(0, Math.min(p.rows - piece.rows, at.j)) });

/** Stück einsetzen (muss ganz auf die Karte passen); keepIds beim Verschieben, damit der Inhalt von Truhen mitkommt */
export function pastePiece(p: MapPlan, piece: MapPlan, i0: number, j0: number, keepIds = false): MapPlan {
  const solid = (i: number, j: number) => i >= 0 && j >= 0 && i < piece.cols && j < piece.rows && (floorAt(piece, i, j) !== '.' || (piece.cuts[`${i},${j}`]?.b ?? '.') !== '.');
  const floor = p.floor.split(''), heights = (p.heights || '0'.repeat(p.cols * p.rows)).split('');
  const edges = { ...p.edges }, styles = { ...p.styles };
  // schräge Mauern, die unter dem Stück liegen, verschwinden mit ihm
  const covered = (l: Seg) => segIn(l, { i: i0, j: j0, w: piece.cols, h: piece.rows }) && solid(Math.floor((l.x1 + l.x2) / 2 - i0), Math.floor((l.y1 + l.y2) / 2 - j0));
  const cuts = pick(p.cuts, (_k, c) => !covered(c));
  for (let j = 0; j < piece.rows; j++)
    for (let i = 0; i < piece.cols; i++) {
      if (!solid(i, j)) continue;
      const n = (j0 + j) * p.cols + i0 + i, key = `${i0 + i},${j0 + j}`, cut = piece.cuts[`${i},${j}`];
      const f = floorAt(piece, i, j), under = p.floor[n];
      floor[n] = f === '.' ? under : f;
      heights[n] = piece.heights[j * piece.cols + i] ?? '0';
      if (cut) cuts[key] = { ...shiftSeg(cut, i0, j0), b: cut.b === '.' ? under : cut.b };
      else if (cuts[key]) cuts[key] = { ...cuts[key], b: floor[n] };
    }
  const put = (dir: 'h' | 'v', i: number, j: number) => {
    const from = `${dir}${i},${j}`, to = `${dir}${i0 + i},${j0 + j}`, kind = piece.edges[from];
    const inner = solid(i, j) && (dir === 'h' ? solid(i, j - 1) : solid(i - 1, j));
    if (!kind) {
      if (inner) (delete edges[to], delete styles[to]);
      return;
    }
    // Türen und Fenster in einer gemeinsamen Mauer bleiben
    if (!inner && kind === 'wall' && edges[to] && edges[to] !== 'wall') return;
    edges[to] = kind;
    if (piece.styles[from]) styles[to] = piece.styles[from];
    else delete styles[to];
  };
  for (let j = 0; j <= piece.rows; j++)
    for (let i = 0; i <= piece.cols; i++) {
      if (i < piece.cols) put('h', i, j);
      if (j < piece.rows) put('v', i, j);
    }
  const under = (t: MapPlan['things'][number]) => {
    const s = sizeOf(p, t);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (solid(t.i + x - i0, t.j + y - j0)) return true;
    return false;
  };
  const joined = heights.join('');
  const next: MapPlan = {
    ...p,
    floor: floor.join(''),
    heights: /[^0]/.test(joined) ? joined : '',
    edges,
    styles,
    cuts,
    lines: [...p.lines.filter((l) => !covered(l) && !piece.lines.some((x) => sameSeg(shiftSeg(x, i0, j0), l))), ...piece.lines.map((l) => shiftSeg(l, i0, j0))],
    things: [...p.things.filter((t) => !under(t)), ...piece.things.map((t) => ({ ...t, id: keepIds ? t.id : newThingId(), i: t.i + i0, j: t.j + j0 }))],
    // steht dasselbe eigene Objekt schon auf der Karte, gilt dessen Fassung
    own: { ...piece.own, ...p.own },
  };
  const ramps = { ...p.ramps, ...mapKeys(piece.ramps, (k) => { const e = parseEdge(k); return `${e.dir}${e.i + i0},${e.j + j0}`; }) };
  return { ...next, ramps: pick(ramps, (k) => !!cliffAt(next, k)) };
}

/** mitgelieferte Räume, aus den Beispielkarten geschnitten */
export const BUILT_IN_ROOMS = {
  taproom: () => cutPiece(samplePlans.tavern(), { i: 3, j: 2, w: 10, h: 10 }),
  kitchen: () => cutPiece(samplePlans.tavern(), { i: 13, j: 2, w: 5, h: 4 }),
  bedroom: () => cutPiece(samplePlans.tavern(), { i: 13, j: 6, w: 5, h: 6 }),
  shrine: () => cutPiece(samplePlans.crypt(), { i: 10, j: 4, w: 8, h: 9 }),
  vault: () => cutPiece(samplePlans.crypt(), { i: 20, j: 5, w: 3, h: 7 }),
} satisfies Record<string, () => MapPlan>;
export type BuiltInRoom = keyof typeof BUILT_IN_ROOMS;
