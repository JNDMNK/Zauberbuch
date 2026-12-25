import { cloth, skull } from './moreThings';
import { INK, TAU, at, box, circle, disc, flame, glow, leaves, line, metal, oval, paint, pick, poly, ring, rng, wood, type Ctx, type P } from './sketch';

/** farbiger Schein, z. B. für Magie */
const aura = (c: Ctx, r: number, rgb: string, a = 0.55) => {
  const g = c.createRadialGradient(0, 0, 2, 0, 0, r);
  g.addColorStop(0, `rgba(${rgb},${a})`), g.addColorStop(1, `rgba(${rgb},0)`);
  disc(c, 0, 0, r, g, null);
};
const curve = (c: Ctx, w: number, col: string, ...segs: (readonly [number, number, number, number, number, number])[]) => {
  c.lineWidth = w;
  c.strokeStyle = col;
  c.lineCap = 'round';
  c.beginPath();
  for (const [a, b, x, y, d, e] of segs) (c.moveTo(a, b), c.quadraticCurveTo(x, y, d, e));
  c.stroke();
  c.lineCap = 'butt';
};
/** unregelmäßiger Klecks */
const blot = (n: number, R: number, seed: number, k = 0.3): P[] => {
  const r = rng(seed);
  return ring(n, 1).map(([x, y]) => { const q = R * (1 - k + r() * k); return [x * q, y * q] as const; });
};
const rock = (c: Ctx, x: number, y: number, R: number, seed: number, col = '#9a9184') =>
  at(c, x, y, () => {
    const p = blot(8, R, seed);
    poly(c, p, col, '#38302a', 1.8);
    poly(c, p.map(([a, b]) => [a * 0.6 - R * 0.14, b * 0.6 - R * 0.16] as const), 'rgba(255,250,235,.25)', null);
  });
const wheel = (c: Ctx, x: number, y: number, h = 28) => box(c, x - 4.5, y - h / 2, 9, h, 3, '#4a2e17', '#1f1108', 1.8);
const chest = (c: Ctx, col: string, band: string) => {
  box(c, -24, -17, 48, 34, 4, col);
  line(c, 5, band, [-13, -17, -13, 17], [13, -17, 13, 17]);
  line(c, 1.8, 'rgba(0,0,0,.45)', [-24, 3, 24, 3]);
};
const coins = (c: Ctx, n: number, w: number, h: number, seed: number) => {
  const r = rng(seed);
  for (let k = 0; k < n; k++) disc(c, (r() - 0.5) * w, (r() - 0.5) * h, 3.4, pick(r, ['#f0c84a', '#d9a92f', '#ffe07a']), '#6e4d0c', 1);
};
const shroom = (c: Ctx, x: number, y: number, r: number, col: string, dot: string) => (disc(c, x, y, r, col), disc(c, x - r * 0.3, y - r * 0.35, r * 0.2, dot, null), disc(c, x + r * 0.4, y - r * 0.1, r * 0.16, dot, null), disc(c, x, y + r * 0.45, r * 0.18, dot, null));

