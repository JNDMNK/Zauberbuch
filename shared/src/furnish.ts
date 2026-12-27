import { addThing, sizeOf, thingInfo, type Floor, type MapPlan } from './mapPlan';
import type { ThingType } from './mapThings';

/** Bausteine der Generatoren: fester Zufall, zusammenhängende Felder, Räume einrichten */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

export type Rand = { (): number; int: (a: number, b: number) => number; of: <T>(a: readonly T[]) => T };
export function random(seed: number): Rand {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(r, { int: (x: number, y: number) => x + Math.floor(r() * (y - x + 1)), of: <T>(list: readonly T[]) => list[Math.floor(r() * list.length)] });
}

/** zusammenhängende Felder ab einem Startfeld */
export function spread(cells: Set<number>, from: number, cols: number): Set<number> {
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

export function footprint(p: MapPlan, t: { type: string; i: number; j: number; rot: number }, cols: number): number[] {
  const s = sizeOf(p, t), out: number[] = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) out.push((t.j + y) * cols + t.i + x);
  return out;
}

/** Raum als Rechteck und den Feldern darin, die wirklich dazugehören */
export interface Box {
  i: number;
  j: number;
  w: number;
  h: number;
  cells: Set<number>;
}
/** richtet einen Raum ein, ohne Türen zu verstellen oder ihn mit Säulen zu teilen */
export class Furnish {
  private busy: Set<number>;
  private blocked = new Set<number>();
  constructor(public plan: MapPlan, private q: Box, doorways: Set<number>, private r: Rand) {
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
  /** genau an diese Stelle, falls dort Platz ist */
  at(type: ThingType, i: number, j: number, rot = 0) {
    return this.put(type, i, j, rot);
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
