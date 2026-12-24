import { encodeFog, type MapGrid, type MapLight, type MapWall } from '@zauberbuch/shared';

/**
 * Bauplan einer selbst gebauten Karte. Aus ihm entstehen das Kartenbild (paint.ts) und alles, was die Karten schon
 * kennen: Mauern, Türen, Fenster, Lichtquellen und schwieriges Gelände.
 */
export const FLOORS = {
  '.': { name: 'Leer' },
  s: { name: 'Steinplatten' },
  c: { name: 'Pflaster' },
  w: { name: 'Holzdielen' },
  e: { name: 'Erde' },
  g: { name: 'Gras' },
  a: { name: 'Sand' },
  n: { name: 'Schnee' },
  r: { name: 'Geröll', hard: true },
  o: { name: 'Wasser', hard: true },
  l: { name: 'Lava', hard: true },
} as const satisfies Record<string, { name: string; hard?: boolean }>;
export type Floor = keyof typeof FLOORS;

export type EdgeKind = 'wall' | 'door' | 'secret' | 'window';

/** w × h in Feldern; light = helles Licht in Metern; blocks = versperrt Sicht und Weg; flat = liegt unter den anderen */
export const THINGS = {
  table: { name: 'Tisch', w: 2, h: 1 },
  round: { name: 'Runder Tisch', w: 1, h: 1 },
  chair: { name: 'Stuhl', w: 1, h: 1 },
  counter: { name: 'Tresen', w: 3, h: 1 },
  bed: { name: 'Bett', w: 1, h: 2 },
  shelf: { name: 'Regal', w: 2, h: 1 },
  rug: { name: 'Teppich', w: 3, h: 2, flat: true },
  chest: { name: 'Truhe', w: 1, h: 1 },
  barrel: { name: 'Fass', w: 1, h: 1 },
  crate: { name: 'Kiste', w: 1, h: 1 },
  stairs: { name: 'Treppe', w: 1, h: 2, flat: true },
  torch: { name: 'Fackel', w: 1, h: 1, light: 6 },
  candles: { name: 'Kerzen', w: 1, h: 1, light: 1.5 },
  fire: { name: 'Feuerstelle', w: 1, h: 1, light: 6 },
  pillar: { name: 'Säule', w: 1, h: 1, blocks: true },
  statue: { name: 'Statue', w: 1, h: 1, blocks: true },
  altar: { name: 'Altar', w: 2, h: 1 },
  tomb: { name: 'Sarkophag', w: 1, h: 2 },
  well: { name: 'Brunnen', w: 2, h: 2 },
  tree: { name: 'Baum', w: 2, h: 2 },
  bush: { name: 'Busch', w: 1, h: 1 },
  rock: { name: 'Fels', w: 1, h: 1, blocks: true },
  bones: { name: 'Knochen', w: 1, h: 1, flat: true },
} as const satisfies Record<string, { name: string; w: number; h: number; light?: number; blocks?: boolean; flat?: boolean }>;
export type ThingType = keyof typeof THINGS;
type ThingInfo = { name: string; w: number; h: number; light?: number; blocks?: boolean; flat?: boolean };
export const thingInfo = (t: ThingType): ThingInfo => THINGS[t];

export interface Thing {
  id: string;
  type: ThingType;
  /** obere linke Ecke in Feldern */
  i: number;
  j: number;
  /** Vierteldrehungen im Uhrzeigersinn */
  rot: number;
}

export interface MapPlan {
  v: 1;
  cols: number;
  rows: number;
  /** ein Zeichen je Feld, zeilenweise */
  floor: string;
  /** „h3,4“ = obere, „v3,4“ = linke Kante des Feldes 3,4 */
  edges: Record<string, EdgeKind>;
  things: Thing[];
}

let seq = 0;
const newId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptyPlan = (cols: number, rows: number, floor: Floor = '.'): MapPlan => ({ v: 1, cols, rows, floor: floor.repeat(cols * rows), edges: {}, things: [] });

