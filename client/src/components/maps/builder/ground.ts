import { OUTSIDE, THINGS, findRooms, floorAt, floorAtPoint, isBody, isLow, isThingType, nooksIn, inNook, wallArcs, beyond, planGrid, sizeOf, thingInfo, type Floor, type MapPlan, type MapWall } from '@zauberbuch/shared';
import { S, canvas, circle, nookPath, pick, rng, spareNooks, type Ctx } from './sketch';
import { isWet } from './tiles';

/**
 * Was gleichmäßige Böden auflockert: großflächige Farbunterschiede, Grasbüschel, Blumen, Schilf, Steine und Moos, dazu
 * Schatten am Fuß der Mauern und die Schlagschatten von Häusern und Bäumen. Alles hängt nur am Bauplan, dieselbe Karte
 * sieht immer gleich aus. Weichgezeichnet wird über kleine Zeichenflächen, weil Safari `ctx.filter` nicht kennt.
 */
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
/** weiches Rauschen von 0 bis 1 */
function noise(x: number, y: number, s: number) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
const clouds = (x: number, y: number, s: number) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.3 + noise(x * 4.3, y * 4.3, s + 2) * 0.15;
const lushAt = (x: number, y: number) => clouds(x / 3.2, y / 3.2, 7);

/** wie stark der Farbton eines Bodens schwankt; Flüssigkeiten nie, an ihrer Farbe erkennt LiquidLayer sie */
const VARY: Partial<Record<Floor, number>> = { g: 1.9, y: 1.5, e: 1.3, a: 1, v: 1.2, h: 1.3, z: 1.2, n: 0.5, r: 1.2, u: 1.2, x: 0.4, w: 0.6, d: 0.6, p: 0.5, W: 0.8, t: 0.3, j: 1, s: 1.2, M: 1.2, c: 1.3, b: 1, m: 0.4, k: 0.4, i: 0.4, q: 0.6 };

function tones(c: Ctx, p: MapPlan) {
  const q = 6, W = p.cols * q, H = p.rows * q;
  const cv = canvas(W, H), x = cv.getContext('2d')!, img = x.createImageData(W, H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / q, v = (j + 0.5) / q, f = p.cuts[`${Math.floor(u)},${Math.floor(v)}`] || nooksIn(p, Math.floor(u), Math.floor(v)).length ? floorAtPoint(p, u, v) : floorAt(p, Math.floor(u), Math.floor(v));
      const d = (lushAt(u, v) - 0.5) * (VARY[f] ?? 0);
      if (!d) continue;
      const green = f === 'g';
      const rgb = d < 0 ? (green ? [18, 44, 22] : [30, 20, 14]) : green ? (clouds(u / 6, v / 6, 40) > 0.5 ? [214, 196, 92] : [150, 200, 90]) : [255, 232, 190];
      img.data.set([...rgb, Math.min(120, Math.abs(d) * 190)], (j * W + i) * 4);
    }
  x.putImageData(img, 0, 0);
  c.save();
  // weiche Übergänge nicht über Ufer laufen lassen
  c.beginPath();
  for (let j = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++) if (!isWet(floorAt(p, i, j)) && !p.cuts[`${i},${j}`] && !nooksIn(p, i, j).some((n) => isWet(n.floor))) c.rect(i * S, j * S, S, S);
  c.clip();
  c.imageSmoothingQuality = 'high';
  c.drawImage(cv, 0, 0, p.cols * S, p.rows * S);
  c.restore();
}

