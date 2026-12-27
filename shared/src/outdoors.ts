import { Furnish, DIRS, random, spread, type Rand } from './furnish';
import { addRoom, addThing, cliffAt, emptyPlan, joinOpenings, levelOf, paintFloor, setEdges, setRamp, sizeOf, thingInfo, type Floor, type MapPlan, type WallStyle } from './mapPlan';
import type { ThingType } from './mapThings';
import { scatter, type ScatterKind } from './scatter';

/** Wildnis und Dörfer als Bauplan auswürfeln. Alles ist zu Fuß erreichbar. */
export const WILD_STYLES = ['forest', 'autumn', 'mountain', 'swamp', 'snow', 'desert'] as const;
export type WildStyle = (typeof WILD_STYLES)[number];
export const VILLAGE_STYLES = ['farm', 'fishing', 'snow', 'desert'] as const;
export type VillageStyle = (typeof VILLAGE_STYLES)[number];
export const GROWTH = ['loose', 'normal', 'dense'] as const;
export type Growth = (typeof GROWTH)[number];
export interface WildOptions {
  cols: number;
  rows: number;
  style: WildStyle;
  seed: number;
  growth: Growth;
  trail: boolean;
  river: boolean;
}
export interface VillageOptions {
  cols: number;
  rows: number;
  style: VillageStyle;
  seed: number;
  palisade: boolean;
}
/** danach bleibt noch Platz zum Weiterbauen */
const MAX_THINGS = 400;

/** weiches Rauschen von 0 bis 1, Flecken etwa scale Felder groß */
function noise(r: Rand, cols: number, rows: number, scale: number): Float32Array {
  const w = Math.ceil(cols / scale) + 2, grid = Array.from({ length: w * (Math.ceil(rows / scale) + 2) }, () => r());
  const soft = (t: number) => t * t * (3 - 2 * t);
  return Float32Array.from({ length: cols * rows }, (_, n) => {
    const x = (n % cols) / scale, y = Math.floor(n / cols) / scale, i = Math.floor(x), j = Math.floor(y), u = soft(x - i), v = soft(y - j);
    const at = (a: number, b: number) => grid[(j + b) * w + i + a];
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  });
}

/** günstigster Weg zwischen zwei Feldern, ohne schräge Schritte; Infinity = gesperrt */
function course(cols: number, rows: number, from: number, to: number, cost: (n: number, prev: number) => number): number[] {
  const best = new Float64Array(cols * rows).fill(Infinity), prev = new Int32Array(cols * rows).fill(-1), open = new Set([from]);
  best[from] = 0;
  while (open.size) {
    let n = -1;
    for (const k of open) if (n < 0 || best[k] < best[n]) n = k;
    open.delete(n);
    if (n === to) break;
    for (const [di, dj] of DIRS) {
      const i = (n % cols) + di, j = Math.floor(n / cols) + dj, m = j * cols + i;
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
      const c = best[n] + cost(m, n);
      if (c < best[m]) ((best[m] = c), (prev[m] = n), open.add(m));
    }
  }
  const out: number[] = [];
  for (let n = best[to] < Infinity ? to : -1; n >= 0; n = prev[n]) out.push(n);
  return out.reverse();
}
/** jedes Feld des Wegs zu einem Block aus 2 × 2 Feldern verbreitern */
function widen(path: number[], cols: number, rows: number, size: (k: number) => number = () => 2): Set<number> {
  const out = new Set<number>();
  path.forEach((n, k) => {
    for (let b = 0; b < size(k); b++) for (let a = 0; a < size(k); a++) if ((n % cols) + a < cols && Math.floor(n / cols) + b < rows) out.add(n + a + b * cols);
  });
  return out;
}
const paint = (p: MapPlan, cells: Iterable<number>, f: Floor | ((old: Floor) => Floor)): MapPlan => {
  const a = p.floor.split('');
  for (const n of cells) a[n] = typeof f === 'string' ? f : f(a[n] as Floor);
  return { ...p, floor: a.join('') };
};
const box = (cols: number, i: number, j: number, w: number, h: number): number[] => Array.from({ length: w * h }, (_, n) => (j + Math.floor(n / w)) * cols + i + (n % w));

// ---------------------------------------------------------------- Wildnis

type Scene = (s: Spot) => void;
interface Land {
  ground: Floor;
  /** Flecken: Boden und Anteil der Fläche */
  patches: [Floor, number][];
  path: Floor;
  water: Floor;
  /** Bewuchs im Dickicht und auf freier Fläche */
  thick: [ScatterKind, number][];
  open: [ScatterKind, number][];
  scenes: Scene[];
}
const LANDS: Record<WildStyle, Land> = {
  forest: {
    ground: 'g', patches: [['y', 0.06]], path: 'e', water: 'o',
    thick: [['leafy', 6], ['bushes', 2], ['pines', 1], ['flowers', 1]], open: [['flowers', 3], ['bushes', 2], ['rocks', 1]],
    scenes: [camp, pond, ruin, circle, den, wagon, fairyring, hut('wood', 'w')],
  },
  autumn: {
    ground: 'y', patches: [['g', 0.28]], path: 'e', water: 'o',
    thick: [['autumn', 6], ['bushes', 2], ['dead', 1]], open: [['bushes', 2], ['dead', 1], ['flowers', 1], ['rocks', 1]],
    scenes: [camp, graves, ruin, wagon, pond, circle, hut('wood', 'd')],
  },
  mountain: {
    ground: 'g', patches: [['v', 0.05]], path: 'e', water: 'o',
    thick: [['pines', 6], ['rocks', 2], ['bushes', 1]], open: [['rocks', 4], ['pines', 1], ['bushes', 1], ['flowers', 1]],
    scenes: [camp, den, ruin, circle, wagon],
  },
  swamp: {
    ground: 'g', patches: [['y', 0.08], ['u', 0.42], ['o', 0.12]], path: 'e', water: 'o',
    thick: [['dead', 3], ['leafy', 2], ['bushes', 3], ['flowers', 1]], open: [['bushes', 3], ['flowers', 3], ['dead', 1]],
    scenes: [graves, pond, den, fairyring, ruin, hut('wood', 'W')],
  },
  snow: {
    ground: 'n', patches: [['x', 0.08], ['g', 0.04]], path: 'v', water: 'x',
    thick: [['pines', 6], ['dead', 1], ['rocks', 1]], open: [['rocks', 2], ['pines', 1], ['dead', 1]],
    scenes: [camp, den, ruin, icefield, wagon, circle, hut('wood', 'd')],
  },
  desert: {
    ground: 'a', patches: [['v', 0.12]], path: 'e', water: 'o',
    thick: [['warm', 4], ['rocks', 3], ['bushes', 1]], open: [['rocks', 3], ['warm', 1], ['dead', 1]],
    scenes: [oasis, ruin, dragon, camp, circle, wagon],
  },
};
/** Anteil der Fläche mit Dickicht und die Chance je Feld darin */
const GROWN: Record<Growth, [number, number, number]> = { loose: [0.25, 0.2, 0.03], normal: [0.45, 0.42, 0.06], dense: [0.7, 0.7, 0.12] };

