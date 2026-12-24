import { isThingType, floorAt, floorAtPoint, halfCell, lineLength, onLine, parseEdge, sizeOf, thingInfo, wallRuns, THINGS, type Floor, type MapPlan, type Thing, type ThingType } from '@zauberbuch/shared';

/** Zeichnet einen Bauplan. Alle Böden und Objekte entstehen hier im Code, es werden keine fremden Grafiken benutzt. */
export const S = 64;
type Ctx = CanvasRenderingContext2D;

/** wiederholbarer Zufall, damit dieselbe Karte immer gleich aussieht */
function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];
const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const rr = (c: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
};
const circle = (c: Ctx, x: number, y: number, r: number) => (c.beginPath(), c.arc(x, y, r, 0, Math.PI * 2));

const BASE: Record<Floor, string> = { '.': '#24201f', s: '#8f8a80', c: '#7d786f', w: '#8a5f38', e: '#7a5c3e', g: '#64803c', a: '#cfb27a', n: '#dfe6ea', r: '#75695a', o: '#2f6f8f', l: '#c8441a' };

/** Kachel 2 × 2 Felder, nahtlos genug für jede Größe */
const tiles = new Map<Floor, HTMLCanvasElement>();
function tile(f: Floor): HTMLCanvasElement {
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
  if (f === 's') {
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
const SOFT: Partial<Record<Floor, number>> = { o: 1, l: 1, a: 2, e: 3, r: 4, n: 5, g: 6 };

function floors(c: Ctx, p: MapPlan) {
  const pat = new Map<Floor, CanvasPattern>();
  const patOf = (f: Floor) => {
    if (!pat.has(f)) pat.set(f, c.createPattern(tile(f), 'repeat')!);
    return pat.get(f)!;
  };
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      c.fillStyle = patOf(floorAt(p, i, j));
      c.fillRect(i * S, j * S, S, S);
      // schräg geteiltes Feld: zweite Seite mit eigenem Boden
      const cut = p.cuts[`${i},${j}`];
      if (!cut || cut.b === floorAt(p, i, j)) continue;
      c.fillStyle = patOf(cut.b as Floor);
      c.beginPath();
      halfCell(i, j, cut, false).forEach((q, n) => (n ? c.lineTo(q.x * S, q.y * S) : c.moveTo(q.x * S, q.y * S)));
      c.fill();
    }
  const blob = (a: Floor, b: Floor, key: string, x: number, y: number, dx: number, dy: number, seed: number) => {
    if (p.edges[key]) return;
    const pa = SOFT[a], pb = SOFT[b];
    if (!pa || !pb || a === b || pa === pb) return;
    const [top, low, dir] = pa > pb ? ([a, b, 1] as const) : ([b, a, -1] as const);
    const wet = low === 'o' || low === 'l';
    const i = Math.round(x / S), j = Math.round(y / S);
    for (const pass of wet ? [0, 1] : [1]) {
      const r = rng(seed);
      c.fillStyle = pass ? patOf(top) : low === 'o' ? 'rgba(214,232,226,.5)' : 'rgba(40,16,10,.7)';
      // nur in den beiden Feldern zeichnen (Uferlinie nur im Wasser), damit nichts unter Mauern hindurchläuft
      c.save();
      c.beginPath();
      if (pass) c.rect((i - dy) * S, (j - dx) * S, S * (1 + dy), S * (1 + dx));
      else c.rect((i - (dir > 0 ? 0 : dy)) * S, (j - (dir > 0 ? 0 : dx)) * S, S, S);
      c.clip();
      c.beginPath();
      for (let k = 0; k <= 6; k++) {
        const t = (k / 6) * S, s = 7 + r() * 9;
        const px = x + dx * t + dy * dir * -2, py = y + dy * t + dx * dir * -2;
        c.moveTo(px + s, py);
        c.arc(px, py, s + (pass ? 0 : 4), 0, Math.PI * 2);
      }
      c.fill();
      c.restore();
    }
  };
  // Böden beiderseits einer Kante (dicht daran gemessen, damit schräg geteilte Felder stimmen)
  const pairs: { v: boolean; i: number; j: number; a: Floor; b: Floor }[] = [];
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++) {
      if (i > 0) pairs.push({ v: true, i, j, a: floorAtPoint(p, i - 0.01, j + 0.5), b: floorAtPoint(p, i + 0.01, j + 0.5) });
      if (j > 0) pairs.push({ v: false, i, j, a: floorAtPoint(p, i + 0.5, j - 0.01), b: floorAtPoint(p, i + 0.5, j + 0.01) });
    }
  // gemauerte Becken: dunkle Kante zwischen Wasser oder Lava und festem Boden
  const wet = (f: Floor) => f === 'o' || f === 'l';
  c.strokeStyle = 'rgba(20,16,14,.6)';
  c.lineWidth = 6;
  c.lineCap = 'square';
  c.beginPath();
  for (const { v, i, j, a, b } of pairs) {
    if (wet(a) === wet(b) || SOFT[wet(a) ? b : a]) continue;
    c.moveTo(i * S, j * S);
    c.lineTo((i + (v ? 0 : 1)) * S, (j + (v ? 1 : 0)) * S);
  }
  c.stroke();
  for (const { v, i, j, a, b } of pairs) blob(a, b, `${v ? 'v' : 'h'}${i},${j}`, i * S, j * S, v ? 0 : 1, v ? 1 : 0, v ? i * 7919 + j * 31 : i * 104729 + j * 17);
}