export const floorAt = (p: MapPlan, i: number, j: number): Floor => (i < 0 || j < 0 || i >= p.cols || j >= p.rows ? '.' : (p.floor[j * p.cols + i] as Floor));

/** Größe eines Objekts in Feldern nach der Drehung */
export const sizeOf = (t: Pick<Thing, 'type' | 'rot'>) => (t.rot % 2 ? { w: THINGS[t.type].h, h: THINGS[t.type].w } : { w: THINGS[t.type].w, h: THINGS[t.type].h });

export function paintFloor(p: MapPlan, i0: number, j0: number, w: number, h: number, f: Floor): MapPlan {
  const a = p.floor.split('');
  for (let j = Math.max(0, j0); j < Math.min(p.rows, j0 + h); j++) for (let i = Math.max(0, i0); i < Math.min(p.cols, i0 + w); i++) a[j * p.cols + i] = f;
  const floor = a.join('');
  return floor === p.floor ? p : { ...p, floor };
}

/** Raum: Boden füllen, innere Kanten räumen, Mauern ringsum (vorhandene Türen bleiben) */
export function addRoom(p: MapPlan, i0: number, j0: number, w: number, h: number, f: Floor): MapPlan {
  const edges = { ...p.edges };
  for (let j = j0; j < j0 + h; j++)
    for (let i = i0; i < i0 + w; i++) {
      if (i > i0) delete edges[`v${i},${j}`];
      if (j > j0) delete edges[`h${i},${j}`];
    }
  const wall = (k: string) => (edges[k] ??= 'wall');
  for (let i = i0; i < i0 + w; i++) (wall(`h${i},${j0}`), wall(`h${i},${j0 + h}`));
  for (let j = j0; j < j0 + h; j++) (wall(`v${i0},${j}`), wall(`v${i0 + w},${j}`));
  return { ...paintFloor(p, i0, j0, w, h, f), edges };
}

/** gerade Linie zwischen zwei Rasterkreuzungen (waagerecht oder senkrecht) */
export function lineEdges(a: { x: number; y: number }, b: { x: number; y: number }): string[] {
  const out: string[] = [];
  if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) for (let i = Math.min(a.x, b.x); i < Math.max(a.x, b.x); i++) out.push(`h${i},${a.y}`);
  else for (let j = Math.min(a.y, b.y); j < Math.max(a.y, b.y); j++) out.push(`v${a.x},${j}`);
  return out;
}

export function setEdges(p: MapPlan, keys: string[], kind: EdgeKind | null): MapPlan {
  const edges = { ...p.edges };
  for (const k of keys)
    if (kind) edges[k] = kind;
    else delete edges[k];
  return { ...p, edges };
}

/** nächstgelegene Kante zu einem Punkt (in Feldern) */
export function edgeNear(p: MapPlan, x: number, y: number, max = 0.5, onlyExisting = false): string | null {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const list = [
    { k: `h${i},${j}`, d: v },
    { k: `h${i},${j + 1}`, d: 1 - v },
    { k: `v${i},${j}`, d: u },
    { k: `v${i + 1},${j}`, d: 1 - u },
  ].filter((e) => e.d <= max && (!onlyExisting || p.edges[e.k]));
  // vorhandene Mauern bevorzugen, damit eine Tür leicht zu treffen ist
  list.sort((a, b) => a.d - (p.edges[a.k] ? 0.35 : 0) - (b.d - (p.edges[b.k] ? 0.35 : 0)));
  return i < 0 || j < 0 || i >= p.cols || j >= p.rows ? null : (list[0]?.k ?? null);
}

export function thingAt(p: MapPlan, x: number, y: number): Thing | null {
  const hit = p.things.filter((t) => {
    const s = sizeOf(t);
    return x >= t.i && y >= t.j && x < t.i + s.w && y < t.j + s.h;
  });
  return hit.filter((t) => !thingInfo(t.type).flat).pop() ?? hit.pop() ?? null;
}