/** Platz für eine kleine Szene: x und y zählen von der Mitte aus */
class Spot {
  private busy = new Set<number>();
  constructor(public p: MapPlan, readonly i: number, readonly j: number, readonly size: number, readonly r: Rand, readonly water: Floor) {}
  readonly cell = (x: number, y: number) => (this.j + y) * this.p.cols + this.i + x;
  disc = (radius: number, rough = 0) => box(this.p.cols, this.i - this.size, this.j - this.size, this.size * 2 + 1, this.size * 2 + 1).filter((n) => Math.hypot((n % this.p.cols) - this.i, Math.floor(n / this.p.cols) - this.j) <= radius + 0.3 - this.r() * rough);
  floor(cells: number[], f: Floor) {
    this.p = paint(this.p, cells, f);
  }
  /** Mauern und Eingänge kommen fertig dazu, ihre Felder sind danach belegt */
  build(next: MapPlan, taken: Iterable<number>) {
    this.p = next;
    for (const n of taken) this.busy.add(n);
  }
  put(type: ThingType, x: number, y: number, rot = 0): boolean {
    const s = sizeOf(this.p, { type, rot }), cells = box(this.p.cols, this.i + x, this.j + y, s.w, s.h);
    if (x < -this.size || y < -this.size || x + s.w - 1 > this.size || y + s.h - 1 > this.size || cells.some((n) => this.busy.has(n))) return false;
    // Hindernisse nie Seite an Seite, sonst entsteht eine Mauer
    if (thingInfo(this.p, type).blocks && this.p.things.some((t) => {
      const z = sizeOf(this.p, t);
      return thingInfo(this.p, t.type).blocks && t.i <= this.i + x + s.w && t.i + z.w >= this.i + x && t.j <= this.j + y + s.h && t.j + z.h >= this.j + y;
    })) return false;
    for (const n of cells) this.busy.add(n);
    this.p = addThing(this.p, type, this.i + x, this.j + y, rot);
    return true;
  }
  some(type: ThingType, n: number, rot?: number) {
    for (let k = 0; k < n; k++) for (let t = 0; t < 12 && !this.put(type, this.r.int(-this.size, this.size), this.r.int(-this.size, this.size), rot ?? this.r.int(0, 3)); t++);
  }
}
function camp(s: Spot) {
  s.floor(s.disc(1.6, 0.6), 'e');
  s.put('fire', 0, 0);
  s.put('log', -1, -1, 0);
  s.put(s.r() < 0.5 ? 'tent' : 'roundtent', s.r() < 0.5 ? -3 : 1, 1);
  s.some('bedroll', 2);
  s.some('backpack', 1);
  s.some('woodpile', 1, 0);
}
function pond(s: Spot) {
  const wet = s.disc(2.3, 1);
  s.floor(wet, s.water);
  if (s.water !== 'o') return;
  s.put('lilies', 0, 0), s.put('lilies', 1, -1), s.put('reeds', -1, 1), s.put('reeds', 1, 1);
}
function oasis(s: Spot) {
  s.floor(s.disc(3, 0.5), 'g');
  s.floor(s.disc(1.6, 0.6), 'o');
  s.put('reeds', 1, 0), s.put('lilies', 0, 0);
  s.put('palm', -3, -2), s.put('palm', 2, -3), s.put('palm', 1, 2);
  s.put('bush', -2, 2), s.put('cactus', 3, 1);
}
function ruin(s: Spot) {
  const { r } = s, before = s.p.edges, taken = box(s.p.cols, s.i - 2, s.j - 2, 5, 4);
  let p = addRoom(s.p, s.i - 2, s.j - 2, 5, 4, 'M', false, 'ruin');
  const walls = Object.keys(p.edges).filter((k) => !before[k]);
  // ein sicherer Eingang, dazu Lücken; ein Stück der Mauer steht noch ganz
  p = setEdges(p, [`h${s.i},${s.j + 2}`, `h${s.i + 1},${s.j + 2}`, ...walls.filter(() => r() < 0.3)], null);
  p = setEdges(p, walls.filter((k) => k[0] === 'h' && k.endsWith(`,${s.j - 2}`) && p.edges[k]), 'wall', 'stone');
  s.build(paint(p, taken.filter(() => r() < 0.2), 'r'), []);
  s.put('brokenpillar', -2, 0), s.put(r() < 0.5 ? 'openchest' : 'altar', 1, -2), s.put('bones', 0, 0), s.put('vines', -2, -2), s.some('pebbles', 2);
}
function circle(s: Spot) {
  s.floor(s.disc(1.5), 'e');
  for (const [x, y] of [[0, -3], [2, -2], [3, 0], [2, 2], [0, 3], [-2, 2], [-3, 0], [-2, -2]]) s.put('runestone', x, y);
  s.put(s.r() < 0.5 ? 'fire' : 'altar', 0, 0);
  s.put('candles', -1, 1), s.put('candles', 1, 1);
}
function den(s: Spot) {
  s.floor(s.disc(1.8, 0.8), 'e');
  s.put('nest', 0, 0);
  s.put('boulder', -3, -2), s.put('boulder', 2, -2);
  s.some('bones', 3), s.some('skeleton', 1), s.some('log', 1);
}
function wagon(s: Spot) {
  s.put('cart', -1, -1, s.r.int(0, 3));
  s.some('crate', 2), s.some('barrel', 1), s.some('sack', 1), s.some('bones', 1);
}
function graves(s: Spot) {
  s.floor(s.disc(2.6, 1), 'e');
  for (const y of [-1, 1]) for (const x of [-2, 0, 2]) if (s.r() < 0.85) s.put('gravestone', x, y);
  s.put('deadtree', -1, -3), s.some('flowers', 2), s.some('skulls', 1);
}
function fairyring(s: Spot) {
  s.floor(s.disc(2, 0.4), 'g');
  for (const [x, y] of [[0, -2], [1, -2], [2, 0], [2, 1], [0, 2], [-1, 2], [-2, 0], [-2, -1]]) s.put(s.r() < 0.5 ? 'glowshrooms' : 'mushrooms', x, y);
  s.put(s.r() < 0.5 ? 'wisp' : 'flowers', 0, 0);
  s.put('bigshroom', s.r() < 0.5 ? -3 : 2, 2);
}
function icefield(s: Spot) {
  s.floor(s.disc(2.8, 1), 'x');
  for (const [x, y] of [[-2, -1], [0, -2], [2, 0], [0, 2], [-2, 2]]) if (s.r() < 0.8) s.put('icespikes', x, y);
}
function dragon(s: Spot) {
  s.put('dragonbones', -2, -1, s.r() < 0.5 ? 0 : 2);
  s.some('bones', 2), s.some('gold', 1), s.some('skulls', 1);
}
function hut(wall: WallStyle, floor: Floor): Scene {
  return (s) => {
    const { r } = s, i = s.i - 2, j = s.j - 2, cells = box(s.p.cols, i, j, 5, 4), door = r.int(1, 3);
    const p = setEdges(setEdges(addRoom(s.p, i, j, 5, 4, floor, false, wall), [`h${i + door},${j + 4}`], 'door', wall), [`v${i},${j + 1}`, `v${i + 5},${j + 2}`], 'window', wall);
    const f = new Furnish(p, { i, j, w: 5, h: 4, cells: new Set(cells) }, new Set([(j + 3) * p.cols + i + door]), r);
    f.wall('bed'), f.wall('fireplace'), f.wall('cauldron'), f.wall('chest'), f.wall('shelf'), f.any('squaretable'), f.any('stool');
    s.build(f.plan, [...cells, (j + 4) * p.cols + i + door]);
    s.put('woodpile', -3, 2), s.put('barrel', 2, 2);
  };
}