function shadowed(c: Ctx, blur: number, dx: number, dy: number, a: number, draw: () => void) {
  c.save();
  c.shadowColor = `rgba(15,10,6,${a})`;
  c.shadowBlur = blur;
  c.shadowOffsetX = dx;
  c.shadowOffsetY = dy;
  draw();
  c.restore();
}

const T = 15; // Mauerstärke
function walls(c: Ctx, p: MapPlan, scale: number) {
  const solid = wallRuns(p, ['wall', 'secret']);
  // schräge Mauern: volle Stücke zwischen den Türen und Fenstern (Geheimtüren sehen aus wie Mauer)
  const slants: { l: MapPlan['lines'][number]; a: number; b: number }[] = [];
  for (const l of p.lines) {
    let from = 0;
    for (const h of l.holes) {
      if (h.kind === 'secret') continue;
      if (h.at - 0.5 > from) slants.push({ l, a: from, b: h.at - 0.5 });
      from = h.at + 0.5;
    }
    if (lineLength(l) > from) slants.push({ l, a: from, b: lineLength(l) });
  }
  const path = new Path2D(), slant = new Path2D();
  for (const r of solid) (path.moveTo(r.x1 * S, r.y1 * S), path.lineTo(r.x2 * S, r.y2 * S));
  for (const s of slants) {
    const a = onLine(s.l, s.a), b = onLine(s.l, s.b);
    slant.moveTo(a.x * S, a.y * S), slant.lineTo(b.x * S, b.y * S);
  }
  const both = () => ((c.lineCap = 'square'), c.stroke(path), (c.lineCap = 'round'), c.stroke(slant));
  c.strokeStyle = '#2a211b';
  c.lineWidth = T + 5;
  shadowed(c, 9 * scale, 5 * scale, 7 * scale, 0.6, both);
  // Kontur ohne Schatten darüber, sonst fällt der Schatten der Schrägen auf die geraden Mauern
  both();
  c.strokeStyle = '#b3a791';
  c.lineWidth = T;
  both();
  // Steinfugen und Lichtkante
  c.lineCap = 'butt';
  c.lineWidth = 1.6;
  const joints = (x: number, y: number, angle: number, len: number) => {
    c.save();
    c.translate(x * S, y * S);
    c.rotate(angle);
    c.strokeStyle = 'rgba(255,248,228,.5)';
    const top = Math.cos(angle) > 0.01 ? -1 : 1;
    c.beginPath();
    c.moveTo(0, top * (T / 2 - 1.5)), c.lineTo(len, top * (T / 2 - 1.5));
    c.stroke();
    c.strokeStyle = 'rgba(58,46,36,.55)';
    const rd = rng(Math.round(x * 311 + y * 17 + angle * 7));
    c.beginPath();
    for (let d = 14 + rd() * 8; d < len - 8; d += 17 + rd() * 12) (c.moveTo(d, -T / 2 + 1), c.lineTo(d, T / 2 - 1));
    c.stroke();
    c.restore();
  };
  for (const r of solid) joints(r.x1, r.y1, r.y1 === r.y2 ? 0 : Math.PI / 2, (r.x2 - r.x1 + r.y2 - r.y1) * S);
  const angleOf = (l: MapPlan['lines'][number]) => Math.atan2(l.y2 - l.y1, l.x2 - l.x1);
  for (const s of slants) joints(onLine(s.l, s.a).x, onLine(s.l, s.a).y, angleOf(s.l), (s.b - s.a) * S);
  const holes = Object.entries(p.edges).map(([k, kind]) => {
    const e = parseEdge(k), h = e.dir === 'h';
    return { kind: kind as string, x: e.i + (h ? 0.5 : 0), y: e.j + (h ? 0 : 0.5), angle: h ? 0 : Math.PI / 2 };
  });
  for (const l of p.lines) for (const h of l.holes) holes.push({ kind: h.kind, ...onLine(l, h.at), angle: angleOf(l) });
  for (const { kind, x: hx, y: hy, angle } of holes) {
    if (kind !== 'door' && kind !== 'window') continue;
    c.save();
    c.translate(hx * S, hy * S);
    c.rotate(angle);
    if (kind === 'door') {
      c.fillStyle = '#6d3f1c';
      shadowed(c, 6 * scale, 3 * scale, 4 * scale, 0.5, () => (rr(c, -S / 2 + 5, -6, S - 10, 12, 2), c.fill()));
      c.strokeStyle = '#33190a';
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = 'rgba(255,205,140,.3)';
      c.fillRect(-S / 2 + 7, -4.5, S - 14, 2.5);
      c.fillStyle = '#2d2a28';
      c.fillRect(-S / 2 + 14, -6, 4, 12);
      c.fillRect(S / 2 - 18, -6, 4, 12);
    } else {
      c.fillStyle = '#2a211b';
      c.fillRect(-S / 2, -6, S, 12);
      c.fillStyle = '#a9d8e6';
      c.fillRect(-S / 2 + 4, -3.5, S - 8, 7);
      c.fillStyle = '#2a211b';
      c.fillRect(-1.5, -5, 3, 10);
    }
    c.fillStyle = '#8c806c';
    c.strokeStyle = '#2a211b';
    c.lineWidth = 2;
    for (const x of [-S / 2 - 5, S / 2 - 5]) (c.fillRect(x, -9, 10, 18), c.strokeRect(x, -9, 10, 18));
    c.restore();
  }
}