const clampThing = (p: MapPlan, t: Thing): Thing => {
  const s = sizeOf(t);
  return { ...t, i: Math.max(0, Math.min(p.cols - s.w, t.i)), j: Math.max(0, Math.min(p.rows - s.h, t.j)) };
};
export function addThing(p: MapPlan, type: ThingType, i: number, j: number, rot = 0): MapPlan {
  return { ...p, things: [...p.things, clampThing(p, { id: newId(), type, i, j, rot })] };
}
export const changeThing = (p: MapPlan, id: string, c: Partial<Thing>): MapPlan => ({ ...p, things: p.things.map((t) => (t.id === id ? clampThing(p, { ...t, ...c }) : t)) });
export const removeThing = (p: MapPlan, id: string): MapPlan => ({ ...p, things: p.things.filter((t) => t.id !== id) });

export const parseEdge = (k: string) => {
  const [i, j] = k.slice(1).split(',').map(Number);
  return { dir: k[0] as 'h' | 'v', i, j };
};

/** aneinanderliegende Mauerstücke zu langen Strecken zusammenfassen */
export function wallRuns(p: MapPlan, kinds: EdgeKind[]): { x1: number; y1: number; x2: number; y2: number }[] {
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const has = (k: string) => kinds.includes(p.edges[k]);
  for (let j = 0; j <= p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      if (!has(`h${i},${j}`)) continue;
      const s = i;
      while (i < p.cols && has(`h${i},${j}`)) i++;
      out.push({ x1: s, y1: j, x2: i, y2: j });
    }
  for (let i = 0; i <= p.cols; i++)
    for (let j = 0; j < p.rows; j++) {
      if (!has(`v${i},${j}`)) continue;
      const s = j;
      while (j < p.rows && has(`v${i},${j}`)) j++;
      out.push({ x1: i, y1: s, x2: i, y2: j });
    }
  return out;
}

export const planGrid = (p: MapPlan): MapGrid => ({ cols: p.cols, rows: p.rows, gridX0: 0, gridY0: 0, cell: 1 / p.cols, aspect: p.rows / p.cols });

/** Was die fertige Karte aus dem Bauplan übernimmt – im selben Format wie von Hand gesetzte Mauern und Lichter */
export function derive(p: MapPlan): { walls: MapWall[]; lights: MapLight[]; terrain: string; hardCells: number } {
  const X = (x: number) => x / p.cols;
  const Y = (y: number) => y / p.rows;
  const walls: MapWall[] = [];
  const push = (id: string, x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'], secret = false) =>
    walls.push({ id, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), kind, open: false, locked: false, secret });
  wallRuns(p, ['wall']).forEach((r, n) => push(`plan-w${n}`, r.x1, r.y1, r.x2, r.y2, 'wall'));
  for (const [k, kind] of Object.entries(p.edges)) {
    if (kind === 'wall') continue;
    const e = parseEdge(k);
    push(`plan-${k}`, e.i, e.j, e.dir === 'h' ? e.i + 1 : e.i, e.dir === 'h' ? e.j : e.j + 1, kind === 'window' ? 'window' : 'door', kind === 'secret');
  }
  const lights: MapLight[] = [];
  for (const t of p.things) {
    const info = thingInfo(t.type);
    const s = sizeOf(t);
    const cx = t.i + s.w / 2, cy = t.j + s.h / 2;
    if (info.light) lights.push({ id: `plan-${t.id}`, x: X(cx), y: Y(cy), bright: info.light, on: true, label: info.name });
    if (info.blocks) {
      const r = 0.3;
      const c: [number, number][] = [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]];
      c.forEach((a, n) => push(`plan-${t.id}-${n}`, a[0], a[1], c[(n + 1) % 4][0], c[(n + 1) % 4][1], 'wall'));
    }
  }
  const hard = Array.from(p.floor, (f) => !!(FLOORS[f as Floor] as { hard?: boolean }).hard);
  return { walls, lights, terrain: encodeFog(hard), hardCells: hard.filter(Boolean).length };
}