/** Berge: Stufen aus Rauschen, benachbarte Felder unterscheiden sich um höchstens eine */
function terrace(r: Rand, cols: number, rows: number, top: number, floor0: Set<number>): number[] {
  const a = noise(r, cols, rows, Math.max(5, Math.min(cols, rows) / 3.2)), b = noise(r, cols, rows, 3);
  const mix = Array.from(a, (v, n) => v * 0.92 + b[n] * 0.08), lo = Math.min(...mix), hi = Math.max(...mix);
  const h = mix.map((v, n) => (floor0.has(n) ? 0 : Math.min(top, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * (top + 1.6) - 0.6)))));
  const near = (n: number) => DIRS.flatMap(([di, dj]) => ((n % cols) + di >= 0 && (n % cols) + di < cols && n + dj * cols >= 0 && n + dj * cols < h.length ? [n + di + dj * cols] : []));
  const relax = () => {
    for (let again = true; again; ) {
      again = false;
      for (let n = 0; n < h.length; n++) for (const m of near(n)) if (h[n] > h[m] + 1) ((h[n] = h[m] + 1), (again = true));
    }
  };
  relax();
  // winzige Stufen und Löcher einebnen
  const seen = new Set<number>();
  for (let n = 0; n < h.length; n++) {
    if (seen.has(n)) continue;
    const part = spread(new Set(h.flatMap((v, m) => (v === h[n] ? [m] : []))), n, cols);
    part.forEach((m) => seen.add(m));
    if (part.size >= 12 || [...part].some((m) => floor0.has(m))) continue;
    const rim = [...part].flatMap(near).filter((m) => !part.has(m)).map((m) => h[m]);
    if (rim.length) for (const m of part) h[m] = Math.min(...rim);
  }
  relax();
  return h;
}
/** jede Höhenstufe bekommt mindestens einen Aufgang, bis alles zusammenhängt */
function connect(p: MapPlan, r: Rand): MapPlan {
  const root = Array.from({ length: p.cols * p.rows }, (_, n) => n);
  const find = (n: number): number => (root[n] === n ? n : (root[n] = find(root[n])));
  const cliffs: [string, number, number][] = [];
  for (let n = 0; n < root.length; n++) {
    const i = n % p.cols, j = Math.floor(n / p.cols);
    for (const [key, m] of [[`v${i},${j}`, i ? n - 1 : -1], [`h${i},${j}`, n - p.cols]] as const) {
      if (m < 0) continue;
      if (levelOf(p, i, j) === levelOf(p, m % p.cols, Math.floor(m / p.cols)) || p.ramps[key]) root[find(n)] = find(m);
      else cliffs.push([key, n, m]);
    }
  }
  for (let k = cliffs.length - 1; k > 0; k--) {
    const x = r.int(0, k);
    [cliffs[k], cliffs[x]] = [cliffs[x], cliffs[k]];
  }
  let extra = Math.round(root.length / 220);
  for (const [key, a, b] of cliffs) {
    const joined = find(a) === find(b);
    if (joined && extra-- <= 0) continue;
    root[find(a)] = find(b);
    p = joined ? setRamp(p, key, 'climb') : ramp(p, key, r() < 0.7 ? 'ramp' : 'stairs');
  }
  return p;
}
/** Aufgang möglichst zwei Felder breit */
function ramp(p: MapPlan, key: string, kind: 'ramp' | 'stairs'): MapPlan {
  const [i, j] = key.slice(1).split(',').map(Number), here = cliffAt(p, key);
  for (const next of key[0] === 'h' ? [`h${i + 1},${j}`, `h${i - 1},${j}`] : [`v${i},${j + 1}`, `v${i},${j - 1}`]) {
    const c = cliffAt(p, next);
    if (here && c && c.low === here.low && c.after === here.after && !p.ramps[next]) return setRamp(setRamp(p, key, kind), next, kind);
  }
  return setRamp(p, key, kind);
}