const stroke = (c: Ctx, w: number, col: string) => ((c.strokeStyle = col), (c.lineWidth = w));
function pebble(c: Ctx, x: number, y: number, s: number, col: string) {
  c.fillStyle = 'rgba(24,16,10,.42)';
  c.beginPath(), c.ellipse(x + 1.4, y + 1.8, s * 1.2, s, 0, 0, 7), c.fill();
  c.fillStyle = col;
  c.beginPath(), c.ellipse(x, y, s * 1.2, s, 0, 0, 7), c.fill();
}
/** Büschel und Blüten einmal vorzeichnen: auf großen Wiesen stehen Tausende davon, der Editor zeichnet bei jeder Änderung neu */
const stamps = new Map<string, HTMLCanvasElement>();
function stamp(c: Ctx, key: string, x: number, y: number, draw: (c: Ctx) => void) {
  let cv = stamps.get(key);
  if (!cv) {
    cv = canvas(80, 72);
    const k = cv.getContext('2d')!;
    k.scale(2, 2);
    k.translate(20, 28);
    draw(k);
    stamps.set(key, cv);
  }
  c.drawImage(cv, x - 20, y - 28, 40, 36);
}
const GREEN = ['#3f5f22', '#577a2e', '#7c9c42', '#94b254'], DRY = ['#8f8a45', '#a89c55', '#77763a'], COLD = ['#7d7a5c', '#94906c', '#5f6250'], BOG = ['#6d7a38', '#525f2b', '#8a9a48'];
function tuft(c: Ctx, r: () => number, x: number, y: number, cols: readonly string[]) {
  const v = Math.floor(r() * 16);
  stamp(c, cols[0] + v, x, y, (k) => {
    const q = rng(v * 991 + 3), n = 5 + Math.floor(q() * 4), h = 8 + q() * 9;
    k.fillStyle = 'rgba(14,26,8,.28)';
    k.beginPath(), k.ellipse(3, 1, 8, 3.4, 0, 0, 7), k.fill();
    for (let m = 0; m < n; m++) {
      const d = (m - (n - 1) / 2) * 2.6;
      stroke(k, 1.7, pick(q, cols));
      k.beginPath(), k.moveTo(d * 0.5, 0), k.quadraticCurveTo(d * 0.8, -h * 0.6, d * 1.7, -h * (0.8 + q() * 0.3)), k.stroke();
    }
  });
}
const flower = (c: Ctx, x: number, y: number, col: string) =>
  stamp(c, 'f' + col, x, y, (k) => {
    k.fillStyle = 'rgba(20,34,10,.35)';
    circle(k, 1.4, 2, 3), k.fill();
    k.fillStyle = col;
    for (let m = 0; m < 5; m++) (circle(k, Math.cos(m * 1.257) * 2.3, Math.sin(m * 1.257) * 2.3, 1.8), k.fill());
    k.fillStyle = col === '#e9c94a' ? '#a8641c' : '#f3c93c';
    circle(k, 0, 0, 1.5), k.fill();
  });
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function details(c: Ctx, p: MapPlan) {
  const between = (i: number, j: number, a: number, b: number) => p.edges[a ? `v${i + (a > 0 ? 1 : 0)},${j}` : `h${i},${j + (b > 0 ? 1 : 0)}`];
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      const f = floorAt(p, i, j);
      if (f === '.' || isWet(f)) continue;
      const r = rng(i * 7919 + j * 104729 + 5), X = i * S, Y = j * S, cut = !!p.cuts[`${i},${j}`] || nooksIn(p, i, j).length > 0;
      /** Stelle im Feld; auf schräg geteilten Feldern nur, wo wirklich dieser Boden liegt */
      const spot = (m = 5): [number, number] | null => {
        const x = X + m + r() * (S - 2 * m), y = Y + m + r() * (S - 2 * m);
        return cut && floorAtPoint(p, x / S, y / S) !== f ? null : [x, y];
      };
      const each = (n: number, draw: (x: number, y: number) => void, m?: number) => {
        for (let k = 0; k < n; k++) {
          const at = spot(m);
          if (at) draw(...at);
        }
      };
      if (f === 'g') {
        each(Math.floor(2 + (1 - lushAt(i, j)) * 5), (x, y) => tuft(c, r, x, Math.max(y, Y + 18), GREEN), 8);
        if (noise(i / 2.3, j / 2.3, 90) > 0.72) {
          const col = pick(r, ['#f2ead6', '#e9c94a', '#c86f8f', '#9d8fe0']);
          each(4 + Math.floor(r() * 5), (x, y) => flower(c, x, y, col));
        }
        // Schilf am Ufer
        for (const [a, b] of SIDES) {
          const w = floorAt(p, i + a, j + b);
          if ((w !== 'o' && w !== 'O') || between(i, j, a, b) || cut || r() > 0.75) continue;
          for (let k = 0; k < 6; k++) {
            const e = r() * S, x = a ? X + (a > 0 ? S - 7 : 7) + (r() - 0.5) * 9 : X + e, y = a ? Y + e : Y + (b > 0 ? S - 5 : 9) + (r() - 0.5) * 8, h = 15 + r() * 13, d = (r() - 0.5) * 9;
            stroke(c, 2, pick(r, ['#55702c', '#6f8a3a', '#47602a']));
            c.beginPath(), c.moveTo(x, y), c.quadraticCurveTo(x, y - h * 0.6, x + d, y - h), c.stroke();
            if (r() > 0.4) continue;
            stroke(c, 4, '#5b3517');
            c.lineCap = 'round';
            c.beginPath(), c.moveTo(x + d * 0.9, y - h + 3), c.lineTo(x + d, y - h - 4), c.stroke();
            c.lineCap = 'butt';
          }
        }
      } else if (f === 'e') {
        each(5, (x, y) => pebble(c, x, y, 1.6 + r() * 3.4, pick(r, ['#9c8d78', '#83745f', '#b0a28c'])));
        // Wagenspuren auf Wegen
        for (const [a, b] of [[1, 0], [0, 1]]) {
          if (cut || floorAt(p, i - a, j - b) !== 'e' || floorAt(p, i + a, j + b) !== 'e' || (b && (floorAt(p, i - 1, j) === 'e' || floorAt(p, i + 1, j) === 'e'))) continue;
          stroke(c, 6, 'rgba(48,30,16,.26)');
          for (const o of [0.32, 0.72]) {
            c.beginPath();
            for (let k = 0; k <= 8; k++) {
              const t = (a ? i : j) * S + (k / 8) * S, s = (a ? j : i) * S + S * o + Math.sin((t / S) * 1.3 + 1) * 4;
              const [x, y] = a ? [t, s] : [s, t];
              if (k) c.lineTo(x, y);
              else c.moveTo(x, y);
            }
            c.stroke();
          }
        }
      } else if (f === 'w' || f === 'd') {
        const h = S / 4;
        if (!cut)
          for (let k = 0; k < 4; k++) {
            const v = hash(0, j * 4 + k, 3) - 0.5;
            c.fillStyle = v < 0 ? `rgba(38,18,6,${-v * 0.3})` : `rgba(255,214,150,${v * 0.12})`;
            c.fillRect(X, Y + k * h + 1.6, S, h - 1.6);
          }
      } else if (f === 's' || f === 'c' || f === 'b' || f === 'h') {
        const wall = SIDES.some(([a, b]) => between(i, j, a, b));
        const at = r() < (wall ? 0.5 : 0.12) && !cut && spot(18);
        if (at)
          for (let k = 0; k < 16; k++) {
            c.fillStyle = pick(r, ['rgba(74,96,48,.4)', 'rgba(96,116,58,.35)', 'rgba(52,72,38,.4)']);
            circle(c, at[0] + (r() - 0.5) * 30, at[1] + (r() - 0.5) * 24, 1.5 + r() * 4), c.fill();
          }
        if (r() < 0.3) each(4, (x, y) => pebble(c, x, y, 1.3 + r() * 2.4, '#a29a8b'));
      } else if (f === 'a') {
        if (r() < 0.35) each(3, (x, y) => pebble(c, x, y, 1.4 + r() * 2.4, pick(r, ['#b59a6c', '#8f7a56', '#efe2c0'])));
        if (r() < 0.08) each(1, (x, y) => tuft(c, r, x, y, DRY), 18);
      } else if (f === 'n') {
        if (r() < 0.12) each(1, (x, y) => tuft(c, r, x, y, COLD), 18);
        if (r() < 0.15) each(2, (x, y) => pebble(c, x, y, 2 + r() * 3, '#8d959b'));
      } else if (f === 'y') {
        each(5, (x, y) => {
          c.fillStyle = pick(r, ['#b5642a', '#c98f35', '#8c3f22', '#a77b34']);
          c.beginPath(), c.ellipse(x, y, 4.2, 2, r() * 6, 0, 7), c.fill();
        });
      } else if (f === 'u') each(3, (x, y) => tuft(c, r, x, Math.max(y, Y + 18), BOG), 10);
    }
}
export function ground(c: Ctx, p: MapPlan) {
  tones(c, p);
  details(c, p);
}

