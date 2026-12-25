import type { Floor } from '@zauberbuch/shared';
import { S, circle, line, pick, poly, rr, type Ctx } from './sketch';

type MoreFloor = Exclude<Floor, '.' | 's' | 'c' | 'w' | 'e' | 'g' | 'a' | 'n' | 'r' | 'o' | 'l'>;
type Kit = { c: Ctx; W: number; N: number; r: () => number; wrap: (x: number, y: number, m: number, draw: (x: number, y: number) => void) => void; specks: (n: number, cols: readonly string[], a: number, b: number) => void };

export const MORE_BASE: Record<MoreFloor, string> = { M: '#7f8270', b: '#96503a', m: '#e6e1d8', k: '#e4dfd4', i: '#c9b48a', d: '#4f321b', p: '#a97845', W: '#5c4a38', t: '#84292b', q: '#5d646b', j: '#c9a54d', y: '#86592c', v: '#94897a', h: '#5e554c', z: '#4b4744', x: '#b9dfec', u: '#48502f', O: '#173f5c', f: '#79a52a', N: '#0b090b' };
export const isMore = (f: Floor): f is MoreFloor => f in MORE_BASE;

/** Dielen in frei wählbaren Tönen */
function planks({ c, W, N, r }: Kit, rows: number, cols: readonly string[], gap: string) {
  const h = S / rows;
  for (let j = 0; j < N * rows; j++) {
    c.fillStyle = pick(r, cols);
    c.fillRect(0, j * h, W, h);
    for (let k = 0; k < 3; k++) {
      const y = j * h + 3 + r() * (h - 6);
      c.strokeStyle = 'rgba(20,10,4,.25)', c.lineWidth = 1;
      c.beginPath(), c.moveTo(0, y), c.bezierCurveTo(W / 3, y + (r() - 0.5) * 5, (W / 3) * 2, y + (r() - 0.5) * 5, W, y), c.stroke();
    }
    c.fillStyle = gap;
    c.fillRect(0, j * h, W, 1.6);
    const x = ((j * 7) % 16) * (W / 16);
    for (const q of [x, (x + W / 2) % W]) c.fillRect(q, j * h, 1.6, h);
  }
}
const slab = ({ c, N }: Kit, n: number, draw: (x: number, y: number, s: number, i: number, j: number) => void) => {
  const s = S / n;
  for (let j = 0; j < N * n; j++) for (let i = 0; i < N * n; i++) draw(i * s, j * s, s, i, j);
  void c;
};

