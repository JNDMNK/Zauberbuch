import type { ThingType } from '@zauberbuch/shared';
import { EXTRA } from './extraThings';
import { MORE } from './moreThings';
import { circle, flame, glow, leaves, pick, rng, rr, stone, wood, type Ctx } from './sketch';

/** Alle eingebauten Objekte, im Code gezeichnet (keine fremden Grafiken) */
type Draw = (c: Ctx, W: number, H: number) => void;
export const DRAW: Record<ThingType, Draw> = {
  ...MORE,
  ...EXTRA,
  table: (c, W, H) => wood(c, -W / 2 + 7, -H / 2 + 9, W - 14, H - 18),
  round: (c) => {
    c.fillStyle = '#9a6a3c';
    c.strokeStyle = '#3d220e';
    c.lineWidth = 2.5;
    circle(c, 0, 0, 25);
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(60,32,12,.4)';
    c.lineWidth = 1.4;
    circle(c, 0, 0, 19);
    c.stroke();
    c.fillStyle = '#d9c9a4';
    circle(c, 6, -5, 5);
    c.fill();
    c.fillStyle = '#7d4a22';
    circle(c, 6, -5, 3);
    c.fill();
  },
  chair: (c) => (wood(c, -13, -14, 26, 25, 4, '#ad7a48'), wood(c, -15, 8, 30, 8, 3, '#7b4f29')),
  counter: (c, W, H) => {
    wood(c, -W / 2 + 4, -H / 2 + 14, W - 8, H - 28, 4, '#7d4f29');
    for (const x of [-52, -30, 44]) {
      c.fillStyle = '#d8b75a';
      circle(c, x, 0, 7);
      c.fill();
      c.fillStyle = '#fff3d0';
      circle(c, x, 0, 4.5);
      c.fill();
    }
  },
  bed: (c, W, H) => {
    wood(c, -W / 2 + 7, -H / 2 + 5, W - 14, H - 10, 5, '#7d4f29');
    c.fillStyle = '#efe6d2';
    rr(c, -W / 2 + 11, -H / 2 + 11, W - 22, H - 21, 4);
    c.fill();
    c.fillStyle = '#fffaf0';
    c.strokeStyle = 'rgba(80,60,40,.5)';
    c.lineWidth = 1.5;
    rr(c, -W / 2 + 15, -H / 2 + 15, W - 30, 20, 6);
    c.fill();
    c.stroke();
    c.fillStyle = '#8c2f2b';
    rr(c, -W / 2 + 10, -H / 2 + 46, W - 20, H - 56, 4);
    c.fill();
    c.fillStyle = '#a9473f';
    c.fillRect(-W / 2 + 10, -H / 2 + 46, W - 20, 9);
  },
  shelf: (c, W, H) => {
    wood(c, -W / 2 + 4, -H / 2 + 6, W - 8, 34, 3, '#6b4322');
    const r = rng(5);
    for (let x = -W / 2 + 10; x < W / 2 - 14; ) {
      const w = 5 + r() * 6;
      c.fillStyle = pick(r, ['#8c2f2b', '#2e5b6e', '#c29b45', '#4f6a35', '#5b3f6e', '#d7c7a2']);
      c.fillRect(x, -H / 2 + 12 + r() * 4, w, 20);
      x += w + 1.5;
    }
  },
  rug: (c, W, H) => {
    c.fillStyle = '#7c2a28';
    c.strokeStyle = '#4a1615';
    c.lineWidth = 2;
    c.fillRect(-W / 2 + 7, -H / 2 + 7, W - 14, H - 14);
    c.strokeRect(-W / 2 + 7, -H / 2 + 7, W - 14, H - 14);
    c.strokeStyle = '#d9b35c';
    c.lineWidth = 3;
    c.strokeRect(-W / 2 + 15, -H / 2 + 15, W - 30, H - 30);
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -H / 2 + 26), c.lineTo(W / 2 - 34, 0), c.lineTo(0, H / 2 - 26), c.lineTo(-W / 2 + 34, 0);
    c.closePath();
    c.fillStyle = '#2e4c5c';
    c.fill();
    c.stroke();
  },
  chest: (c) => {
    wood(c, -23, -16, 46, 33, 4, '#8a5a2e');
    c.fillStyle = '#d2a63f';
    c.strokeStyle = '#4d360c';
    c.lineWidth = 1.5;
    for (const x of [-18, 12]) (c.fillRect(x, -16, 6, 33), c.strokeRect(x, -16, 6, 33));
    c.fillRect(-5, -3, 10, 11), c.strokeRect(-5, -3, 10, 11);
    c.strokeStyle = '#3d220e';
    c.beginPath(), c.moveTo(-23, -4), c.lineTo(23, -4), c.stroke();
  },
  barrel: (c) => {
    c.fillStyle = '#8a5a2e';
    c.strokeStyle = '#33302e';
    c.lineWidth = 4.5;
    circle(c, 0, 0, 21);
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(50,26,8,.6)';
    c.lineWidth = 1.6;
    for (const x of [-11, -4, 4, 11]) (c.beginPath(), c.moveTo(x, -Math.sqrt(361 - x * x)), c.lineTo(x, Math.sqrt(361 - x * x)), c.stroke());
    c.fillStyle = 'rgba(255,220,165,.25)';
    c.beginPath(), c.ellipse(-6, -8, 9, 5, -0.7, 0, 7), c.fill();
  },
  crate: (c) => {
    wood(c, -23, -23, 46, 46, 2, '#a9793f');
    c.strokeStyle = '#6b431d';
    c.lineWidth = 6;
    c.beginPath(), c.moveTo(-18, -18), c.lineTo(18, 18), c.moveTo(18, -18), c.lineTo(-18, 18), c.stroke();
    c.strokeRect(-19, -19, 38, 38);
  },
  stairs: (c, W, H) => {
    const n = 8;
    for (let k = 0; k < n; k++) {
      const v = 176 - k * 17;
      c.fillStyle = `rgb(${v},${v - 6},${v - 18})`;
      c.fillRect(-W / 2 + 6, H / 2 - 4 - ((k + 1) * (H - 8)) / n, W - 12, (H - 8) / n);
      c.fillStyle = 'rgba(25,18,12,.6)';
      c.fillRect(-W / 2 + 6, H / 2 - 4 - ((k + 1) * (H - 8)) / n, W - 12, 2.5);
    }
    c.strokeStyle = '#2f2721';
    c.lineWidth = 3;
    c.strokeRect(-W / 2 + 6, -H / 2 + 4, W - 12, H - 8);
  },
  torch: (c) => (glow(c, 44), (c.fillStyle = '#3a3532'), circle(c, 0, 5, 11), c.fill(), flame(c, 17)),
  candles: (c) => {
    glow(c, 34);
    for (const [x, y] of [[-9, 5], [8, 7], [0, -8]]) {
      c.fillStyle = '#efe3c2';
      c.strokeStyle = '#6b5836';
      c.lineWidth = 1.5;
      circle(c, x, y, 6);
      c.fill();
      c.stroke();
      c.save(), c.translate(x, y), flame(c, 6), c.restore();
    }
  },
  fire: (c) => {
    glow(c, 56);
    stone(c, '#8b8478');
    for (let k = 0; k < 9; k++) (circle(c, Math.cos((k / 9) * 6.283) * 22, Math.sin((k / 9) * 6.283) * 22, 7), c.fill(), c.stroke());
    c.strokeStyle = '#4d2c12';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath(), c.moveTo(-11, 9), c.lineTo(11, -5), c.moveTo(11, 9), c.lineTo(-11, -5), c.stroke();
    flame(c, 18);
  },
  pillar: (c) => {
    stone(c, '#8f887b');
    c.fillRect(-25, -25, 50, 50), c.strokeRect(-25, -25, 50, 50);
    const g = c.createLinearGradient(-18, -18, 18, 18);
    g.addColorStop(0, '#d8d1c1'), g.addColorStop(1, '#8a8274');
    c.fillStyle = g;
    circle(c, 0, 0, 20);
    c.fill();
    c.stroke();
  },
  statue: (c) => {
    stone(c, '#8f887b');
    rr(c, -25, -25, 50, 50, 5), c.fill(), c.stroke();
    c.fillStyle = '#c9c2b2';
    c.beginPath(), c.ellipse(0, 2, 20, 12, 0, 0, 7), c.fill(), c.stroke();
    c.fillStyle = '#e0d9c9';
    circle(c, 0, -1, 9), c.fill(), c.stroke();
    c.strokeStyle = '#6d6659';
    c.lineWidth = 4;
    c.beginPath(), c.moveTo(16, 15), c.lineTo(16, -22), c.stroke();
  },
  altar: (c, W, H) => {
    stone(c, '#a8a091');
    rr(c, -W / 2 + 7, -H / 2 + 10, W - 14, H - 20, 3), c.fill(), c.stroke();
    c.fillStyle = '#6a2030';
    c.fillRect(-19, -H / 2 + 10, 38, H - 20);
    c.strokeStyle = '#d9b35c';
    c.lineWidth = 2.5;
    c.strokeRect(-19, -H / 2 + 10, 38, H - 20);
    circle(c, 0, 0, 9), c.stroke();
  },
  tomb: (c, W, H) => {
    stone(c, '#8f887b');
    rr(c, -W / 2 + 7, -H / 2 + 6, W - 14, H - 12, 3), c.fill(), c.stroke();
    c.fillStyle = '#b9b2a2';
    c.beginPath();
    c.moveTo(-9, -H / 2 + 14), c.lineTo(9, -H / 2 + 14), c.lineTo(17, -H / 2 + 38), c.lineTo(11, H / 2 - 14), c.lineTo(-11, H / 2 - 14), c.lineTo(-17, -H / 2 + 38);
    c.closePath(), c.fill(), c.stroke();
    c.lineWidth = 4;
    c.strokeStyle = '#6d6659';
    c.beginPath(), c.moveTo(0, -30), c.lineTo(0, 22), c.moveTo(-9, -14), c.lineTo(9, -14), c.stroke();
  },
  well: (c) => {
    stone(c, '#9b9486');
    circle(c, 0, 0, 52), c.fill(), c.stroke();
    c.lineWidth = 2;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283;
      c.beginPath(), c.moveTo(Math.cos(a) * 35, Math.sin(a) * 35), c.lineTo(Math.cos(a) * 52, Math.sin(a) * 52), c.stroke();
    }
    c.fillStyle = '#1f4f68';
    circle(c, 0, 0, 35), c.fill(), c.stroke();
    c.strokeStyle = 'rgba(200,232,238,.5)';
    c.beginPath(), c.arc(-4, -4, 20, 3.4, 4.8), c.stroke();
    wood(c, -58, -5, 116, 10, 3, '#7d4f29');
  },
  tree: (c) => leaves(c, 66, 11, ['#8aa84e', '#76963f', '#5f8034', '#4b6b2b', '#3c5724'], 11),
  bush: (c) => leaves(c, 28, 8, ['#93ad58', '#7a9643', '#5f7d36', '#4a662b'], 23),
  rock: (c) => {
    stone(c, '#857d70');
    c.beginPath(), c.moveTo(-24, 6), c.lineTo(-17, -17), c.lineTo(4, -25), c.lineTo(23, -10), c.lineTo(25, 11), c.lineTo(7, 24), c.lineTo(-15, 21), c.closePath(), c.fill(), c.stroke();
    c.fillStyle = '#ada596';
    c.beginPath(), c.moveTo(-17, -14), c.lineTo(3, -21), c.lineTo(10, -7), c.lineTo(-7, 2), c.closePath(), c.fill();
  },
  bones: (c) => {
    c.lineCap = 'round';
    for (const [w, col] of [[8, '#5d5240'], [5, '#e6dcc4']] as const) {
      c.lineWidth = w;
      c.strokeStyle = col;
      c.beginPath(), c.moveTo(-18, 14), c.lineTo(12, 3), c.moveTo(-10, -2), c.lineTo(16, 17), c.stroke();
    }
    c.fillStyle = '#ece3cd';
    c.strokeStyle = '#5d5240';
    c.lineWidth = 2;
    circle(c, 3, -11, 11), c.fill(), c.stroke();
    c.fillStyle = '#33291c';
    circle(c, -1, -11, 2.8), c.fill();
    circle(c, 7, -11, 2.8), c.fill();
  },
};

