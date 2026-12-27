import { derivePlan, planGrid, type MapPlan, type PlanSky } from './mapPlan';
import { OUTSIDE, findRooms, type Rooms } from './daylight';

/**
 * Dächer im Karten-Editor: Jeder rundum umschlossene Raum trägt eins, außer in ihm liegt ein Punkt aus `plan.skies`.
 * Dort scheint die Sonne hinein, und Regen und Schnee fallen bis auf den Boden.
 */
export const MAX_SKIES = 100;
type XY = { x: number; y: number };

export interface PlanRooms {
  rooms: Rooms;
  /** Räume ohne Dach (ohne „draußen“) */
  open: Set<number>;
}
export function planRooms(p: MapPlan, walls = derivePlan(p).walls): PlanRooms {
  const rooms = findRooms(planGrid(p), walls);
  const open = new Set(p.skies?.map((s) => rooms.at(s)));
  open.delete(OUTSIDE);
  return { rooms, open };
}

/** Räume, denen ein Tipp auf `at` das Dach nimmt oder wiedergibt; ganzes Gebäude = alle angrenzenden, die gerade genauso sind */
export function roofTarget(p: MapPlan, { rooms, open }: PlanRooms, at: XY, whole: boolean): Set<number> {
  const first = rooms.at(at), out = new Set<number>();
  if (first === OUTSIDE) return out;
  out.add(first);
  if (!whole) return out;
  const { cells } = rooms, near = new Map<number, Set<number>>();
  const touch = (a: number, b: number) => {
    if (a === b || a === OUTSIDE || b === OUTSIDE || open.has(a) !== open.has(b)) return;
    for (const [x, y] of [[a, b], [b, a]]) near.set(x, (near.get(x) ?? new Set()).add(y));
  };
  for (let n = 0; n < cells.length; n++) {
    if (n % p.cols) touch(cells[n], cells[n - 1]);
    if (n >= p.cols) touch(cells[n], cells[n - p.cols]);
  }
  for (const a of out) for (const b of near.get(a) ?? []) out.add(b);
  return out;
}

/** Punkt mitten im Raum: die Feldmitte, die seinem Schwerpunkt am nächsten liegt, möglichst ohne Mauer im Feld */
function anchor(p: MapPlan, rooms: Rooms, room: number): XY | null {
  const list: XY[] = [];
  rooms.cells.forEach((r, n) => r === room && list.push({ x: (n % p.cols) + 0.5, y: Math.floor(n / p.cols) + 0.5 }));
  const free = list.filter((c) => !rooms.split(Math.floor(c.x), Math.floor(c.y)) && rooms.at(c) === room);
  const from = free.length ? free : list.filter((c) => rooms.at(c) === room);
  if (!from.length) return null;
  const mx = list.reduce((s, c) => s + c.x, 0) / list.length, my = list.reduce((s, c) => s + c.y, 0) / list.length;
  return from.reduce((a, b) => (Math.hypot(b.x - mx, b.y - my) < Math.hypot(a.x - mx, a.y - my) - 1e-9 ? b : a));
}
const skyAt = (c: XY): PlanSky => ({ id: `sky${Math.floor(c.x)}-${Math.floor(c.y)}`, ...c });

/** Dach ausschalten oder wieder einschalten; null = hier ist kein umschlossener Raum */
export function toggleRoof(p: MapPlan, r: PlanRooms, at: XY, whole: boolean): MapPlan | null {
  const target = roofTarget(p, r, at, whole);
  if (!target.size) return null;
  // Punkte, die draußen liegen, weil ihr Raum nicht mehr steht, bei der Gelegenheit vergessen
  const rest = (p.skies ?? []).filter((s) => { const room = r.rooms.at(s); return room !== OUTSIDE && !target.has(room); });
  if (r.open.has(r.rooms.at(at))) return { ...p, skies: rest };
  const fresh = [...target].map((room) => (room === r.rooms.at(at) ? (anchor(p, r.rooms, room) ?? at) : anchor(p, r.rooms, room))).filter((c) => c !== null);
  return { ...p, skies: [...rest, ...fresh.map(skyAt)] };
}

/** Punkte, deren Raum ganz im Rechteck liegt: Nur ein ganzer Raum nimmt sein offenes Dach mit, ein Stück Boden daraus nicht */
export function skiesWithin(p: MapPlan, r: { i: number; j: number; w: number; h: number }): PlanSky[] {
  if (!p.skies?.length) return [];
  const { rooms } = planRooms(p), outside = new Set<number>([OUTSIDE]);
  rooms.cells.forEach((room, n) => {
    const i = n % p.cols, j = Math.floor(n / p.cols);
    if (i < r.i || j < r.j || i >= r.i + r.w || j >= r.j + r.h) outside.add(room);
  });
  return p.skies.filter((s) => !outside.has(rooms.at(s)));
}

/**
 * Nach dem Umbauen bleibt ein Raum offen, auch wenn an seinem Punkt jetzt etwas anderes steht (z. B. ein neuer Schuppen im
 * Hof). Wird er geteilt, bleibt das größte Stück ohne Dach.
 */
export function keepSkies(before: MapPlan, after: MapPlan): MapPlan {
  if (!before.skies?.length || !after.skies?.length || before.cols !== after.cols || before.rows !== after.rows) return after;
  if ((['edges', 'lines', 'cuts', 'rounds', 'styles'] as const).every((k) => before[k] === after[k])) return after;
  const was = new Map(before.skies.map((s) => [s.id, s]));
  const a = planRooms(before).rooms, b = planRooms(after).rooms;
  let moved = false;
  const skies = after.skies.map((s) => {
    const old = was.get(s.id);
    if (!old || old.x !== s.x || old.y !== s.y) return s;
    const room = a.at(s), count = new Map<number, number>();
    if (room === OUTSIDE) return s;
    a.cells.forEach((r, n) => r === room && count.set(b.cells[n], (count.get(b.cells[n]) ?? 0) + 1));
    const [best] = [...count].sort((x, y) => y[1] - x[1])[0] ?? [OUTSIDE];
    // ganz abgerissen (jetzt draußen): der Punkt wartet, falls die Mauer gleich wieder geschlossen wird
    const to = best === OUTSIDE || best === b.at(s) ? null : anchor(after, b, best);
    if (!to) return s;
    moved = true;
    return { ...s, ...to };
  });
  return moved ? { ...after, skies } : after;
}