const DRAW: Record<MoreFloor, (k: Kit) => void> = {
  M: (k) => {
    const { c, r, wrap, specks } = k;
    slab(k, 1, (x, y, s) => ((c.fillStyle = pick(r, ['#878a78', '#7b7e6c', '#8f9180'])), rr(c, x + 2, y + 2, s - 4, s - 4, 5), c.fill()));
    slab(k, 1, (x, y, s) => line(c, 4, 'rgba(74,96,42,.9)', [x, y, x + s, y], [x, y, x, y + s]));
    for (let n = 0; n < 70; n++) { const a = r() < 0.5, g = Math.floor(r() * 4) * S, d = r() * k.W, q = 4 + r() * 9; c.fillStyle = pick(r, ['#5f7a34', '#6f8d3c', '#52692d']); wrap(a ? g : d, a ? d : g, 14, (x, y) => (circle(c, x, y, q), c.fill())); }
    specks(200, ['rgba(150,175,84,.6)', 'rgba(50,66,26,.45)'], 0.8, 2);
  },
  b: (k) => {
    const { c, W, r } = k;
    c.fillStyle = '#5b4a40', c.fillRect(0, 0, W, W);
    const h = S / 4, w = S / 2;
    for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) { if (i < 0 && j % 2 === 0) continue; c.fillStyle = i < 0 || i === 7 ? '#9a523c' : pick(r, ['#a15a42', '#8f4a36', '#ab654b', '#96503a']); rr(c, i * w + (j % 2 ? w / 2 : 0) + 1, j * h + 1, w - 2, h - 2, 2), c.fill(); }
    k.specks(220, ['rgba(40,16,8,.25)', 'rgba(255,220,190,.18)'], 0.6, 1.6);
  },
  m: (k) => {
    const { c, W, r, wrap } = k;
    slab(k, 1, (x, y, s) => ((c.fillStyle = pick(r, ['#ebe7df', '#e3ded4', '#f0ece5'])), c.fillRect(x, y, s, s)));
    for (let n = 0; n < 34; n++) { const a = r() * 6, l = 14 + r() * 26, b = (r() - 0.5) * 16; c.lineWidth = 0.8 + r() * 1.2, c.strokeStyle = pick(r, ['rgba(130,130,150,.35)', 'rgba(180,150,110,.3)']); wrap(r() * W, r() * W, 44, (x, y) => (c.beginPath(), c.moveTo(x, y), c.quadraticCurveTo(x + (Math.cos(a) * l) / 2 + b, y + (Math.sin(a) * l) / 2 - b, x + Math.cos(a) * l, y + Math.sin(a) * l), c.stroke())); }
    slab(k, 1, (x, y, s) => line(c, 1.8, 'rgba(110,104,112,.55)', [x, y, x + s, y], [x, y, x, y + s]));
  },
  k: (k) => {
    const { c } = k;
    slab(k, 2, (x, y, s, i, j) => ((c.fillStyle = (i + j) % 2 ? '#2f2b30' : '#e4dfd4'), c.fillRect(x, y, s, s), line(c, 1.4, (i + j) % 2 ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.7)', [x + 2, y + 2, x + s - 3, y + 2], [x + 2, y + 2, x + 2, y + s - 3])));
    k.specks(120, ['rgba(120,110,110,.2)'], 0.6, 1.6);
  },
  i: (k) => {
    const { c, r } = k;
    slab(k, 8, (x, y, s, i, j) => {
      const u = (i % 16) - 7.5, v = (j % 16) - 7.5, d = Math.abs(u) + Math.abs(v), e = Math.max(Math.abs(u), Math.abs(v));
      c.fillStyle = e > 7 ? pick(r, ['#8c2f2b', '#7a2623']) : d < 2 ? '#d6a83a' : Math.abs(d - 6) < 1.1 ? pick(r, ['#2f5f7a', '#27506a']) : pick(r, ['#d3c19a', '#c9b48a', '#dccba8']);
      c.fillRect(x + 0.6, y + 0.6, s - 1.2, s - 1.2);
    });
  },
  d: (k) => planks(k, 4, ['#54361d', '#4b2f18', '#5c3c21', '#472b15'], 'rgba(12,6,2,.85)'),
  p: (k) => {
    const { c, r } = k;
    slab(k, 2, (x, y, s, i, j) => { for (let n = 0; n < 4; n++) { c.fillStyle = pick(r, ['#ad7c48', '#a0703f', '#b98851', '#97683a']); const q = s / 4; (i + j) % 2 ? c.fillRect(x + n * q, y, q, s) : c.fillRect(x, y + n * q, s, q); (i + j) % 2 ? line(c, 1, 'rgba(60,34,12,.5)', [x + n * q, y, x + n * q, y + s]) : line(c, 1, 'rgba(60,34,12,.5)', [x, y + n * q, x + s, y + n * q]); } c.strokeStyle = 'rgba(50,28,10,.6)', c.lineWidth = 1.2, c.strokeRect(x, y, s, s); });
  },
  W: (k) => {
    planks(k, 4, ['#655240', '#574534', '#6e5b47', '#4d3d2e'], 'rgba(10,6,4,.9)');
    const { c, W, r, wrap } = k;
    for (let n = 0; n < 9; n++) { const x0 = r() * W, y0 = Math.floor(r() * 16) * 16, w = 12 + r() * 22; wrap(x0, y0, 40, (x, y) => poly(c, [[x, y + 2], [x + w * 0.4, y + 5], [x + w, y + 1.5], [x + w * 0.85, y + 14], [x + w * 0.5, y + 10], [x + 3, y + 14]], '#0f0a08', 'rgba(150,120,90,.4)', 1.2)); }
    k.specks(26, ['rgba(95,115,60,.35)'], 4, 11);
  },
  t: (k) => {
    const { c, W } = k;
    for (let d = -W; d < W * 2; d += 8) line(c, 1.2, 'rgba(255,200,180,.09)', [d, 0, d - W, W]);
    slab(k, 1, (x, y, s) => { const m = s / 2; poly(c, [[x + m, y + 14], [x + s - 14, y + m], [x + m, y + s - 14], [x + 14, y + m]], 'rgba(60,12,16,.35)', '#c79a4a', 1.6); poly(c, [[x + m, y + 25], [x + s - 25, y + m], [x + m, y + s - 25], [x + 25, y + m]], '#c79a4a', null); for (const [a, b] of [[0, 0], [s, 0], [0, s], [s, s]]) (circle(c, x + a, y + b, 4), (c.fillStyle = '#c79a4a'), c.fill()); });
  },
  q: (k) => {
    const { c, r } = k;
    slab(k, 1, (x, y, s, i, j) => {
      c.fillStyle = pick(r, ['#5f666d', '#586067', '#676e75']), c.fillRect(x, y, s, s);
      for (let n = 0; n < 16; n++) { const a = x + 12 + (n % 4) * 13.5, b = y + 12 + Math.floor(n / 4) * 13.5, o = (n + Math.floor(n / 4) + i + j) % 2 ? 1 : -1; line(c, 2.2, 'rgba(190,200,210,.35)', [a - 3.5, b - 3.5 * o, a + 3.5, b + 3.5 * o]); }
      line(c, 2.4, '#262a2e', [x, y, x + s, y], [x, y, x, y + s]);
      for (const [a, b] of [[5, 5], [s - 5, 5], [5, s - 5], [s - 5, s - 5]]) (circle(c, x + a, y + b, 2.2), (c.fillStyle = '#9aa2a9'), c.fill());
    });
  },
  j: ({ c, W, r, wrap }) => { for (let n = 0; n < 900; n++) { const a = r() * 6.3, l = 8 + r() * 14; c.strokeStyle = pick(r, ['rgba(236,206,120,.75)', 'rgba(150,112,40,.6)', 'rgba(214,176,86,.8)', 'rgba(120,86,28,.45)']), c.lineWidth = 1.6; wrap(r() * W, r() * W, 24, (x, y) => (c.beginPath(), c.moveTo(x, y), c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l), c.stroke())); } },
  y: ({ c, W, r, wrap, specks }) => {
    specks(40, ['rgba(70,46,24,.5)'], 10, 26);
    for (let n = 0; n < 420; n++) { const a = r() * 6.3, l = 4 + r() * 4, col = pick(r, ['#c8622a', '#d98f35', '#a8431f', '#e0b04a', '#8a4a22', '#b5762e']); wrap(r() * W, r() * W, 12, (x, y) => (c.beginPath(), c.ellipse(x, y, l, l * 0.55, a, 0, 7), (c.fillStyle = col), c.fill(), line(c, 0.8, 'rgba(60,26,8,.5)', [x - Math.cos(a) * l, y - Math.sin(a) * l, x + Math.cos(a) * l, y + Math.sin(a) * l]))); }
  },
  v: ({ c, W, r, wrap }) => { for (let n = 0; n < 900; n++) { const s = 2 + r() * 3.6, a = r() * 3, col = pick(r, ['#a59a8a', '#8a8073', '#b7ad9d', '#776e62', '#9c8f7c']); wrap(r() * W, r() * W, 8, (x, y) => ((c.fillStyle = 'rgba(30,24,18,.35)'), c.beginPath(), c.ellipse(x + 1, y + 1.4, s, s * 0.75, a, 0, 7), c.fill(), (c.fillStyle = col), c.beginPath(), c.ellipse(x, y, s, s * 0.75, a, 0, 7), c.fill())); } },
  h: ({ c, W, r, wrap, specks }) => {
    specks(60, ['rgba(80,72,64,.6)', 'rgba(110,100,90,.4)', 'rgba(56,48,42,.5)'], 10, 30);
    for (let n = 0; n < 60; n++) { const a = r() * 6.3, l = 10 + r() * 18, b = r() - 0.5; wrap(r() * W, r() * W, 32, (x, y) => line(c, 1.6, 'rgba(26,20,16,.45)', [x, y, x + (Math.cos(a) * l) / 2, y + (Math.sin(a) * l) / 2], [x + (Math.cos(a) * l) / 2, y + (Math.sin(a) * l) / 2, x + Math.cos(a + b) * l, y + Math.sin(a + b) * l])); }
    specks(200, ['rgba(20,16,12,.35)', 'rgba(200,188,170,.22)'], 0.8, 2.4);
  },
  z: ({ specks }) => (specks(70, ['rgba(90,86,84,.45)', 'rgba(48,44,42,.55)', 'rgba(110,104,100,.3)'], 10, 30), specks(420, ['rgba(150,144,140,.45)', 'rgba(24,20,20,.5)'], 0.8, 2.2), specks(26, ['rgba(232,96,30,.75)'], 0.8, 1.8)),
  x: ({ c, W, r, wrap, specks }) => {
    specks(36, ['rgba(226,246,252,.55)', 'rgba(130,190,214,.35)'], 16, 38);
    for (let n = 0; n < 26; n++) { let a = r() * 6.3; const pts: [number, number][] = [[0, 0]]; for (let q = 0; q < 4; q++) { a += (r() - 0.5) * 1.4; const e = pts[pts.length - 1], l = 8 + r() * 12; pts.push([e[0] + Math.cos(a) * l, e[1] + Math.sin(a) * l]); } wrap(r() * W, r() * W, 70, (x, y) => { for (const [w, col] of [[2.6, 'rgba(255,255,255,.6)'], [1, 'rgba(70,130,160,.6)']] as const) line(c, w, col, ...pts.slice(1).map((e, q) => [x + pts[q][0], y + pts[q][1], x + e[0], y + e[1]] as const)); }); }
  },
  u: ({ c, W, r, wrap, specks }) => {
    specks(46, ['rgba(38,48,34,.7)', 'rgba(92,98,54,.45)', 'rgba(60,54,32,.6)'], 14, 34);
    for (let n = 0; n < 16; n++) { const a = 12 + r() * 16; wrap(r() * W, r() * W, 32, (x, y) => (c.beginPath(), c.ellipse(x, y, a, a * 0.6, 0.3, 0, 7), (c.fillStyle = 'rgba(28,44,42,.75)'), c.fill(), (c.strokeStyle = 'rgba(160,176,110,.3)'), (c.lineWidth = 1.5), c.stroke())); }
    for (let n = 0; n < 120; n++) { const d = (r() - 0.5) * 8, l = 7 + r() * 9, col = pick(r, ['#7d8d40', '#5f7030', '#94a350']); wrap(r() * W, r() * W, 18, (x, y) => line(c, 1.6, col, [x, y, x + d, y - l])); }
    specks(60, ['rgba(140,160,80,.55)'], 1.2, 3);
  },
  O: ({ c, W, r, wrap, specks }) => {
    specks(40, ['rgba(10,40,64,.6)', 'rgba(36,86,116,.4)', 'rgba(8,30,50,.55)'], 16, 40);
    for (let n = 0; n < 34; n++) { const l = 12 + r() * 18; wrap(r() * W, r() * W, 34, (x, y) => (c.beginPath(), c.moveTo(x, y), c.quadraticCurveTo(x + l / 2, y - 6, x + l, y), (c.strokeStyle = 'rgba(130,186,206,.3)'), (c.lineWidth = 1.8), c.stroke())); }
  },
  f: ({ c, W, r, wrap, specks }) => {
    specks(40, ['rgba(150,205,50,.55)', 'rgba(74,112,20,.6)', 'rgba(190,235,90,.35)'], 12, 32);
    for (let n = 0; n < 46; n++) { const s = 2.5 + r() * 6; wrap(r() * W, r() * W, 12, (x, y) => (circle(c, x, y, s), (c.fillStyle = 'rgba(206,245,110,.5)'), c.fill(), (c.strokeStyle = 'rgba(60,96,12,.7)'), (c.lineWidth = 1.2), c.stroke(), circle(c, x - s * 0.3, y - s * 0.3, s * 0.25), (c.fillStyle = 'rgba(255,255,255,.8)'), c.fill())); }
  },
  N: ({ specks }) => (specks(40, ['rgba(34,28,40,.45)', 'rgba(0,0,0,.6)'], 20, 44), specks(40, ['rgba(120,110,140,.16)'], 0.8, 1.8)),
};
export const drawMore = (f: MoreFloor, k: Kit) => DRAW[f](k);
