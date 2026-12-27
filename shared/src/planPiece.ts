import { z } from 'zod';
import { skiesWithin } from './roofs';
import { tidyRounds, withRounds } from './rounds';
import { cliffAt, floorAt, keepSpans, leverTargets, openingAt, openingKeys, openings, withSpans, lineLength, mergeMarks, newThingId, parseEdge, planDoors, planPieceSchema, sameSeg, sizeOf, tidyPlan, type Floor, type MapPlan, type PlanLine, type PlanLock } from './mapPlan';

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
export const PIECE_MAX_TRAPS = 100;
export const PIECE_MAX_NOTES = 200;
/** Vorlagen teilen sich alle Dungeon Master, schwarze Bretter und Briefe gehören dagegen zu einer Geschichte */
const withoutStory = ({ letters: _l, links: _k, ways: _w, loot: _i, shift: _s, foes, ...p }: MapPlan): MapPlan => ({ ...p, things: p.things.map(({ board: _b, ...t }) => t), ...(foes && { foes: foes.map((f) => ({ ...f, combatantId: null })) }) });
export const roomTemplateSchema = z.object({ name: z.string().trim().min(1).max(60), plan: planPieceSchema.transform(withoutStory) });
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

type Mark = { x: number; y: number };
const markIn = (m: Mark, r: PlanRect) => m.x >= r.i && m.y >= r.j && m.x < r.i + r.w && m.y < r.j + r.h;
/** Fallen und Notizen gemeinsam ändern; ein fehlendes Feld bleibt weg (die Karte behält dann ihre) */
const marks = (p: MapPlan, f: <T extends Mark>(l: T[]) => T[]): Partial<MapPlan> => ({ ...(p.traps && { traps: f(p.traps) }), ...(p.notes && { notes: f(p.notes) }), ...(p.letters && { letters: f(p.letters) }), ...(p.starts && { starts: f(p.starts) }), ...(p.foes && { foes: f(p.foes) }), ...(p.skies && { skies: f(p.skies) }), ...(p.ways && { ways: f(p.ways) }) });

/** Was ein Hebel schaltet, steht als Kennung darin. Wohin eine Kante, eine schräge Mauer oder ein Licht umzieht; null = gehört nicht dazu */
type Moves = { edge: (k: string) => string | null; seg: (l: Seg) => (Seg & { swap: boolean }) | null; light: (id: string) => string | null };
function moveTarget(id: string, to: Moves): string | null {
  const e = /^plan-([hv]\d+,\d+)$/.exec(id);
  if (e) {
    const k = to.edge(e[1]);
    return k && `plan-${k}`;
  }
  const h = /^plan-l(\d+)\.(\d+)\.(\d+)\.(\d+)-h(\d+)$/.exec(id);
  if (h) {
    const [x1, y1, x2, y2, at] = h.slice(1).map(Number);
    const l = { x1, y1, x2, y2 }, s = to.seg(l);
    return s && `plan-l${s.x1}.${s.y1}.${s.x2}.${s.y2}-h${s.swap ? Math.round(lineLength(l) * 100 - at) : at}`;
  }
  const light = to.light(id.slice(5));
  return light && `plan-${light}`;
}
const rewire = <T extends MapPlan['things'][number]>(t: T, to: Moves): T => (t.lever ? { ...t, lever: { ...t.lever, targets: t.lever.targets.map((x) => moveTarget(x, to)).filter((x) => x !== null) } } : t);
const shiftEdge = (k: string, x: number, y: number) => {
  const e = parseEdge(k);
  return `${e.dir}${e.i + x},${e.j + y}`;
};
/** Vierteldrehung eines R Felder hohen Stücks. Linien laufen immer von links nach rechts; dreht sich die Richtung um, tauschen auch die Seiten */
const turnEdge = (k: string, R: number) => {
  const e = parseEdge(k);
  return e.dir === 'h' ? `v${R - e.j},${e.i}` : `h${R - 1 - e.j},${e.i}`;
};
/** Kennung einer Tür nach der Drehung: Bei einer breiten kann das andere Ende zur ersten Kante werden */
const turnOpening = (p: MapPlan, k: string) => {
  const o = openingAt(p, k), ends = o && openingKeys(o);
  return turnEdge(ends && parseEdge(k).dir === 'v' ? ends[ends.length - 1] : k, p.rows);
};
/** breite Türen, Tore und Fenster mit neuen Kanten; was durch f wegfällt (null), macht sie schmaler */
const moveSpans = (p: MapPlan, f: (k: string) => string | null): Record<string, number> => {
  if (!p.spans) return {};
  const out: Record<string, number> = {};
  for (const o of openings(p)) {
    const keys = o.n > 1 ? openingKeys(o).map(f).filter((k) => k !== null) : [];
    if (keys.length > 1) out[keys.reduce((a, b) => (parseEdge(b).i + parseEdge(b).j < parseEdge(a).i + parseEdge(a).j ? b : a))] = keys.length;
  }
  return out;
};
const turnSeg = (l: Seg, R: number) => {
  const q = { x1: R - l.y1, y1: l.x1, x2: R - l.y2, y2: l.x2 };
  return q.x1 < q.x2 ? { ...q, swap: false } : { x1: q.x2, y1: q.y2, x2: q.x1, y2: q.y1, swap: true };
};