// ---------------------------------------------------------------- Schatten

const lines = (walls: MapWall[], p: MapPlan, k: number) => {
  const d = new Path2D();
  for (const w of walls) (d.moveTo(w.x1 * p.cols * k, w.y1 * p.rows * k), d.lineTo(w.x2 * p.cols * k, w.y2 * p.rows * k));
  return d;
};
const upright = (w: MapWall) => !isBody(w) && !isLow(w);

/** weiche dunkle Kante am Fuß der Mauern (Flüssigkeiten bleiben ausgespart) */
export function contact(c: Ctx, p: MapPlan, walls: MapWall[]) {
  const q = 9, cv = canvas(p.cols * q, p.rows * q), x = cv.getContext('2d')!;
  const d = lines(walls.filter(upright), p, q);
  x.lineCap = 'round';
  for (const [w, a] of [[0.95, 0.1], [0.75, 0.13], [0.55, 0.17], [0.38, 0.2]] as const) (stroke(x, w * q, `rgba(16,9,5,${a})`), x.stroke(d));
  c.save();
  c.imageSmoothingQuality = 'high';
  c.drawImage(cv, 0, 0, p.cols * S, p.rows * S);
  c.restore();
}

/** Bäume und andere hohe Dinge unter freiem Himmel: Halbmesser und Länge des Schattens in Feldern */
const CASTS: Partial<Record<string, [number, number]>> = { rock: [0.36, 0.2], boulder: [0.8, 0.35], bush: [0.36, 0.2], hedge: [0.36, 0.22], well: [0.75, 0.25], barrel: [0.32, 0.2], tent: [0.8, 0.3], statue: [0.34, 0.4], pillar: [0.36, 0.4] };
/** Richtung vom Licht weg, passend zu den Schatten der Objekte */
const SUN = { x: 0.64, y: 0.76 };

