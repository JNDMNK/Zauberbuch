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
