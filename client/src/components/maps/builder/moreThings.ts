import { circle, flame, glow, leaves, pick, rng, rr, wood, type Ctx } from './sketch';

type P = readonly [number, number];
const INK = '#2c221a';
const TAU = Math.PI * 2;
/** Fläche mit Kontur; danach ist der Pfad noch gesetzt */
const paint = (c: Ctx, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => {
  c.fillStyle = col;
  c.fill();
  if (!ink) return;
  c.strokeStyle = ink;
  c.lineWidth = lw;
  c.stroke();
};
const disc = (c: Ctx, x: number, y: number, r: number, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => (circle(c, x, y, r), paint(c, col, ink, lw));
const box = (c: Ctx, x: number, y: number, w: number, h: number, r: number, col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => (rr(c, x, y, w, h, r), paint(c, col, ink, lw));
const poly = (c: Ctx, pts: readonly P[], col: string | CanvasGradient, ink: string | null = INK, lw = 2.2) => {
  c.beginPath();
  pts.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  paint(c, col, ink, lw);
};
const line = (c: Ctx, w: number, col: string, ...segs: (readonly [number, number, number, number])[]) => {
  c.lineWidth = w;
  c.strokeStyle = col;
  c.beginPath();
  for (const [a, b, d, e] of segs) (c.moveTo(a, b), c.lineTo(d, e));
  c.stroke();
};
const oval = (c: Ctx, x: number, y: number, rx: number, ry: number, col: string, ink: string | null = INK, a = 0, lw = 2.2) => (c.beginPath(), c.ellipse(x, y, rx, ry, a, 0, TAU), paint(c, col, ink, lw));
const at = (c: Ctx, x: number, y: number, draw: () => void, a = 0, k = 1) => (c.save(), c.translate(x, y), c.rotate(a), c.scale(k, k), draw(), c.restore());
const metal = (c: Ctx, r: number, light = '#b9bec4', dark = '#50565e') => {
  const g = c.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, light), g.addColorStop(1, dark);
  return g;
};
const ring = (n: number, r: number, off = 0): P[] => Array.from({ length: n }, (_, k) => [Math.cos((k / n) * TAU + off) * r, Math.sin((k / n) * TAU + off) * r] as const);
const barrel = (c: Ctx) => {
  disc(c, 0, 0, 21, '#8a5a2e', '#33302e', 4.5);
  line(c, 1.6, 'rgba(50,26,8,.6)', [-11, -15, -11, 15], [-4, -18, -4, 18], [4, -18, 4, 18], [11, -15, 11, 15]);
};
const crate = (c: Ctx, s = 23) => {
  wood(c, -s, -s, s * 2, s * 2, 2, '#a9793f');
  line(c, 5, '#6b431d', [5 - s, 5 - s, s - 5, s - 5], [s - 5, 5 - s, 5 - s, s - 5]);
  c.strokeRect(4 - s, 4 - s, s * 2 - 8, s * 2 - 8);
};
const bottle = (c: Ctx, x: number, y: number, col: string, r = 6) => (disc(c, x, y, r, col, INK, 1.5), disc(c, x, y, r * 0.42, '#d8c49a', INK, 1), oval(c, x - r * 0.4, y - r * 0.5, r * 0.25, r * 0.18, 'rgba(255,255,255,.75)', null));
const skull = (c: Ctx, x: number, y: number, k = 1) =>
  at(c, x, y, () => {
    box(c, -5, 4, 10, 8, 2, '#d8cdb2', '#5d5240', 1.6);
    disc(c, 0, 0, 9, '#ece3cd', '#5d5240', 1.6);
    disc(c, -3.4, 1, 2.3, '#33291c', null);
    disc(c, 3.4, 1, 2.3, '#33291c', null);
  }, 0, k);
const cloth = (c: Ctx, x: number, y: number, w: number, h: number, col: string) => {
  box(c, x, y, w, h, 6, col);
  line(c, 1.5, 'rgba(0,0,0,.16)', [x + w * 0.3, y + 5, x + w * 0.24, y + h - 5], [x + w * 0.66, y + 5, x + w * 0.72, y + h - 5]);
};

export const MORE = {
  // ---- Möbel
  armchair: (c: Ctx) => {
    box(c, -24, -23, 48, 46, 11, '#6e2b28');
    box(c, -14, -11, 28, 31, 6, '#a5473f');
    line(c, 2, 'rgba(255,220,190,.35)', [-10, -7, 10, -7]);
  },
  stool: (c: Ctx) => {
    disc(c, 0, 0, 14, '#a87443', '#3d220e', 2.5);
    circle(c, 0, 0, 9), (c.strokeStyle = 'rgba(60,32,12,.45)'), (c.lineWidth = 1.4), c.stroke();
  },
  bench: (c: Ctx, W: number) => (wood(c, -W / 2 + 14, -17, 8, 34, 2, '#6b4322'), wood(c, W / 2 - 22, -17, 8, 34, 2, '#6b4322'), wood(c, -W / 2 + 6, -12, W - 12, 24, 3, '#a87443')),
  throne: (c: Ctx) => {
    box(c, -25, -27, 50, 52, 5, '#c79a37', '#4d360c', 2.5);
    box(c, -15, -14, 30, 36, 4, '#7c2140');
    box(c, -25, -28, 50, 13, 4, '#e0b951', '#4d360c', 2.5);
    for (const x of [-20, 0, 20]) disc(c, x, -21.5, 3.6, x ? '#2e7a8c' : '#b3282d', '#4d360c', 1.4);
  },
  desk: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -23, W - 10, 46, 4, '#7d4f29');
    at(c, -12, 1, () => (box(c, -15, -11, 30, 22, 1, '#efe4c6', '#8b7748', 1.4), line(c, 1.2, 'rgba(70,50,30,.6)', [-11, -6, 10, -6], [-11, -1, 11, -1], [-11, 4, 5, 4])), -0.12);
    disc(c, 36, -8, 5, '#23303d');
    line(c, 2, '#f4efe2', [37, -8, 48, -19]);
    box(c, 26, 5, 22, 13, 2, '#8c2f2b');
  },
  banquet: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 6, -H / 2 + 16, W - 12, H - 32, 6, '#8f5f34');
    c.fillStyle = '#efe6d2';
    c.fillRect(-W / 2 + 6, -11, W - 12, 22);
    for (const x of [-92, -46, 0, 46, 92]) for (const y of [-29, 29]) (disc(c, x, y, 9, '#d9d2c2', INK, 1.5), disc(c, x, y, 5, '#b9b09c', null), disc(c, x + 15, y, 3.6, '#c79a37', INK, 1.2));
    oval(c, 0, 0, 22, 10, '#a8763f'), oval(c, 0, -1, 13, 7, '#b3602c');
    for (const x of [-66, 66]) (disc(c, x, 0, 8, '#c0402f', INK, 1.4), disc(c, x + 9, 2, 6, '#7fa03e', INK, 1.4), disc(c, x - 8, 3, 6, '#d6a83a', INK, 1.4));
  },
  doublebed: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 5, -H / 2 + 4, W - 10, H - 8, 5, '#6b4322');
    box(c, -W / 2 + 10, -H / 2 + 11, W - 20, H - 21, 5, '#efe6d2', null);
    for (const x of [-49, 5]) box(c, x, -H / 2 + 15, 44, 23, 7, '#fffaf0', 'rgba(80,60,40,.5)', 1.5);
    cloth(c, -W / 2 + 9, -14, W - 18, H / 2 + 6, '#2f5468');
    box(c, -W / 2 + 9, -14, W - 18, 12, 4, '#4b7a91', null);
  },
  bedroll: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 10, -H / 2 + 8, W - 20, H - 16, 9, '#6e7a4b');
    box(c, -W / 2 + 15, -H / 2 + 13, W - 30, 20, 7, '#d9c9a4', 'rgba(60,40,20,.5)', 1.4);
    box(c, -W / 2 + 10, -14, W - 20, H / 2 + 6, 7, '#85935c');
    line(c, 3, '#5a4225', [-W / 2 + 10, 12, W / 2 - 10, 12], [-W / 2 + 10, 36, W / 2 - 10, 36]);
  },
  roundrug: (c: Ctx) => {
    disc(c, 0, 0, 56, '#2e4c5c', '#1b2d37');
    for (const [r, col, w] of [[48, '#d9b35c', 3], [30, '#d9b35c', 2]] as const) (circle(c, 0, 0, r), (c.strokeStyle = col), (c.lineWidth = w), c.stroke());
    poly(c, Array.from({ length: 16 }, (_, k) => { const r = k % 2 ? 15 : 28; return [Math.cos((k / 16) * TAU) * r, Math.sin((k / 16) * TAU) * r] as const; }), '#8c2f2b', '#d9b35c', 1.6);
  },
  fur: (c: Ctx) => {
    c.beginPath(), c.moveTo(-10, -46);
    c.bezierCurveTo(-30, -44, -58, -50, -52, -32), c.bezierCurveTo(-44, -20, -34, -22, -32, -6), c.bezierCurveTo(-32, 14, -56, 26, -50, 44), c.bezierCurveTo(-34, 50, -22, 36, 0, 40);
    c.bezierCurveTo(22, 36, 34, 50, 50, 44), c.bezierCurveTo(56, 26, 32, 14, 32, -6), c.bezierCurveTo(34, -22, 44, -20, 52, -32), c.bezierCurveTo(58, -50, 30, -44, 10, -46), c.closePath();
    paint(c, '#6d4a2c', '#3c2614');
    c.save(), c.clip();
    const r = rng(3);
    for (let k = 0; k < 190; k++) { const x = (r() - 0.5) * 110, y = (r() - 0.5) * 100; line(c, 1.4, pick(r, ['rgba(40,22,8,.35)', 'rgba(210,170,120,.3)']), [x, y, x + (r() - 0.5) * 4, y + 6]); }
    c.restore();
    for (const x of [-10, 10]) disc(c, x, -52, 5, '#59391f', '#3c2614', 1.6);
    oval(c, 0, -45, 13, 14, '#7b5535', '#3c2614');
    disc(c, 0, -53, 3, '#1d120a', null);
  },
  bathtub: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 8, -H / 2 + 8, W - 16, H - 16, 22, '#9a6a3c', '#3d220e', 3);
    box(c, -W / 2 + 14, -H / 2 + 14, W - 28, H - 28, 17, '#4d95ad', '#3d220e', 1.6);
    for (const [x, y, r] of [[-7, -22, 6], [4, -28, 5], [8, -17, 7], [-3, 24, 4]] as const) disc(c, x, y, r, 'rgba(255,255,255,.8)', 'rgba(120,160,175,.6)', 1);
  },
  mirror: (c: Ctx) => {
    wood(c, -23, 5, 46, 12, 3, '#6b4322');
    oval(c, 0, -5, 22, 17, '#c79a37', '#4d360c'), oval(c, 0, -5, 17, 12.5, '#b9dbe2', '#4d360c', 0, 1.4);
    line(c, 2.5, 'rgba(255,255,255,.8)', [-9, -2, 0, -12], [-3, 0, 5, -9]);
  },
  lectern: (c: Ctx) => {
    disc(c, 0, 4, 17, '#6b4322');
    wood(c, -23, -18, 46, 32, 3, '#8a5a2e');
    poly(c, [[0, -13], [-18, -15], [-18, 8], [0, 10]], '#f1e7cb', '#6b5836', 1.5), poly(c, [[0, -13], [18, -15], [18, 8], [0, 10]], '#e6dab9', '#6b5836', 1.5);
    line(c, 1.1, 'rgba(70,50,30,.6)', [-15, -9, -3, -8], [-15, -4, -3, -3], [-15, 1, -5, 2], [3, -8, 15, -9], [3, -3, 15, -4], [3, 2, 12, 1]);
  },
  plant: (c: Ctx) => {
    disc(c, 0, 0, 17, '#a8562f', '#4d2210', 2.5), disc(c, 0, 0, 13, '#4a3322', null);
    for (let k = 0; k < 9; k++) at(c, 0, 0, () => (oval(c, 14, 0, 13, 5.5, k % 2 ? '#5f8034' : '#7a9a45', '#2c4420', 0, 1.4), line(c, 1, 'rgba(30,50,20,.6)', [4, 0, 24, 0])), (k / 9) * TAU);
  },
  // ---- Behälter
  bigchest: (c: Ctx) => {
    wood(c, -52, -21, 104, 43, 5, '#7a4a24');
    for (const x of [-45, -12, 37]) box(c, x, -21, 8, 43, 1, '#5b6066', '#23262a', 1.5);
    line(c, 2.5, '#3d220e', [-52, -5, 52, -5]);
    box(c, -9 + 9, -5, 16, 15, 2, '#d2a63f', '#4d360c', 1.8), disc(c, 8, 1, 2.4, '#33240a', null);
  },
  wardrobe: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 4, -24, W - 8, 42, 3, '#6b4322');
    wood(c, -W / 2 + 2, 10, W / 2 - 3, 10, 2, '#8f5f34'), wood(c, 1, 10, W / 2 - 3, 10, 2, '#8f5f34');
    for (const x of [-8, 8]) disc(c, x, 20, 3, '#d2a63f', '#4d360c', 1.2);
  },
  drawers: (c: Ctx) => {
    wood(c, -25, -23, 50, 36, 3, '#7d4f29');
    wood(c, -23, 10, 46, 9, 2, '#a0703f');
    for (const x of [-11, 11]) disc(c, x, 19, 3, '#d2a63f', '#4d360c', 1.2);
    disc(c, -11, -7, 6, '#efe3c2', '#6b5836', 1.4), box(c, 3, -14, 15, 11, 1, '#2e5b6e');
  },
  sack: (c: Ctx) => {
    c.beginPath(), c.moveTo(-6, -13), c.bezierCurveTo(-30, -8, -26, 24, -4, 23), c.bezierCurveTo(26, 26, 28, -6, 7, -13), c.closePath(), paint(c, '#b99a66', '#4d3a1c', 2.5);
    line(c, 1.6, 'rgba(80,58,26,.5)', [-4, -9, -13, 12], [1, -9, 2, 16], [5, -9, 14, 9]);
    poly(c, [[-7, -13], [-12, -24], [-2, -20], [4, -26], [11, -21], [8, -13]], '#cdb180', '#4d3a1c', 2);
    line(c, 4, '#6d4a25', [-8, -13, 9, -13]);
  },
  basket: (c: Ctx) => {
    disc(c, 0, 0, 22, '#a97d43', '#4d3212', 3);
    for (const p of ring(18, 19)) line(c, 1.8, 'rgba(70,42,14,.6)', [p[0], p[1], p[0] * 0.82, p[1] * 0.82]);
    disc(c, 0, 0, 15.5, '#5b3a18', '#4d3212', 1.6);
    for (const [x, y, col] of [[-6, -5, '#c0402f'], [6, -6, '#c94b35'], [0, 5, '#b3362a'], [-9, 5, '#8fae49'], [9, 4, '#d6a83a']] as const) disc(c, x, y, 5.6, col, INK, 1.2);
  },
  urn: (c: Ctx) => {
    disc(c, 0, 0, 21, metal(c, 23, '#d98f5a', '#86421f'), '#4d2210', 2.5);
    circle(c, 0, 0, 15), (c.setLineDash([5, 4])), (c.strokeStyle = '#4d2210'), (c.lineWidth = 2), c.stroke(), c.setLineDash([]);
    disc(c, 0, 0, 9, '#c4753f', '#4d2210', 2.2), disc(c, 0, 0, 5.5, '#26130a', null);
  },
  barrels: (c: Ctx) => {
    for (const [x, y] of [[-29, 28], [29, 28], [-29, -26], [27, -27]] as const) at(c, x, y, () => barrel(c), x * 0.7);
    at(c, 0, 2, () => barrel(c), 0.5, 1.05);
  },
  crates: (c: Ctx) => (at(c, -28, -26, () => crate(c, 26)), at(c, 30, -30, () => crate(c, 20), 0.14), at(c, -30, 32, () => crate(c, 20), -0.1), at(c, 24, 22, () => crate(c, 27), 0.06), at(c, 0, -4, () => crate(c, 18), 0.5)),
  potions: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 4, -24, W - 8, 40, 3, '#5d3a1d');
    const cols = ['#b3282d', '#2f7f9c', '#5e8f34', '#8a4aa0', '#d6a83a', '#c95f8a'];
    for (let k = 0; k < 13; k++) bottle(c, -48 + (k % 7) * 16 + (k > 6 ? 8 : 0), k > 6 ? 6 : -13, cols[(k * 5) % 6], 5.5 + (k % 3));
  },
  weapons: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 4, -24, W - 8, 12, 2, '#6b4322'), wood(c, -W / 2 + 4, 10, W - 8, 9, 2, '#6b4322');
    const blade = (x: number) => (poly(c, [[x - 3.5, -18], [x, -27], [x + 3.5, -18], [x + 3.5, 8], [x - 3.5, 8]], '#cfd4d8', INK, 1.4), box(c, x - 9, 7, 18, 5, 1, '#c79a37', INK, 1.3), box(c, x - 2.5, 12, 5, 12, 1, '#5a3416', INK, 1.2));
    blade(-46), blade(-24);
    line(c, 5, INK, [2, -26, 2, 25]), line(c, 3, '#8a5a2e', [2, -26, 2, 25]);
    c.beginPath(), c.moveTo(3, -20), c.quadraticCurveTo(20, -24, 18, -6), c.quadraticCurveTo(12, -10, 3, -8), c.closePath(), paint(c, '#aeb5bb', INK, 1.5);
    disc(c, 42, -1, 17, '#7c2a28', INK, 2.2), circle(c, 42, -1, 14), (c.strokeStyle = '#aeb5bb'), (c.lineWidth = 3), c.stroke(), disc(c, 42, -1, 5, '#c9ced2', INK, 1.4);
  },
  gold: (c: Ctx) => {
    const r = rng(8);
    oval(c, 0, 5, 27, 20, '#a87a1e', '#5a3f0c');
    for (let k = 0; k < 75; k++) { const a = r() * TAU, d = Math.sqrt(r()) * 0.95; disc(c, Math.cos(a) * d * 25, 3 + Math.sin(a) * d * 18 - (1 - d) * 7, 3.6, pick(r, ['#f3cf5c', '#e0b03a', '#ffe48a', '#cf9b2a']), '#7a5512', 0.9); }
    poly(c, [[8, -8], [14, -13], [19, -7], [14, 0]], '#c8323c', '#5a0d14', 1.3), poly(c, [[-15, 2], [-10, -3], [-5, 3], [-10, 9]], '#3aa0b8', '#0d3a47', 1.3);
  },
  coffin: (c: Ctx, _W: number, H: number) => {
    const s = (k: number): P[] => [[-13 * k, -H / 2 + 5 + (1 - k) * 40], [13 * k, -H / 2 + 5 + (1 - k) * 40], [25 * k, -26 * k], [15 * k, H / 2 - 5 - (1 - k) * 40], [-15 * k, H / 2 - 5 - (1 - k) * 40], [-25 * k, -26 * k]];
    poly(c, s(1), '#5d3a1d', '#26140a', 3), poly(c, s(0.82), '#7d4f29', '#26140a', 1.5);
    line(c, 5, '#d2a63f', [0, -38, 0, 12], [-11, -22, 11, -22]);
  },
  backpack: (c: Ctx) => {
    box(c, -19, -18, 38, 39, 10, '#7a5230', '#33200f', 2.5);
    box(c, -21, -26, 42, 13, 6, '#8c9a63', '#33200f', 2);
    box(c, -15, 1, 30, 17, 5, '#92663d', '#33200f', 1.8), line(c, 3.5, '#4a2f17', [-10, -14, -10, 4], [10, -14, 10, 4]);
    for (const x of [-10, 10]) box(c, x - 3, 2, 6, 5, 1, '#d2a63f', '#4d360c', 1);
  },
  // ---- Licht
  lantern: (c: Ctx) => {
    glow(c, 50);
    box(c, -14, -14, 28, 28, 4, '#3a3532'), box(c, -10, -10, 20, 20, 2, '#ffdf87', INK, 1.4);
    line(c, 2, '#3a3532', [-10, -10, 10, 10], [10, -10, -10, 10]), disc(c, 0, 0, 5, '#5a524c', INK, 1.4);
    c.beginPath(), c.arc(0, -14, 9, Math.PI, 0), (c.strokeStyle = '#3a3532'), (c.lineWidth = 3), c.stroke();
  },
  brazier: (c: Ctx) => {
    glow(c, 56);
    for (const a of [0.5, 2.6, 4.7]) line(c, 6, '#2b2826', [0, 0, Math.cos(a) * 27, Math.sin(a) * 27]);
    disc(c, 0, 0, 21, metal(c, 22, '#77736e', '#2f2c2a')), disc(c, 0, 0, 16, '#5a1c0c', null);
    const r = rng(4);
    for (let k = 0; k < 16; k++) disc(c, (r() - 0.5) * 22, (r() - 0.5) * 22, 4, pick(r, ['#ff9a2e', '#d9481a', '#3a1a10']), null);
    flame(c, 14);
  },
  fireplace: (c: Ctx, W: number) => {
    at(c, 0, 6, () => glow(c, 58));
    box(c, -W / 2 + 4, -27, W - 8, 42, 3, '#8b8478'), box(c, -38, -17, 76, 34, 3, '#221815');
    for (const x of [-58, -47, 38, 49]) box(c, x, -24, 9, 16, 1, '#a39b8d', INK, 1.3), box(c, x, -5, 9, 16, 1, '#7b7468', INK, 1.3);
    line(c, 8, '#4d2c12', [-20, 9, 18, 2], [-17, 0, 20, 10]);
    for (const [x, k] of [[-13, 13], [12, 12], [0, 18]] as const) at(c, x, 0, () => flame(c, k));
  },
  chandelier: (c: Ctx) => {
    glow(c, 62);
    circle(c, 0, 0, 40), (c.strokeStyle = INK), (c.lineWidth = 10), c.stroke(), (c.strokeStyle = '#c79a37'), (c.lineWidth = 6), c.stroke();
    line(c, 4, '#8f6d25', [-40, 0, 40, 0], [0, -40, 0, 40]), disc(c, 0, 0, 8, '#e0b951');
    for (const [x, y] of ring(8, 40, 0.39)) (disc(c, x, y, 6.5, '#efe3c2', '#6b5836', 1.4), at(c, x, y, () => flame(c, 6.5)));
  },
  crystals: (c: Ctx) => {
    const g = c.createRadialGradient(0, 0, 2, 0, 0, 42);
    g.addColorStop(0, 'rgba(120,220,255,.55)'), g.addColorStop(1, 'rgba(80,170,255,0)'), disc(c, 0, 0, 42, g, null);
    for (const [a, l, w] of [[-2.7, 20, 7], [-0.5, 21, 7], [2.3, 17, 6], [0.8, 18, 7], [-1.6, 27, 9]] as const) at(c, 0, 4, () => (poly(c, [[0, -w], [l * 0.7, -w], [l, 0], [l * 0.7, w], [0, w]], '#5fb8dc', '#174a63', 1.8), poly(c, [[0, -w], [l * 0.7, -w], [l, 0], [0, 0]], '#b8ecfb', null)), a);
  },
  // ---- Handwerk und Magie
  anvil: (c: Ctx) => {
    disc(c, 0, 0, 23, '#7d4f29', '#3d220e', 2.5), circle(c, 0, 0, 16), (c.strokeStyle = 'rgba(60,32,12,.5)'), (c.lineWidth = 1.5), c.stroke();
    poly(c, [[-27, 0], [-12, -9], [18, -9], [18, 9], [-12, 9]], '#5b6168', '#1d2024', 2.4), line(c, 2, 'rgba(220,230,240,.55)', [-12, -6, 16, -6]);
  },
  forge: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 5, -H / 2 + 5, W - 10, H - 10, 5, '#7b7468', INK, 3);
    const r = rng(12);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 5; i++) box(c, -56 + i * 23 - (j % 2) * 5, -56 + j * 19, 20, 16, 2, pick(r, ['#8b8478', '#99917f', '#7d7669']), 'rgba(40,32,26,.5)', 1.2);
    box(c, -36, -34, 72, 60, 6, '#26130d', INK, 3);
    for (let k = 0; k < 70; k++) disc(c, (r() - 0.5) * 60, -4 + (r() - 0.5) * 48, 3 + r() * 4, pick(r, ['#ff9a2e', '#d9481a', '#7a200c', '#ffcf5a']), null);
    at(c, 0, -6, () => flame(c, 24)), at(c, 0, -4, () => glow(c, 60));
  },
  workbench: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -23, W - 10, 46, 3, '#a87443');
    at(c, -28, 0, () => (box(c, -3, -8, 6, 27, 2, '#6b4322'), box(c, -11, -15, 22, 10, 2, '#7b8288')), 0.5);
    at(c, 14, 2, () => (poly(c, [[-22, -5], [14, -8], [14, 8]], '#c3c9ce', INK, 1.5), box(c, 13, -9, 13, 18, 4, '#8a5a2e')), -0.2);
    box(c, 42, 6, 15, 13, 2, '#5b6066');
  },
  grindstone: (c: Ctx) => (wood(c, -24, -20, 9, 40, 2, '#6b4322'), wood(c, 15, -20, 9, 40, 2, '#6b4322'), line(c, 5, '#3a3532', [-26, 0, 28, 0]), box(c, -9, -24, 18, 48, 5, '#a8a294', INK, 2.4), line(c, 1.5, 'rgba(50,45,40,.4)', [-4, -21, -4, 21], [3, -21, 3, 21])),
  stove: (c: Ctx) => {
    box(c, -26, -25, 52, 50, 4, '#4a4744', '#191716', 2.8);
    disc(c, -11, -9, 10, '#26211f', '#8b8478', 2), disc(c, 12, -9, 9, '#c2531e', '#8b8478', 2), disc(c, 12, -9, 5, '#ffb347', null);
    disc(c, -11, -9, 8, '#8d959b', INK, 1.5), disc(c, -11, -9, 5.5, '#a8562f', null), line(c, 3, '#8d959b', [-18, -6, -25, 2]);
    box(c, -14, 9, 28, 11, 2, '#2c2826', '#8b8478', 1.6);
  },
  loom: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -25, W - 10, 9, 2, '#8a5a2e'), wood(c, -W / 2 + 5, 14, W - 10, 10, 2, '#8a5a2e');
    for (let x = -46; x <= 46; x += 5) line(c, 1.4, '#efe6d2', [x, -17, x, 15]);
    for (const [y, col] of [[-1, '#8c2f2b'], [4, '#d6a83a'], [9, '#2e5b6e']] as const) line(c, 5, col, [-47, y, 47, y]);
    wood(c, -W / 2 + 5, -25, 9, 49, 2, '#7d4f29'), wood(c, W / 2 - 14, -25, 9, 49, 2, '#7d4f29');
  },
  cauldron: (c: Ctx) => {
    glow(c, 40);
    for (const [x, y] of ring(7, 22)) disc(c, x, y, 5, '#c2531e', null);
    disc(c, 0, 0, 22, '#3a3736', '#141212', 3), disc(c, 0, 0, 17, '#5d9a35', '#141212', 1.6);
    for (const [x, y, r] of [[-6, -4, 4], [5, 3, 5], [4, -9, 3], [-7, 7, 3]] as const) disc(c, x, y, r, '#9ed45c', '#3f6e22', 1.2);
  },
  alchemy: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -23, W - 10, 46, 4, '#6b4322');
    bottle(c, -42, -8, '#2f7f9c', 9), bottle(c, -22, 9, '#8a4aa0', 7), bottle(c, 40, 9, '#5e8f34', 8);
    line(c, 3, '#c9e4ea', [-35, -8, 6, -8]), disc(c, 8, -7, 11, '#d9674a'), disc(c, 5, -10, 3, 'rgba(255,255,255,.7)', null);
    box(c, 24, -18, 26, 16, 1, '#efe4c6', '#8b7748', 1.4), line(c, 1.2, 'rgba(70,50,30,.6)', [28, -13, 46, -13], [28, -8, 42, -8]);
    disc(c, 14, 13, 6, '#b9b09c', INK, 1.4), line(c, 3, '#7d7669', [14, 13, 21, 7]);
  },
  maptable: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 6, -H / 2 + 6, W - 12, H - 12, 5, '#7d4f29');
    at(c, 0, 0, () => {
      box(c, -44, -40, 88, 80, 2, '#e6d6ab', '#8b7748', 2);
      c.beginPath(), c.moveTo(-34, 8), c.bezierCurveTo(-36, -30, -6, -36, 6, -22), c.bezierCurveTo(26, -34, 38, -8, 26, 10), c.bezierCurveTo(18, 34, -24, 34, -34, 8), paint(c, '#b9b87a', '#7b6a3a', 1.8);
      c.setLineDash([5, 4]), line(c, 2, '#a5312a', [-20, 14, -4, -4], [-4, -4, 16, -10]), c.setLineDash([]);
      line(c, 3, '#a5312a', [12, -14, 20, -6], [20, -14, 12, -6]);
    }, 0.07);
    disc(c, 42, 40, 7, '#c79a37'), disc(c, -44, -40, 5, '#efe3c2', '#6b5836', 1.4);
  },
  globe: (c: Ctx) => {
    disc(c, 0, 0, 24, '#8a5a2e', '#3d220e', 2.5);
    disc(c, 0, 0, 18, metal(c, 20, '#8fd0e2', '#225a74'), INK, 1.6);
    c.save(), circle(c, 0, 0, 17.5), c.clip(), oval(c, -5, -5, 8, 10, '#7f9a4a', null, 0.4), oval(c, 9, 7, 7, 5, '#a59a52', null, 0.6), c.restore();
    line(c, 3, '#c79a37', [-24, 0, -18, 0], [18, 0, 24, 0]);
  },
  orb: (c: Ctx) => {
    for (const a of [0.5, 2.6, 4.7]) disc(c, Math.cos(a) * 18, Math.sin(a) * 18, 6, '#c79a37', '#4d360c', 1.8);
    disc(c, 0, 0, 18, metal(c, 20, '#efdcff', '#6a3f9c'), '#2d1746', 2);
    line(c, 2, 'rgba(255,255,255,.35)', [-8, 7, 3, 3], [3, 3, 9, -5]), oval(c, -6, -8, 5, 3, 'rgba(255,255,255,.85)', null, -0.7);
  },
  ritual: (c: Ctx) => {
    c.lineJoin = 'round';
    for (const [w, col] of [[7, 'rgba(120,16,20,.28)'], [3, '#a51f26']] as const) {
      c.strokeStyle = col, c.lineWidth = w;
      circle(c, 0, 0, 84), c.stroke(), circle(c, 0, 0, 68), c.stroke(), circle(c, 0, 0, 24), c.stroke();
      c.beginPath(), [0, 2, 4, 1, 3, 0].forEach((k, n) => { const a = (k / 5) * TAU - Math.PI / 2, x = Math.cos(a) * 68, y = Math.sin(a) * 68; n ? c.lineTo(x, y) : c.moveTo(x, y); }), c.closePath(), c.stroke();
    }
    ring(12, 76).forEach(([x, y], k) => at(c, x, y, () => line(c, 2, '#a51f26', [-4, -4, -4, 4], [-4, -4, 4, k % 2 ? 0 : 4], [k % 3 ? 4 : -4, -4, 4, 2]), (k / 12) * TAU));
    for (const [x, y] of ring(5, 68, -Math.PI / 2)) (disc(c, x, y, 5.5, '#efe3c2', '#6b5836', 1.4), at(c, x, y, () => flame(c, 6)));
  },
  portal: (c: Ctx) => {
    const g = c.createRadialGradient(0, 0, 4, 0, 0, 62);
    g.addColorStop(0, 'rgba(160,110,255,.75)'), g.addColorStop(1, 'rgba(110,60,255,0)'), disc(c, 0, 0, 62, g, null);
    circle(c, 0, 0, 46), (c.strokeStyle = INK), (c.lineWidth = 15), c.stroke(), (c.strokeStyle = '#8f887b'), (c.lineWidth = 10.5), c.stroke();
    for (const [x, y] of ring(10, 46)) disc(c, x, y, 3, '#c9a5ff', '#38215e', 1.2);
    disc(c, 0, 0, 39, '#33186b', null);
    for (let k = 0; k < 5; k++) (c.beginPath(), c.arc(0, 0, 8 + k * 7, k * 1.4, k * 1.4 + 3.6), (c.strokeStyle = ['#efe2ff', '#c9a5ff', '#9b6bf2', '#7d49dc', '#5c30b5'][k]), (c.lineWidth = 4), c.stroke());
  },
  // ---- Verlies
  spiral: (c: Ctx) => {
    disc(c, 0, 0, 57, '#3b342e', INK, 3);
    for (let k = 0; k < 14; k++) {
      const v = 186 - k * 10;
      c.beginPath(), c.moveTo(0, 0), c.arc(0, 0, 54, (k / 14) * TAU, ((k + 1) / 14) * TAU), c.closePath(), paint(c, `rgb(${v},${v - 6},${v - 18})`, 'rgba(25,18,12,.75)', 2);
    }
    disc(c, 0, 0, 11, '#b9b2a2', INK, 2.5);
  },
  ladder: (c: Ctx) => {
    box(c, -21, -27, 42, 54, 3, '#1c1714', INK);
    line(c, 6, '#8a5a2e', [-13, -26, -13, 26], [13, -26, 13, 26]), line(c, 5, '#a87443', [-13, -18, 13, -18], [-13, -7, 13, -7], [-13, 4, 13, 4], [-13, 15, 13, 15]);
  },
  trapdoor: (c: Ctx) => (box(c, -27, -27, 54, 54, 2, '#4b443c', INK), wood(c, -23, -23, 46, 46, 2, '#8a5a2e'), box(c, -23, -16, 46, 6, 0, '#4a4d52', INK, 1.4), box(c, -23, 10, 46, 6, 0, '#4a4d52', INK, 1.4), circle(c, 12, 0, 5), (c.strokeStyle = '#23262a'), (c.lineWidth = 3), c.stroke()),
  grate: (c: Ctx) => {
    box(c, -26, -26, 52, 52, 3, '#15110f', '#6b6f75', 5);
    for (const [w, col] of [[6, '#1b1d20'], [4, '#7b8087']] as const) line(c, w, col, ...[-15, -5, 5, 15].flatMap((v) => [[v, -24, v, 24], [-24, v, 24, v]] as const));
  },
  pit: (c: Ctx) => {
    const pts = ring(18, 1).map(([x, y], k) => { const r = 54 + ((k * 7) % 5) * 1.6; return [x * r, y * r] as const; });
    poly(c, pts, '#5b5148', '#2a221c', 3);
    const g = c.createRadialGradient(0, 0, 14, 0, 0, 50);
    g.addColorStop(0, '#050404'), g.addColorStop(1, '#2b231d'), poly(c, pts.map(([x, y]) => [x * 0.87 + 2, y * 0.87 + 3] as const), g, null);
  },
  spikes: (c: Ctx) => {
    box(c, -27, -27, 54, 54, 3, '#1f1a17', '#4b443c', 3);
    for (const x of [-16, 0, 16]) for (const y of [-15, 1, 17]) (poly(c, [[x - 6, y + 6], [x, y - 11], [x + 6, y + 6]], '#aab0b6', '#1b1d20', 1.5), poly(c, [[x, y - 11], [x + 6, y + 6], [x, y + 6]], '#6d747b', null));
  },
  lever: (c: Ctx) => (box(c, -17, -21, 34, 42, 4, '#7b7468'), box(c, -5, -14, 10, 28, 4, '#1c1714'), line(c, 9, INK, [0, 5, 15, -13]), line(c, 5, '#aab0b6', [0, 5, 15, -13]), disc(c, 16, -14, 6.5, '#a5312a')),
  chains: (c: Ctx) => {
    for (const s of [-1, 1]) {
      disc(c, s * 13, -21, 5, '#5b6066', INK, 1.5);
      for (let k = 0; k < 6; k++) (c.beginPath(), c.ellipse(s * (13 + Math.sin(k) * 3), -15 + k * 6, k % 2 ? 2 : 3.6, 4.6, 0, 0, TAU), (c.strokeStyle = INK), (c.lineWidth = 3.6), c.stroke(), (c.strokeStyle = '#8d949b'), (c.lineWidth = 1.8), c.stroke());
      circle(c, s * 13, 22, 6.5), (c.strokeStyle = INK), (c.lineWidth = 5.5), c.stroke(), (c.strokeStyle = '#8d949b'), (c.lineWidth = 3), c.stroke();
    }
  },
  cage: (c: Ctx, W: number, H: number) => {
    c.fillStyle = 'rgba(20,16,14,.35)', c.fillRect(-W / 2 + 8, -H / 2 + 8, W - 16, H - 16);
    const v = [-42, -28, -14, 0, 14, 28, 42];
    for (const [w, col] of [[6, '#1b1d20'], [3.4, '#7b8087']] as const) line(c, w, col, ...v.map((x) => [x, -H / 2 + 8, x, H / 2 - 8] as const), [-W / 2 + 8, 0, W / 2 - 8, 0]);
    for (const [w, col] of [[10, '#1b1d20'], [6, '#7b8087']] as const) (c.strokeStyle = col, c.lineWidth = w, c.strokeRect(-W / 2 + 9, -H / 2 + 9, W - 18, H - 18));
    box(c, 34, 48, 14, 13, 2, '#c79a37', '#4d360c', 1.6);
  },
  rack: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 9, -H / 2 + 8, W - 18, H - 16, 3, '#7d4f29');
    for (const y of [-H / 2 + 13, H / 2 - 21]) (box(c, -W / 2 + 4, y, W - 8, 9, 4, '#5d3a1d'), line(c, 2, '#d9c9a4', [-7, y + 4, -7, y + (y < 0 ? 24 : -16)], [7, y + 4, 7, y + (y < 0 ? 24 : -16)]));
    oval(c, 2, 8, 9, 6, 'rgba(110,16,16,.7)', null, 0.4);
    for (const s of [-1, 1]) line(c, 3.5, '#3a3532', [s * 26, -H / 2 + 9, s * 30, -H / 2 + 27]);
  },
  brokenpillar: (c: Ctx) => {
    box(c, -60, -25, 48, 50, 2, '#8f887b'), disc(c, -36, 0, 20, '#b9b2a2');
    poly(c, [[-9, -17], [36, -17], [44, -8], [39, 0], [46, 9], [38, 17], [-9, 17]], '#c9c2b2'), line(c, 1.8, 'rgba(60,50,42,.45)', [-8, -8, 39, -8], [-8, 1, 37, 1], [-8, 9, 41, 9]);
    disc(c, 53, -14, 5, '#a8a091', INK, 1.6), disc(c, 52, 17, 6, '#99917f', INK, 1.6);
  },
  bigstatue: (c: Ctx) => {
    box(c, -53, -53, 106, 106, 6, '#7b7468', INK, 3), box(c, -43, -43, 86, 86, 4, '#99917f', INK, 1.6);
    poly(c, [[-4, -10], [-41, -28], [-37, 8], [-22, 22]], '#c2bbab'), poly(c, [[4, -10], [41, -28], [37, 8], [22, 22]], '#c2bbab');
    line(c, 1.8, 'rgba(60,50,42,.5)', [-10, -4, -37, -17], [-14, 4, -36, -4], [10, -4, 37, -17], [14, 4, 36, -4]);
    oval(c, 0, 4, 17, 21, '#d8d1c1'), disc(c, 0, -5, 10, '#ebe4d4'), line(c, 6, INK, [16, 30, 16, -6]), line(c, 3.4, '#a8a091', [16, 30, 16, -6]);
  },
  obelisk: (c: Ctx) => {
    box(c, -25, -25, 50, 50, 2, '#4d4a52'), poly(c, [[-18, -18], [18, -18], [0, 0]], '#8b8794', INK, 1.4), poly(c, [[18, -18], [18, 18], [0, 0]], '#5c5964', INK, 1.4), poly(c, [[18, 18], [-18, 18], [0, 0]], '#3b3941', INK, 1.4), poly(c, [[-18, 18], [-18, -18], [0, 0]], '#75717e', INK, 1.4);
    line(c, 2, '#74e0d2', [-3, -13, 3, -9], [3, -13, -3, -9], [-13, -3, -9, 3], [-13, 3, -9, -1]);
  },
  skulls: (c: Ctx) => { for (const [x, y] of [[-14, 11], [14, 12], [0, 14], [-8, -1], [8, 0], [0, -13]] as const) skull(c, x, y, 0.95); },
  web: (c: Ctx) => {
    const n = 10, r = (k: number, d: number) => [Math.cos((k / n) * TAU) * d, Math.sin((k / n) * TAU) * d] as const;
    for (const [w, col] of [[3.4, 'rgba(30,26,30,.35)'], [1.7, 'rgba(240,240,245,.9)']] as const) {
      c.strokeStyle = col, c.lineWidth = w, c.beginPath();
      for (let k = 0; k < n; k++) {
        const [x, y] = r(k, 60);
        c.moveTo(0, 0), c.lineTo(x, y);
        for (const d of [14, 26, 38, 50]) { const a = r(k, d), b = r(k + 1, d), m = r(k + 0.5, d * 0.82); c.moveTo(a[0], a[1]), c.quadraticCurveTo(m[0], m[1], b[0], b[1]); }
      }
      c.stroke();
    }
    at(c, 20, -12, () => (line(c, 1.6, '#17110f', [-9, -7, 9, 7], [-9, 7, 9, -7], [-11, 0, 11, 0]), oval(c, 0, 0, 6, 4.6, '#241a18', null)), 0.5);
  },
  blood: (c: Ctx) => {
    c.fillStyle = 'rgba(112,12,14,.82)', c.beginPath();
    for (const [x, y, r] of [[0, 0, 13], [10, 5, 9], [-9, 7, 8], [-3, -9, 8], [20, 14, 4], [-20, -5, 3.6], [15, -14, 3], [-17, 18, 3], [4, 21, 2.6], [24, -2, 2]] as const) (c.moveTo(x + r, y), c.arc(x, y, r, 0, TAU));
    c.fill(), oval(c, -3, -3, 6, 3, 'rgba(200,60,55,.4)', null, 0.5);
  },
  // ---- Natur
  pine: (c: Ctx) => {
    [[62, '#1f3a24'], [49, '#2a4c2e'], [36, '#386238'], [22, '#4c7a45']].forEach(([r, col], n) => {
      const R = Number(r);
      poly(c, Array.from({ length: 26 }, (_, k) => { const d = k % 2 ? R * 0.74 : R * (0.94 + ((k * 5) % 3) * 0.03), a = (k / 26) * TAU + n * 0.3; return [Math.cos(a) * d, Math.sin(a) * d] as const; }), String(col), 'rgba(12,26,14,.6)', 1.6);
    });
    disc(c, 0, 0, 5, '#8fb070', null);
  },
  deadtree: (c: Ctx) => {
    c.lineCap = 'round';
    const branch = (a: number, l: number, w: number, x: number, y: number, col: string, d: number, r: () => number) => {
      const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l;
      line(c, w + (d < 0 ? 0 : 0), col, [x, y, x2, y2]);
      if (d) (branch(a - 0.45 - r() * 0.3, l * 0.68, w * 0.62, x2, y2, col, d - 1, r), branch(a + 0.4 + r() * 0.3, l * 0.72, w * 0.62, x2, y2, col, d - 1, r));
    };
    for (const [add, col] of [[4, '#2a1d13'], [0, '#7b6650']] as const) { const r = rng(6); for (let k = 0; k < 6; k++) branch((k / 6) * TAU + r() * 0.4, 24, 9 + add, 0, 0, col, 2, r); }
    disc(c, 0, 0, 12, '#8f785e', '#2a1d13', 2.2), disc(c, 0, 0, 5, '#6b543d', null);
  },
  stump: (c: Ctx) => {
    for (const a of [0.3, 1.7, 2.9, 4.2, 5.4]) at(c, 0, 0, () => poly(c, [[12, -8], [27, 0], [12, 8]], '#5d4228'), a);
    disc(c, 0, 0, 20, '#6b4c2e', '#33200f', 2.5), disc(c, 0, 0, 16, '#c79d66', null);
    for (const r of [12, 8, 4]) (circle(c, 0.6, 0.4, r), (c.strokeStyle = 'rgba(100,62,28,.6)'), (c.lineWidth = 1.4), c.stroke());
  },
  log: (c: Ctx, W: number) => {
    box(c, -W / 2 + 6, -16, W - 12, 32, 8, '#6b4c2e', '#33200f', 2.6);
    const r = rng(9);
    for (let k = 0; k < 22; k++) { const x = -78 + r() * 130, y = -12 + r() * 24; line(c, 1.6, 'rgba(40,24,10,.5)', [x, y, x + 10 + r() * 16, y]); }
    oval(c, W / 2 - 12, 0, 8, 15.5, '#c79d66', '#33200f'), oval(c, W / 2 - 12, 0, 4, 8.5, '#b0834d', 'rgba(100,62,28,.7)', 0, 1.4);
    for (const [x, y, s] of [[-50, -11, 9], [-38, -13, 7], [10, 12, 8]] as const) oval(c, x, y, s, s * 0.6, '#6f8d3c', null);
  },
  boulder: (c: Ctx) => {
    poly(c, [[-54, 12], [-46, -26], [-18, -52], [22, -50], [50, -24], [55, 14], [34, 46], [-8, 54], [-40, 42]], '#7d7669', INK, 3);
    poly(c, [[-42, -22], [-16, -46], [20, -44], [30, -18], [2, -4], [-30, -4]], '#a8a091', null), poly(c, [[2, -4], [30, -18], [44, -20], [48, 12], [16, 16]], '#918a7c', null);
    line(c, 2, 'rgba(40,32,26,.5)', [2, -4, 10, 22], [10, 22, 0, 40], [-30, -4, -36, 18]), oval(c, -22, 26, 14, 8, 'rgba(110,138,62,.75)', null, -0.3);
  },
  stalagmite: (c: Ctx) => {
    for (const [x, y, k] of [[-13, 9, 0.6], [14, 8, 0.7], [0, -4, 1]] as const) at(c, x, y, () => (poly(c, ring(9, 21, 0.2), '#756a60', INK, 2.2), poly(c, ring(8, 13, 0.5), '#938779', null), poly(c, ring(7, 6), '#c2b5a4', null)), 0, k);
  },
  mushrooms: (c: Ctx) => {
    for (const [x, y, r, col] of [[-10, -7, 13, '#b8352c'], [13, 4, 11, '#c4483a'], [-8, 15, 8, '#a52c26'], [10, -17, 6, '#c4483a']] as const) {
      disc(c, x, y, r, col, '#4a1210', 2);
      for (const [a, b] of [[-0.4, -0.3], [0.35, -0.1], [-0.1, 0.45], [0.25, -0.6]] as const) disc(c, x + a * r, y + b * r, r * 0.16, '#fff4e2', null);
    }
  },
  flowers: (c: Ctx) => {
    const r = rng(21);
    for (let k = 0; k < 16; k++) { const x = (r() - 0.5) * 48, y = (r() - 0.5) * 48; line(c, 2, '#4c6e2c', [x, y, x + (r() - 0.5) * 9, y + 8]); }
    for (let k = 0; k < 11; k++) { const x = Math.cos(k * 2.4) * (5 + k * 1.9), y = Math.sin(k * 2.4) * (5 + k * 1.9), col = ['#f2c53d', '#e8e4f5', '#d9578a', '#7e68cf'][k % 4]; for (const [a, b] of ring(5, 3.4)) disc(c, x + a, y + b, 2.5, col, 'rgba(60,40,40,.35)', 0.8); disc(c, x, y, 1.9, k % 4 ? '#f2c53d' : '#a55a1c', null); }
  },
  reeds: (c: Ctx) => {
    const r = rng(31);
    c.lineCap = 'round';
    for (let k = 0; k < 20; k++) { const x = (r() - 0.5) * 34, y = 12 + (r() - 0.5) * 22, l = 18 + r() * 16, d = (r() - 0.5) * 14; line(c, 3, k % 3 ? '#6d8a3c' : '#8ea653', [x, y, x + d, y - l]); if (k % 3 === 0) line(c, 5.5, '#6b4322', [x + d * 0.8, y - l * 0.82, x + d, y - l]); }
  },
  cactus: (c: Ctx) => {
    for (const a of [0, 2.2, 4.1]) at(c, 0, 0, () => box(c, 6, -7, 20, 14, 7, '#5f8d4a', '#1f3d1c'), a);
    poly(c, Array.from({ length: 20 }, (_, k) => { const d = k % 2 ? 13.5 : 17; return [Math.cos((k / 20) * TAU) * d, Math.sin((k / 20) * TAU) * d] as const; }), '#6fa055', '#1f3d1c');
    for (const [x, y] of ring(10, 11)) line(c, 1.3, '#f3efd8', [x - 2, y, x + 2, y], [x, y - 2, x, y + 2]);
    disc(c, 0, 0, 4.5, '#e0608c', '#7a1f42', 1.2);
  },
  hedge: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 4, -H / 2 + 8, W - 8, H - 16, 13, '#2c4420', '#1c2d14', 2.5);
    c.save(), rr(c, -W / 2 + 4, -H / 2 + 8, W - 8, H - 16, 13), c.clip();
    for (const x of [-40, 0, 40]) at(c, x, 0, () => leaves(c, 32, 9, ['#8aa84e', '#76963f', '#5f8034', '#4b6b2b'], 40 + x));
    c.restore();
  },
  // ---- Draußen
  fountain: (c: Ctx) => {
    disc(c, 0, 0, 86, '#9b9486', INK, 3), disc(c, 0, 0, 71, '#3f8dad', INK, 2.5);
    for (const [x, y] of ring(20, 78.5)) line(c, 2, 'rgba(50,42,35,.55)', [x * 0.92, y * 0.92, x * 1.08, y * 1.08]);
    c.strokeStyle = 'rgba(225,245,250,.55)', c.lineWidth = 2.5;
    for (const r of [38, 51, 63]) (c.beginPath(), c.arc(0, 0, r, r, r + 2.3), c.stroke(), c.beginPath(), c.arc(0, 0, r, r + 3.2, r + 5), c.stroke());
    disc(c, 0, 0, 29, '#a8a091', INK, 2.5), disc(c, 0, 0, 22, '#61b1cd', INK, 1.6), disc(c, 0, 0, 9, '#c9c2b2');
    for (const [x, y] of ring(8, 26)) line(c, 3, 'rgba(235,250,255,.85)', [x * 0.4, y * 0.4, x * 1.25, y * 1.25]);
  },
  stall: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 7, H / 2 - 34, W - 14, 28, 3, '#8a5a2e');
    for (let k = 0; k < 9; k++) disc(c, -76 + k * 19, H / 2 - 19, 6.5, ['#c0402f', '#d6a83a', '#7fa03e'][Math.floor(k / 3)], INK, 1.3);
    for (let k = 0; k < 8; k++) { const w = (W - 8) / 8, x = -W / 2 + 4 + k * w; c.fillStyle = k % 2 ? '#efe6d2' : '#a5312a', c.beginPath(), c.moveTo(x, -H / 2 + 5), c.lineTo(x + w, -H / 2 + 5), c.lineTo(x + w, 18), c.arc(x + w / 2, 18, w / 2, 0, Math.PI), c.closePath(), c.fill(), (c.strokeStyle = 'rgba(50,16,12,.65)'), (c.lineWidth = 1.6), c.stroke(); }
    c.fillStyle = 'rgba(0,0,0,.13)', c.fillRect(-W / 2 + 4, -18, W - 8, 5);
  },
  cart: (c: Ctx, _W: number, H: number) => {
    line(c, 9, '#33200f', [-20, 40, -13, H / 2 - 4], [20, 40, 13, H / 2 - 4]), line(c, 5, '#8a5a2e', [-20, 40, -13, H / 2 - 5], [20, 40, 13, H / 2 - 5]);
    for (const x of [-49, 37]) for (const y of [-68, 6]) box(c, x, y, 12, 42, 5, '#4a2f17', '#1f1209', 2.4);
    line(c, 6, '#33200f', [-40, -47, 40, -47], [-40, 27, 40, 27]);
    wood(c, -36, -86, 72, 128, 4, '#a0703f'), box(c, -29, -79, 58, 114, 2, 'rgba(50,26,8,.35)', '#3d220e', 1.8);
    at(c, -8, -52, () => crate(c, 18), 0.08), at(c, 9, -8, () => barrel(c), 0.3, 0.85), oval(c, -12, 16, 14, 11, '#b99a66', '#4d3a1c', 0.3);
  },
  tent: (c: Ctx, W: number, H: number) => {
    const w = W / 2 - 10, h = H / 2 - 12;
    for (const [x, y] of [[-w, -h], [w, -h], [w, h], [-w, h]] as const) (line(c, 2, '#d9c9a4', [x, y, x * 1.1, y * 1.1]), disc(c, x * 1.1, y * 1.1, 2.6, '#6b4322', null));
    poly(c, [[-w, -h], [0, -h - 6], [0, h - 10], [-w, h]], '#c9b184', '#4d3a1c', 2.6), poly(c, [[w, -h], [0, -h - 6], [0, h - 10], [w, h]], '#a88f62', '#4d3a1c', 2.6);
    line(c, 1.8, 'rgba(80,58,26,.4)', [-w / 2, -h - 2, -w / 2, h - 4], [w / 2, -h - 2, w / 2, h - 4]);
    poly(c, [[-22, h - 6], [0, h - 58], [22, h - 6]], '#2b2015', '#4d3a1c', 2), line(c, 5, '#6b4322', [0, -h - 8, 0, h - 56]);
  },
  boat: (c: Ctx, _W: number, H: number) => {
    const hull = (k: number) => (c.beginPath(), c.moveTo(0, (-H / 2 + 5) * k), c.bezierCurveTo(62 * k, -54 * k, 56 * k, 70 * k, 30 * k, (H / 2 - 7) * k), c.lineTo(-30 * k, (H / 2 - 7) * k), c.bezierCurveTo(-56 * k, 70 * k, -62 * k, -54 * k, 0, (-H / 2 + 5) * k), c.closePath());
    hull(1), paint(c, '#6b4322', '#26140a', 3.5), hull(0.87), paint(c, '#a0703f', '#26140a', 1.8);
    c.save(), hull(0.87), c.clip(), line(c, 1.5, 'rgba(60,32,12,.5)', ...[-30, -18, -6, 6, 18, 30].map((x) => [x, -H / 2, x, H / 2] as const)), c.restore();
    for (const y of [-42, 12, 66]) wood(c, -40 + Math.abs(y - 12) * 0.12, y, 80 - Math.abs(y - 12) * 0.24, 15, 2, '#7d4f29');
    at(c, 20, 2, () => (line(c, 7, '#33200f', [0, -52, 0, 30]), line(c, 4, '#c79d66', [0, -52, 0, 30]), box(c, -6, 26, 12, 30, 5, '#c79d66', '#33200f', 1.6)), 0.1);
  },
  bridge: (c: Ctx, W: number, H: number) => {
    const r = rng(17);
    for (let y = -H / 2; y < H / 2 - 4; y += 16) box(c, -W / 2 + 9 + r() * 3, y + 1, W - 20 + r() * 3, 14, 1, pick(r, ['#9a6a3c', '#8a5a2e', '#a87443', '#91633a']), '#3d220e', 1.6);
    for (const x of [-W / 2 + 5, W / 2 - 13]) { box(c, x, -H / 2, 8, H, 1, '#6b4322', '#26140a', 2); for (const y of [-H / 2 + 7, 0, H / 2 - 7]) disc(c, x + 4, y, 7, '#7d4f29', '#26140a', 2); }
  },
  fence: (c: Ctx, W: number) => { line(c, 10, '#33200f', [-W / 2 + 2, -4, W / 2 - 2, -4], [-W / 2 + 2, 7, W / 2 - 2, 7]), line(c, 6.5, '#9a6a3c', [-W / 2 + 3, -4, W / 2 - 3, -4], [-W / 2 + 3, 7, W / 2 - 3, 7]); for (const x of [-W / 2 + 9, 0, W / 2 - 9]) wood(c, x - 6, -11, 12, 25, 3, '#7d4f29'); },
  signpost: (c: Ctx) => {
    disc(c, 0, 0, 7, '#6b4322', '#26140a', 2);
    at(c, 0, -5, () => (poly(c, [[-6, -9], [21, -9], [29, 0], [21, 9], [-6, 9]], '#b98a54', '#3d220e'), line(c, 2, '#3d220e', [0, -2, 17, -2], [0, 3, 12, 3])), -0.25);
    at(c, 0, 8, () => (poly(c, [[6, -8], [-19, -8], [-27, 0], [-19, 8], [6, 8]], '#a0703f', '#3d220e'), line(c, 2, '#3d220e', [-16, -1, 0, -1])), -0.1);
  },
  gravestone: (c: Ctx) => {
    oval(c, 0, 14, 23, 13, 'rgba(84,62,40,.85)', null);
    c.beginPath(), c.moveTo(-18, 10), c.lineTo(-18, -10), c.arc(0, -10, 18, Math.PI, 0), c.lineTo(18, 10), c.closePath(), paint(c, '#99917f', INK, 2.5);
    line(c, 3, '#5d564b', [0, -20, 0, -3], [-6, -14, 6, -14]), line(c, 1.8, '#5d564b', [-10, 2, 10, 2]), oval(c, -13, 8, 7, 4, '#6f8d3c', null);
  },
  hay: (c: Ctx) => {
    disc(c, 0, 0, 26, '#c79f3f', '#6b4f14', 2.4);
    const r = rng(14);
    for (let k = 0; k < 130; k++) { const a = r() * TAU, d = Math.sqrt(r()) * 22, b = r() * TAU; line(c, 1.7, pick(r, ['#e8c869', '#a87f28', '#f3dc8f', '#8a661c']), [Math.cos(a) * d, Math.sin(a) * d, Math.cos(a) * d + Math.cos(b) * 8, Math.sin(a) * d + Math.sin(b) * 8]); }
  },
  field: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 3, -H / 2 + 3, W - 6, H - 6, 6, '#5d4228', 'rgba(40,24,12,.6)', 2);
    for (let k = 0; k < 5; k++) { const y = -46 + k * 23; box(c, -W / 2 + 8, y - 7, W - 16, 14, 6, '#7a5836', null); for (let x = -48; x <= 48; x += 16) for (const a of [-0.6, 0.9, 2.4, 4]) at(c, x, y, () => oval(c, 5, 0, 5.5, 2.6, k % 2 ? '#7fa03e' : '#5f8034', 'rgba(30,50,20,.6)', 0, 0.9), a); }
  },
  trough: (c: Ctx, W: number) => (wood(c, -W / 2 + 7, -19, W - 14, 38, 4, '#7d4f29'), box(c, -W / 2 + 14, -12, W - 28, 24, 3, '#3f8dad', '#26140a', 2), line(c, 2, 'rgba(225,245,250,.6)', [-32, -4, -12, -4], [6, 4, 30, 4])),
  dummy: (c: Ctx) => {
    disc(c, 0, 0, 9, '#6b4322', '#26140a'), line(c, 9, '#33200f', [-26, 0, 26, 0]), line(c, 6, '#8a5a2e', [-25, 0, 25, 0]);
    oval(c, 0, 2, 15, 12, '#c9a86a', '#5a4116'), line(c, 1.6, '#5a4116', [-9, -5, -7, 9], [9, -5, 7, 9]), disc(c, 0, -2, 9, '#dcc084', '#5a4116', 2), line(c, 2, '#8c2f2b', [-4, -5, 4, 3], [4, -5, -4, 3]);
  },
  target: (c: Ctx) => {
    line(c, 6, '#6b4322', [-15, 12, -21, 26], [15, 12, 21, 26]);
    [[24, '#d9bd7c'], [18, '#efe6d2'], [12.5, '#a5312a'], [7, '#efe6d2'], [3, '#a5312a']].forEach(([r, col], n) => disc(c, 0, 0, Number(r), String(col), n ? 'rgba(60,30,20,.5)' : INK, n ? 1 : 2.2));
    line(c, 2.4, '#33200f', [4, -3, 17, -18]), line(c, 4, '#efe6d2', [13, -14, 18, -19]);
  },
  ballista: (c: Ctx) => {
    for (const x of [-34, 22]) box(c, x, 12, 12, 34, 5, '#4a2f17', '#1f1209', 2.4);
    line(c, 6, '#33200f', [-28, 29, 28, 29]), wood(c, -9, -46, 18, 100, 3, '#8a5a2e');
    c.beginPath(), c.moveTo(-54, -8), c.quadraticCurveTo(-30, -38, 0, -36), c.quadraticCurveTo(30, -38, 54, -8), (c.strokeStyle = '#26140a'), (c.lineWidth = 11), c.stroke(), (c.strokeStyle = '#a0703f'), (c.lineWidth = 7), c.stroke();
    line(c, 2.2, '#efe6d2', [-54, -8, 0, 26], [54, -8, 0, 26]), line(c, 5, '#5b6066', [0, 26, 0, -48]), poly(c, [[-7, -46], [0, -61], [7, -46]], '#c3c9ce', INK, 1.6);
    disc(c, 0, 44, 6, '#5b6066', INK, 1.6);
  },
  banner: (c: Ctx) => {
    line(c, 6, '#33200f', [-26, -21, 26, -21]), line(c, 3.4, '#c79a37', [-26, -21, 26, -21]);
    poly(c, [[-19, -20], [19, -20], [19, 24], [0, 14], [-19, 24]], '#8c2f2b', '#3a0f0d'), poly(c, ring(4, 9, 0).map(([x, y]) => [x, y - 4] as const), '#e0b951', '#4d360c', 1.4);
    line(c, 2, '#e0b951', [-15, -16, -15, 17], [15, -16, 15, 17]);
  },
};
