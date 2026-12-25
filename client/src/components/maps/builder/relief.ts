import { MAX_HEIGHT, cliffAt, floorAt, levelOf, type MapPlan, type RampKind } from '@zauberbuch/shared';
import { S, canvas, rng, type Ctx } from './sketch';
import { isWet } from './tiles';

/** Höhenstufen: höhere Felder heller, an jeder Kante eine Felswand auf der tieferen Seite, dazu die Aufgänge */
type Edge = { v: boolean; i: number; j: number; low: number; high: number; /** Richtung zur tieferen Seite */ down: 1 | -1; seed: number };

function edgesOf(p: MapPlan): Edge[] {
  const out: Edge[] = [];
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++)
      for (const v of [true, false]) {
        const e = cliffAt(p, `${v ? 'v' : 'h'}${i},${j}`);
        if (e) out.push({ v, i, j, low: e.low, high: e.high, down: e.after ? 1 : -1, seed: i * 7919 + j * 104729 + (v ? 1 : 0) });
      }
  return out;
}
/** Tiefe der Felswand auf der Karte, bei großen Sprüngen breiter */
const depth = (e: Edge) => S * Math.min(0.42, 0.19 + 0.07 * (e.high - e.low));

export function drawRelief(c: Ctx, p: MapPlan, k: number) {
  if (!p.heights) return;
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      const h = levelOf(p, i, j);
      // Flüssigkeiten behalten ihre Farbe, daran erkennt LiquidLayer sie
      if (!h || isWet(floorAt(p, i, j))) continue;
      c.fillStyle = `rgba(255,244,220,${0.065 * h})`;
      c.fillRect(i * S, j * S, S, S);
    }
  const base = canvas(c.canvas.width, c.canvas.height);
  base.getContext('2d')!.drawImage(c.canvas, 0, 0);
  const all = edgesOf(p);
  // von unten nach oben: Fels um jede Stufe legen, dann ihre Fläche wieder darüber
  for (let level = 1; level <= MAX_HEIGHT; level++) {
    const edges = all.filter((e) => e.high === level);
    if (!edges.length) continue;
    const rock = (grow: number, col: string) => {
      c.fillStyle = col;
      for (const e of edges) {
        const r = rng(e.seed), d = depth(e) + grow;
        c.beginPath();
        // unregelmäßiger Fuß der Wand; die Enden liegen fest, damit Nachbarstücke aneinander passen
        for (let n = 0; n <= 5; n++) {
          const t = (n / 5) * S, s = n === 0 || n === 5 ? d : d * (0.84 + r() * 0.3);
          const x = e.i * S + (e.v ? 0 : t), y = e.j * S + (e.v ? t : 0);
          c.moveTo(x + s, y);
          c.arc(x, y, s, 0, 7);
        }
        c.fill();
      }
    };
    c.save();
    c.shadowColor = 'rgba(10,8,5,.6)';
    c.shadowBlur = 12 * k;
    c.shadowOffsetX = 6 * k;
    c.shadowOffsetY = 7 * k;
    rock(2, '#2b241d');
    c.restore();
    rock(0, '#75695a');
    for (const e of edges) face(c, e);
    const top = new Path2D();
    for (let j = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++) if (levelOf(p, i, j) >= level) top.rect(i * S - 0.5, j * S - 0.5, S + 1, S + 1);
    c.save();
    c.clip(top);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(base, 0, 0);
    c.restore();
    // helle Oberkante
    for (const [w, col] of [[5, 'rgba(38,30,22,.85)'], [2.4, 'rgba(255,240,208,.8)']] as const) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      for (const e of edges) (c.moveTo(e.i * S, e.j * S), c.lineTo((e.i + (e.v ? 0 : 1)) * S, (e.j + (e.v ? 1 : 0)) * S));
      c.stroke();
    }
  }
  for (const [key, kind] of Object.entries(p.ramps)) {
    const e = all.find((x) => `${x.v ? 'v' : 'h'}${x.i},${x.j}` === key);
    if (e) framed(c, e, () => RAMPS[kind](c, depth(e)));
  }
}

