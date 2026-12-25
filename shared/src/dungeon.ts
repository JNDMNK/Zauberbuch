import { addRoom, addThing, emptyPlan, floorAt, floorAtPoint, parseEdge, setEdges, sizeOf, thingInfo, type Floor, type MapPlan, type WallStyle } from './mapPlan';
import type { ThingType } from './mapThings';
import { pastePiece, rotatePiece } from './planPiece';

/** Zufälliger Dungeon als Bauplan: Räume verteilen, mit Gängen verbinden, einrichten. Jeder Raum ist erreichbar. */
export const DUNGEON_STYLES = ['dungeon', 'crypt', 'sewer', 'cave'] as const;
export type DungeonStyle = (typeof DUNGEON_STYLES)[number];
export interface DungeonOptions {
  cols: number;
  rows: number;
  style: DungeonStyle;
  seed: number;
  /** eigene Raumvorlagen, von denen einige eingebaut werden */
  rooms?: MapPlan[];
}

type Recipe = (f: Furnish) => void;
interface Look {
  floors: Floor[];
  path: Floor;
  wall: WallStyle;
  /** Anteil der Durchgänge mit Tür, der Rest bleibt offen */
  doors: number;
  bevel: number;
  /** unregelmäßige Räume ohne Türen und ohne Mauer zum Gang */
  open?: boolean;
  light: ThingType;
  start: ThingType;
  treasure: Recipe;
  rooms: Recipe[];
}

const LOOKS: Record<DungeonStyle, Look> = {
  dungeon: {
    floors: ['s', 's', 'c', 'b'], path: 's', wall: 'stone', doors: 0.8, bevel: 0.2, light: 'torch', start: 'stairs',
    treasure: (f) => (f.wall('bigchest'), f.wall('chest'), f.corner('gold'), f.corner('statue', 2)),
    rooms: [
      (f) => (f.wall('bunk', 3), f.wall('crate'), f.mid('squaretable'), f.wall('weapons')),
      (f) => (f.wall('chains', 3), f.mid('rack'), f.any('blood', 2), f.wall('cage')),
      (f) => (f.wall('barrel', 3), f.wall('crates'), f.wall('sacks'), f.any('web')),
      (f) => (f.wall('shelf', 3), f.wall('desk'), f.mid('rug'), f.any('candles')),
      (f) => (f.wall('weapons', 2), f.wall('dummy', 2), f.wall('grindstone')),
      (f) => (f.corner('pillar', 4), f.mid('longtable'), f.wall('fireplace')),
      (f) => (f.any('bones', 2), f.patch('r', 4), f.any('web'), f.any('debris')),
      (f) => (f.wall('alchemy'), f.wall('potions'), f.wall('cauldron'), f.mid('ritual')),
    ],
  },
  crypt: {
    floors: ['s', 'M', 'm', 'c'], path: 'M', wall: 'darkstone', doors: 0.65, bevel: 0.35, light: 'brazier', start: 'stairs',
    treasure: (f) => (f.mid('opentomb'), f.wall('chest'), f.corner('gold', 2), f.corner('gargoyle', 2)),
    rooms: [
      (f) => (f.wall('tomb', 4), f.any('bones', 2)),
      (f) => (f.corner('pillar', 4), f.mid('altar'), f.any('candles', 3)),
      (f) => (f.wall('coffin', 3), f.any('web', 2), f.wall('urn', 2)),
      (f) => (f.wall('urn', 4), f.wall('skulls', 2), f.any('candles')),
      (f) => (f.mid('sacrifice'), f.any('blood', 2), f.corner('statue', 2), f.any('candles', 2)),
      (f) => (f.patch('r', 5), f.any('skeleton'), f.any('bones', 2)),
    ],
  },
  sewer: {
    floors: ['b', 'M', 'b'], path: 'b', wall: 'brick', doors: 0.3, bevel: 0.15, light: 'lantern', start: 'ladder',
    treasure: (f) => (f.wall('ironchest'), f.wall('crates'), f.wall('sack', 2), f.any('bedroll')),
    rooms: [
      (f) => (f.pool('o'), f.any('grate', 2), f.any('slime')),
      (f) => (f.pool('o'), f.wall('barrel', 2)),
      (f) => (f.pool('f'), f.any('slime', 2), f.any('bones')),
      (f) => (f.any('bedroll', 2), f.mid('fire'), f.wall('sack'), f.wall('crate', 2)),
      (f) => (f.any('nest'), f.any('bones', 3), f.any('web')),
      (f) => (f.patch('u', 6), f.any('grate'), f.any('mushrooms', 2)),
    ],
  },
  cave: {
    floors: ['h', 'h', 'v'], path: 'h', wall: 'cave', doors: 0, bevel: 0, open: true, light: 'crystals', start: 'ladder',
    treasure: (f) => (f.any('gold', 2), f.any('chest'), f.any('dragonbones'), f.any('bones')),
    rooms: [
      (f) => (f.any('stalagmite', 3), f.any('pebbles', 2)),
      (f) => (f.pool('o'), f.any('glowshrooms', 2)),
      (f) => (f.any('mushrooms', 3), f.any('glowshrooms'), f.any('bigshroom')),
      (f) => (f.any('bedroll', 2), f.mid('fire'), f.any('sacks'), f.any('fur')),
      (f) => (f.any('nest'), f.any('bones', 3), f.any('rock')),
      (f) => (f.any('web', 3), f.any('cocoon', 2)),
      (f) => (f.patch('r', 6), f.any('rock', 2)),
    ],
  },
};