export function generateWild({ cols, rows, style, seed, growth, trail, river }: WildOptions): MapPlan {
  const r = random(seed), land = LANDS[style], size = cols * rows, peaks = style === 'mountain';
  let p = emptyPlan(cols, rows, land.ground);
  for (const [f, share] of land.patches) {
    const spots = noise(r, cols, rows, style === 'swamp' ? 5 : 4), limit = [...spots].sort((a, b) => b - a)[Math.floor(size * share)];
    p = paint(p, [...spots.keys()].filter((n) => spots[n] > limit), f);
  }
  const rough = noise(r, cols, rows, 4), wide = cols >= rows;
  /** quer über die Karte, across = entlang der langen Seite */
  const cross = (across: boolean, cost: (n: number, prev: number) => number) => {
    const side = across === wide, a = r.int(2, (side ? rows : cols) - 4), b = r.int(2, (side ? rows : cols) - 4);
    return side ? course(cols, rows, a * cols, b * cols + cols - 1, cost) : course(cols, rows, a, (rows - 1) * cols + b, cost);
  };
  const wet = new Set<number>();
  if (river) {
    const bed = cross(false, (n) => 1 + rough[n] * 9), full = noise(r, Math.max(bed.length, 2), 1, 5);
    for (const n of widen(bed, cols, rows, (k) => (Math.min(cols, rows) > 14 && full[k] > 0.45 ? 3 : 2))) wet.add(n);
    p = paint(p, wet, land.water);
  }
  if (peaks) {
    const h = terrace(r, cols, rows, size < 300 ? 2 : 4, wet), joined = h.join('');
    if (/[1-9]/.test(joined)) p = { ...p, heights: joined };
    const a = p.floor.split('');
    h.forEach((v, n) => !wet.has(n) && v > 1 && (a[n] = v === 2 ? (rough[n] > 0.55 ? 'v' : a[n]) : v === 3 ? 'v' : 'n'));
    p = { ...p, floor: a.join('') };
  }
  const way = new Set<number>();
  if (trail) {
    const level = (n: number) => Number(p.heights[n] ?? 0);
    const walk = cross(true, (n, m) => 1 + rough[n] * 6 + (wet.has(n) ? 6 : 0) + Math.abs(level(n) - level(m)) * 14);
    const at = new Map(walk.map((n) => [n, level(n)]));
    for (const n of walk) for (const m of widen([n], cols, rows)) if (level(m) === at.get(n) || at.has(m)) way.add(m);
    walk.slice(1).forEach((n, k) => {
      const m = walk[k];
      if (level(n) === level(m)) return;
      const lo = Math.max(n, m), key = `${Math.abs(n - m) === 1 ? 'v' : 'h'}${lo % cols},${Math.floor(lo / cols)}`;
      p = ramp(p, key, 'ramp');
    });
    p = paint(p, way, (f) => (f === land.water || f === 'o' ? 'w' : land.path));
  }
  if (p.heights) p = connect(p, r);

  // ---- Szenen: Lager, Teich, Ruine …
  const reserved = new Set([...way, ...wet]);
  const beside = new Set(Object.keys(p.ramps).flatMap((k) => {
    const [i, j] = k.slice(1).split(',').map(Number);
    return [j * cols + i, k[0] === 'h' ? (j - 1) * cols + i : j * cols + i - 1];
  }));
  let deck: Scene[] = [];
  for (let left = Math.max(1, Math.min(6, Math.round(size / 260))), t = 0; left > 0 && t < 400; t++) {
    const s = 3, i = r.int(s, cols - 1 - s), j = r.int(s, rows - 1 - s), cells = box(cols, i - s, j - s, s * 2 + 1, s * 2 + 1);
    if (cells.some((n) => reserved.has(n) || beside.has(n) || p.heights[n] !== p.heights[cells[0]])) continue;
    if (!deck.length) deck = [...land.scenes];
    const spot = new Spot(p, i, j, s, r, land.water);
    deck.splice(r.int(0, deck.length - 1), 1)[0](spot);
    p = spot.p;
    cells.forEach((n) => reserved.add(n));
    left--;
  }

  // ---- Bewuchs: Dickicht nach Rauschen, dazwischen freie Flächen
  const [share, thick, open] = GROWN[growth], woods = noise(r, cols, rows, 6), limit = [...woods].sort((a, b) => b - a)[Math.floor((size - 1) * share)];
  const free = [...woods.keys()].filter((n) => !reserved.has(n));
  const weigh = (list: [ScatterKind, number][]) => list.flatMap(([k, w]) => Array<ScatterKind>(w).fill(k));
  p = scatter(p, free, weigh(land.thick), { r, within: true, max: MAX_THINGS - 40, density: (n) => (woods[n] > limit ? thick : 0) });
  p = scatter(p, free, weigh(land.open), { r, within: true, max: MAX_THINGS, density: (n) => (woods[n] > limit ? open / 2 : open) });
  if (wet.size && land.water === 'o') p = scatter(p, [...wet].filter((n) => !way.has(n)), ['flowers'], { r, within: true, max: MAX_THINGS + 20, density: 0.06 });
  return p;
}

// ---------------------------------------------------------------- Dorf

