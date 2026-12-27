import { decodeFog, encodeFog, type MapWall } from './maps';
import { isPlanPart, type MapPlan, type PlanResize } from './mapPlan';
import { shiftPart } from './planPiece';
import { decodeFogDetail, encodeFogDetail } from './sightArea';
import { clampTvFrame, type TvFrame } from './tvView';

/**
 * Selbst gebaute Karte vergrößern oder zuschneiden: Alles, was außerhalb des Bauplans auf ihr liegt, rückt mit. Punkte
 * (0–1 des Bildes) und Zellen beziehen sich auf die neue Größe; neue Listen mit x und y brauchen hier nur einen Aufruf.
 */
type Size = Pick<MapPlan, 'cols' | 'rows'>;
type XY = { x: number; y: number };
const unit = (v: number, max: number) => Math.min(1, Math.max(0, v / max));

export function reframe(by: PlanResize, to: Size) {
  const field = (p: XY) => ({ x: p.x * by.cols + by.x, y: p.y * by.rows + by.y });
  const inside = (p: XY) => p.x >= -1e-9 && p.y >= -1e-9 && p.x <= to.cols + 1e-9 && p.y <= to.rows + 1e-9;
  const share = (p: XY) => ({ x: unit(p.x, to.cols), y: unit(p.y, to.rows) });
  /** Zelle n der alten Karte auf der neuen, -1 = weggefallen */
  const cell = (n: number) => {
    const i = (n % by.cols) + by.x, j = Math.floor(n / by.cols) + by.y;
    return i < 0 || j < 0 || i >= to.cols || j >= to.rows ? -1 : j * to.cols + i;
  };
  return {
    /** Punkte, die außerhalb liegen, rücken an den Rand */
    pull: <T extends XY>(l: T[]): T[] => l.map((p) => ({ ...p, ...share(field(p)) })),
    /** Punkte, die außerhalb liegen, fallen weg */
    drop: <T extends XY>(l: T[]): T[] => l.filter((p) => inside(field(p))).map((p) => ({ ...p, ...share(field(p)) })),
    /** Figuren bleiben ganz auf der Karte */
    tokens: <T extends XY & { size?: number }>(l: T[]): T[] =>
      l.map((t) => {
        const p = field(t), half = (t.size ?? 1) / 2, fit = (v: number, max: number) => Math.min(max - half, Math.max(half, v));
        return { ...t, ...share({ x: fit(p.x, to.cols), y: fit(p.y, to.rows) }) };
      }),
    /** Zauber-Schablonen: nur, wenn Ursprung und Ziel auf der Karte bleiben */
    templates: <T extends { ox: number; oy: number; tx: number; ty: number }>(l: T[]): T[] =>
      l.flatMap((t) => {
        const a = field({ x: t.ox, y: t.oy }), b = field({ x: t.tx, y: t.ty });
        if (!inside(a) || !inside(b)) return [];
        const o = share(a), z = share(b);
        return [{ ...t, ox: o.x, oy: o.y, tx: z.x, ty: z.y }];
      }),
    /** Rahmen für den Fernseher: zeigt weiter dieselbe Stelle, soweit sie noch da ist */
    frame: (f: TvFrame): TvFrame => clampTvFrame({ ...share(field(f)), w: (f.w * by.cols) / to.cols }, to.rows / to.cols),
    /** Mauern: von Hand gesetzte werden am Rand gekappt, die aus dem Bauplan bekommen ihre neue Kennung */
    walls: (l: MapWall[]): MapWall[] =>
      l.flatMap((w) => {
        const c = clip(field({ x: w.x1, y: w.y1 }), field({ x: w.x2, y: w.y2 }), to);
        if (!c) return [];
        const a = share(c[0]), b = share(c[1]);
        return [{ ...w, id: isPlanPart(w) ? shiftPart(w.id, by.x, by.y) : w.id, x1: a.x, y1: a.y, x2: b.x, y2: b.y }];
      }),
    /** Zellen als Bitfolge (Nebel, Gelände); neue Zellen sind aus */
    cells: (raw: string): string => {
      if (!raw) return raw;
      const out = Array<boolean>(to.cols * to.rows).fill(false);
      decodeFog(raw, by.cols * by.rows).forEach((v, n) => v && cell(n) >= 0 && (out[cell(n)] = true));
      return encodeFog(out);
    },
    detail: (raw: string): string => (raw ? encodeFogDetail(new Map([...decodeFogDetail(raw)].flatMap(([n, d]) => (cell(n) >= 0 ? [[cell(n), d] as const] : [])))) : raw),
  };
}

/** Strecke auf das Rechteck der Karte kürzen (Liang-Barsky); null = liegt ganz außerhalb */
function clip(a: XY, b: XY, to: Size): [XY, XY] | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  let s = 0, e = 1;
  for (const [d, q] of [[-dx, a.x], [dx, to.cols - a.x], [-dy, a.y], [dy, to.rows - a.y]]) {
    if (Math.abs(d) < 1e-9) {
      if (q < -1e-9) return null;
    } else if (d < 0) s = Math.max(s, q / d);
    else e = Math.min(e, q / d);
  }
  if (e - s < 1e-6) return null;
  return [{ x: a.x + dx * s, y: a.y + dy * s }, { x: a.x + dx * e, y: a.y + dy * e }];
}
