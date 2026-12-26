import { arcPoints, type Arc } from '@zauberbuch/shared';

/** Zeichenhilfen des Karten-Editors; S = Pixel je Feld */
export const S = 64;
export type Ctx = CanvasRenderingContext2D;

/** wiederholbarer Zufall, damit dieselbe Karte immer gleich aussieht */
export function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];
export const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
export const rr = (c: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
};
/** Zwickel einer runden Ecke, zwischen Ecke und Bogen; lip = so viele Pixel über die geraden Kanten hinaus */
export function nookPath(a: Arc, d = new Path2D(), lip = 0): Path2D {
  const X = a.x * S - a.sx * lip, Y = a.y * S - a.sy * lip;
  d.moveTo(X, Y);
  d.lineTo((a.x + a.sx * a.r) * S, Y);
  for (const q of arcPoints(a)) d.lineTo(q.x * S, q.y * S);
  d.lineTo(X, (a.y + a.sy * a.r) * S);
  d.closePath();
  return d;
}
/** nur außerhalb der Zwickel weiterzeichnen (sie überlappen sich nie) */
export function spareNooks(c: Ctx, arcs: Arc[], cols: number, rows: number, lip = 0) {
  if (!arcs.length) return;
  const d = new Path2D();
  d.rect(-S, -S, (cols + 2) * S, (rows + 2) * S);
  for (const a of arcs) nookPath(a, d, lip);
  c.clip(d, 'evenodd');
}
export const circle = (c: Ctx, x: number, y: number, r: number) => (c.beginPath(), c.arc(x, y, r, 0, Math.PI * 2));

// ---------------------------------------------------------------- Objekte (Ursprung in der Mitte, Maße in Pixeln)

export const wood = (c: Ctx, x: number, y: number, w: number, h: number, r = 4, col = '#9a6a3c') => {
  c.fillStyle = col;
  c.strokeStyle = '#3d220e';
  c.lineWidth = 2.5;
  rr(c, x, y, w, h, r);
  c.fill();
  c.save();
  c.clip();
  c.lineWidth = 1.3;
  c.strokeStyle = 'rgba(60,32,12,.45)';
  const long = w >= h;
  for (let k = 11; k < (long ? h : w); k += 11) (c.beginPath(), long ? (c.moveTo(x, y + k), c.lineTo(x + w, y + k)) : (c.moveTo(x + k, y), c.lineTo(x + k, y + h)), c.stroke());
  c.fillStyle = 'rgba(255,222,170,.25)';
  c.fillRect(x, y, w, 4);
  c.restore();
  rr(c, x, y, w, h, r);
  c.stroke();
};
export const stone = (c: Ctx, col = '#aaa395') => ((c.fillStyle = col), (c.strokeStyle = '#38302a'), (c.lineWidth = 2.5));
export const glow = (c: Ctx, r: number) => {
  const g = c.createRadialGradient(0, 0, 2, 0, 0, r);
  g.addColorStop(0, 'rgba(255,190,80,.5)');
  g.addColorStop(1, 'rgba(255,150,40,0)');
  c.fillStyle = g;
  circle(c, 0, 0, r);
  c.fill();
};
export const flame = (c: Ctx, s: number) => {
  for (const [col, k] of [['#e2541a', 1], ['#f79a28', 0.72], ['#ffe487', 0.4]] as const) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, -s * k);
    c.bezierCurveTo(s * 0.9 * k, -s * 0.1, s * 0.6 * k, s * 0.6 * k, 0, s * 0.6 * k);
    c.bezierCurveTo(-s * 0.6 * k, s * 0.6 * k, -s * 0.9 * k, -s * 0.1, 0, -s * k);
    c.fill();
  }
};
export const leaves = (c: Ctx, R: number, n: number, cols: readonly string[], seed: number) => {
  const r = rng(seed);
  c.fillStyle = '#2c4420';
  c.beginPath();
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = Math.cos(a) * R * 0.68, y = Math.sin(a) * R * 0.68, s = R * (0.3 + r() * 0.08);
    c.moveTo(x + s, y);
    c.arc(x, y, s, 0, 7);
  }
  c.arc(0, 0, R * 0.7, 0, 7);
  c.fill();
  for (let k = 0; k < n * 5; k++) {
    const a = r() * 7, d = Math.sqrt(r()) * R * 0.78;
    c.fillStyle = cols[Math.min(cols.length - 1, Math.floor(((-Math.cos(a - 0.8) * -1 * d) / R + 1) * 0.5 * cols.length))] ?? cols[0];
    c.beginPath();
    c.ellipse(Math.cos(a) * d, Math.sin(a) * d, R * 0.13, R * 0.08, r() * 7, 0, 7);
    c.fill();
  }
};

export type P = readonly [number, number];
export const INK = '#2c221a';
export const TAU = Math.PI * 2;
/** Fläche mit Kontur; danach ist der Pfad noch gesetzt */
export const paint = (c: Ctx, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => {
  c.fillStyle = col;
  c.fill();
  if (!ink) return;
  c.strokeStyle = ink;
  c.lineWidth = lw;
  c.stroke();
};
export const disc = (c: Ctx, x: number, y: number, r: number, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => (circle(c, x, y, r), paint(c, col, ink, lw));
export const box = (c: Ctx, x: number, y: number, w: number, h: number, r: number, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => (rr(c, x, y, w, h, r), paint(c, col, ink, lw));
export const poly = (c: Ctx, pts: readonly P[], col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => {
  c.beginPath();
  pts.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  paint(c, col, ink, lw);
};
export const line = (c: Ctx, w: number, col: string, ...segs: (readonly [number, number, number, number])[]) => {
  c.lineWidth = w;
  c.strokeStyle = col;
  c.beginPath();
  for (const [a, b, d, e] of segs) (c.moveTo(a, b), c.lineTo(d, e));
  c.stroke();
};
export const oval = (c: Ctx, x: number, y: number, rx: number, ry: number, col: string, ink: string | null = INK, a = 0, lw = 2.2) => (c.beginPath(), c.ellipse(x, y, rx, ry, a, 0, TAU), paint(c, col, ink, lw));
export const at = (c: Ctx, x: number, y: number, draw: () => void, a = 0, k = 1) => (c.save(), c.translate(x, y), c.rotate(a), c.scale(k, k), draw(), c.restore());
export const metal = (c: Ctx, r: number, light = '#b9bec4', dark = '#50565e') => {
  const g = c.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, light), g.addColorStop(1, dark);
  return g;
};
export const ring = (n: number, r: number, off = 0): P[] => Array.from({ length: n }, (_, k) => [Math.cos((k / n) * TAU + off) * r, Math.sin((k / n) * TAU + off) * r] as const);
