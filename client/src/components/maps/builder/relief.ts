import { MAX_HEIGHT, arcPoints, bentEdges, cliffArcs, cliffAt, floorAt, levelOf, beyond, type MapPlan, type RampKind } from '@zauberbuch/shared';
import { S, canvas, nookPath, rng, spareNooks, type Ctx } from './sketch';
import { isWet } from './tiles';

/** Höhenstufen: höhere Felder heller, an jeder Kante eine Felswand auf der tieferen Seite, dazu die Aufgänge */
type Edge = { key: string; /** Anfang in Feldern */ x: number; y: number; /** Richtung der Kante */ ux: number; uy: number; /** Richtung zur tieferen Seite */ nx: number; ny: number; /** Länge in Pixeln */ len: number; low: number; high: number; seed: number };

function edgesOf(p: MapPlan): Edge[] {
  const out: Edge[] = [], arcs = cliffArcs(p), bent = new Map(bentEdges({ arcs }).map((e) => [e.key, e]));
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++)
      for (const v of [true, false]) {
        const key = `${v ? 'v' : 'h'}${i},${j}`, e = cliffAt(p, key), seed = i * 7919 + j * 104729 + (v ? 1 : 0);
        const add = (from: number, to: number, before: number, after: number) => {
          const down = after < before ? 1 : -1;
          if (after !== before) out.push({ key, x: i + (v ? 0 : from), y: j + (v ? from : 0), ux: v ? 0 : 1, uy: v ? 1 : 0, nx: v ? down : 0, ny: v ? 0 : down, len: (to - from) * S, low: Math.min(before, after), high: Math.max(before, after), seed });
        };
        const a = v ? levelOf(p, i - 1, j) : levelOf(p, i, j - 1), b = levelOf(p, i, j);
        // neben einer runden Ecke gilt stückweise die Stufe aus dem Zwickel
        if (bent.has(key)) for (const q of bent.get(key)!.parts) add(q.from, q.to, q.before ?? a, q.after ?? b);
        else if (e) add(0, 1, a, b);
      }
  for (const a of arcs) {
    const pts = arcPoints(a), out1 = a.from > a.to ? -1 : 1;
    pts.slice(1).forEach((q, n) => {
      const o = pts[n], len = Math.hypot(q.x - o.x, q.y - o.y), ux = (q.x - o.x) / len, uy = (q.y - o.y) / len;
      // zur Mitte des Kreises hin liegt die Stufe from
      const side = Math.sign(-uy * (a.x + a.sx * a.r - o.x) + ux * (a.y + a.sy * a.r - o.y)) * out1;
      out.push({ key: '', x: o.x, y: o.y, ux, uy, nx: -uy * side, ny: ux * side, len: len * S, low: Math.min(a.from, a.to), high: Math.max(a.from, a.to), seed: a.x * 7919 + a.y * 104729 + n * 31 + 9 });
    });
  }
  return out;
}
/** Tiefe der Felswand auf der Karte, bei großen Sprüngen breiter */
const depth = (e: Edge) => S * Math.min(0.42, 0.19 + 0.07 * (e.high - e.low));

export function drawRelief(c: Ctx, p: MapPlan, k: number) {
  if (!p.heights) return;
  const arcs = cliffArcs(p), light = (h: number) => `rgba(255,244,220,${0.065 * h})`;
  c.save();
  spareNooks(c, arcs, p.cols, p.rows);
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      const h = levelOf(p, i, j);
      // Flüssigkeiten behalten ihre Farbe, daran erkennt LiquidLayer sie
      if (!h || isWet(floorAt(p, i, j))) continue;
      c.fillStyle = light(h);
      c.fillRect(i * S, j * S, S, S);
    }
  c.restore();
  for (const a of arcs) {
    const [i, j] = beyond(a);
    if (!a.to || isWet(floorAt(p, i, j))) continue;
    c.fillStyle = light(a.to);
    c.fill(nookPath(a));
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
          const t = (n / 5) * e.len, s = n === 0 || n === 5 ? d : d * (0.84 + r() * 0.3);
          const x = e.x * S + e.ux * t, y = e.y * S + e.uy * t;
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
    for (const a of arcs) if (a.to >= level && a.from < level) nookPath(a, top);
    c.save();
    c.clip(top);
    spareNooks(c, arcs.filter((a) => a.from >= level && a.to < level), p.cols, p.rows, 1);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(base, 0, 0);
    c.restore();
    // helle Oberkante
    for (const [w, col] of [[5, 'rgba(38,30,22,.85)'], [2.4, 'rgba(255,240,208,.8)']] as const) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      for (const e of edges) (c.moveTo(e.x * S, e.y * S), c.lineTo(e.x * S + e.ux * e.len, e.y * S + e.uy * e.len));
      c.stroke();
    }
  }
  for (const [key, kind] of Object.entries(p.ramps)) {
    const e = all.find((x) => x.key === key);
    if (e) framed(c, e, () => RAMPS[kind](c, depth(e)));
  }
}

/** Zeichenfläche an der Kante: x läuft an ihr entlang (0 bis e.len), y in die Tiefe */
function framed(c: Ctx, e: Edge, draw: () => void) {
  c.save();
  c.translate(e.x * S, e.y * S);
  c.transform(e.ux, e.uy, e.nx, e.ny, 0, 0);
  draw();
  c.restore();
}

/** Risse und Schatten in der Felswand */
function face(c: Ctx, e: Edge) {
  const r = rng(e.seed + 5), d = depth(e);
  framed(c, e, () => {
    for (let x = 3 + r() * 6; x < e.len - 2; x += 6 + r() * 9) {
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
