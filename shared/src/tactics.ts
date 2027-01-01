import type { MapGrid, MapWall } from './maps';
import { METERS_PER_CELL, blocksStep } from './maps';
import { climbs, levelGround, stepWalls, type Relief } from './relief';
import { blockerIndex, lineOfSight, toCell } from './vision';

/**
 * Taktische Hilfen auf der Karte (SRD 5.1, Raster mit 1,5 m je Feld, Diagonalen zählen wie gerade Felder):
 * erreichbare Felder im Zug, Flächen von Zauber-Schablonen und Abstände zwischen Figuren.
 */

type P = { x: number; y: number };

/** linke obere Zelle einer Figur (Mitte bei ungerader, Rasterkreuzung bei gerader Größe) */
export function tokenAnchor(g: MapGrid, t: P & { size?: number }): { i: number; j: number } {
  const c = toCell(g, t.x, t.y);
  const s = t.size ?? 1;
  return { i: Math.round(c.x - s / 2), j: Math.round(c.y - s / 2) };
}

/** alle Zellen, die eine Figur belegt */
export function tokenCells(g: MapGrid, t: P & { size?: number }): number[] {
  const a = tokenAnchor(g, t);
  const s = t.size ?? 1;
  const out: number[] = [];
  for (let dj = 0; dj < s; dj++)
    for (let di = 0; di < s; di++) {
      const i = a.i + di;
      const j = a.j + dj;
      if (i >= 0 && j >= 0 && i < g.cols && j < g.rows) out.push(j * g.cols + i);
    }
  return out;
}

/**
 * Erreichbare Felder mit einer Bewegungsrate (Meter): kürzeste Wege über die acht Nachbarfelder (schwieriges Gelände
 * kostet doppelt), Mauern und
 * Fenster und geschlossene Türen versperren den Schritt. `passable` schränkt zusätzlich ein (z. B. nur aufgedeckte Felder).
 * Kliffkanten (`relief`) versperren den Schritt in beide Richtungen, außer an Aufgängen; Klettern kostet ein Feld mehr.
 * Ergebnis: Feldindex → benötigte Felder (für Größe > 1 inklusive der belegten Zellen).
 */
export function reachableCells(g: MapGrid, walls: MapWall[], token: P & { size?: number }, speedM: number, passable?: (index: number) => boolean, difficult?: (index: number) => boolean, relief: Relief | null = null): Map<number, number> {
  const budget = Math.floor(speedM / METERS_PER_CELL + 1e-9);
  const size = token.size ?? 1;
  // Fenster und Gittertore lassen Blicke durch, aber niemanden hindurchgehen
  const idx = blockerIndex(g, stepWalls(g, walls.map((w) => (blocksStep(w) ? { ...w, kind: 'wall' as const } : w)), relief));
  const level = relief && levelGround(g, relief, size);
  const climb = relief && climbs(relief, size);
  const start = tokenAnchor(g, token);
  const fits = (i: number, j: number) => {
    if (i < 0 || j < 0 || i + size > g.cols || j + size > g.rows) return false;
    if (level && !level(i, j)) return false;
    if (!passable) return true;
    for (let dj = 0; dj < size; dj++) for (let di = 0; di < size; di++) if (!passable((j + dj) * g.cols + i + di)) return false;
    return true;
  };
  /** Schritt in ein Feld mit schwierigem Gelände kostet doppelt (bei großen Figuren: irgendeine belegte Zelle) */
  const stepCost = (i: number, j: number) => {
    if (!difficult) return 1;
    for (let dj = 0; dj < size; dj++) for (let di = 0; di < size; di++) if (difficult((j + dj) * g.cols + i + di)) return 2;
    return 1;
  };
  const dist = new Map<number, number>([[start.j * g.cols + start.i, 0]]);
  // Kosten sind 1 bis 3 → Warteschlange je Kostenstufe
  const buckets: { i: number; j: number }[][] = [[start]];
  const half = size / 2;
  for (let d = 0; d <= budget; d++) {
    for (const c of buckets[d] ?? []) {
      if (dist.get(c.j * g.cols + c.i) !== d) continue;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const i = c.i + di;
          const j = c.j + dj;
          if (!fits(i, j)) continue;
          const nd = d + stepCost(i, j) + (climb?.(c.i, c.j, di, dj) ? 1 : 0);
          const k = j * g.cols + i;
          if (nd > budget || (dist.has(k) && dist.get(k)! <= nd)) continue;
          if (!lineOfSight(idx, { x: c.i + half, y: c.j + half }, { x: i + half, y: j + half })) continue;
          // diagonal nicht durch eine Mauerecke schlüpfen
          if (di && dj && !lineOfSight(idx, { x: c.i + half, y: c.j + half }, { x: i + half, y: c.j + half }) && !lineOfSight(idx, { x: c.i + half, y: c.j + half }, { x: c.i + half, y: j + half })) continue;
          dist.set(k, nd);
          (buckets[nd] ??= []).push({ i, j });
        }
    }
  }
  const out = new Map<number, number>();
  for (const [k, d] of dist) {
    const i = k % g.cols;
    const j = Math.floor(k / g.cols);
    for (let dj = 0; dj < size; dj++)
      for (let di = 0; di < size; di++) {
        const kk = (j + dj) * g.cols + i + di;
        if (!out.has(kk) || out.get(kk)! > d) out.set(kk, d);
      }
  }
  return out;
}