const ROCK = -1, PATH = -2;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
/** Kante zwischen einem Feld und seinem Nachbarn in Richtung d */
const edgeOf = (i: number, j: number, d: number) => (d === 0 ? `v${i + 1},${j}` : d === 1 ? `h${i},${j + 1}` : d === 2 ? `v${i},${j}` : `h${i},${j}`);

type Rand = { (): number; int: (a: number, b: number) => number; of: <T>(a: readonly T[]) => T };
function random(seed: number): Rand {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(r, { int: (x: number, y: number) => x + Math.floor(r() * (y - x + 1)), of: <T>(list: readonly T[]) => list[Math.floor(r() * list.length)] });
}

interface Room {
  i: number;
  j: number;
  w: number;
  h: number;
  /** Feldnummern, die zum Raum gehören */
  cells: Set<number>;
  piece: MapPlan | null;
  /** mögliche Ausgänge: Feld außen → Kante und Aufwand */
  exits: Map<number, { key: string; inside: number; cost: number }>;
  links: Set<number>;
}

/** Vorlagen, an die sich Gänge anschließen lassen: flach, zusammenhängend und nicht zu groß */
function usable(p: MapPlan, cols: number, rows: number): boolean {
  if (p.heights || p.cols > Math.min(14, cols / 2) || p.rows > Math.min(14, rows / 2)) return false;
  const all = Array.from(p.floor, (f, n) => (f === '.' ? -1 : n)).filter((n) => n >= 0);
  return all.length >= 4 && spread(new Set(all), all[0], p.cols).size === all.length;
}
/** zusammenhängende Felder ab einem Startfeld */
function spread(cells: Set<number>, from: number, cols: number): Set<number> {
  const seen = new Set([from]), todo = [from];
  while (todo.length) {
    const n = todo.pop()!, i = n % cols;
    for (const [di, dj] of DIRS) {
      const m = n + di + dj * cols;
      if (i + di >= 0 && i + di < cols && cells.has(m) && !seen.has(m)) (seen.add(m), todo.push(m));
    }
  }
  return seen;
}

export function generateDungeon(o: DungeonOptions): MapPlan {
  // auf kleinen Karten passt manchmal nur ein Raum hin, dann mit anderem Startwert weiter
  for (let n = 0; ; n++) {
    const p = attempt(o, random(o.seed + n * 7919), n >= 20);
    if (p) return p;
  }
}