// ---------------------------------------------------------------- Beispiele

type Step = (p: MapPlan) => MapPlan;
const run = (p: MapPlan, steps: Step[]) => steps.reduce((x, f) => f(x), p);
const room = (i: number, j: number, w: number, h: number, f: Floor): Step => (p) => addRoom(p, i, j, w, h, f);
const fill = (i: number, j: number, w: number, h: number, f: Floor): Step => (p) => paintFloor(p, i, j, w, h, f);
const edge = (kind: EdgeKind | null, ...k: string[]): Step => (p) => setEdges(p, k, kind);
const put = (type: ThingType, i: number, j: number, rot = 0): Step => (p) => addThing(p, type, i, j, rot);

export const samplePlans: Record<'tavern' | 'crypt', () => MapPlan> = {
  tavern: () =>
    run(emptyPlan(24, 17, 'g'), [
      fill(0, 14, 24, 2, 'e'), fill(9, 12, 2, 2, 'e'), fill(20, 1, 3, 4, 'o'), fill(19, 2, 1, 2, 'o'), fill(21, 5, 2, 1, 'o'),
      room(3, 2, 10, 10, 'w'), room(13, 2, 5, 4, 'c'), room(13, 6, 5, 6, 'w'),
      edge('door', 'h9,12', 'h10,12', 'v13,4', 'v13,9', 'v18,3'),
      edge('window', 'h5,12', 'h6,12', 'v3,5', 'v3,6', 'v18,8', 'h15,12'),
      put('rug', 7, 8), put('counter', 9, 3, 1), put('barrel', 11, 2), put('barrel', 12, 2), put('shelf', 9, 2),
      put('table', 4, 4), put('chair', 4, 3, 2), put('chair', 5, 5), put('round', 5, 8), put('chair', 4, 8, 1), put('chair', 6, 8, 3), put('chair', 5, 7, 2),
      put('fire', 3, 10), put('candles', 7, 5), put('stairs', 12, 10),
      put('fire', 15, 2), put('crate', 17, 5), put('crate', 16, 5), put('table', 14, 4),
      put('bed', 14, 6), put('bed', 16, 6), put('chest', 17, 9), put('candles', 15, 11), put('rug', 14, 9),
      put('tree', 0, 1), put('tree', 1, 10), put('tree', 19, 10), put('bush', 19, 7), put('bush', 22, 8), put('well', 20, 12), put('rock', 23, 6), put('barrel', 18, 5), put('tree', 0, 5), put('bush', 7, 13),
    ]),
  crypt: () =>
    run(emptyPlan(24, 17), [
      room(1, 6, 5, 5, 's'), room(6, 8, 4, 1, 's'), room(10, 4, 8, 9, 's'), room(12, 1, 4, 3, 'c'), room(18, 8, 2, 1, 's'), room(20, 5, 3, 7, 's'), room(3, 13, 8, 3, 'e'), room(3, 11, 1, 2, 's'),
      edge('door', 'v6,8', 'v10,8', 'v18,8', 'v20,8', 'h3,11', 'h3,13'), edge('secret', 'h14,4'),
      fill(12, 10, 4, 2, 'o'), fill(6, 14, 2, 2, 'r'), fill(9, 13, 1, 1, 'r'),
      put('stairs', 1, 8), put('torch', 1, 6), put('torch', 5, 10), put('pillar', 11, 5), put('pillar', 16, 5), put('pillar', 11, 8), put('pillar', 16, 8),
      put('altar', 13, 6), put('candles', 12, 6), put('candles', 15, 6), put('statue', 13, 4), put('torch', 10, 12), put('torch', 17, 12),
      put('chest', 13, 1), put('chest', 14, 1), put('candles', 12, 3),
      put('tomb', 20, 5), put('tomb', 22, 5), put('tomb', 20, 10), put('tomb', 22, 10), put('bones', 21, 7), put('torch', 21, 11),
      put('bones', 5, 14), put('bones', 9, 15), put('rock', 10, 13),
    ]),
};