export const TEMPLATE_SHAPES = ['sphere', 'cone', 'line', 'cube'] as const;
export type TemplateShape = (typeof TEMPLATE_SHAPES)[number];
/** übliche Größen (m) je Form – Feuerball, Brennende Hände, Blitz, Donnerwoge */
export const TEMPLATE_DEFAULT_SIZE: Record<TemplateShape, number> = { sphere: 6, cone: 4.5, line: 30, cube: 4.5 };

/** Ursprung einer Schablone: Kugel und Würfel an Rasterkreuzungen, Linie aus der Feldmitte, Kegel im Halbfeld-Raster (Ecke, Kantenmitte, Mitte) */
export function templateOrigin(g: MapGrid, shape: TemplateShape, x: number, y: number): P {
  const c = toCell(g, x, y);
  const p =
    shape === 'line' ? { x: Math.floor(c.x) + 0.5, y: Math.floor(c.y) + 0.5 } : shape === 'cone' ? { x: Math.round(c.x * 2) / 2, y: Math.round(c.y * 2) / 2 } : { x: Math.round(c.x), y: Math.round(c.y) };
  return { x: g.gridX0 + p.x * g.cell, y: (g.gridY0 + p.y * g.cell) / g.aspect };
}

const HALF_CONE = Math.atan(0.5);

/** Ursprung, Länge und Richtung einer Schablone in Rasterkoordinaten */
export function templateFrame(g: MapGrid, origin: P, target: P, sizeM: number) {
  const o = toCell(g, origin.x, origin.y);
  const tg = toCell(g, target.x, target.y);
  const len = Math.hypot(tg.x - o.x, tg.y - o.y);
  const [dx, dy] = len < 1e-6 ? [1, 0] : [(tg.x - o.x) / len, (tg.y - o.y) / len];
  return { o, L: sizeM / METERS_PER_CELL, dx, dy, sx: tg.x >= o.x ? 1 : -1, sy: tg.y >= o.y ? 1 : -1 };
}

/** Umriss einer Schablone als SVG-Pfad in Rasterkoordinaten (1 = ein Feld) – dieselbe Fläche, nach der `templateCells` rechnet */
export function templatePath(g: MapGrid, shape: TemplateShape, origin: P, target: P, sizeM: number): string {
  const { o, L, dx, dy, sx, sy } = templateFrame(g, origin, target, sizeM);
  const at = (x: number, y: number) => `${+x.toFixed(3)} ${+y.toFixed(3)}`;
  if (shape === 'sphere') return `M${at(o.x - L, o.y)}A${L} ${L} 0 1 1 ${at(o.x + L, o.y)}A${L} ${L} 0 1 1 ${at(o.x - L, o.y)}Z`;
  if (shape === 'cube') return `M${at(o.x, o.y)}L${at(o.x + sx * L, o.y)}L${at(o.x + sx * L, o.y + sy * L)}L${at(o.x, o.y + sy * L)}Z`;
  if (shape === 'cone') {
    const a = Math.atan2(dy, dx);
    const end = (w: number) => at(o.x + Math.cos(w) * L, o.y + Math.sin(w) * L);
    return `M${at(o.x, o.y)}L${end(a - HALF_CONE)}A${L} ${L} 0 0 1 ${end(a + HALF_CONE)}Z`;
  }
  // Linie: beginnt an der hinteren Kante des eigenen Felds, 1,5 m breit
  const corner = (along: number, side: number) => at(o.x + dx * along - dy * side, o.y + dy * along + dx * side);
  return `M${corner(-0.5, -0.5)}L${corner(L - 0.5, -0.5)}L${corner(L - 0.5, 0.5)}L${corner(-0.5, 0.5)}Z`;
}

/**
 * Felder, die eine Schablone trifft (Feldmitte liegt in der Fläche). Kugel: Radius um den Ursprung; Kegel: Länge,
 * Breite am Ende = Länge (halber Öffnungswinkel ≈ 26,6°); Linie: Länge × 1,5 m; Würfel: Kantenlänge vom Ursprung
 * in Richtung des Zielpunkts. origin/target in Bildkoordinaten.
 */