interface Culture {
  ground: Floor;
  patch: Floor;
  path: Floor;
  square: Floor;
  wall: WallStyle;
  /** Wände der Scheunen und der Kapelle */
  barn: WallStyle;
  stone: WallStyle;
  floors: Floor[];
  green: ScatterKind[];
  yard: ThingType[];
  /** Mitte des Dorfplatzes */
  centre: ThingType;
}
const CULTURES: Record<VillageStyle, Culture> = {
  farm: { ground: 'g', patch: 'g', path: 'e', square: 'c', wall: 'timber', barn: 'wood', stone: 'stone', floors: ['w', 'w', 'p'], green: ['leafy', 'leafy', 'bushes', 'flowers'], yard: ['woodpile', 'barrel', 'hay', 'barrow', 'beehive', 'bench', 'pumpkins', 'laundry'], centre: 'well' },
  fishing: { ground: 'g', patch: 'g', path: 'e', square: 'c', wall: 'wood', barn: 'wood', stone: 'stone', floors: ['w', 'd'], green: ['leafy', 'bushes', 'bushes', 'flowers'], yard: ['barrel', 'crate', 'basket', 'laundry', 'bench', 'anchor', 'woodpile'], centre: 'well' },
  snow: { ground: 'n', patch: 'g', path: 'v', square: 'c', wall: 'wood', barn: 'wood', stone: 'darkstone', floors: ['d', 'w'], green: ['pines', 'pines', 'pines', 'rocks'], yard: ['woodpile', 'woodpile', 'barrel', 'crate', 'bench', 'tanning'], centre: 'bonfire' },
  desert: { ground: 'a', patch: 'v', path: 'e', square: 's', wall: 'sandstone', barn: 'sandstone', stone: 'sandstone', floors: ['b', 's', 'b'], green: ['warm', 'warm', 'rocks', 'bushes'], yard: ['urn', 'jars', 'basket', 'barrel', 'bench', 'laundry'], centre: 'fountain' },
};
type Kind = 'tavern' | 'smithy' | 'store' | 'chapel' | 'barn' | 'cottage' | 'house';
/** Seiten eines Hauses: 0 = oben, 1 = rechts, 2 = unten, 3 = links */
type Side = 0 | 1 | 2 | 3;
interface House {
  kind: Kind;
  i: number;
  j: number;
  w: number;
  h: number;
  side: Side;
  /** Abstand der Tür vom oberen bzw. linken Ende ihrer Seite */
  at: number;
}
const doorOf = ({ i, j, w, h, side, at }: House, cols: number) => {
  const inside = side === 0 ? [i + at, j] : side === 1 ? [i + w - 1, j + at] : side === 2 ? [i + at, j + h - 1] : [i, j + at];
  const [di, dj] = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as const)[side];
  const key = side === 0 ? `h${i + at},${j}` : side === 1 ? `v${i + w},${j + at}` : side === 2 ? `h${i + at},${j + h}` : `v${i},${j + at}`;
  return { key, inside: inside[1] * cols + inside[0], outside: (inside[1] + dj) * cols + inside[0] + di };
};

function raise(p: MapPlan, house: House, c: Culture, r: Rand): MapPlan {
  const { kind, i, j, w, h, side, at } = house, { cols } = p;
  const wall = kind === 'barn' ? c.barn : kind === 'chapel' || kind === 'smithy' ? c.stone : c.wall;
  const floor: Floor = kind === 'barn' ? 'j' : kind === 'chapel' ? 's' : kind === 'smithy' ? 'c' : r.of(c.floors);
  const door = doorOf(house, cols), doorways = new Set([door.inside]);
  p = addRoom(p, i, j, w, h, floor, false, wall);
  // ---- Zwischenwand: quer zur langen Seite, die kleinere Kammer liegt der Tür fern
  const rooms: { i: number; j: number; w: number; h: number }[] = [{ i, j, w, h }];
  if (kind === 'tavern' || kind === 'house') {
    const flat = w >= h, len = flat ? w : h, part = kind === 'tavern' ? 3 : Math.max(2, Math.floor(len * 0.4));
    // Lage der Tür entlang der langen Seite
    const pos = side % 2 === (flat ? 0 : 1) ? at : side === (flat ? 3 : 0) ? 0 : len - 1;
    const back = pos < len / 2, cut = back ? len - part : part;
    const [a, b] = flat ? [{ i, j, w: cut, h }, { i: i + cut, j, w: w - cut, h }] : [{ i, j, w, h: cut }, { i, j: j + cut, w, h: h - cut }];
    rooms.splice(0, 1, ...(back ? [a, b] : [b, a]));
    const n = r.int(1, (flat ? h : w) - 2), keys = Array.from({ length: flat ? h : w }, (_, k) => (flat ? `v${i + cut},${j + k}` : `h${i + k},${j + cut}`));
    p = setEdges(setEdges(p, keys, 'wall', wall), [keys[n]], 'door', wall);
    const inner = flat ? (j + n) * cols + i + cut : (j + cut) * cols + i + n;
    doorways.add(inner), doorways.add(inner - (flat ? 1 : cols));
    if (kind === 'tavern') p = paintFloor(p, rooms[1].i, rooms[1].j, rooms[1].w, rooms[1].h, 'c');
  }
  p = setEdges(p, [door.key], 'door', wall);
  if (kind === 'barn') {
    // Scheunentor: zwei Felder breit
    const two = doorOf({ ...house, at: at + 1 }, cols);
    doorways.add(two.inside);
    p = joinOpenings(setEdges(p, [two.key], 'door', wall), [door.key, two.key]);
  }
  // ---- Fenster: nie in Ecken, neben der Tür oder nebeneinander
  for (const s of [0, 1, 2, 3] as const) {
    const len = s % 2 ? h : w;
    for (let n = r.int(1, 2); n < len - 1; n += r.int(2, 3)) {
      if (s === side && Math.abs(n - at) < (kind === 'barn' ? 3 : 2)) continue;
      const key = doorOf({ ...house, side: s, at: n }, cols).key;
      if (r() < (kind === 'barn' ? 0.25 : 0.7)) p = setEdges(p, [key], 'window', wall);
    }
  }
  // ---- Einrichtung
  const boxes = rooms.map((q) => ({ ...q, cells: new Set(box(cols, q.i, q.j, q.w, q.h)) }));
  let f = new Furnish(p, boxes[0], doorways, r);
  if (kind === 'chapel') nave(f, house);
  else if (kind === 'tavern') (f.wall('counter'), f.wall('fireplace'), f.wall('barrel', 2), f.mid('longtable'), f.any('round', 2), f.any('stool', 5), f.any('candles'));
  else if (kind === 'smithy') (f.wall('forge'), f.any('anvil'), f.wall('workbench'), f.wall('weapons'), f.wall('grindstone'), f.wall('barrel'));
  else if (kind === 'store') (f.wall('shelf', 2), f.mid('counter'), f.wall('crate', 2), f.wall('sacks'), f.any('basket'), f.wall('candles'));
  else if (kind === 'barn') (f.wall('hay', 3), f.wall('horse', 2), f.wall('trough'), f.wall('sack'), f.any('barrow'));
  else {
    const only = rooms.length === 1;
    f.wall('fireplace'), f.any('squaretable'), f.any('stool', 2);
    if (only) f.wall('bed'), f.wall('chest');
    f.wall(r() < 0.5 ? 'shelf' : 'drawers'), f.wall(r.of(['barrel', 'sack', 'spinwheel', 'loom', 'plant'] as const));
  }
  p = f.plan;
  if (boxes[1]) {
    f = new Furnish(p, boxes[1], doorways, r);
    if (kind === 'tavern') (f.wall('stove'), f.wall('shelf'), f.wall('barrel'), f.wall('crate'), f.wall('sack'));
    else (f.wall(r() < 0.5 ? 'doublebed' : 'bed'), f.wall('chest'), f.wall('wardrobe'), f.wall('candles'));
    p = f.plan;
  }
  return p;
}
/** Kapelle: Altar gegenüber der Tür, davor Bankreihen links und rechts vom Gang */
function nave(f: Furnish, { i, j, w, h, side }: House) {
  const long = side % 2 ? w : h;
  // u = quer (0 bis 4), v = Reihe ab dem Altar
  const put = (type: ThingType, u: number, v: number, bu: number, turn: number) => {
    if (side === 2) return f.at(type, i + u, j + v, turn);
    if (side === 0) return f.at(type, i + 5 - u - bu, j + h - 1 - v, (turn + 2) % 4);
    if (side === 3) return f.at(type, i + w - 1 - v, j + u, (turn + 1) % 4);
    return f.at(type, i + v, j + 5 - u - bu, (turn + 3) % 4);
  };
  put('candelabra', 0, 0, 1, 0), put('candelabra', 4, 0, 1, 0);
  put('altar', 1, 0, 2, 0);
  for (let v = 2; v < long - 1; v++) (put('bench', 0, v, 2, 2), put('bench', 3, v, 2, 2));
}