/** Rasterkreuzungen mit runder Ecke umziehen lassen; null = gehört nicht dazu */
const moveRounds = (p: MapPlan, f: (x: number, y: number) => [number, number] | null): Record<string, number> =>
  Object.fromEntries(Object.entries(p.rounds ?? {}).flatMap(([k, r]) => { const at = f(...cellOf(k)); return at ? [[at.join(','), r]] : []; }));

/** Bereich als eigenes Stück, samt den Mauern an seinem Rand */
export const cutPiece = (p: MapPlan, r: PlanRect): MapPlan => frame(p.skies ? { ...p, skies: skiesWithin(p, r) } : p, r, '.');

/** Ausschnitt des Plans; r darf über den Rand hinausragen, dort liegt dann ground */
function frame(p: MapPlan, r: PlanRect, ground: Floor): MapPlan {
  const rows = (s: string, none = '0') => Array.from({ length: r.w * r.h }, (_, n) => {
    const i = r.i + (n % r.w), j = r.j + Math.floor(n / r.w);
    return i < 0 || j < 0 || i >= p.cols || j >= p.rows ? none : s[j * p.cols + i];
  }).join('');
  const edge = (k: string) => shiftEdge(k, -r.i, -r.j);
  // Hebel behalten nur, was mitkommt
  const inside = thingsIn(p, r), ids = new Set(inside.map((t) => t.id));
  const to: Moves = { edge: (k) => (edgeIn(k, r) ? edge(k) : null), seg: (l) => (segIn(l, r) ? { ...shiftSeg(l, -r.i, -r.j), swap: false } : null), light: (id) => (ids.has(id) ? id : null) };
  const heights = p.heights ? rows(p.heights) : '';
  // wohin Treppen führen und was in Truhen liegt, gilt je Karte; beim Verschieben behalten sie ihre Kennung und damit beides
  const { links: _links, loot: _loot, shift: _shift, ...rest } = p;
  return withRounds(tidyPlan(withSpans({
    ...rest,
    cols: r.w,
    rows: r.h,
    // der Schaden durch Lava und Säure gilt je Karte
    hazards: {},
    floor: rows(p.floor, ground),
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
    things: inside.map((t) => rewire({ ...t, i: t.i - r.i, j: t.j - r.j }, to)),
    ...marks(p, (l) => l.filter((m) => markIn(m, r)).map((m) => ({ ...m, x: m.x - r.i, y: m.y - r.j }))),
    ...relock(p, to),
  }, moveSpans(p, to.edge))), moveRounds(p, (x, y) => (x >= r.i && y >= r.j && x <= r.i + r.w && y <= r.j + r.h ? [x - r.i, y - r.j] : null)));
}
/** Schlösser wandern mit ihren Türen */
const relock = (p: MapPlan, to: Moves): Partial<MapPlan> => ({
  ...(p.locked && { locked: p.locked.map((id) => moveTarget(id, to)).filter((x) => x !== null) }),
  ...(p.locks && { locks: moveKeys(p.locks, (id) => moveTarget(id, to)) }),
});
const moveKeys = <T>(r: Record<string, T> = {}, to: (id: string) => string | null): Record<string, T> => Object.fromEntries(Object.entries(r).flatMap(([id, v]) => { const n = to(id); return n === null ? [] : [[n, v]]; }));