// ---------------------------------------------------------------- Objekte (Ursprung in der Mitte, Maße in Pixeln)

const wood = (c: Ctx, x: number, y: number, w: number, h: number, r = 4, col = '#9a6a3c') => {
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
const stone = (c: Ctx, col = '#aaa395') => ((c.fillStyle = col), (c.strokeStyle = '#38302a'), (c.lineWidth = 2.5));
const glow = (c: Ctx, r: number) => {
  const g = c.createRadialGradient(0, 0, 2, 0, 0, r);
  g.addColorStop(0, 'rgba(255,190,80,.5)');
  g.addColorStop(1, 'rgba(255,150,40,0)');
  c.fillStyle = g;
  circle(c, 0, 0, r);
  c.fill();
};
const flame = (c: Ctx, s: number) => {
  for (const [col, k] of [['#e2541a', 1], ['#f79a28', 0.72], ['#ffe487', 0.4]] as const) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, -s * k);
    c.bezierCurveTo(s * 0.9 * k, -s * 0.1, s * 0.6 * k, s * 0.6 * k, 0, s * 0.6 * k);
    c.bezierCurveTo(-s * 0.6 * k, s * 0.6 * k, -s * 0.9 * k, -s * 0.1, 0, -s * k);
    c.fill();
  }
};
const leaves = (c: Ctx, R: number, n: number, cols: readonly string[], seed: number) => {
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

const DRAW: Record<ThingType, (c: Ctx, W: number, H: number) => void> = {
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

export function drawThing(c: Ctx, p: Pick<MapPlan, 'own'>, t: Pick<Thing, 'type' | 'i' | 'j' | 'rot'>, scale = 1) {
  const s = sizeOf(p, t);
  const info = thingInfo(p, t.type);
  if (!isThingType(t.type)) return;
  const type = t.type;
  const draw = () => DRAW[type](c, info.w * S, info.h * S);
  c.save();
  c.translate((t.i + s.w / 2) * S, (t.j + s.h / 2) * S);
  c.rotate((t.rot * Math.PI) / 2);
  c.lineCap = 'butt';
  if (info.flat || info.light) draw();
  else {
    // Schatten einmal für die ganze Form, nicht für jeden Strich
    const L = canvasFor(type);
    shadowed(c, 7 * scale, 4 * scale, 6 * scale, 0.55, () => c.drawImage(L, -L.width / 4, -L.height / 4, L.width / 2, L.height / 2));
  }
  c.restore();
}
/** fertig gezeichnete Objekte in doppelter Auflösung */
const sprites = new Map<ThingType, HTMLCanvasElement>();
function canvasFor(type: ThingType) {
  const known = sprites.get(type);
  if (known) return known;
  const { w, h } = THINGS[type];
  const cv = canvas((w * S + 24) * 2, (h * S + 24) * 2);
  const c = cv.getContext('2d')!;
  c.scale(2, 2);
  c.translate((w * S + 24) / 2, (h * S + 24) / 2);
  DRAW[type](c, w * S, h * S);
  sprites.set(type, cv);
  return cv;
}

/** ganze Karte zeichnen; px = Pixel je Feld */
export function renderPlan(p: MapPlan, px: number, target?: HTMLCanvasElement, grid = false): HTMLCanvasElement {
  const cv = target ?? canvas(1, 1);
  const W = Math.round(p.cols * px), H = Math.round(p.rows * px);
  if (cv.width !== W || cv.height !== H) ((cv.width = W), (cv.height = H));
  const c = cv.getContext('2d')!;
  const k = px / S;
  c.setTransform(k, 0, 0, k, 0, 0);
  floors(c, p);
  if (grid) {
    c.strokeStyle = 'rgba(20,14,8,.2)';
    c.lineWidth = 1.4;
    c.beginPath();
    for (let j = 0; j < p.rows; j++)
      for (let i = 0; i < p.cols; i++) {
        if (floorAt(p, i, j) === '.') continue;
        c.rect(i * S, j * S, S, S);
      }
    c.stroke();
  }
  for (const t of p.things) if (thingInfo(p, t.type).flat) drawThing(c, p, t, k);
  walls(c, p, k);
  const tall = (t: Thing) => (thingInfo(p, t.type).tall ? 1 : 0);
  for (const t of [...p.things].sort((a, b) => tall(a) - tall(b))) if (!thingInfo(p, t.type).flat) drawThing(c, p, t, k);
  c.setTransform(1, 0, 0, 1, 0, 0);
  return cv;
}

/** Bild zum Speichern: höchstens 2400 px, notfalls stärker komprimiert, bis es unter die Upload-Grenze passt */
export function planImage(p: MapPlan): string {
  for (let side = 2400; ; side *= 0.8) {
    const cv = renderPlan(p, Math.min(S * 1.25, side / Math.max(p.cols, p.rows)));
    for (const q of [0.88, 0.78, 0.66]) {
      const url = cv.toDataURL('image/jpeg', q);
      if (url.length <= 1_450_000 || side < 700) return url;
    }
  }
}

export function floorSwatch(f: Floor, cv: HTMLCanvasElement) {
  const c = cv.getContext('2d')!;
  c.drawImage(tile(f), 0, 0, S * 1.6, S * 1.6, 0, 0, cv.width, cv.height);
}
export function thingSwatch(type: ThingType, cv: HTMLCanvasElement) {
  const c = cv.getContext('2d')!;
  const { w, h } = THINGS[type];
  const k = Math.min(cv.width / (w * S + 6), cv.height / (h * S + 6));
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(k, 0, 0, k, (cv.width - w * S * k) / 2, (cv.height - h * S * k) / 2);
  drawThing(c, { own: {} }, { type, i: 0, j: 0, rot: 0 }, k);
}
