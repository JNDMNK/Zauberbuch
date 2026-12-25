import type { Floor } from '@zauberbuch/shared';
import { MORE_BASE, drawMore, isMore } from './moreTiles';
import { S, canvas, circle, pick, rng, rr } from './sketch';

/** Bodenkacheln, im Code gezeichnet */
const BASE: Record<Floor, string> = { '.': '#24201f', s: '#8f8a80', c: '#7d786f', w: '#8a5f38', e: '#7a5c3e', g: '#64803c', a: '#cfb27a', n: '#dfe6ea', r: '#75695a', o: '#2f6f8f', l: '#c8441a', ...MORE_BASE };

/** Kachel 2 × 2 Felder, nahtlos genug für jede Größe */
const tiles = new Map<Floor, HTMLCanvasElement>();
export function tile(f: Floor): HTMLCanvasElement {
  const known = tiles.get(f);
  if (known) return known;
  const N = 4, W = S * N;
  const cv = canvas(W, W);
  const c = cv.getContext('2d')!;
  const r = rng(f.charCodeAt(0) * 977);
  c.fillStyle = BASE[f];
  c.fillRect(0, 0, W, W);
  /** Formen über den Rand hinaus wiederholen */
  const wrap = (x: number, y: number, m: number, draw: (x: number, y: number) => void) => {
    for (const dx of [-W, 0, W]) for (const dy of [-W, 0, W]) if (x + dx > -m && x + dx < W + m && y + dy > -m && y + dy < W + m) draw(x + dx, y + dy);
  };
  const specks = (n: number, cols: readonly string[], a: number, b: number) => {
    for (let k = 0; k < n; k++) {
      c.fillStyle = pick(r, cols);
      const s = a + r() * (b - a);
      wrap(r() * W, r() * W, b, (x, y) => (circle(c, x, y, s), c.fill()));
    }
  };
  if (isMore(f)) drawMore(f, { c, W, N, r, wrap, specks });
  else if (f === 's') {
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        c.fillStyle = pick(r, ['#969187', '#8c877c', '#9b958a', '#888378', '#918b81']);
        rr(c, i * S + 1.5, j * S + 1.5, S - 3, S - 3, 4);
        c.fill();
        c.strokeStyle = 'rgba(255,250,235,.22)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(i * S + 4, (j + 1) * S - 5);
        c.lineTo(i * S + 4, j * S + 4);
        c.lineTo((i + 1) * S - 5, j * S + 4);
        c.stroke();
        if (r() < 0.35) {
          c.strokeStyle = 'rgba(40,34,28,.4)';
          c.lineWidth = 1.3;
          c.beginPath();
          let x = i * S + 8 + r() * 44, y = j * S + 3;
          c.moveTo(x, y);
          for (let k = 0; k < 4; k++) c.lineTo((x += (r() - 0.5) * 20), (y += 7 + r() * 6));
          c.stroke();
        }
      }
    c.strokeStyle = 'rgba(38,32,28,.55)';
    c.lineWidth = 2.5;
    for (let k = 0; k <= N; k++) (c.beginPath(), c.moveTo(k * S, 0), c.lineTo(k * S, W), c.moveTo(0, k * S), c.lineTo(W, k * S), c.stroke());
    specks(260, ['rgba(40,35,28,.16)', 'rgba(255,250,235,.14)'], 0.6, 1.8);
  } else if (f === 'c') {
    c.fillStyle = '#5b564e';
    c.fillRect(0, 0, W, W);
    const h = S / 4;
    for (let j = 0; j < N * 4; j++)
      for (let i = -1; i < N * 3; i++) {
        const w = S / 3;
        const col = pick(r, ['#8a8478', '#7c776c', '#938d81', '#746f65', '#857b6c']);
        if (i === -1 && j % 2 === 0) continue;
        c.fillStyle = col;
        rr(c, i * w + (j % 2 ? w / 2 : 0) + 1.2, j * h + 1.2, w - 2.4, h - 2.4, 5);
        c.fill();
      }
  } else if (f === 'w') {
    const h = S / 4;
    for (let j = 0; j < N * 4; j++) {
      c.fillStyle = pick(r, ['#8f633b', '#855a34', '#966a41', '#7f5631', '#8b6039']);
      c.fillRect(0, j * h, W, h);
      c.strokeStyle = 'rgba(60,34,14,.28)';
      c.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const y = j * h + 3 + r() * (h - 6);
        c.beginPath();
        c.moveTo(0, y);
        c.bezierCurveTo(W / 3, y + (r() - 0.5) * 5, (W / 3) * 2, y + (r() - 0.5) * 5, W, y);
        c.stroke();
      }
      c.fillStyle = 'rgba(45,24,10,.75)';
      c.fillRect(0, j * h, W, 1.6);
      for (const x of [((j * 7) % 16) * (W / 16), (((j * 7) % 16) * (W / 16) + W / 2) % W]) {
        c.fillRect(x, j * h, 1.6, h);
        circle(c, x + 6, j * h + h / 2, 1.2);
        c.fill();
      }
      c.fillStyle = 'rgba(255,220,170,.14)';
      c.fillRect(0, j * h + 1.6, W, 1.4);
    }
  } else if (f === 'g') {
    specks(60, ['rgba(86,116,48,.55)', 'rgba(122,146,70,.38)', 'rgba(74,100,42,.45)'], 12, 30);
    for (let k = 0; k < 520; k++) {
      c.strokeStyle = pick(r, ['rgba(48,72,26,.55)', 'rgba(160,184,92,.55)', 'rgba(70,98,38,.6)']);
      c.lineWidth = 1.4;
      const l = 4 + r() * 6, d = (r() - 0.5) * 5;
      wrap(r() * W, r() * W, 12, (x, y) => (c.beginPath(), c.moveTo(x, y), c.quadraticCurveTo(x, y - l / 2, x + d, y - l), c.stroke()));
    }
  } else if (f === 'e') {
    specks(50, ['rgba(98,72,46,.5)', 'rgba(146,113,78,.35)', 'rgba(84,60,38,.4)'], 10, 28);
    specks(260, ['rgba(50,34,20,.35)', 'rgba(190,158,118,.4)'], 0.8, 2.6);
  } else if (f === 'a') {
    specks(30, ['rgba(222,198,146,.6)', 'rgba(188,156,98,.35)'], 14, 34);
    c.lineWidth = 1.5;
    for (let j = 0; j < N * 3; j++) {
      const y = (j + 0.5) * (S / 3) + (r() - 0.5) * 6;
      c.strokeStyle = 'rgba(150,118,66,.28)';
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(W * 0.3, y - 9, W * 0.7, y + 9, W, y);
      c.stroke();
    }
    specks(200, ['rgba(120,90,46,.3)', 'rgba(255,244,214,.5)'], 0.6, 1.5);
  } else if (f === 'n') {
    specks(36, ['rgba(255,255,255,.7)', 'rgba(188,204,216,.4)'], 12, 32);
    specks(120, ['rgba(255,255,255,.95)', 'rgba(150,172,190,.4)'], 0.8, 2);
  } else if (f === 'r') {
    specks(40, ['rgba(92,80,66,.5)'], 10, 24);
    for (let k = 0; k < 130; k++) {
      const s = 4 + r() * 9, col = pick(r, ['#948a7b', '#857a6a', '#a1978a', '#7b7062']), a = r() * 3;
      wrap(r() * W, r() * W, 16, (x, y) => {
        c.fillStyle = 'rgba(30,22,16,.45)';
        c.beginPath(), c.ellipse(x + 2, y + 3, s, s * 0.75, a, 0, 7), c.fill();
        c.fillStyle = col;
        c.beginPath(), c.ellipse(x, y, s, s * 0.75, a, 0, 7), c.fill();
        c.fillStyle = 'rgba(255,245,225,.22)';
        c.beginPath(), c.ellipse(x - s * 0.2, y - s * 0.25, s * 0.5, s * 0.3, a, 0, 7), c.fill();
      });
    }
  } else if (f === 'o') {
    specks(34, ['rgba(38,96,124,.6)', 'rgba(62,134,160,.4)', 'rgba(28,78,106,.5)'], 14, 34);
    for (let k = 0; k < 46; k++) {
      c.strokeStyle = pick(r, ['rgba(190,226,234,.4)', 'rgba(20,60,84,.4)']);
      c.lineWidth = 1.8;
      const l = 10 + r() * 16;
      wrap(r() * W, r() * W, 30, (x, y) => (c.beginPath(), c.moveTo(x, y), c.quadraticCurveTo(x + l / 2, y - 5, x + l, y), c.stroke()));
    }
  } else if (f === 'l') {
    specks(40, ['rgba(240,130,30,.6)', 'rgba(170,40,16,.55)', 'rgba(255,190,70,.45)'], 10, 28);
    for (let k = 0; k < 26; k++) {
      const s = 7 + r() * 13, a = r() * 3;
      c.fillStyle = 'rgba(58,22,16,.88)';
      wrap(r() * W, r() * W, 24, (x, y) => (c.beginPath(), c.ellipse(x, y, s, s * 0.6, a, 0, 7), c.fill()));
    }
  } else {
    for (let k = 0; k < 150; k++) {
      c.strokeStyle = pick(r, ['rgba(90,80,74,.32)', 'rgba(8,6,6,.5)']);
      c.lineWidth = 1.5;
      const a = r() * 3, l = 5 + r() * 9;
      wrap(r() * W, r() * W, 16, (x, y) => (c.beginPath(), c.moveTo(x, y), c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l), c.stroke()));
    }
  }
  tiles.set(f, cv);
  return cv;
}

/** gewachsene Böden fransen am Rand aus; höhere Zahl liegt oben */
export const SOFT: Partial<Record<Floor, number>> = { o: 1, l: 1, a: 2, e: 3, r: 4, n: 5, g: 6, N: 0.4, O: 0.8, f: 1, u: 1.5, x: 2.5, h: 2.7, z: 3.2, v: 3.6, y: 6.5 };
/** Flüssigkeiten und Abgründe: Uferlinie, am festen Boden eine dunkle Kante */
export const isWet = (f: Floor) => f === 'o' || f === 'l' || f === 'O' || f === 'f' || f === 'N';