/**
 * Karte vergrößern oder zuschneiden: so viele Felder kommen an jeder Seite dazu (negativ = fallen weg). Alles behält seine
 * Kennung; was nicht mehr ganz auf die Karte passt, fällt weg. Neue Felder bekommen den Boden, der am Rand vorherrscht.
 */
export function resizePlan(p: MapPlan, by: { left: number; top: number; right: number; bottom: number }): MapPlan {
  const count = new Map<string, number>();
  for (let n = 0; n < p.floor.length; n++) {
    const i = n % p.cols, j = Math.floor(n / p.cols);
    if (!i || !j || i === p.cols - 1 || j === p.rows - 1) count.set(p.floor[n], (count.get(p.floor[n]) ?? 0) + 1);
  }
  const ground = [...count].sort((a, b) => b[1] - a[1])[0][0] as Floor;
  // genau auf dem rechten oder unteren Rand gehört noch dazu
  const q = { ...p, ...marks(p, (l) => l.map((m) => ({ ...m, x: Math.min(m.x, p.cols - 1e-3), y: Math.min(m.y, p.rows - 1e-3) }))) };
  const next = frame(q, { i: -by.left, j: -by.top, w: p.cols + by.left + by.right, h: p.rows + by.top + by.bottom }, ground);
  return { ...next, hazards: p.hazards, ...(p.links && { links: p.links }), ...(p.loot && { loot: p.loot }), shift: { x: (p.shift?.x ?? 0) + by.left, y: (p.shift?.y ?? 0) + by.top } };
}
/** Kennung einer Tür oder eines Lichts, nachdem der Plan um x und y Felder gerückt ist */
export const shiftPart = (id: string, x: number, y: number) => moveTarget(id, { edge: (k) => shiftEdge(k, x, y), seg: (l) => ({ ...shiftSeg(l, x, y), swap: false }), light: (t) => t })!;

/** Was sich auf der Karte geändert hat (live), seit der Editor den Stand before geöffnet hat, in den bearbeiteten Plan übernehmen */
export function mergeLive(before: MapPlan, edited: MapPlan, live: MapPlan): MapPlan {
  const x = (edited.shift?.x ?? 0) - (before.shift?.x ?? 0), y = (edited.shift?.y ?? 0) - (before.shift?.y ?? 0);
  const merge = <T extends Mark & { id: string }>(a: T[] = [], b: T[] = [], c: T[] = []) => {
    const moved = (l: T[]) => l.map((m) => ({ ...m, x: m.x + x, y: m.y + y }));
    return mergeMarks(moved(a), b, moved(c)).filter((m) => m.x >= 0 && m.y >= 0 && m.x <= edited.cols && m.y <= edited.rows);
  };
  const locks = (p: MapPlan, dx = 0, dy = 0) => (p.locked ?? []).map((id) => ({ id: shiftPart(id, dx, dy) }));
  return {
    ...edited,
    traps: merge(before.traps, edited.traps, live.traps),
    notes: merge(before.notes, edited.notes, live.notes),
    letters: merge(before.letters, edited.letters, live.letters),
    starts: merge(before.starts, edited.starts, live.starts),
    foes: merge(before.foes, edited.foes, live.foes),
    skies: merge(before.skies, edited.skies, live.skies),
    ways: merge(before.ways, edited.ways, live.ways),
    links: mergeMarks(before.links ?? [], edited.links ?? [], live.links ?? []),
    ...((edited.locks || live.locks) && { locks: mergeLocks(moveKeys(before.locks, (id) => shiftPart(id, x, y)), edited.locks ?? {}, moveKeys(live.locks, (id) => shiftPart(id, x, y))) }),
    locked: mergeMarks(locks(before, x, y), locks(edited), locks(live, x, y)).map((l) => l.id),
  };
}

/** hier Geändertes gilt, sonst der Stand auf der Karte */
const mergeLocks = (before: Record<string, PlanLock>, mine: Record<string, PlanLock>, live: Record<string, PlanLock>) => {
  const same = (a?: PlanLock, b?: PlanLock) => a?.keyId === b?.keyId && a?.dc === b?.dc && a?.retry === b?.retry;
  return Object.fromEntries([...new Set([...Object.keys(mine), ...Object.keys(live)])].flatMap((id) => { const v = same(mine[id], before[id]) ? live[id] : mine[id]; return v ? [[id, v]] : []; }));
};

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
  const gone = new Set(thingsIn(p, r).map((t) => t.id)), lost = new Set(skiesWithin(p, r));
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
    ...marks(p, (l) => l.filter((m) => !markIn(m, r))),
    ...(p.skies && { skies: p.skies.filter((s) => !lost.has(s)) }),
  };
  return tidyRounds(keepSpans(p, { ...next, ramps: pick(p.ramps, (k) => !!cliffAt(next, k)) }));
}