function attempt({ cols, rows, style, rooms: own = [] }: DungeonOptions, r: Rand, force: boolean): MapPlan | null {
  const look = LOOKS[style];
  let p = emptyPlan(cols, rows);
  const owner = new Int16Array(cols * rows).fill(ROCK);
  const rooms: Room[] = [];
  const free = (i: number, j: number, w: number, h: number) => i >= 1 && j >= 1 && i + w < cols && j + h < rows && rooms.every((q) => i > q.i + q.w || q.i > i + w || j > q.j + q.h || q.j > j + h);

  // ---- Räume
  const most = Math.max(3, Math.round((cols * rows) / 48));
  const templates = own.filter((x) => usable(x, cols, rows));
  const wanted = templates.length ? Math.max(1, Math.round(most * 0.35)) : 0;
  let used = 0;
  for (let n = 0; n < 500 && rooms.length < most; n++) {
    let piece: MapPlan | null = null;
    if (used < wanted && n < 120) {
      piece = r.of(templates);
      for (let k = r.int(0, 3); k > 0; k--) piece = rotatePiece(piece);
    }
    const big = Math.min(look.open ? 9 : 8, Math.floor(Math.min(cols, rows) / 2) - 1);
    const w = piece?.cols ?? r.int(look.open ? 4 : 3, big), h = piece?.rows ?? r.int(look.open ? 4 : 3, big);
    if (cols - w < 2 || rows - h < 2) continue;
    const i = r.int(1, cols - w - 1), j = r.int(1, rows - h - 1);
    if (!free(i, j, w, h)) continue;
    const room: Room = { i, j, w, h, cells: new Set(), piece, exits: new Map(), links: new Set() };
    if (piece) {
      p = pastePiece(p, piece, i, j);
      used++;
    } else if (look.open) {
      const cells = new Set<number>(), f = r.of(look.floors);
      const cx = (w - 1) / 2, cy = (h - 1) / 2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x - cx) / (w / 2)) ** 2 + ((y - cy) / (h / 2)) ** 2 < 0.8 + r() * 0.45) cells.add((j + y) * cols + i + x);
      const mid = (j + Math.floor(cy)) * cols + i + Math.floor(cx);
      cells.add(mid);
      const a = p.floor.split('');
      for (const c of spread(cells, mid, cols)) a[c] = f;
      p = { ...p, floor: a.join('') };
    } else p = addRoom(p, i, j, w, h, r.of(look.floors), Math.min(w, h) >= 5 && r() < look.bevel, look.wall);
    for (let y = j; y < j + h; y++)
      for (let x = i; x < i + w; x++) {
        const c = y * cols + x;
        if (floorAt(p, x, y) === '.' && (p.cuts[`${x},${y}`]?.b ?? '.') === '.') continue;
        owner[c] = rooms.length;
        room.cells.add(c);
      }
    rooms.push(room);
  }
  if (rooms.length < 2 && !force) return null;

  // ---- Ausgänge
  const solid = new Set<number>();
  for (const t of p.things) if (thingInfo(p, t.type).blocks) for (const c of footprint(p, t, cols)) solid.add(c);
  rooms.forEach((q) => {
    for (const c of q.cells) {
      const i = c % cols, j = Math.floor(c / cols);
      if (p.cuts[`${i},${j}`] || solid.has(c)) continue;
      DIRS.forEach(([di, dj], d) => {
        const x = i + di, y = j + dj, n = y * cols + x;
        if (x < 0 || y < 0 || x >= cols || y >= rows || owner[n] !== ROCK) return;
        const key = edgeOf(i, j, d), kind = p.edges[key];
        if (kind === 'window') return;
        // Türen einer Vorlage zuerst; in eigenen Räumen lieber nicht in der Ecke
        const along = d % 2 ? [c - 1, c + 1] : [c - cols, c + cols];
        const cost = kind === 'door' || kind === 'gate' ? 0 : kind === 'secret' ? 12 : q.piece ? 16 : along.every((a) => q.cells.has(a)) ? 6 : 14;
        const old = q.exits.get(n);
        if (!old || cost < old.cost) q.exits.set(n, { key, inside: c, cost });
      });
    }
  });

  // ---- Gänge: jeder Raum an den nächsten, dazu einzelne Rundwege
  const doors = new Set<string>(), inside = new Set<number>();
  const far = (a: Room, b: Room) => Math.abs(a.i + a.w / 2 - b.i - b.w / 2) + Math.abs(a.j + a.h / 2 - b.j - b.h / 2);
  const connect = (a: number, b: number) => {
    const path = dig(rooms[a], rooms[b], owner, cols, rows);
    if (!path) return;
    for (const c of path) owner[c] = PATH;
    for (const [q, c] of [[rooms[a], path[0]], [rooms[b], path[path.length - 1]]] as const) {
      const e = q.exits.get(c)!;
      e.cost = 0;
      doors.add(e.key);
      inside.add(e.inside);
    }
    rooms[a].links.add(b);
    rooms[b].links.add(a);
  };
  const joined = new Set([0]);
  while (joined.size < rooms.length) {
    let best: [number, number] = [0, 0], d = Infinity;
    for (const a of joined) rooms.forEach((q, b) => !joined.has(b) && far(rooms[a], q) < d && ((d = far(rooms[a], q)), (best = [a, b])));
    connect(...best);
    joined.add(best[1]);
  }
  rooms.forEach((q, a) => rooms.forEach((s, b) => b > a && !q.links.has(b) && far(q, s) < 14 && r() < 0.14 && connect(a, b)));

  // Höhlengänge werden stellenweise breiter
  if (look.open)
    for (const c of [...owner.keys()].filter((n) => owner[n] === PATH))
      for (const [di, dj] of DIRS) {
        const i = (c % cols) + di, j = Math.floor(c / cols) + dj;
        if (i > 0 && j > 0 && i < cols - 1 && j < rows - 1 && owner[j * cols + i] === ROCK && r() < 0.28) owner[j * cols + i] = PATH;
      }
  p = { ...p, floor: Array.from(p.floor, (f, n) => (owner[n] === PATH ? look.path : f)).join('') };

  // ---- Eingang am Rand des Netzes, Schatz so weit weg wie möglich
  const plain = rooms.map((_, n) => n).filter((n) => !rooms[n].piece);
  const leaves = plain.filter((n) => rooms[n].links.size === 1);
  const start = r.of(leaves.length ? leaves : plain.length ? plain : [0]);
  const steps = new Map([[start, 0]]);
  for (const a of steps.keys()) for (const b of rooms[a].links) if (!steps.has(b)) steps.set(b, steps.get(a)! + 1);
  const goal = plain.filter((n) => n !== start).sort((a, b) => steps.get(b)! - steps.get(a)!)[0] ?? -1;
  const hidden = goal >= 0 && !look.open && rooms[goal].links.size === 1 && r() < 0.5;

  // ---- Türen und Mauern
  for (const key of doors) {
    const e = parseEdge(key);
    const n = Math.max(owner[e.j * cols + e.i], owner[e.dir === 'h' ? (e.j - 1) * cols + e.i : e.j * cols + e.i - 1]);
    const q = rooms[n];
    if (q.piece) {
      if (p.edges[key] === 'wall' || (!p.edges[key] && !look.open)) p = setEdges(p, [key], 'door');
    } else if (n === goal && hidden) p = setEdges(p, [key], 'secret', look.wall);
    else if (r() < look.doors) p = setEdges(p, [key], 'door', look.wall);
    else p = setEdges(p, [key], null);
  }
  const walls: string[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++)
      for (const dir of ['h', 'v'] as const) {
        const key = `${dir}${i},${j}`;
        if ((dir === 'h' ? i >= cols : j >= rows) || p.edges[key] || doors.has(key)) continue;
        const [a, b] = dir === 'h' ? [floorAtPoint(p, i + 0.5, j - 0.01), floorAtPoint(p, i + 0.5, j + 0.01)] : [floorAtPoint(p, i - 0.01, j + 0.5), floorAtPoint(p, i + 0.01, j + 0.5)];
        const na = owner[dir === 'h' ? (j - 1) * cols + i : j * cols + i - 1] ?? ROCK, nb = owner[j * cols + i] ?? ROCK;
        const closed = (n: number) => n >= 0 && (!look.open || !!rooms[n].piece);
        if ((a === '.') !== (b === '.') || (a !== '.' && na !== nb && (closed(na) || closed(nb)))) walls.push(key);
      }
  p = setEdges(p, walls, 'wall', look.wall);

  // ---- Einrichtung
  let pool: Recipe[] = [];
  rooms.forEach((q, n) => {
    if (q.piece) return;
    const f = new Furnish(p, q, inside, r);
    if (n === start) (look.open ? f.any(look.start) : f.wall(look.start), f.wall(look.light));
    else if (n === goal) look.treasure(f);
    else {
      if (!pool.length) pool = [...look.rooms];
      pool.splice(r.int(0, pool.length - 1), 1)[0](f);
    }
    if (n !== start && r() < 0.6) look.open ? f.any(look.light) : f.wall(look.light, q.w * q.h > 36 ? 2 : 1);
    p = f.plan;
  });
  return p;
}