export function generateVillage(o: VillageOptions): MapPlan {
  // auf kleinen Karten finden manchmal kaum Häuser Platz, dann mit anderem Startwert weiter
  const least = o.cols * o.rows < 300 ? 2 : 4;
  let best: ReturnType<typeof settle> | null = null;
  for (let n = 0; n < 15 && (best?.houses ?? 0) < least; n++) {
    const next = settle(o, random(o.seed + n * 7919));
    if (next.houses > (best?.houses ?? -1)) best = next;
  }
  return best!.plan;
}
function settle({ cols, rows, style, palisade }: VillageOptions, r: Rand): { plan: MapPlan; houses: number } {
  const c = CULTURES[style], size = cols * rows, small = size < 300;
  let p = emptyPlan(cols, rows, c.ground);
  const spots = noise(r, cols, rows, 4);
  p = paint(p, [...spots.keys()].filter((n) => spots[n] > 0.74), c.patch);

  // ---- Ufer an der oberen oder unteren Seite
  const wet = new Set<number>(), shoreTop = r() < 0.5, deep = small ? 2 : Math.max(3, Math.round(rows * 0.22));
  if (style === 'fishing') {
    const edge = noise(r, cols, 1, 5), sand: number[] = [];
    for (let i = 0; i < cols; i++) {
      const d = Math.max(2, deep - Math.round(edge[i] * 1.6));
      for (let k = 0; k <= d; k++) {
        const n = (shoreTop ? k : rows - 1 - k) * cols + i;
        if (k < d) wet.add(n);
        else sand.push(n);
      }
    }
    p = paint(paint(p, sand, 'a'), wet, 'o');
    p = paint(p, [...wet].filter((n) => { const j = Math.floor(n / cols); return (shoreTop ? j : rows - 1 - j) < deep - 3; }), 'O');
  }
  const top = style === 'fishing' && shoreTop ? deep + 1 : 0, bottom = style === 'fishing' && !shoreTop ? rows - deep - 1 : rows;

  // ---- Hauptstraße, Platz und Querstraße. Am Kartenrand laufen sie gerade, damit jedes Tor genau eine Straße hat
  // ist es eng, liegt die Straße am Rand und alle Häuser stehen auf einer Seite
  const tight = bottom - top < 14, low = style === 'fishing' ? !shoreTop : r() < 0.5;
  const lane = small ? 2 : 4, rough = noise(r, cols, rows, 4), mid = Math.round((top + bottom) / 2);
  const swing = Math.max(1, Math.floor((bottom - top) / 8));
  const row = () => tight ? (low ? bottom - 3 : top + 1) + (low ? -1 : 1) * (small ? 0 : r.int(0, 1)) : Math.max(top + 3, Math.min(bottom - 5, mid - 1 + r.int(-swing, swing)));
  const a = row(), b = row();
  const inner = (n: number, m: number) => { const i = n % cols, j = Math.floor(n / cols); return j < top + (tight ? 1 : 2) || j > bottom - (tight ? 3 : 4) ? Infinity : 1 + rough[n] * 4 + (i < lane ? (j === a ? 0 : Infinity) : i >= cols - lane - 1 ? (j === b ? 0 : Infinity) : 0) + (Math.abs(n - m) === 1 ? 0 : 1.5); };
  const main = course(cols, rows, a * cols, b * cols + cols - 1, inner);
  const road = widen(main, cols, rows);
  const heart = main.find((n) => n % cols === Math.floor(cols / 2)) ?? main[main.length >> 1], hi = heart % cols, hj = Math.floor(heart / cols);
  const [sw, sh] = tight ? [4, 4] : size > 1500 ? [9, 7] : [7, 6], above = hj - top > bottom - hj - 2;
  const plaza = new Set(box(cols, Math.max(1, hi - (sw >> 1)), Math.max(top + 1, Math.min(bottom - sh - 1, above ? hj + 2 - sh : hj)), sw, sh));
  const ends = tight ? [] : style === 'fishing' ? [shoreTop ? rows - 1 : 0] : [0, rows - 1];
  for (const end of ends) {
    const i = Math.max(lane + 2, Math.min(cols - lane - 4, hi + r.int(-3, 3)));
    const far = (n: number) => Math.abs(Math.floor(n / cols) - end);
    course(cols, rows, heart, end * cols + i, (n, m) => ((n % cols) < lane + 1 || (n % cols) > cols - lane - 3 || (far(n) < lane && n % cols !== i) ? Infinity : 1 + rough[n] * 4 + (Math.abs(n - m) === 1 ? 1.5 : 0)))
      .forEach((n) => widen([n], cols, rows).forEach((m) => road.add(m)));
  }
  p = paint(paint(p, [...road].filter((n) => !wet.has(n)), c.path), plaza, c.square);

  // ---- Steg mit Booten
  const pier = new Set<number>();
  if (style === 'fishing') {
    const i = Math.max(3, Math.min(cols - 5, hi + r.int(-2, 2))), shore = shoreTop ? top : bottom - 1;
    course(cols, rows, heart, shore * cols + i, (n) => (wet.has(n) ? Infinity : 1 + rough[n])).forEach((n) => widen([n], cols, rows).forEach((m) => !wet.has(m) && road.add(m)));
    p = paint(p, [...road].filter((n) => !plaza.has(n) && !wet.has(n)), c.path);
    for (let k = 1; k < deep; k++) for (const x of [i, i + 1]) pier.add((shoreTop ? k : rows - 1 - k) * cols + x);
    p = paint(p, pier, 'w');
    const put = (type: ThingType, x: number, y: number, rot = 0) => {
      const s = sizeOf(p, { type, rot });
      if (x >= 0 && x + s.w <= cols && y >= 0 && y + s.h <= rows && box(cols, x, y, s.w, s.h).every((n) => wet.has(n) && !pier.has(n))) p = addThing(p, type, x, y, rot);
    };
    const boat = shoreTop ? 0 : rows - 2;
    put('boat', i - 5, boat, 1), put('boat', i + 3, boat, 3);
    if (cols > 30) put('boat', r() < 0.5 ? 2 : cols - 8, boat, 1);
    const tip = shoreTop ? 1 : rows - 2;
    p = addThing(addThing(p, 'lantern', i, tip), 'crate', i + 1, tip);
  }

  // ---- Palisade mit einem Tor an jeder Straße, am Ufer offen
  const inset = tight ? 1 : 2, pole = palisade ? { i: inset, j: top ? 0 : inset, x: cols - inset, y: bottom < rows ? rows : rows - inset } : null;
  const ring = new Set<number>();
  if (pole) {
    const keys: string[] = [], gates: string[] = [];
    const add = (key: string, n: number, m: number) => (road.has(n) && road.has(m) ? gates : keys).push(key);
    for (let j = pole.j; j < pole.y; j++) {
      if (wet.has(j * cols + pole.i) && wet.has(j * cols + pole.x - 1)) continue;
      add(`v${pole.i},${j}`, j * cols + pole.i, j * cols + pole.i - 1), add(`v${pole.x},${j}`, j * cols + pole.x, j * cols + pole.x - 1);
      ring.add(j * cols + pole.i), ring.add(j * cols + pole.x - 1);
    }
    for (let i = pole.i; i < pole.x; i++) {
      if (!top) (add(`h${i},${pole.j}`, pole.j * cols + i, (pole.j - 1) * cols + i), ring.add(pole.j * cols + i));
      if (bottom === rows) (add(`h${i},${pole.y}`, pole.y * cols + i, (pole.y - 1) * cols + i), ring.add((pole.y - 1) * cols + i));
    }
    p = joinOpenings(setEdges(setEdges(p, keys, 'wall', 'palisade'), gates, 'gate', 'palisade'), gates);
    // ohne diesen Punkt gälte das umzäunte Dorf als ein einziges Haus mit Dach
    p = { ...p, skies: [{ id: 'village', x: hi + 0.5, y: hj + 0.5 }] };
  }

  // ---- Häuser: die besonderen zuerst, möglichst nah am Platz
  const taken = new Set([...road, ...plaza, ...wet, ...pier]), built = new Set<number>(), walks = new Set<number>();
  const lo = pole ? { i: pole.i + 1, j: Math.max(top, pole.j + 1), x: pole.x - 1, y: Math.min(bottom, pole.y - 1) } : { i: 1, j: Math.max(1, top), x: cols - 1, y: Math.min(rows - 1, bottom) };
  /** Rechteck samt Rand ringsum frei von anderen Gebäuden, das Rechteck selbst auch von Straßen */
  const room = (i: number, j: number, w: number, h: number) => i >= lo.i && j >= lo.j && i + w <= lo.x && j + h <= lo.y && box(cols, i, j, w, h).every((n) => !taken.has(n) && !walks.has(n)) && box(cols, i - 1, j - 1, w + 2, h + 2).every((n) => !built.has(n));
  /** Schritte bis zur nächsten Straße */
  const steps = () => {
    const dist = new Map<number, number>([...road, ...plaza, ...walks].map((n) => [n, 0]));
    for (const [n, d] of dist)
      for (const [di, dj] of DIRS) {
        const i = (n % cols) + di, j = Math.floor(n / cols) + dj, m = j * cols + i;
        if (i >= lo.i && j >= lo.j && i < lo.x && j < lo.y && !dist.has(m) && !built.has(m) && !wet.has(m)) dist.set(m, d + 1);
      }
    return dist;
  };
  const wanted: Kind[] = small ? ['tavern', 'cottage', 'cottage'] : ['tavern', 'smithy', 'chapel', 'store'];
  const count = small ? 3 : Math.max(5, Math.min(18, Math.round(size / 92)));
  while (wanted.length < count) wanted.push(r.of(['cottage', 'cottage', 'house', 'house', 'barn'] as const));
  const houses: House[] = [];
  const lay = (kind: Kind): boolean => {
    const dist = steps();
    let best: House | null = null, score = Infinity;
    for (let t = 0; t < 700; t++) {
      const side = r.int(0, 3) as Side;
      let [w, h] = kind === 'tavern' ? (small ? [7, 4] : [r.int(8, 9), r.int(5, 6)]) : kind === 'smithy' || kind === 'store' ? [5, r.int(4, 5)] : kind === 'house' ? [r.int(6, 7), r.int(4, 5)] : kind === 'barn' ? [r.int(5, 6), r.int(4, 5)] : [r.int(4, 5), 4];
      if (r() < 0.5) [w, h] = [h, w];
      if (kind === 'chapel') [w, h] = side % 2 ? [r.int(6, 8), 5] : [5, r.int(6, 8)];
      const len = side % 2 ? h : w, i = r.int(lo.i, Math.max(lo.i, lo.x - w)), j = r.int(lo.j, Math.max(lo.j, lo.y - h));
      if (!room(i, j, w, h)) continue;
      const house: House = { kind, i, j, w, h, side, at: kind === 'chapel' ? 2 : kind === 'barn' ? r.int(1, len - 3) : r.int(1, len - 2) };
      const far = dist.get(doorOf(house, cols).outside);
      if (far === undefined || (kind === 'barn' && !dist.has(doorOf({ ...house, at: house.at + 1 }, cols).outside))) continue;
      const s = Math.abs(far - 1) * 1.5 + Math.hypot(i + w / 2 - hi, j + h / 2 - hj) * (kind === 'cottage' || kind === 'house' || kind === 'barn' ? 0.12 : 0.4) + r() * 2;
      if (s < score) ((score = s), (best = house));
    }
    if (!best) return false;
    houses.push(best);
    // Fußweg von der Tür bis zur Straße
    const cells = box(cols, best.i, best.j, best.w, best.h);
    cells.forEach((n) => built.add(n));
    const after = steps(), way: number[] = [];
    for (let n = doorOf(best, cols).outside; after.get(n); ) {
      way.push(n);
      const d = after.get(n)!;
      n = DIRS.map(([di, dj]) => n + di + dj * cols).find((m) => after.get(m) === d - 1)!;
    }
    way.forEach((n) => walks.add(n));
    p = raise(paint(p, way, c.path), best, c, r);
    return true;
  };
  for (const kind of wanted) if (!lay(kind) && kind !== 'cottage') lay('cottage');

  // ---- Felder, Weiden und Friedhof
  const plots = new Set<number>();
  const plot = (w: number, h: number, near: { i: number; j: number } | null, wall: WallStyle, floor: Floor, fill: (i: number, j: number) => void) => {
    let best: [number, number] | null = null, score = Infinity;
    for (let t = 0; t < 300; t++) {
      const i = r.int(lo.i, Math.max(lo.i, lo.x - w)), j = r.int(lo.j, Math.max(lo.j, lo.y - h));
      if (!room(i, j, w, h)) continue;
      const s = (near ? Math.hypot(i - near.i, j - near.j) : 0) + r() * 3;
      if (s < score) ((score = s), (best = [i, j]));
    }
    if (!best) return;
    const [i, j] = best, side = r.int(0, 3) as Side, gap = doorOf({ kind: 'barn', i, j, w, h, side, at: r.int(1, (side % 2 ? h : w) - 2) }, cols).key;
    p = setEdges(addRoom(p, i, j, w, h, floor, false, wall), [gap], null);
    box(cols, i, j, w, h).forEach((n) => (built.add(n), plots.add(n)));
    fill(i, j);
  };
  const drop = (type: ThingType, i: number, j: number, rot = 0) => void (p = addThing(p, type, i, j, rot));
  const chapel = houses.find((q) => q.kind === 'chapel');
  if (chapel) plot(5, 4, chapel, 'low', c.ground, (i, j) => [0, 2, 4].forEach((x) => [0, 2].forEach((y) => r() < 0.85 && drop('gravestone', i + x, j + y))));
  if (style === 'farm') for (let n = Math.max(1, Math.round(houses.length / 3)); n > 0; n--) {
    const w = r.int(2, 3) * 2, h = 4;
    plot(w, h, null, 'fence', 'e', (i, j) => {
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) drop('field', i + x, j + y);
      drop('scarecrow', i + r.int(1, w - 2), j + 1);
    });
  }
  if (style !== 'fishing') for (let n = small ? 0 : Math.max(1, Math.round(houses.length / 7)); n > 0; n--)
    plot(5, 4, houses.find((q) => q.kind === 'barn') ?? null, 'fence', c.ground, (i, j) => (drop('trough', i, j), drop('hay', i + 4, j), drop('horse', i + 1, j + 1), drop('horse', i + 3, j + 2)));

  // ---- Platz und Höfe
  const used = new Set<number>();
  for (const t of p.things) { const s = sizeOf(p, t); box(cols, t.i, t.j, s.w, s.h).forEach((n) => used.add(n)); }
  const tryPut = (type: ThingType, n: number, rot: number, ok: (n: number) => boolean) => {
    const s = sizeOf(p, { type, rot }), i = n % cols, j = Math.floor(n / cols);
    if (i + s.w > cols || j + s.h > rows) return false;
    const cells = box(cols, i, j, s.w, s.h);
    if (cells.some((m) => used.has(m) || !ok(m))) return false;
    cells.forEach((m) => used.add(m));
    drop(type, i, j, rot);
    return true;
  };
  const doors = new Set(houses.map((q) => doorOf(q, cols).outside));
  const calm = (n: number) => plaza.has(n) && !road.has(n) && !doors.has(n), px = Math.min(...[...plaza].map((n) => n % cols)) + sw / 2, py = Math.min(...[...plaza].map((n) => Math.floor(n / cols))) + sh / 2;
  const byCentre = [...plaza].sort((x, y) => Math.hypot((x % cols) + 0.5 - px, Math.floor(x / cols) + 0.5 - py) - Math.hypot((y % cols) + 0.5 - px, Math.floor(y / cols) + 0.5 - py));
  byCentre.some((n) => tryPut(small && c.centre === 'fountain' ? 'well' : c.centre, n, 0, calm)) || byCentre.some((n) => tryPut('well', n, 0, (m) => plaza.has(m)));
  const outer = [...byCentre].reverse();
  outer.some((n) => tryPut('notice', n, 0, calm));
  for (let n = small ? 0 : sw > 7 ? 3 : 1; n > 0; n--) outer.some((m) => tryPut('stall', m, r() < 0.5 ? 0 : 2, calm));
  outer.some((n) => tryPut('streetlamp', n, 0, calm)), byCentre.slice(byCentre.length >> 1).some((n) => tryPut('bench', n, 0, calm));
  const yard = (n: number) => !taken.has(n) && !built.has(n) && !walks.has(n) && !ring.has(n);
  for (const q of houses) {
    const rim = box(cols, q.i - 1, q.j - 1, q.w + 2, q.h + 2).filter((n) => !built.has(n));
    for (let k = r.int(1, 3); k > 0; k--) {
      const type = r.of(c.yard);
      for (let t = 0; t < 8 && !tryPut(type, r.of(rim), r.int(0, 3), yard); t++);
    }
  }

  // ---- Bewuchs: am Kartenrand dichter, vor den Häusern frei
  const edge = (n: number) => Math.min(n % cols, Math.floor(n / cols), cols - 1 - (n % cols), rows - 1 - Math.floor(n / cols));
  const near = new Set([...built].flatMap((n) => box(cols, (n % cols) - 1, Math.floor(n / cols) - 1, 3, 3)));
  const free = [...spots.keys()].filter((n) => !taken.has(n) && !near.has(n) && !walks.has(n));
  const plan = scatter(p, free, c.green, { r, within: true, max: MAX_THINGS, density: (n) => (edge(n) < 4 && !ring.has(n) ? 0.24 : 0.08) });
  return { plan, houses: houses.length };
}