/** Stück um 90 Grad im Uhrzeigersinn drehen */
export function rotatePiece(p: MapPlan): MapPlan {
  const R = p.rows;
  const turn = (s: string) => {
    let out = '';
    for (let j = 0; j < p.cols; j++) for (let i = 0; i < R; i++) out += s[(R - 1 - i) * p.cols + j];
    return out;
  };
  const edge = (k: string) => turnEdge(k, R), seg = (l: Seg) => turnSeg(l, R);
  const to: Moves = { edge: (k) => turnOpening(p, k), seg, light: (id) => id };
  const floor = turn(p.floor).split('');
  const cuts: MapPlan['cuts'] = {};
  for (const [k, c] of Object.entries(p.cuts)) {
    const [i, j] = cellOf(k);
    const { swap, ...s } = seg(c);
    const ni = R - 1 - j, nj = i;
    cuts[`${ni},${nj}`] = { ...s, b: swap ? floor[nj * R + ni] : c.b };
    if (swap) floor[nj * R + ni] = c.b;
  }
  return withRounds(withSpans({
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
    things: p.things.map((t) => rewire({ ...t, i: R - t.j - sizeOf(p, t).h, j: t.i, rot: (t.rot + 1) % 4 }, to)),
    ...marks(p, (l) => l.map((m) => ({ ...m, x: R - m.y, y: m.x }))),
    ...relock(p, to),
  }, moveSpans(p, edge)), moveRounds(p, (x, y) => [R - y, x]));
}

export const pieceFits = (p: MapPlan, piece: MapPlan) => piece.cols <= p.cols && piece.rows <= p.rows;
/** nächste Stelle, an der das Stück ganz auf der Karte liegt */
export const clampPiece = (p: MapPlan, piece: MapPlan, at: { i: number; j: number }) => ({ i: Math.max(0, Math.min(p.cols - piece.cols, at.i)), j: Math.max(0, Math.min(p.rows - piece.rows, at.j)) });