/** Schlagschatten von Mauern, Bäumen und Felsen, nur unter freiem Himmel */
export function sunShadows(c: Ctx, p: MapPlan, walls: MapWall[]) {
  const rooms = findRooms(planGrid(p), walls), sky = new Path2D();
  const open = new Set([OUTSIDE, ...(p.skies ?? []).map((s) => rooms.at(s))]);
  const arcs = wallArcs(p);
  let any = false;
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      // an runden Mauerecken zählt der Teil des Felds diesseits des Bogens
      const bend = arcs.find((a) => inNook(a, { x: i + 0.5, y: j + 0.5 }));
      const room = bend ? rooms.at({ x: i + (bend.sx > 0 ? 0.97 : 0.03), y: j + (bend.sy > 0 ? 0.97 : 0.03) }) : rooms.cells[j * p.cols + i];
      if (!open.has(room) || floorAt(p, i, j) === '.') continue;
      sky.rect(i * S, j * S, S, S);
      any = true;
    }
  if (!any) return;
  // runde Mauerecken: der Zwickel gehört zur anderen Seite
  const under = (a: (typeof arcs)[number]) => {
    const [i, j] = beyond(a);
    return i >= 0 && j >= 0 && i < p.cols && j < p.rows && open.has(rooms.cells[j * p.cols + i]) && floorAt(p, i, j) !== '.';
  };
  for (const a of arcs) if (under(a)) nookPath(a, sky);
  const q = 14, cv = canvas(p.cols * q, p.rows * q), x = cv.getContext('2d')!;
  stroke(x, 0.23 * q, '#0c1024');
  x.fillStyle = '#0c1024';
  x.lineCap = 'round';
  const d = lines(walls.filter(upright), p, q);
  const steps = 14, reach = 0.85;
  for (let n = 0; n <= steps; n++) {
    const k = (n / steps) * reach * q;
    x.setTransform(1, 0, 0, 1, SUN.x * k, SUN.y * k);
    x.stroke(d);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  for (const t of p.things) {
    const info = thingInfo(p, t.type), s = sizeOf(p, t);
    const cast = isThingType(t.type) && THINGS[t.type].group === 'nature' && info.tall ? ([Math.min(s.w, s.h) * 0.44, 0.8] as const) : CASTS[t.type];
    if (!cast) continue;
    for (let n = 0; n <= 10; n++) {
      const k = (n / 10) * cast[1];
      circle(x, (t.i + s.w / 2 + SUN.x * k) * q, (t.j + s.h / 2 + SUN.y * k) * q, cast[0] * q * (1 - n * 0.01));
      x.fill();
    }
  }
  c.save();
  c.clip(sky);
  spareNooks(c, arcs.filter((a) => !under(a)), p.cols, p.rows);
  c.globalAlpha = 0.38;
  c.imageSmoothingQuality = 'high';
  c.drawImage(cv, 0, 0, p.cols * S, p.rows * S);
  c.restore();
}