export function templateCells(g: MapGrid, shape: TemplateShape, origin: P, target: P, sizeM: number): Set<number> {
  const { o, L, dx, dy, sx, sy } = templateFrame(g, origin, target, sizeM);
  const out = new Set<number>();
  const eps = 1e-6;
  for (let j = 0; j < g.rows; j++)
    for (let i = 0; i < g.cols; i++) {
      const cx = i + 0.5 - o.x;
      const cy = j + 0.5 - o.y;
      const d = Math.hypot(cx, cy);
      let hit = false;
      if (shape === 'sphere') hit = d <= L + eps;
      else if (shape === 'cone') hit = d > eps && d <= L + eps && Math.acos(Math.max(-1, Math.min(1, (cx * dx + cy * dy) / d))) <= HALF_CONE + 0.02;
      else if (shape === 'line') {
        const along = cx * dx + cy * dy;
        const perp = Math.abs(-cx * dy + cy * dx);
        hit = along > -0.5 + eps && along <= L - 0.5 + eps && perp < 0.5 - eps;
      } else {
        const u = cx * sx;
        const v = cy * sy;
        hit = u > 0 && u < L && v > 0 && v < L;
      }
      if (hit) out.add(j * g.cols + i);
    }
  return out;
}

/** Abstand zweier Figuren in Metern (Kante zu Kante wie bei Reichweiten, angrenzend = 1,5 m) */
export function tokenDistanceM(g: MapGrid, a: P & { size?: number }, b: P & { size?: number }): number {
  const ca = tokenAnchor(g, a);
  const cb = tokenAnchor(g, b);
  const sa = a.size ?? 1;
  const sb = b.size ?? 1;
  const gap = (a0: number, as: number, b0: number, bs: number) => Math.max(0, b0 - (a0 + as - 1), a0 - (b0 + bs - 1));
  return Math.max(gap(ca.i, sa, cb.i, sb), gap(ca.j, sa, cb.j, sb)) * METERS_PER_CELL;
}

/** Zahl mit Komma/Punkt → Meter; Fuß werden umgerechnet (5 Fuß = 1,5 m) */
const toMeters = (n: string, unit: string) => {
  const v = Number(n.replace(',', '.'));
  return /^(fu|foot|feet|ft)/i.test(unit) ? Math.round((v * 0.3) * 10) / 10 : v;
};

/**
 * Fläche eines Zaubers aus Reichweite und Beschreibung lesen (deutsch und englisch), z. B. „Kugel mit 6 m Radius“,
 * „4,5-m-Kegel“, „Linie von 30 m Länge“, „20-foot-radius sphere“, „15-foot cone“. null, wenn nichts gefunden.
 */
export function spellArea(texts: (string | null | undefined)[]): { shape: TemplateShape; size: number } | null {
  const text = texts.filter(Boolean).join('\n');
  const num = '(\\d+(?:[.,]\\d+)?)';
  const unit = '\\s*-?\\s*(m(?:eter)?|fu(?:ß|ss)|foot|feet|ft)\\.?';
  const tries: [TemplateShape, RegExp][] = [
    ['sphere', new RegExp(`${num}${unit}\\s*-?\\s*(?:radius|halbmesser)`, 'i')],
    ['sphere', new RegExp(`(?:kugel|sphäre|sphere|zylinder|cylinder|kreis|radius)[^.\\d]{0,30}?${num}${unit}`, 'i')],
    ['cone', new RegExp(`${num}${unit}\\s*-?\\s*(?:langen?\\s+)?(?:kegel|cone)`, 'i')],
    ['cone', new RegExp(`(?:kegel|cone)[^.\\d]{0,30}?${num}${unit}`, 'i')],
    ['line', new RegExp(`(?:linie|line)[^.\\d]{0,30}?${num}${unit}`, 'i')],
    ['line', new RegExp(`${num}${unit}\\s*-?\\s*(?:lange\\s+)?(?:linie|line)`, 'i')],
    ['cube', new RegExp(`${num}${unit}\\s*-?\\s*(?:würfel|cube)`, 'i')],
    ['cube', new RegExp(`(?:würfel|cube)[^.\\d]{0,30}?${num}${unit}`, 'i')],
  ];
  for (const [shape, re] of tries) {
    const m = re.exec(text);
    if (m) {
      const size = toMeters(m[1], m[2]);
      if (size > 0 && size <= 300) return { shape, size };
    }
  }
  return null;
}

/** Reichweite eines Zaubers in Metern (Selbst/Berührung = 0/1,5); null, wenn unbekannt */
export function spellRangeMeters(range: string | null | undefined): number | null {
  if (!range) return null;
  if (/^(selbst|self)/i.test(range.trim())) return 0;
  if (/(berührung|touch)/i.test(range)) return 1.5;
  const m = /(\d+(?:[.,]\d+)?)\s*-?\s*(m(?:eter)?|fu(?:ß|ss)|foot|feet|ft)\b/i.exec(range);
  return m ? toMeters(m[1], m[2]) : null;
}