/** Stück einsetzen (muss ganz auf die Karte passen); keepIds behält die Kennungen der Objekte */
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
  const fresh = new Set<string>();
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
    fresh.add(to);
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
  // Kopien bekommen eigene Kennungen, ihre Hebel schalten die Kopien der Türen und Lichter
  const ids = new Map(piece.things.map((t) => [t.id, keepIds ? t.id : newThingId()]));
  const to: Moves = { edge: (k) => shiftEdge(k, i0, j0), seg: (l) => ({ ...shiftSeg(l, i0, j0), swap: false }), light: (id) => ids.get(id) ?? null };
  const placed = <T extends Mark & { id: string }>(l: T[] = []) => l.map((m) => ({ ...m, id: keepIds ? m.id : `m${newThingId()}`, x: m.x + i0, y: m.y + j0 }));
  const traps = placed(piece.traps).map((m) => (keepIds ? m : { ...m, armed: true })), notes = placed(piece.notes), letters = placed(piece.letters), starts = placed(piece.starts), foes = placed(piece.foes).map((m) => (keepIds ? m : { ...m, combatantId: null })), skies = placed(piece.skies);
  // ganz überbaute Räume ohne Dach gibt es nicht mehr
  const buriedSkies = new Set(skiesWithin(p, { i: i0, j: j0, w: piece.cols, h: piece.rows }).filter((s) => solid(Math.floor(s.x) - i0, Math.floor(s.y) - j0)));
  // wie bei Treppen: verschoben behält ein Übergang sein Ziel, eine Kopie bekommt keinen
  const ways = keepIds ? placed(piece.ways) : [];
  const doors = new Set(p.locked?.length || p.locks ? planDoors(piece).map((d) => moveTarget(d.id, to)) : []);
  const joined = heights.join('');
  const next: MapPlan = {
    ...p,
    floor: floor.join(''),
    heights: /[^0]/.test(joined) ? joined : '',
    edges,
    styles,
    cuts,
    lines: [...p.lines.filter((l) => !covered(l) && !piece.lines.some((x) => sameSeg(shiftSeg(x, i0, j0), l))), ...piece.lines.map((l) => shiftSeg(l, i0, j0))],
    things: [...p.things.filter((t) => !under(t)), ...piece.things.map((t) => rewire({ ...t, id: ids.get(t.id)!, i: t.i + i0, j: t.j + j0 }, to))],
    // Fallen und Notizen an der Stelle bleiben, Texte des DMs verschwinden nicht nebenbei
    ...(traps.length ? { traps: [...(p.traps ?? []), ...traps] } : {}),
    ...(notes.length ? { notes: [...(p.notes ?? []), ...notes] } : {}),
    ...(letters.length ? { letters: [...(p.letters ?? []), ...letters] } : {}),
    ...(ways.length ? { ways: [...(p.ways ?? []), ...ways] } : {}),
    ...(starts.length ? { starts: [...(p.starts ?? []), ...starts] } : {}),
    ...(foes.length ? { foes: [...(p.foes ?? []), ...foes] } : {}),
    ...(p.skies || skies.length ? { skies: [...(p.skies ?? []).filter((s) => !buriedSkies.has(s)), ...skies] } : {}),
    // für Türen des Stücks gilt sein Schloss
    ...(p.locked || piece.locked ? { locked: [...(p.locked ?? []).filter((id) => !doors.has(id)), ...(piece.locked ?? []).map((id) => moveTarget(id, to)!)] } : {}),
    ...(p.locks || piece.locks ? { locks: { ...Object.fromEntries(Object.entries(p.locks ?? {}).filter(([id]) => !doors.has(id))), ...moveKeys(piece.locks, (id) => moveTarget(id, to)) } } : {}),
    // steht dasselbe eigene Objekt schon auf der Karte, gilt dessen Fassung
    own: { ...piece.own, ...p.own },
  };
  const ramps = { ...p.ramps, ...mapKeys(piece.ramps, (k) => shiftEdge(k, i0, j0)) };
  const out = keepSpans(p, { ...next, ramps: pick(ramps, (k) => !!cliffAt(next, k)) }, fresh);
  // Rundungen unter dem Stück gelten nicht mehr
  const buried = (x: number, y: number) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].every(([a, b]) => solid(x - i0 + a, y - j0 + b));
  const rounds = { ...moveRounds(p, (x, y) => (buried(x, y) ? null : [x, y])), ...moveRounds(piece, (x, y) => [x + i0, y + j0]) };
  return tidyRounds(withRounds(withSpans(out, { ...out.spans, ...moveSpans(piece, to.edge) }), rounds));
}

/**
 * Bereich verschieben, wahlweise mit einer Vierteldrehung. Objekte behalten ihre Kennung, damit der Inhalt von Truhen
 * mitkommt, und Hebel ihre Verbindungen, auch über den Rand des Bereichs hinweg.
 */
export function movePiece(p: MapPlan, r: PlanRect, at: { i: number; j: number }, turn = false): MapPlan {
  const cut = cutPiece(p, r);
  const out = pastePiece(clearPiece(p, r), turn ? rotatePiece(cut) : cut, at.i, at.j, true);
  if (!p.things.some((t) => t.lever)) return out;
  const to: Moves = {
    edge: (k) => {
      if (!edgeIn(k, r)) return k;
      const own = shiftEdge(k, -r.i, -r.j);
      return shiftEdge(turn ? turnOpening(cut, own) : own, at.i, at.j);
    },
    seg: (l) => {
      if (!segIn(l, r)) return { ...l, swap: false };
      const own = { ...shiftSeg(l, -r.i, -r.j), swap: false };
      return shiftSeg(turn ? turnSeg(own, r.h) : own, at.i, at.j);
    },
    light: (id) => id,
  };
  const before = new Map(p.things.map((t) => [t.id, t])), alive = new Set(leverTargets(out).map((x) => x.id));
  return {
    ...out,
    things: out.things.map((t) => {
      const lever = before.get(t.id)?.lever;
      if (!lever) return t;
      const moved = rewire({ ...t, lever }, to);
      return { ...moved, lever: { ...lever, targets: moved.lever!.targets.filter((x) => alive.has(x)) } };
    }),
  };
}
