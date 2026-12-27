import { addThing, levelOf, sizeOf, thingInfo, type Floor, type MapPlan } from './mapPlan';
import type { ThingType } from './mapThings';
import { PIECE_MAX_THINGS } from './planPiece';

/** Bäume, Büsche und Felsen locker verstreuen: für den Streupinsel im Editor und für ausgewürfelte Wildnis und Dörfer */
type Mix = readonly (readonly [ThingType, number])[];
/** was der Pinsel streut: Objekte mit ihrer Häufigkeit */
export const SCATTER = {
  leafy: [['tree', 8], ['willow', 1]],
  autumn: [['autumn', 1]],
  pines: [['pine', 1]],
  dead: [['deadtree', 4], ['stump', 2], ['log', 1]],
  warm: [['palm', 2], ['cactus', 1]],
  bushes: [['bush', 3], ['fern', 2]],
  rocks: [['rock', 4], ['boulder', 1], ['pebbles', 3]],
  flowers: [['flowers', 4], ['mushrooms', 1]],
} as const satisfies Record<string, Mix>;
export type ScatterKind = keyof typeof SCATTER;
export const SCATTER_KINDS = Object.keys(SCATTER) as ScatterKind[];
/** Chance je Feld */
export const SCATTER_DENSITY = { loose: 0.07, normal: 0.17, dense: 0.4 } as const;
export type ScatterDensity = keyof typeof SCATTER_DENSITY;

/** nur auf diesen Böden wächst etwas, nicht auf Dielen, Pflaster oder Lava */
const NATURAL = new Set<Floor>(['e', 'g', 'y', 'a', 'v', 'h', 'n', 'z', 'r', 'x', 'u', 'M']);
/** im flachen Wasser wächst nur das */
const WATER: Mix = [['reeds', 2], ['lilies', 3]];
const SCATTERED = new Set<string>([...Object.values(SCATTER).flat(), ...WATER].map(([type]) => type));
/** Felsen sind Mauern auf der Karte, davon passen nicht beliebig viele darauf */
const MAX_BLOCKERS = 200;

const pick = (mix: Mix, r: () => number): ThingType => {
  let n = r() * mix.reduce((s, [, w]) => s + w, 0);
  return (mix.find(([, w]) => (n -= w) < 0) ?? mix[0])[0];
};

export interface ScatterOptions {
  /** Chance je Feld, für alle gleich oder je Feld */
  density: number | ((n: number) => number);
  r: () => number;
  /** nichts ragt aus den gegebenen Feldern heraus */
  within?: boolean;
  /** so viele Objekte stehen danach höchstens auf der Karte */
  max?: number;
}

/**
 * Objekte auf die Felder streuen. Nichts steht übereinander, in einer Mauer, vor einer Tür, an einem Aufgang oder auf einer
 * Markierung. Felsen halten ringsum ein Feld Abstand zu Mauern, Kliffs und anderen Hindernissen, sie versperren also nie einen Weg.
 */