export const EXTRA = {
  // ---- Möbel
  sofa: (c: Ctx, W: number) => {
    box(c, -W / 2 + 6, -24, W - 12, 46, 10, '#2c4d3a');
    for (const x of [-46, 1]) box(c, x, -10, 45, 28, 5, '#4d7d5e');
    line(c, 2, 'rgba(230,255,230,.3)', [-42, -6, -6, -6], [5, -6, 41, -6]);
    for (const x of [-34, 34]) at(c, x, -4, () => box(c, -8, -8, 16, 16, 4, '#c79a4a', INK, 1.6), x > 0 ? 0.4 : -0.3);
  },
  squaretable: (c: Ctx) => wood(c, -24, -24, 48, 48, 4),
  longtable: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -19, W - 10, 38, 4, '#8f5f34');
    for (const x of [-W / 2 + 26, W / 2 - 26]) line(c, 2, 'rgba(50,26,8,.55)', [x, -19, x, 19]);
  },
  gametable: (c: Ctx) => {
    wood(c, -25, -25, 50, 50, 4, '#7d4f29');
    box(c, -16, -16, 32, 32, 1, '#ead9b0', INK, 1.4);
    c.fillStyle = '#4a2b18';
    for (let k = 0; k < 32; k++) { const y = k >> 2; c.fillRect(-16 + (k % 4) * 8 + (y % 2 ? 0 : 4), -16 + y * 4, 4, 4); }
    for (const [x, y, k] of [[-10, -6, 0], [6, 2, 1], [-2, 10, 0], [10, -10, 1]]) disc(c, x, y, 3, k ? '#f6efdf' : '#8c2f2b', INK, 1.2);
    at(c, 20, 20, () => box(c, -3, -3, 6, 6, 1, '#fffaf0', INK, 1.2), 0.5);
  },
  bunk: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 6, -H / 2 + 5, W - 12, H - 10, 3, '#6b4322');
    box(c, -W / 2 + 12, -H / 2 + 11, W - 24, H - 22, 4, '#d9d0bb', null);
    box(c, -15, -H / 2 + 15, 30, 18, 5, '#fffaf0', 'rgba(80,60,40,.5)', 1.4);
    cloth(c, -W / 2 + 11, -18, W - 22, H / 2 + 6, '#6d5a3a');
    line(c, 5, '#a87443', [-W / 2 + 7, 8, -W / 2 + 7, 52], [-W / 2 + 19, 8, -W / 2 + 19, 52]);
    line(c, 3.5, '#a87443', ...[14, 25, 36, 47].map((y) => [-W / 2 + 7, y, -W / 2 + 19, y] as const));
  },
  cradle: (c: Ctx) => {
    curve(c, 5, '#5d3a1d', [-23, -17, 0, -27, 23, -17], [-23, 17, 0, 27, 23, 17]);
    wood(c, -17, -21, 34, 42, 8, '#a87443');
    box(c, -12, -16, 24, 32, 6, '#efe6d2', null);
    box(c, -8, -14, 16, 9, 4, '#fffaf0', 'rgba(80,60,40,.5)', 1.2);
    cloth(c, -12, -2, 24, 19, '#7fa6c0');
  },
  hammock: (c: Ctx, _W: number, H: number) => {
    for (const s of [-1, 1]) (line(c, 1.6, '#b99a66', ...[-12, -6, 0, 6, 12].map((x) => [0, s * (H / 2 - 7), x, s * 36] as const)), disc(c, 0, s * (H / 2 - 7), 5, '#5d3a1d'));
    c.beginPath(), c.moveTo(-14, -38), c.quadraticCurveTo(-25, 0, -14, 38), c.lineTo(14, 38), c.quadraticCurveTo(25, 0, 14, -38), c.closePath(), paint(c, '#d8c08c');
    curve(c, 3, '#8c4a2f', [-10, -37, -15, 0, -10, 37], [10, -37, 15, 0, 10, 37]);
  },
  runner: (c: Ctx, W: number, H: number) => {
    line(c, 1.5, '#d9b35c', ...Array.from({ length: 9 }, (_, k) => [-20 + k * 5, -H / 2 + 2, -20 + k * 5, H / 2 - 2] as const));
    box(c, -W / 2 + 10, -H / 2 + 7, W - 20, H - 14, 1, '#7c2130', '#3a0d14', 2);
    c.strokeStyle = '#d9b35c', c.lineWidth = 2.4, c.strokeRect(-W / 2 + 15, -H / 2 + 12, W - 30, H - 24);
    for (let y = -H / 2 + 32; y < H / 2 - 20; y += 32) poly(c, [[0, y - 11], [10, y], [0, y + 11], [-10, y]], '#a63a44', '#d9b35c', 1.5);
  },
  cushion: (c: Ctx) => {
    for (const [x, y, a, col] of [[-10, 9, 0.3, '#8c2f5b'], [11, 5, -0.4, '#2e6a7c'], [0, -11, 0.1, '#c98f35']] as const) at(c, x, y, () => (box(c, -13, -13, 26, 26, 7, col), disc(c, 0, 0, 2.2, 'rgba(255,240,210,.8)', null), line(c, 1.1, 'rgba(255,240,210,.3)', [-9, -9, 9, 9], [9, -9, -9, 9])), a);
  },
  screen: (c: Ctx) => {
    const p = [-54, -27, 0, 27, 54];
    for (let k = 0; k < 4; k++) { const a = k % 2 ? 8 : -8; line(c, 10, '#2b1608', [p[k], a, p[k + 1], -a]); line(c, 6, k % 2 ? '#b8464a' : '#d9b777', [p[k], a, p[k + 1], -a]); }
    p.forEach((x, k) => disc(c, x, k % 2 ? 8 : -8, 5, '#5d3a1d', INK, 1.8));
  },
  clock: (c: Ctx) => {
    wood(c, -20, -20, 40, 36, 4, '#5d3a1d');
    disc(c, 0, -2, 14, '#f4ecd8', '#c79a37', 3);
    line(c, 1.4, INK, ...ring(12, 1).map(([x, y]) => [x * 10, y * 10 - 2, x * 12, y * 12 - 2] as const));
    line(c, 2.4, INK, [0, -2, 0, -10], [0, -2, 6, 1]);
    disc(c, 0, -2, 1.8, INK, null);
  },
  harp: (c: Ctx) => {
    line(c, 1.1, '#f3e6bd', ...[0, 1, 2, 3, 4, 5, 6].map((k) => [-14 + k * 5, -19 + k * 1.5, -14 + k * 5, 19 - k * 5] as const));
    curve(c, 6.5, '#4d360c', [-19, -19, 2, -31, 22, -13], [22, -13, 14, 12, -19, 23], [-19, 23, -23, 0, -19, -19]);
    curve(c, 3.6, '#e0b951', [-19, -19, 2, -31, 22, -13], [22, -13, 14, 12, -19, 23], [-19, 23, -23, 0, -19, -19]);
  },
  spinet: (c: Ctx) => {
    c.beginPath(), c.moveTo(-50, 34), c.lineTo(-50, -44), c.bezierCurveTo(-20, -60, -8, -36, 10, -18), c.bezierCurveTo(26, -4, 50, -8, 50, 12), c.lineTo(50, 34), c.closePath(), paint(c, '#7a2f22', '#2b0f08', 3);
    line(c, 1, 'rgba(255,225,170,.55)', ...Array.from({ length: 9 }, (_, k) => [-42 + k * 9, 10, -42 + k * 9, -38 + k * 5] as const));
    box(c, -46, 14, 92, 17, 2, '#fbf6ea', INK, 1.6);
    line(c, 1, 'rgba(40,30,20,.7)', ...Array.from({ length: 14 }, (_, k) => [-40 + k * 6.2, 14, -40 + k * 6.2, 31] as const));
    c.fillStyle = '#231a16';
    for (let k = 0; k < 13; k++) if (![2, 6, 9].includes(k)) c.fillRect(-42 + k * 6.4, 14, 3.6, 10);
    wood(c, -20, 42, 40, 15, 4, '#6b4322');
  },
  washstand: (c: Ctx) => {
    wood(c, -24, -20, 48, 40, 4, '#a87443');
    disc(c, -5, 0, 15, '#f1ede4', '#6d675d', 2);
    disc(c, -5, 0, 10.5, '#8fc3d4', 'rgba(40,90,110,.5)', 1.2);
    disc(c, 16, -9, 6, '#f1ede4', '#6d675d', 1.8), disc(c, 16, -9, 3, '#6fa9bd', null);
    box(c, 11, 4, 11, 12, 1, '#d9b7a4', INK, 1.3);
  },
  privy: (c: Ctx) => (wood(c, -24, -23, 48, 46, 3, '#8a5a2e'), oval(c, 0, 2, 13, 15, '#c79763'), oval(c, 0, 2, 8.5, 10.5, '#140c08', null), box(c, 15, -19, 6, 14, 1, '#efe4c6', INK, 1.1)),

  // ---- Behälter
  ironchest: (c: Ctx) => {
    chest(c, '#666d74', '#3a3f45');
    for (const x of [-20, -13, 13, 20]) for (const y of [-12, 12]) disc(c, x, y, 1.6, '#c5ccd2', null);
    box(c, -7, -2, 14, 13, 2, '#c79a37', INK, 1.6), disc(c, 0, 4, 2.2, INK, null);
  },
  openchest: (c: Ctx) => {
    box(c, -24, -25, 48, 14, 5, '#7d4f29');
    line(c, 4, '#4a4a4e', [-13, -25, -13, -11], [13, -25, 13, -11]);
    box(c, -24, -11, 48, 32, 3, '#9a6a3c');
    box(c, -19, -7, 38, 24, 1, '#2a160a', null);
    at(c, 0, 5, () => coins(c, 34, 32, 18, 5));
    poly(c, [[-8, 0], [-3, -4], [2, 0], [-3, 7]], '#c03a45', INK, 1.1), poly(c, [[7, 6], [11, 3], [15, 6], [11, 12]], '#3a8fb0', INK, 1.1);
  },
  mimic: (c: Ctx) => {
    box(c, -24, -24, 48, 16, 6, '#7d4f29'), box(c, -24, -8, 48, 30, 4, '#8f5f34');
    line(c, 4, '#4a4a4e', [-14, -24, -14, -10], [14, -24, 14, -10]);
    box(c, -21, -9, 42, 17, 5, '#4b1018', INK, 1.4);
    for (let x = -19; x < 18; x += 7.6) (poly(c, [[x, -9], [x + 6, -9], [x + 3, -2]], '#f4ecd6', INK, 0.9), poly(c, [[x, 8], [x + 6, 8], [x + 3, 1]], '#f4ecd6', INK, 0.9));
    curve(c, 9, '#7c2440', [2, 2, 8, 16, 0, 26]), curve(c, 6, '#d0587a', [2, 2, 8, 16, 0, 26]);
    for (const x of [-8, 9]) (disc(c, x, -18, 4.2, '#f7e25a', INK, 1.3), oval(c, x, -18, 1.1, 3, INK, null));
  },
  safe: (c: Ctx) => {
    box(c, -24, -23, 48, 46, 4, '#4c535a', '#17191c', 3), box(c, -18, -17, 36, 34, 2, '#6c747c', '#23272b', 1.8);
    disc(c, 0, 0, 10, metal(c, 10), '#17191c', 1.8);
    line(c, 2.6, '#23272b', ...ring(3, 13, 0.5).map(([x, y]) => [0, 0, x, y] as const));
    disc(c, 0, 0, 3, '#c79a37', INK, 1);
  },
  jars: (c: Ctx) => {
    for (const [x, y, r, col] of [[-12, -9, 12, '#b86a3c'], [12, -5, 13.5, '#c98350'], [-3, 14, 11, '#9c5230']] as const) (disc(c, x, y, r, col), circle(c, x, y, r * 0.72), (c.strokeStyle = 'rgba(60,20,8,.45)'), (c.lineWidth = 1.6), c.stroke(), disc(c, x, y, r * 0.42, '#2a130a', '#6e3820', 1.8));
  },
  winerack: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -20, W - 10, 40, 2, '#5d3a1d');
    const cols = ['#2f4f35', '#5b1f2b', '#2f4f35', '#6b5a22'];
    for (let k = 0; k < 14; k++) disc(c, -45 + (k % 7) * 15, k < 7 ? -9 : 9, 6, '#24140a', '#8f5f34', 1.5), (k % 5 !== 3) && (disc(c, -45 + (k % 7) * 15, k < 7 ? -9 : 9, 4.4, cols[k % 4], null), disc(c, -45 + (k % 7) * 15, k < 7 ? -9 : 9, 1.8, '#cdb07a', null));
  },
  scrolls: (c: Ctx, W: number) => {
    wood(c, -W / 2 + 5, -20, W - 10, 40, 2, '#6b4322');
    for (let k = 0; k < 5; k++) { const x = -53 + k * 21.6; box(c, x, -14, 19, 28, 1, '#2a170b', null); for (const [a, b] of [[5, 8], [14, 8], [9.5, 1], [5, -6], [14, -6]].slice(0, 5 - (k % 3))) (disc(c, x + a, b, 4.2, '#eadcb6', '#7d6539', 1.2), disc(c, x + a, b, 1.5, '#a88d57', null)); }
  },
  books: (c: Ctx) => {
    for (const [x, y, a, col] of [[-11, 10, 0.2, '#2e4c6c'], [11, 11, -0.3, '#5f7034'], [-9, -9, -0.2, '#8c2f2b'], [8, -7, 0.5, '#c08a35']] as const) at(c, x, y, () => (box(c, -11, -14, 22, 28, 2, col), line(c, 3, '#f2e8cf', [10, -12, 10, 12]), line(c, 1.4, 'rgba(255,235,180,.7)', [-6, -7, 4, -7], [-6, 7, 4, 7])), a);
  },
  sacks: (c: Ctx) => {
    for (const [x, y, r, col] of [[-36, 4, 19, '#b89a66'], [36, 5, 18, '#a98a58'], [-1, 9, 18, '#c5a975'], [-17, -11, 16, '#b08f5c'], [18, -11, 16, '#bfa06c']] as const) at(c, x, y, () => (poly(c, blot(14, r, x + 90, 0.12), col), curve(c, 1.3, 'rgba(70,48,20,.55)', [0, 0, 5, 6, 3, r - 5], [0, 0, -6, 4, -8, r - 8], [0, 0, 6, -4, r - 6, -5]), disc(c, 0, 0, 4.2, '#7d5f33', INK, 1.4)));
  },
  nest: (c: Ctx) => {
    const r = rng(41);
    disc(c, 0, 0, 52, '#4a3018');
    for (let k = 0; k < 130; k++) { const a = r() * TAU, q = 38 + r() * 14; at(c, Math.cos(a) * q, Math.sin(a) * q, () => line(c, 2.4, pick(r, ['#8a5f33', '#6b4322', '#a87d49']), [-12, 0, 12, 0]), a + 1.57 + (r() - 0.5) * 0.9); }
    disc(c, 0, 0, 34, '#33200f', null);
    coins(c, 46, 48, 48, 8);
    for (const [x, y, a, col] of [[-12, -6, -0.3, '#b03a35'], [12, -8, 0.4, '#c04a3a'], [1, 13, 1.4, '#9c2f33']] as const) at(c, x, y, () => (oval(c, 0, 0, 11, 14.5, col), curve(c, 1.3, 'rgba(255,205,170,.5)', [-7, -5, 0, -1, 7, -5], [-8, 2, 0, 6, 8, 2]), oval(c, -4, -7, 2.4, 3.6, 'rgba(255,240,225,.5)', null)), a);
  },
  opentomb: (c: Ctx, W: number, H: number) => {
    box(c, -W / 2 + 7, -H / 2 + 6, W - 14, H - 12, 4, '#a39c8f', '#38302a', 3), box(c, -W / 2 + 14, -H / 2 + 14, W - 28, H - 28, 2, '#17110e');
    skull(c, 0, -32, 0.95);
    line(c, 3, '#d8cdb2', [0, -20, 0, 16], [0, 16, -6, 40], [0, 16, 6, 40]);
    curve(c, 2.2, '#d8cdb2', ...[-14, -7, 0, 7].map((y) => [-9, y + 2, 0, y - 4, 9, y + 2] as const));
    at(c, 17, 14, () => (box(c, -13, -42, 26, 84, 3, '#bcb5a7', '#38302a', 2.5), line(c, 3, 'rgba(60,50,40,.45)', [0, -30, 0, 26], [-8, -14, 8, -14])), 0.16);
  },
  skeleton: (c: Ctx) => {
    const b = '#e2d8c0';
    c.lineCap = 'round';
    for (const [w, col] of [[6.5, '#4a3f2e'], [3.8, b]] as const) (line(c, w, col, [0, -26, 0, 12], [-13, -21, 13, -21], [-13, -21, -20, 0], [-20, 0, -14, 17], [13, -21, 22, -8], [22, -8, 25, 10], [-6, 13, -9, 33], [-9, 33, -6, 53], [6, 13, 13, 31], [13, 31, 10, 52]), curve(c, w - 0.7, col, ...[-15, -9, -3].map((y) => [-9, y + 3, 0, y - 4, 9, y + 3] as const)));
    c.lineCap = 'butt';
    oval(c, 0, 12, 9, 5, b, '#4a3f2e', 0, 1.6);
    skull(c, 1, -39, 1.05);
  },

  // ---- Licht
  streetlamp: (c: Ctx) => {
    glow(c, 32), disc(c, 0, 0, 15, '#2c3034'), poly(c, ring(6, 12.5), '#f7c95a', '#17191c', 2.4), line(c, 1.8, '#17191c', ...ring(6, 12.5).map(([x, y]) => [0, 0, x, y] as const));
    disc(c, 0, 0, 4.6, '#fff3c4', '#17191c', 1.6);
  },
  candelabra: (c: Ctx) => {
    glow(c, 32), line(c, 6, '#4d360c', ...ring(5, 18, -1.57).map(([x, y]) => [0, 0, x, y] as const)), line(c, 3.2, '#d9b35c', ...ring(5, 18, -1.57).map(([x, y]) => [0, 0, x, y] as const));
    for (const [x, y] of [...ring(5, 18, -1.57), [0, 0] as const]) (disc(c, x, y, 6, '#e0b951', '#4d360c', 1.6), disc(c, x, y, 3.8, '#fff6e0', null), at(c, x, y - 1, () => flame(c, 5)));
  },
  bonfire: (c: Ctx) => {
    glow(c, 62);
    for (const [x, y] of ring(14, 44)) rock(c, x, y, 10, Math.round(x * 3 + y), '#857c70');
    disc(c, 0, 0, 35, '#2a1c14', null);
    for (let k = 0; k < 5; k++) at(c, 0, 0, () => wood(c, -34, -5, 68, 10, 4, '#6b4322'), k * 0.63);
    at(c, 0, 4, () => flame(c, 34)), at(c, -14, 11, () => flame(c, 17), -0.3), at(c, 15, 10, () => flame(c, 18), 0.3);
  },
  glowshrooms: (c: Ctx) => {
    aura(c, 32, '80,240,220');
    for (const [x, y, r] of [[-10, -6, 11], [11, -9, 8], [6, 10, 12], [-13, 13, 7], [18, 4, 5]]) shroom(c, x, y, r, '#2fa8a0', '#d6fff6');
  },
  wisp: (c: Ctx) => (aura(c, 32, '110,215,255', 0.7), curve(c, 5, 'rgba(170,235,255,.55)', [0, 0, -22, 6, -14, 25], [0, 0, 20, 12, 10, 27]), disc(c, 0, -3, 11, 'rgba(190,240,255,.75)', null), disc(c, 0, -3, 6, '#ffffff', null), disc(c, 18, -14, 2, '#dff7ff', null), disc(c, -19, -10, 1.6, '#dff7ff', null)),

  // ---- Handwerk und Magie
  kiln: (c: Ctx) => {
    disc(c, 0, -5, 49, '#9c5a40', '#38170c', 3);
    for (const r of [40, 30, 20]) (circle(c, 0, -5, r), (c.strokeStyle = 'rgba(50,18,8,.5)'), (c.lineWidth = 1.8), c.stroke(), line(c, 1.5, 'rgba(50,18,8,.45)', ...ring(Math.round(r / 2.6), 1, r).map(([x, y]) => [x * r, y * r - 5, x * (r + 9), y * (r + 9) - 5] as const)));
    disc(c, 0, -5, 11, '#1a0d08', '#5d2c1c', 3);
    box(c, -18, 32, 36, 24, 4, '#6e6459');
    at(c, 0, 46, () => (glow(c, 24), box(c, -11, -9, 22, 16, 3, '#2a0f06', null), flame(c, 10)));
  },
  spinwheel: (c: Ctx) => {
    wood(c, -25, 10, 50, 11, 3, '#8a5a2e');
    circle(c, -6, -4, 18), (c.strokeStyle = '#2b1608'), (c.lineWidth = 6.5), c.stroke(), (c.strokeStyle = '#a87443'), (c.lineWidth = 3.6), c.stroke();
    line(c, 2, '#8a5a2e', ...ring(8, 16).map(([x, y]) => [-6, -4, x - 6, y - 4] as const)), disc(c, -6, -4, 3.6, '#5d3a1d', INK, 1.2);
    line(c, 1, '#efe6d2', [-6, -22, 20, -5]), oval(c, 20, -3, 5, 9, '#efe6d2', INK, 0.2, 1.5);
  },
  millstone: (c: Ctx) => {
    disc(c, 0, 0, 54, '#8b8273', '#38302a', 3), disc(c, 0, 0, 42, '#b9b0a0', '#38302a', 2.5);
    curve(c, 2, 'rgba(60,50,40,.5)', ...ring(12, 1).map(([x, y]) => [x * 13, y * 13, x * 26 - y * 9, y * 26 + x * 9, x * 39, y * 39] as const));
    disc(c, 0, 0, 10, '#2a211b'), disc(c, 0, 0, 5, '#8a5a2e', INK, 1.5);
    const r = rng(6);
    for (let k = 0; k < 60; k++) { const a = r() * TAU, q = 43 + r() * 9; disc(c, Math.cos(a) * q, Math.sin(a) * q, 1.7, pick(r, ['#e6cf8e', '#f3ead2']), null); }
    at(c, 30, 0, () => wood(c, -4, -5, 32, 10, 4, '#7d4f29'), 0);
  },
  butcher: (c: Ctx) => {
    disc(c, 0, 0, 25, '#b98851', '#3d220e', 2.8);
    for (const r of [18, 11, 5]) (circle(c, 0, 0, r), (c.strokeStyle = 'rgba(80,46,18,.45)'), (c.lineWidth = 1.4), c.stroke());
    for (const [x, y, r] of [[-9, 6, 6], [-3, 11, 3], [-14, 0, 2.4]]) disc(c, x, y, r, 'rgba(130,20,22,.65)', null);
    at(c, 5, -4, () => (box(c, -13, -7, 21, 14, 1.5, '#cdd3d8', INK, 1.6), line(c, 1.4, '#ffffff', [-12, 5, 7, 5]), box(c, 8, -5, 14, 5, 2, '#5d3a1d', INK, 1.4)), -0.6);
  },
  tanning: (c: Ctx) => {
    line(c, 5, '#6b4322', [-21, -25, -21, 25], [21, -25, 21, 25], [-26, -20, 26, -20], [-26, 20, 26, 20]);
    poly(c, [[-13, -15], [-4, -11], [4, -11], [13, -15], [11, -4], [14, 4], [12, 15], [4, 11], [-4, 11], [-12, 15], [-14, 4], [-11, -4]], '#c08a58');
    line(c, 1.2, '#efe0c0', [-13, -15, -21, -20], [13, -15, 21, -20], [12, 15, 21, 20], [-12, 15, -21, 20], [-14, 4, -21, 4], [14, 4, 21, 4]);
    curve(c, 1.4, 'rgba(90,50,20,.45)', [0, -9, 2, 0, 0, 9]);
  },
  telescope: (c: Ctx) => {
    line(c, 4, '#5d3a1d', ...ring(3, 25, 0.5).map(([x, y]) => [0, 0, x, y] as const));
    at(c, 0, 0, () => (box(c, -26, -5, 20, 10, 2, '#c79a37'), box(c, -8, -7, 20, 14, 2, '#8c6a24'), box(c, 10, -9, 18, 18, 2, '#c79a37'), box(c, 26, -10, 4, 20, 1, '#a9d8e6'), line(c, 1.8, 'rgba(255,245,200,.7)', [-24, -2, 24, -2])), -0.75);
  },
  runestone: (c: Ctx) => {
    aura(c, 32, '90,190,255', 0.4), poly(c, [[-15, 22], [-19, 2], [-12, -21], [3, -26], [16, -16], [19, 6], [14, 23]], '#6d6f78', '#22242b', 2.8);
    poly(c, [[-12, 2], [-7, -16], [3, -20], [0, 0]], 'rgba(255,255,255,.12)', null);
    for (const [w, col] of [[4.5, 'rgba(90,200,255,.5)'], [1.9, '#d2f3ff']] as const) line(c, w, col, [-6, -15, -6, -2], [-6, -13, 3, -8], [-6, -7, 3, -3], [8, -11, 8, 2], [8, -5, 13, -9], [-7, 6, 5, 16], [5, 6, -7, 16], [11, 7, 11, 17]);
  },
  teleporter: (c: Ctx) => {
    aura(c, 62, '150,100,255', 0.5);
    for (const [r, w] of [[54, 3.5], [44, 1.8], [22, 2.2]] as const) (circle(c, 0, 0, r), (c.strokeStyle = '#d3bdff'), (c.lineWidth = w), c.stroke());
    for (const off of [0, Math.PI / 4]) poly(c, ring(4, 43, off), 'rgba(170,120,255,.12)', '#b794ff', 2);
    for (const [k, [x, y]] of ring(12, 49).entries()) at(c, x, y, () => line(c, 1.8, '#f1e8ff', [-3, -3, 3, 3], k % 2 ? [3, -3, 0, 0] : [-3, 3, 0, 0]), (k / 12) * TAU);
    disc(c, 0, 0, 9, '#efe6ff', null);
  },
  sacrifice: (c: Ctx, W: number) => {
    box(c, -W / 2 + 5, -25, W - 10, 50, 3, '#77706a', '#28221e', 3), box(c, -W / 2 + 12, -18, W - 24, 36, 2, '#8f877f', '#3a332d', 1.6);
    poly(c, blot(12, 19, 17, 0.45).map(([x, y]) => [x * 1.4, y * 0.8] as const), '#7a1519', null);
    line(c, 5, '#7a1519', [16, 6, 24, 25]);
    at(c, -28, 2, () => (poly(c, [[-2.6, -14], [2.6, -14], [0, 13]], '#d7dce0', INK, 1.3), line(c, 3.4, '#c79a37', [-7, -14, 7, -14]), line(c, 4, '#3a2415', [0, -15, 0, -22])), 0.9);
    skull(c, 45, -6, 0.75);
    for (const x of [-52, 52]) at(c, x, 12, () => (disc(c, 0, 0, 4, '#efe6d2', INK, 1.2), flame(c, 6)));
  },

  // ---- Verlies
  widestairs: (c: Ctx, W: number, H: number) => {
    for (let k = 0; k < 8; k++) { const v = 190 - k * 19, y = -H / 2 + 3 + k * ((H - 6) / 8); c.fillStyle = `rgb(${v},${v - 9},${v - 24})`; c.fillRect(-W / 2 + 3, y, W - 6, (H - 6) / 8); line(c, 2, 'rgba(20,14,10,.6)', [-W / 2 + 3, y, W / 2 - 3, y]); }
    c.strokeStyle = '#2a211b', c.lineWidth = 3, c.strokeRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6);
    for (const x of [-W / 2 + 7, W / 2 - 7]) line(c, 7, '#8c806c', [x, -H / 2 + 3, x, H / 2 - 3]);
  },
  plate: (c: Ctx) => (box(c, -25, -25, 50, 50, 3, '#4a443d', '#1d1815', 2), box(c, -20, -20, 40, 40, 2, '#a39b8c', '#2a241f', 2), line(c, 2, 'rgba(255,250,235,.55)', [-18, -18, 18, -18], [-18, -18, -18, 18]), poly(c, ring(4, 9), 'rgba(50,40,32,.25)', 'rgba(50,40,32,.6)', 1.4)),
  crack: (c: Ctx) => {
    const p: P[] = [[-58, 4], [-42, -3], [-28, -8], [-14, -3], [2, -12], [18, -5], [34, -9], [57, -2], [38, 4], [22, 9], [8, 5], [-8, 13], [-24, 7], [-40, 8]];
    poly(c, p, '#0b0807', 'rgba(70,56,44,.8)', 3);
    line(c, 2.2, '#1a130f', [-28, -8, -34, -20], [2, -12, 9, -24], [22, 9, 30, 21], [-24, 7, -20, 20], [34, -9, 43, -19]);
    line(c, 1.4, 'rgba(255,240,215,.3)', [-40, 10, -24, 9], [-8, 15, 8, 7], [22, 11, 38, 6]);
  },
  debris: (c: Ctx) => {
    const r = rng(23);
    poly(c, blot(16, 58, 9, 0.2), 'rgba(80,70,58,.55)', null);
    for (let k = 0; k < 34; k++) { const a = r() * TAU, q = Math.sqrt(r()) * 46; rock(c, Math.cos(a) * q, Math.sin(a) * q, 7 + r() * 11, k + 2, pick(r, ['#a39b8c', '#8d8476', '#b7ae9d'])); }
    at(c, -12, 16, () => wood(c, -34, -5, 68, 10, 1, '#6b4322'), -0.5), at(c, 20, -16, () => box(c, -15, -8, 30, 16, 2, '#b3a791', '#2a211b', 2), 0.4);
  },
  rails: (c: Ctx, _W: number, H: number) => {
    for (let y = -H / 2 + 8; y < H / 2; y += 16) box(c, -24, y - 4, 48, 8, 1, '#6b4322', '#2b1608', 1.4);
    for (const x of [-14, 14]) (line(c, 5.5, '#24272b', [x, -H / 2, x, H / 2]), line(c, 2.6, '#a3abb2', [x, -H / 2, x, H / 2]));
  },
  minecart: (c: Ctx) => {
    for (const x of [-21, 21]) for (const y of [-14, 14]) wheel(c, x, y, 13);
    box(c, -19, -26, 38, 52, 4, '#5b6269', '#17191c', 3), box(c, -14, -21, 28, 42, 2, '#211a16', null);
    const r = rng(12);
    for (let k = 0; k < 15; k++) rock(c, (r() - 0.5) * 20, (r() - 0.5) * 33, 5.5 + r() * 2, k, pick(r, ['#8d8476', '#6d665c', '#d3a63a']));
  },
  gargoyle: (c: Ctx) => {
    box(c, -22, -20, 44, 44, 3, '#8b8273', '#2a241f', 2.5);
    for (const s of [-1, 1]) poly(c, [[s * 5, -6], [s * 17, -22], [s * 29, -17], [s * 27, 0], [s * 20, -4], [s * 17, 8], [s * 11, 2]], '#6f6a66', '#22201e', 2);
    oval(c, 0, 4, 9, 14, '#8a8580', '#22201e'), disc(c, 0, -10, 8, '#97918b', '#22201e', 2);
    for (const s of [-1, 1]) (poly(c, [[s * 4, -16], [s * 11, -24], [s * 8, -13]], '#d5cbb2', '#22201e', 1.4), disc(c, s * 3, -9, 1.6, '#e8542a', null));
  },
  stocks: (c: Ctx) => {
    for (const x of [-48, 48]) box(c, x - 6, -15, 12, 30, 2, '#5d3a1d');
    wood(c, -52, -9, 104, 18, 2, '#8a5a2e'), line(c, 2, INK, [-52, 0, 52, 0]);
    disc(c, 0, 0, 7.5, '#170e08', '#4a2e17', 2);
    for (const x of [-26, 26]) disc(c, x, 0, 4.6, '#170e08', '#4a2e17', 2);
    disc(c, 41, 0, 3, '#b9bec4', INK, 1.2);
  },
  gallows: (c: Ctx, W: number, H: number) => {
    wood(c, -W / 2 + 6, -H / 2 + 6, W - 12, H - 12, 3, '#8a5a2e');
    box(c, -17, 0, 34, 34, 1, '#4f3118', '#1f1108', 2.2), line(c, 1.8, '#1f1108', [0, 0, 0, 34]);
    wood(c, -47, -46, 14, 14, 2, '#5d3a1d'), at(c, 0, -38, () => wood(c, -42, -5, 62, 10, 2, '#6b4322'));
    line(c, 3, '#d8c08c', [6, -34, 6, 4]), oval(c, 6, 14, 7.5, 10, 'rgba(0,0,0,0)', '#6b5226', 0, 4.8), oval(c, 6, 14, 7.5, 10, 'rgba(0,0,0,0)', '#d8c08c', 0, 2.8);
  },
  cocoon: (c: Ctx) => {
    line(c, 1.1, 'rgba(255,255,255,.7)', ...ring(10, 1, 0.2).map(([x, y]) => [x * 10, y * 14, x * 30, y * 30] as const));
    oval(c, 0, 0, 14, 23, '#e2dfd6', '#77736a', 0.2);
    at(c, 0, 0, () => curve(c, 1.5, 'rgba(120,116,106,.65)', ...[-16, -10, -4, 2, 8, 14].map((y) => [-12, y + 3, 0, y - 5, 12, y - 1] as const), [-11, -8, 2, 2, 11, 13]), 0.2);
    oval(c, 1, -13, 4, 5, 'rgba(60,50,45,.35)', null);
  },
  slime: (c: Ctx) => {
    poly(c, blot(18, 29, 4, 0.22), 'rgba(110,190,60,.85)', '#35611a');
    for (const [x, y, r] of [[-9, -8, 5], [7, 4, 7], [-6, 12, 3.4], [13, -10, 3], [-17, 3, 2.4]]) (disc(c, x, y, r, 'rgba(205,245,130,.65)', 'rgba(50,95,20,.6)', 1.2), disc(c, x - r * 0.3, y - r * 0.35, r * 0.25, '#ffffff', null));
    skull(c, 2, -1, 0.42);
  },
  tentacles: (c: Ctx) => {
    poly(c, blot(16, 36, 7, 0.25), '#0e1a1c', '#2c4a48', 3);
    for (const [w, col] of [[15, '#1f1226'], [11, '#7b4a86']] as const) curve(c, w, col, [-8, -4, -34, -10, -36, -46], [8, -6, 26, -22, 48, -38], [10, 8, 44, 8, 42, 40], [-6, 10, -14, 36, -44, 36], [0, 12, 6, 34, -2, 52]);
    for (const [x, y] of [[-30, -22], [-35, -36], [28, -21], [41, -32], [33, 15], [41, 29], [-20, 30], [-34, 35], [2, 34], [1, 45]]) disc(c, x, y, 2.6, '#e3b4d8', '#4a2553', 1);
  },
  dragonbones: (c: Ctx) => {
    const b = '#e2d8c0', k = '#4a3f2e';
    for (const [w, col] of [[9, k], [5.5, b]] as const) {
      curve(c, w, col, [-58, -8, 0, -26, 50, 8], [50, 8, 86, 34, 116, 6]);
      curve(c, w - 2, col, ...[-38, -22, -6, 10, 26].map((x, n) => [x, -15 + Math.abs(n - 1) * 2.4, x - 16, 14, x + 2, 34 - n * 3] as const), ...[-38, -22, -6, 10, 26].map((x, n) => [x, -15 + Math.abs(n - 1) * 2.4, x - 10, -34, x + 8, -44 + n * 3] as const));
      line(c, w - 2.5, col, [-20, -18, 10, -78], [10, -78, 72, -86], [10, -78, 62, -58], [10, -78, 40, -40], [-20, 30, 6, 72], [6, 72, 66, 82], [6, 72, 56, 56]);
    }
    for (let q = 0; q < 6; q++) disc(c, 58 + q * 10, 14 + Math.sin(q * 0.75) * 7, 4.6 - q * 0.45, b, k, 1.4);
    at(c, -84, -4, () => {
      for (const s of [-1, 1]) poly(c, [[20, s * 11], [46, s * 25], [27, s * 19]], '#c9bb98', k, 2);
      poly(c, [[-34, -7], [-8, -13], [12, -20], [27, -12], [27, 12], [12, 20], [-8, 13], [-34, 7]], b, k, 2.6);
      for (const s of [-1, 1]) (oval(c, 8, s * 9, 6.5, 4.4, '#2a2118', null, s * 0.4), oval(c, -25, s * 3.6, 2.6, 1.6, '#2a2118', null), line(c, 1.5, k, ...[-22, -16, -10, -4].map((x) => [x, s * 10, x, s * 6] as const)));
    }, 0.12);
  },

  // ---- Natur
  autumn: (c: Ctx) => leaves(c, 56, 34, ['#d98f35', '#c8622a', '#e0b04a', '#a8431f'], 31),
  cherry: (c: Ctx) => {
    leaves(c, 56, 34, ['#f2b8cb', '#e89ab5', '#fbd9e3', '#d97f9f'], 47);
    const r = rng(5);
    for (let k = 0; k < 40; k++) { const a = r() * TAU, q = Math.sqrt(r()) * 50; disc(c, Math.cos(a) * q, Math.sin(a) * q, 2, '#fff4f7', null); }
  },
  palm: (c: Ctx) => {
    for (let k = 0; k < 9; k++) at(c, 0, 0, () => {
      const L = k % 2 ? 50 : 58;
      c.beginPath(), c.moveTo(0, 0), c.quadraticCurveTo(L * 0.5, -17, L, 4), c.quadraticCurveTo(L * 0.5, 9, 0, 0), paint(c, k % 2 ? '#5f8f3a' : '#76a645', '#23401a', 1.8);
      line(c, 1.1, 'rgba(25,55,18,.6)', ...[0.25, 0.4, 0.55, 0.7, 0.85].map((q) => [L * q, -3, L * (q + 0.08), 6 - q * 3] as const)), curve(c, 1.4, '#c2d987', [2, 0, L * 0.5, -6, L - 3, 3]);
    }, (k / 9) * TAU);
    for (const [x, y] of ring(3, 6)) disc(c, x, y, 5, '#7d4f29', INK, 1.5);
  },
  willow: (c: Ctx) => {
    disc(c, 0, 0, 70, 'rgba(60,86,38,.75)', null);
    const r = rng(77);
    for (let k = 0; k < 90; k++) { const a = r() * TAU, q = 20 + r() * 30, e = Math.min(90, q + 26 + r() * 24), d = (r() - 0.5) * 0.3; curve(c, 4 + r() * 3, pick(r, ['#8fa84f', '#7a9640', '#a7bd66', '#64803a', '#566f30']), [Math.cos(a) * q, Math.sin(a) * q, Math.cos(a + d) * (q + e) * 0.55, Math.sin(a + d) * (q + e) * 0.55, Math.cos(a + d) * e, Math.sin(a + d) * e]); }
    leaves(c, 38, 20, ['#9db65a', '#86a048', '#6f8a3c'], 78);
  },
  bigshroom: (c: Ctx) => {
    disc(c, 0, 0, 55, '#8c2f3b', '#3a0e16', 3), disc(c, -4, -5, 44, '#b34350', null), disc(c, -9, -11, 28, '#c75a63', null);
    for (const [x, y, r] of [[-14, -18, 9], [16, -26, 6], [24, 4, 9], [-32, 8, 7], [-6, 18, 8], [18, 32, 6], [-22, 36, 5], [-34, -20, 5], [2, -44, 5], [42, -14, 4]]) disc(c, x, y, r, '#f4e6cf', 'rgba(80,20,28,.5)', 1.4);
  },
  fern: (c: Ctx) => {
    for (let k = 0; k < 8; k++) at(c, 0, 0, () => { line(c, 1.8, '#2f5222', [0, 0, 27, 0]); for (let q = 4; q < 26; q += 3.6) for (const s of [-1, 1]) line(c, 2.6, k % 2 ? '#5f8f3a' : '#79a84a', [q, 0, q + 4, s * (10 - q * 0.33)]); }, (k / 8) * TAU + 0.2);
    disc(c, 0, 0, 3, '#a9c56b', null);
  },
  roots: (c: Ctx) => {
    for (const [w, col] of [[10, '#2b1a0d'], [6.5, '#7a5a3a']] as const) curve(c, w, col, [0, 0, -30, -12, -56, -36], [0, 0, 20, -30, 14, -57], [0, 0, 36, -6, 57, -26], [0, 0, 30, 22, 48, 50], [0, 0, -8, 34, -22, 56], [0, 0, -34, 10, -57, 20]);
    for (const [w, col] of [[5.5, '#2b1a0d'], [3, '#7a5a3a']] as const) curve(c, w, col, [-30, -14, -32, -34, -22, -48], [32, -8, 44, 4, 58, 6], [26, 20, 20, 38, 24, 54], [-30, 10, -40, 28, -52, 42]);
    curve(c, 1.4, 'rgba(230,200,150,.45)', [0, -2, -30, -14, -54, -36], [2, 0, 37, -8, 55, -27], [2, 0, 32, 22, 48, 47]);
    disc(c, 0, 0, 12, '#7a5a3a', '#2b1a0d', 2);
  },
  vines: (c: Ctx, W: number) => {
    const r = rng(19);
    for (const [w, col] of [[4.5, '#23391a'], [2.4, '#5a7a34']] as const) curve(c, w, col, [-W / 2 + 4, -8, -30, 18, 0, -2], [0, -2, 30, -22, W / 2 - 4, 8], [-34, 4, -22, 26, -4, 24], [26, -8, 40, -26, 54, -22]);
    for (let k = 0; k < 34; k++) { const x = -W / 2 + 7 + (k / 34) * (W - 14); oval(c, x, Math.sin(k * 0.42) * 10 + (r() - 0.5) * 16, 6.4, 3.8, pick(r, ['#76963f', '#5f8034', '#8fb04c']), '#23391a', r() * 3, 1.2); }
  },
  lilies: (c: Ctx) => {
    for (const [x, y, R, a] of [[-10, -8, 15, 0.4], [13, 8, 13, 2.4], [-11, 17, 9, 4]]) at(c, x, y, () => (c.beginPath(), c.moveTo(0, 0), c.arc(0, 0, R, 0.28, TAU - 0.28), c.closePath(), paint(c, '#5f9a48', '#23401f', 1.8), line(c, 1, 'rgba(210,240,170,.5)', ...ring(7, R * 0.8, 0.45).map(([p, q]) => [0, 0, p, q] as const))), a);
    at(c, -8, -9, () => { for (const [n, R, col] of [[8, 9, '#f6c9dc'], [6, 6, '#fdebf2']] as const) for (const [x, y] of ring(n, R * 0.6)) oval(c, x, y, R * 0.55, R * 0.3, col, '#b0587c', Math.atan2(y, x), 0.9); disc(c, 0, 0, 2.4, '#f0c84a', null); });
  },
  pebbles: (c: Ctx) => { for (const [k, [x, y, r]] of [[-14, -11, 8], [9, -15, 6], [16, 4, 9], [-3, 4, 7], [-18, 12, 6], [6, 19, 7], [21, -10, 4], [-4, -21, 4], [-9, 22, 4]].entries()) rock(c, x, y, r, k + 60, k % 3 ? '#a39b8c' : '#857c70'); },
  icespikes: (c: Ctx) => {
    aura(c, 32, '190,235,255', 0.5);
    for (const [x, y, k, a] of [[-11, 6, 0.8, -0.35], [12, 5, 0.85, 0.35], [0, 10, 0.6, 0.1], [0, -1, 1.15, 0]]) at(c, x, y, () => (poly(c, [[-9, 14], [0, -21], [9, 14], [0, 19]], '#a4dcf0', '#2f6d87', 2), poly(c, [[-9, 14], [0, -21], [0, 19]], 'rgba(255,255,255,.55)', null)), a, k);
  },
  pumpkins: (c: Ctx) => {
    curve(c, 2.6, '#4b6b2b', [-10, -10, 8, -26, 22, -16], [12, 8, 26, 20, 14, 26]);
    for (const [x, y, R] of [[-9, -5, 16], [13, 9, 12.5], [-12, 18, 8]]) at(c, x, y, () => { for (const q of [-0.62, 0.62, -0.32, 0.32, 0]) oval(c, q * R, 0, R * 0.46, R * 0.86, q ? '#d97a22' : '#ec9434', '#6b300a', 0, 1.5); box(c, -2.4, -3, 4.8, 6, 1.5, '#5f7a34', INK, 1.1); });
  },
  geyser: (c: Ctx) => {
    for (const [x, y] of ring(9, 21)) rock(c, x, y, 9, Math.round(x + y * 3), '#b7a58a');
    disc(c, 0, 0, 14, '#5fb2c4', '#6b5a42', 2.4), disc(c, 0, 0, 7, '#1f5f78', null);
    for (const [x, y, r] of [[-6, -6, 9], [7, -11, 11], [1, -20, 9], [12, -22, 6]]) disc(c, x, y, r, 'rgba(255,255,255,.5)', null);
  },

  // ---- Draußen
  wagon: (c: Ctx, W: number, H: number) => {
    for (const x of [-46, 46]) for (const y of [-56, 58]) wheel(c, x, y, 40);
    line(c, 6, '#5d3a1d', [-10, -H / 2 + 38, -10, -H / 2 + 6], [10, -H / 2 + 38, 10, -H / 2 + 6]), line(c, 5, '#7d4f29', [-24, -H / 2 + 8, 24, -H / 2 + 8]);
    wood(c, -40, -H / 2 + 34, 80, H - 42, 3, '#8a5a2e'), wood(c, -34, -H / 2 + 40, 68, 15, 2, '#6b4322');
    box(c, -W / 2 + 21, -66, W - 42, H / 2 + 56, 10, '#e6dcc4');
    line(c, 2.4, 'rgba(110,92,64,.5)', ...[-40, -10, 20, 50, 80].map((y) => [-41, y, 41, y] as const)), line(c, 7, 'rgba(255,255,255,.4)', [-8, -62, -8, 110]);
  },
  barrow: (c: Ctx) => {
    line(c, 4.5, '#6b4322', [-12, 2, -15, 28], [12, 2, 15, 28]), wheel(c, 0, -23, 14);
    poly(c, [[-13, -18], [13, -18], [18, 14], [-18, 14]], '#8a5a2e'), poly(c, [[-9, -14], [9, -14], [13, 10], [-13, 10]], '#4a3018', null);
    for (const [x, y, r] of [[-5, -7, 5], [5, -6, 5], [0, 2, 6], [-8, 4, 4], [8, 4, 4]]) disc(c, x, y, r, '#6e5638', 'rgba(30,18,8,.6)', 1);
  },
  roundtent: (c: Ctx) => {
    const p = ring(12, 86);
    line(c, 1.8, '#b99a66', ...ring(12, 94).map(([x, y]) => [x * 0.88, y * 0.88, x, y] as const));
    poly(c, p, '#d9c79c', '#3a2a16', 3);
    p.forEach((q, k) => k % 2 && poly(c, [[0, 0], q, p[(k + 1) % 12]], '#a8433c', null));
    line(c, 1.4, 'rgba(50,30,16,.45)', ...p.map(([x, y]) => [0, 0, x, y] as const)), poly(c, p, 'rgba(0,0,0,0)', '#3a2a16', 3);
    disc(c, 0, 0, 12, '#2a1c12', '#c79a37', 3.5), poly(c, [[-13, 85], [0, 48], [13, 85]], '#2a1c12', '#3a2a16', 2);
  },
  woodpile: (c: Ctx, W: number) => {
    for (const [y, o, n] of [[13, 0, 7], [0, 8, 6], [-13, 0, 7]]) for (let k = 0; k < n; k++) at(c, -W / 2 + 14 + o + k * 16.6, y, () => (disc(c, 0, 0, 8, k % 2 ? '#c79763' : '#b98851', '#4a2e17', 2.4), (circle(c, 0, 0, 4), (c.strokeStyle = 'rgba(90,54,24,.6)'), (c.lineWidth = 1.1), c.stroke()), disc(c, 0, 0, 1.2, '#6b4322', null)));
  },
  laundry: (c: Ctx, W: number) => {
    for (const x of [-W / 2 + 9, W / 2 - 9]) (line(c, 4, '#5d3a1d', [x, -13, x, 13]), disc(c, x, 0, 5.5, '#8a5a2e'));
    line(c, 1.8, '#d8c08c', [-W / 2 + 9, 0, W / 2 - 9, 0]);
    for (const [x, w, col] of [[-72, 34, '#f1ede4'], [-32, 24, '#7fa6c0'], [-2, 38, '#e6dcc4'], [42, 26, '#b8605a']] as const) (box(c, x, -6, w, 15, 2, col, INK, 1.6), line(c, 1.2, 'rgba(0,0,0,.18)', [x + w * 0.35, -4, x + w * 0.3, 8], [x + w * 0.7, -4, x + w * 0.74, 8]), line(c, 2.6, '#8a5a2e', [x + 4, -9, x + 4, -2], [x + w - 4, -9, x + w - 4, -2]));
  },
  beehive: (c: Ctx) => {
    for (const [r, col] of [[24, '#c08a35'], [18, '#d6a44a'], [12, '#e3b862'], [6, '#efcd86']] as const) disc(c, 0, 0, r, col, 'rgba(90,56,14,.75)', 2);
    box(c, -5, 18, 10, 6, 2, '#2a1a08', null);
    for (const [x, y, a] of [[-21, 21, 0.5], [16, 24, 2], [25, -16, 1], [-24, -15, 2.4]]) at(c, x, y, () => (oval(c, 0, -2.6, 2, 3, 'rgba(255,255,255,.8)', null), oval(c, 0, 0, 3.6, 2.2, '#f0c22e', INK, 0, 1), line(c, 1.2, INK, [0, -2, 0, 2])), a);
  },
  scarecrow: (c: Ctx) => {
    line(c, 5, '#5d3a1d', [-26, 3, 26, 3]), line(c, 2, '#e3c26a', ...[-1, 1].flatMap((s) => [-4, 0, 4].map((y) => [s * 21, 3, s * 29, 3 + y * 1.6] as const)));
    poly(c, [[-22, -3], [22, -3], [22, 9], [11, 10], [13, 24], [-13, 24], [-11, 10], [-22, 9]], '#5f6e8a'), box(c, -8, 11, 8, 8, 1, '#a8433c', INK, 1.1);
    disc(c, 0, -7, 15, '#b98f45'), disc(c, 0, -8, 8, '#d6b06a', '#6e4d1c', 2), line(c, 1.1, 'rgba(90,60,20,.6)', ...ring(12, 14).map(([x, y]) => [x * 0.62, y * 0.62 - 7, x, y - 7] as const));
  },
  barricade: (c: Ctx, W: number) => {
    for (const [x, a] of [[-44, 0.75], [-22, -0.75], [0, 0.75], [22, -0.75], [44, 0.75]]) at(c, x, 0, () => (poly(c, [[-4, 23], [-4, -19], [0, -27], [4, -19], [4, 23]], '#a87443', '#3d220e', 2)), a);
    wood(c, -W / 2 + 5, -6, W - 10, 12, 4, '#6b4322');
    for (const x of [-33, -11, 11, 33]) line(c, 3.4, '#d8c08c', [x - 4, -7, x + 4, 7], [x + 4, -7, x - 4, 7]);
  },
  cannon: (c: Ctx) => {
    wood(c, -18, -4, 36, 52, 4, '#7d4f29');
    for (const x of [-22, 22]) for (const y of [10, 38]) wheel(c, x, y, 20);
    poly(c, [[-9, -56], [9, -56], [13, 34], [-13, 34]], '#3d4247', '#101214', 2.8), disc(c, 0, 37, 8, '#3d4247', '#101214', 2.4);
    for (const [y, w] of [[-56, 12], [-22, 12], [10, 14]]) box(c, -w, y, w * 2, 7, 2, '#5b6269', '#101214', 1.6);
    line(c, 3, 'rgba(255,255,255,.25)', [-4, -48, -6, 30]);
    for (const [x, y] of [[-9, 56], [4, 57], [16, 55]]) disc(c, x, y, 5.5, metal(c, 6, '#8d949b', '#23272b'), '#101214', 1.4);
  },
  catapult: (c: Ctx, W: number, H: number) => {
    for (const x of [-48, 48]) for (const y of [-52, 54]) wheel(c, x, y, 34);
    for (const x of [-36, 36]) wood(c, x - 7, -H / 2 + 10, 14, H - 20, 3, '#7d4f29');
    for (const y of [-70, -14, 66]) wood(c, -W / 2 + 20, y - 6, W - 40, 12, 3, '#6b4322');
    disc(c, 0, -14, 12, '#c9ad73'), line(c, 2, '#7d6539', [-10, -18, 10, -18], [-11, -13, 11, -13], [-10, -8, 10, -8]);
    wood(c, -5, -22, 10, 84, 3, '#a87443'), disc(c, 0, 62, 17, '#6b4322'), rock(c, 0, 62, 13, 5);
  },
  anchor: (c: Ctx) => { for (const [w, col] of [[8, '#15171a'], [4.6, '#747c84']] as const) { line(c, w, col, [0, -14, 0, 23], [-11, -8, 11, -8]); curve(c, w, col, [-20, 6, -16, 24, 0, 24], [20, 6, 16, 24, 0, 24]); circle(c, 0, -19, 5), (c.strokeStyle = col), (c.lineWidth = w - 2.4), c.stroke(); } for (const s of [-1, 1]) poly(c, [[s * 26, 10], [s * 19, 1], [s * 13, 10]], '#747c84', '#15171a', 1.6); },
  mast: (c: Ctx) => {
    disc(c, 0, 0, 25, '#6b4322', '#2b1608', 2.6), disc(c, 0, 0, 15, '#a87443', '#2b1608', 2.4);
    for (const r of [10, 5]) (circle(c, 0, 0, r), (c.strokeStyle = 'rgba(70,38,14,.5)'), (c.lineWidth = 1.3), c.stroke());
    circle(c, 0, 0, 20), (c.strokeStyle = '#d8c08c'), (c.lineWidth = 4), c.stroke(), line(c, 1.4, '#6b5226', ...ring(18, 1).map(([x, y]) => [x * 18, y * 18, x * 22, y * 22] as const));
  },
  notice: (c: Ctx) => {
    for (const x of [-22, 22]) box(c, x - 4, -24, 8, 48, 1, '#4a2e17');
    wood(c, -27, -19, 54, 36, 2, '#a87443');
    for (const [x, y, w, h, a, col] of [[-22, -14, 14, 18, -0.08, '#f1e6c8'], [-4, -13, 12, 14, 0.1, '#e6d6ab'], [11, -14, 12, 20, -0.05, '#f6eeda'], [-5, 4, 14, 9, 0.06, '#f1e6c8']] as const) at(c, x + w / 2, y + h / 2, () => (box(c, -w / 2, -h / 2, w, h, 0.5, col, '#6b5226', 1), line(c, 0.9, 'rgba(60,40,20,.65)', [-w / 2 + 2, -1, w / 2 - 2, -1], [-w / 2 + 2, 2, w / 2 - 4, 2]), disc(c, 0, -h / 2 + 2, 1.5, '#b3282d', null)), a);
  },
  horse: (c: Ctx, _W: number, H: number) => {
    curve(c, 7, '#2a170b', [0, 44, 9, 52, 3, H / 2 - 2]);
    oval(c, 0, 14, 17, 34, '#8a5a34', '#2b1608', 0, 2.6), poly(c, [[-11, -10], [-7, -36], [7, -36], [11, -10]], '#8a5a34', null), line(c, 2.4, '#2b1608', [-12, -8, -7, -34], [12, -8, 7, -34]);
    oval(c, 0, -43, 8, 16, '#96633a', '#2b1608', 0, 2.4), oval(c, 0, -54, 4.6, 5, '#5d3a20', null);
    for (const s of [-1, 1]) (poly(c, [[s * 4, -33], [s * 10, -30], [s * 7, -24]], '#8a5a34', '#2b1608', 1.5), disc(c, s * 6.4, -44, 1.4, INK, null));
    line(c, 6, '#2a170b', [0, -38, 0, -8]);
    box(c, -14, 2, 28, 24, 6, '#7c2f2b'), box(c, -8, 5, 16, 18, 6, '#4a2e17', INK, 1.6);
  },
};