/** Zeichenfläche an der Kante: x läuft an ihr entlang (0 bis S), y in die Tiefe */
function framed(c: Ctx, e: Edge, draw: () => void) {
  c.save();
  c.translate(e.i * S, e.j * S);
  if (e.v) c.transform(0, 1, e.down, 0, 0, 0);
  else c.transform(1, 0, 0, e.down, 0, 0);
  draw();
  c.restore();
}

/** Risse und Schatten in der Felswand */
function face(c: Ctx, e: Edge) {
  const r = rng(e.seed + 5), d = depth(e);
  framed(c, e, () => {
    for (let x = 3 + r() * 6; x < S - 2; x += 6 + r() * 9) {
      c.strokeStyle = r() < 0.5 ? 'rgba(30,24,18,.6)' : 'rgba(205,190,165,.42)';
      c.lineWidth = 1.4 + r() * 1.8;
      c.beginPath();
      c.moveTo(x, 1);
      c.lineTo(x + (r() - 0.5) * 7, d * (0.45 + r() * 0.2));
      c.lineTo(x + (r() - 0.5) * 9, d * (0.72 + r() * 0.25));
      c.stroke();
    }
  });
}

const RAMPS: Record<RampKind, (c: Ctx, d: number) => void> = {
  ramp: (c, d) => {
    const L = Math.max(S * 0.82, d + 18);
    const g = c.createLinearGradient(0, 0, 0, L);
    g.addColorStop(0, '#d3bb8c'), g.addColorStop(0.75, '#a48a5e'), g.addColorStop(1, 'rgba(150,124,82,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(3, -3), c.lineTo(S - 3, -3), c.lineTo(S - 1, L), c.lineTo(1, L);
    c.fill();
    c.strokeStyle = 'rgba(62,44,22,.55)';
    c.lineWidth = 2;
    for (let y = 9; y < L - 12; y += 11) (c.beginPath(), c.moveTo(S * 0.3, y + 6), c.lineTo(S / 2, y), c.lineTo(S * 0.7, y + 6), c.stroke());
    c.strokeStyle = 'rgba(44,32,18,.8)';
    c.beginPath(), c.moveTo(3, 0), c.lineTo(2, L * 0.8), c.moveTo(S - 3, 0), c.lineTo(S - 2, L * 0.8), c.stroke();
  },
  stairs: (c, d) => {
    const L = Math.max(S * 0.8, d + 16), n = 5;
    for (let s = n - 1; s >= 0; s--) {
      const y = (s / n) * L, light = 205 - s * 19;
      c.fillStyle = `rgb(${light},${light - 8},${light - 24})`;
      c.fillRect(3, y - (s ? 0 : 3), S - 6, L / n + (s ? 0 : 3));
      c.fillStyle = 'rgba(28,22,16,.65)';
      c.fillRect(3, y + L / n - 2.6, S - 6, 2.6);
    }
    c.strokeStyle = '#2c241b';
    c.lineWidth = 2.4;
    c.strokeRect(3, -3, S - 6, L + 3);
  },
  climb: (c, d) => {
    // Strickleiter über der Wand, oben an zwei Pflöcken
    const L = Math.max(S * 0.62, d + 12), a = S * 0.33, b = S * 0.67;
    for (const [w, col] of [[7, '#2c1e10'], [3.6, '#d9b878']] as const) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(a, -9), c.lineTo(a, L), c.moveTo(b, -9), c.lineTo(b, L);
      for (let y = 3; y < L; y += 10) (c.moveTo(a - 3, y), c.lineTo(b + 3, y));
      c.stroke();
    }
    c.fillStyle = '#6b4522';
    c.strokeStyle = '#22160b';
    c.lineWidth = 2;
    for (const x of [a, b]) (c.beginPath(), c.arc(x, -10, 5, 0, 7), c.fill(), c.stroke());
  },
};