function footprint(p: MapPlan, t: { type: string; i: number; j: number; rot: number }, cols: number): number[] {
  const s = sizeOf(p, t), out: number[] = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) out.push((t.j + y) * cols + t.i + x);
  return out;
}

/** günstigster Gang zwischen zwei Räumen durch den Fels; vorhandene Gänge und gerade Strecken sind billiger */
function dig(a: Room, b: Room, owner: Int16Array, cols: number, rows: number): number[] | null {
  const best = new Map<number, number>(), from = new Map<number, number>();
  const queue: number[][] = [];
  // Zustand = Feld und Richtung, damit Abbiegen etwas kosten kann
  const push = (s: number, cost: number, prev: number) => {
    if (cost >= (best.get(s) ?? Infinity)) return;
    best.set(s, cost);
    from.set(s, prev);
    (queue[cost] ??= []).push(s);
  };
  const end = cols * rows * 4;
  for (const [c, e] of a.exits) for (let d = 0; d < 4; d++) push(c * 4 + d, e.cost + 2, -1);
  for (let cost = 0; cost < queue.length; cost++)
    for (let k = 0; k < (queue[cost]?.length ?? 0); k++) {
      const s = queue[cost][k];
      if (best.get(s) !== cost) continue;
      if (s === end) {
        const path: number[] = [];
        for (let q = from.get(s)!; q >= 0; q = from.get(q)!) if (path[path.length - 1] !== q >> 2) path.push(q >> 2);
        return path.reverse();
      }
      const c = s >> 2, i = c % cols, j = Math.floor(c / cols);
      const exit = b.exits.get(c);
      if (exit) push(end, cost + exit.cost, s);
      DIRS.forEach(([di, dj], d) => {
        const x = i + di, y = j + dj, n = y * cols + x;
        if (x < 0 || y < 0 || x >= cols || y >= rows || owner[n] >= 0) return;
        push(n * 4 + d, cost + (owner[n] === PATH ? 1 : 3) + (d === s % 4 ? 0 : 2), s);
      });
    }
  return null;
}