export function scatter(p: MapPlan, cells: Iterable<number>, kinds: readonly ScatterKind[] | Mix, { density, r, within, max = PIECE_MAX_THINGS }: ScatterOptions): MapPlan {
  const { cols, rows } = p, list = [...new Set(cells)], area = new Set(list);
  const mix = kinds.flatMap<readonly [ThingType, number]>((k) => {
    if (typeof k !== 'string') return [k];
    // jede gewählte Sorte kommt gleich oft vor
    const sum = SCATTER[k].reduce((s, [, w]) => s + w, 0);
    return SCATTER[k].map(([type, w]) => [type, w / sum] as const);
  });
  const wet = mix.some(([type]) => type === 'flowers');
  const busy = new Uint8Array(cols * rows), hard = new Uint8Array(cols * rows);
  const cellsOf = (t: { type: string; i: number; j: number; rot: number }) => {
    const s = sizeOf(p, t);
    return Array.from({ length: s.w * s.h }, (_, n) => [t.i + (n % s.w), t.j + Math.floor(n / s.w)] as const);
  };
  let blockers = 0;
  for (const t of p.things) {
    const blocks = !!thingInfo(p, t.type).blocks;
    if (blocks) blockers++;
    for (const [i, j] of cellsOf(t)) if (i < cols && j < rows) ((busy[j * cols + i] = 1), blocks && (hard[j * cols + i] = 1));
  }
  // vor Türen, an Aufgängen und auf Markierungen bleibt frei
  const clear = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && (busy[j * cols + i] = 1);
  const beside = (key: string) => {
    const [i, j] = key.slice(1).split(',').map(Number);
    clear(i, j), key[0] === 'h' ? clear(i, j - 1) : clear(i - 1, j);
  };
  for (const [key, kind] of Object.entries(p.edges)) if (kind !== 'wall' && kind !== 'window') beside(key);
  Object.keys(p.ramps).forEach(beside);
  for (const m of [...(p.traps ?? []), ...(p.notes ?? []), ...(p.letters ?? []), ...(p.starts ?? []), ...(p.ways ?? [])]) clear(Math.floor(m.x), Math.floor(m.y));
  for (const l of p.lines) {
    const n = Math.ceil(Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * 4);
    for (let k = 0; k <= n; k++) clear(Math.floor(l.x1 + ((l.x2 - l.x1) * k) / n), Math.floor(l.y1 + ((l.y2 - l.y1) * k) / n));
  }

  /** Rechteck ohne Mauer oder Stufe darin */
  const open = (i0: number, j0: number, i1: number, j1: number) => {
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        if (i > i0 && (p.edges[`v${i},${j}`] || levelOf(p, i, j) !== levelOf(p, i - 1, j))) return false;
        if (j > j0 && (p.edges[`h${i},${j}`] || levelOf(p, i, j) !== levelOf(p, i, j - 1))) return false;
      }
    return true;
  };
  const fits = (type: ThingType, i: number, j: number, w: number, h: number, water: boolean) => {
    if (i < 0 || j < 0 || i + w > cols || j + h > rows) return false;
    for (let y = j; y < j + h; y++)
      for (let x = i; x < i + w; x++) {
        const n = y * cols + x, f = p.floor[n] as Floor;
        if (busy[n] || p.cuts[`${x},${y}`] || (within && !area.has(n)) || (water ? f !== 'o' : !NATURAL.has(f))) return false;
      }
    if (!open(i, j, i + w - 1, j + h - 1)) return false;
    if (!thingInfo(p, type).blocks) return true;
    const i0 = Math.max(0, i - 1), j0 = Math.max(0, j - 1), i1 = Math.min(cols - 1, i + w), j1 = Math.min(rows - 1, j + h);
    for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) if (hard[y * cols + x] || p.floor[y * cols + x] === '.' || p.cuts[`${x},${y}`]) return false;
    return blockers < MAX_BLOCKERS && open(i0, j0, i1, j1);
  };

  // in zufälliger Reihenfolge, sonst bleiben große Bäume immer oben links
  for (let n = list.length - 1; n > 0; n--) {
    const k = Math.floor(r() * (n + 1));
    [list[n], list[k]] = [list[k], list[n]];
  }
  let out = p;
  for (const n of list) {
    if (out.things.length >= max) break;
    const water = p.floor[n] === 'o';
    if (r() >= (typeof density === 'number' ? density : density(n)) || (water && !wet) || !mix.length) continue;
    const type = pick(water ? WATER : mix, r), rot = Math.floor(r() * 4), s = sizeOf(p, { type, rot });
    const i = (n % cols) - Math.floor(r() * s.w), j = Math.floor(n / cols) - Math.floor(r() * s.h);
    if (!fits(type, i, j, s.w, s.h, water)) continue;
    const blocks = !!thingInfo(p, type).blocks;
    if (blocks) blockers++;
    out = addThing(out, type, i, j, rot);
    for (const [x, y] of cellsOf({ type, i, j, rot })) ((busy[y * cols + x] = 1), blocks && (hard[y * cols + x] = 1));
  }
  return out;
}

/** Bäume, Büsche, Felsen und Blumen von den Feldern nehmen, alles andere bleibt stehen */
export function unscatter(p: MapPlan, cells: Iterable<number>): MapPlan {
  const area = new Set(cells);
  const things = p.things.filter((t) => {
    if (!SCATTERED.has(t.type)) return true;
    const s = sizeOf(p, t);
    for (let j = t.j; j < t.j + s.h; j++) for (let i = t.i; i < t.i + s.w; i++) if (area.has(j * p.cols + i)) return false;
    return true;
  });
  return things.length === p.things.length ? p : { ...p, things };
}

/** Könnte hier überhaupt etwas wachsen? */
export const growsOn = (p: MapPlan, n: number, kinds: readonly ScatterKind[]) => NATURAL.has(p.floor[n] as Floor) || (p.floor[n] === 'o' && kinds.includes('flowers'));