/** richtet einen Raum ein, ohne Türen zu verstellen oder ihn mit Säulen zu teilen */
class Furnish {
  private busy: Set<number>;
  private blocked = new Set<number>();
  constructor(public plan: MapPlan, private q: Room, doorways: Set<number>, private r: Rand) {
    this.busy = new Set([...doorways].filter((c) => q.cells.has(c)));
    for (const c of q.cells) if (plan.cuts[`${c % plan.cols},${Math.floor(c / plan.cols)}`]) (this.busy.add(c), this.blocked.add(c));
  }
  private put(type: ThingType, i: number, j: number, rot: number): boolean {
    const cells = footprint(this.plan, { type, i, j, rot }, this.plan.cols);
    if (i < this.q.i || j < this.q.j || i + sizeOf(this.plan, { type, rot }).w > this.q.i + this.q.w || cells.some((c) => !this.q.cells.has(c) || this.busy.has(c))) return false;
    if (thingInfo(this.plan, type).blocks) {
      const left = new Set([...this.q.cells].filter((c) => !this.blocked.has(c) && !cells.includes(c)));
      if (!left.size || spread(left, [...left][0], this.plan.cols).size < left.size) return false;
      cells.forEach((c) => this.blocked.add(c));
    }
    cells.forEach((c) => this.busy.add(c));
    this.plan = addThing(this.plan, type, i, j, rot);
    return true;
  }
  private times(n: number, go: () => boolean) {
    for (let k = 0; k < n; k++) for (let t = 0; t < 25 && !go(); t++);
  }
  /** mit dem Rücken an einer Wand */
  wall(type: ThingType, n = 1) {
    const { i, j, w, h } = this.q;
    this.times(n, () => {
      const rot = this.r.int(0, 3), s = sizeOf(this.plan, { type, rot });
      const x = rot === 1 ? i + w - s.w : rot === 3 ? i : this.r.int(i, i + Math.max(0, w - s.w));
      const y = rot === 0 ? j : rot === 2 ? j + h - s.h : this.r.int(j, j + Math.max(0, h - s.h));
      return this.put(type, x, y, rot);
    });
  }
  /** in die Ecken, in großen Räumen ein Feld davon weg */
  corner(type: ThingType, n = 1) {
    const { i, j, w, h } = this.q, d = Math.min(w, h) >= 6 ? 1 : 0;
    const spots = [[i + d, j + d], [i + w - 1 - d, j + d], [i + w - 1 - d, j + h - 1 - d], [i + d, j + h - 1 - d]];
    const first = this.r.int(0, 3);
    for (let k = 0, left = n; k < 4 && left > 0; k++) {
      const [x, y] = spots[(first + k) % 4];
      if (this.put(type, x, y, 0)) left--;
    }
  }
  mid(type: ThingType) {
    const { i, j, w, h } = this.q, rot = h > w ? 1 : 0, s = sizeOf(this.plan, { type, rot });
    this.put(type, i + Math.floor((w - s.w) / 2), j + Math.floor((h - s.h) / 2), rot);
  }
  any(type: ThingType, n = 1) {
    const { i, j, w, h } = this.q;
    this.times(n, () => this.put(type, this.r.int(i, i + w - 1), this.r.int(j, j + h - 1), this.r.int(0, 3)));
  }
  private paint(cells: number[], f: Floor) {
    const a = this.plan.floor.split('');
    for (const c of cells) (a[c] = f), this.busy.add(c);
    this.plan = { ...this.plan, floor: a.join('') };
  }
  /** Becken in der Mitte, ringsum bleibt ein Weg frei */
  pool(f: Floor) {
    const { i, j, w, h } = this.q, cells: number[] = [];
    for (let y = j + 1; y < j + h - 1; y++) for (let x = i + 1; x < i + w - 1; x++) if (!this.busy.has(y * this.plan.cols + x) && this.q.cells.has(y * this.plan.cols + x)) cells.push(y * this.plan.cols + x);
    if (Math.min(w, h) >= 4) this.paint(cells, f);
  }
  /** zusammenhängender Fleck */
  patch(f: Floor, n: number) {
    const open = [...this.q.cells].filter((c) => !this.busy.has(c));
    if (!open.length) return;
    const cells = [this.r.of(open)];
    for (let t = 0; t < 60 && cells.length < n; t++) {
      const c = this.r.of(cells), [di, dj] = this.r.of(DIRS), m = c + di + dj * this.plan.cols;
      if (open.includes(m) && !cells.includes(m)) cells.push(m);
    }
    this.paint(cells, f);
  }
}
