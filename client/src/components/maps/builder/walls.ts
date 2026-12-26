import { WALL_STYLE_KEYS, arcWalls, trimRuns, holeWidth, lineLength, onLine, openings, parseEdge, styleOf, wallRuns, type MapPlan, type WallStyle } from '@zauberbuch/shared';
import { S, TAU, at, box, disc, leaves, line, pick, poly, rng, rr, type Ctx, type P } from './sketch';

/** Mauern, Türen und Fenster, im Code gezeichnet */
export function shadowed(c: Ctx, blur: number, dx: number, dy: number, a: number, draw: () => void) {
  c.save();
  c.shadowColor = `rgba(15,10,6,${a})`;
  c.shadowBlur = blur;
  c.shadowOffsetX = dx;
  c.shadowOffsetY = dy;
  draw();
  c.restore();
}

const T = 15; // Mauerstärke
/** Mauerstück in Pixeln; round = schräg, mit runden Enden */
export type Seg = { x: number; y: number; angle: number; len: number; round?: boolean };
type R = () => number;

/** gemauerte Arten: durchgehender Balken mit Muster */
const SOLID: Partial<Record<WallStyle, { col: string; ink: string; t: number; pier: string; look: (c: Ctx, len: number, r: R, t: number) => void }>> = {
  stone: { col: '#b3a791', ink: '#2a211b', t: T, pier: '#8c806c', look: (c, len, r) => blocks(c, len, r, 'rgba(58,46,36,.55)') },
  darkstone: { col: '#5c5857', ink: '#141211', t: T, pier: '#4b4746', look: (c, len, r) => (tint(c, len, r, ['rgba(255,255,255,.07)', 'rgba(0,0,0,.16)']), blocks(c, len, r, 'rgba(10,8,8,.7)')) },
  sandstone: { col: '#d8b77c', ink: '#5a4018', t: T, pier: '#b7935a', look: (c, len, r) => (tint(c, len, r, ['rgba(255,240,200,.25)', 'rgba(150,100,40,.16)']), blocks(c, len, r, 'rgba(110,76,30,.55)')) },
  brick: {
    col: '#a5523a', ink: '#33130a', t: T, pier: '#8c806c',
    look: (c, len, r) => {
      for (const row of [0, 1, 2])
        for (let d = row % 2 ? -7 : 0; d < len; d += 14) {
          c.fillStyle = pick(r, ['#a5523a', '#94452f', '#b36147', '#8a3f2c']);
          const a = Math.max(0, d + 0.7), b = Math.min(len, d + 13.3);
          if (b > a) c.fillRect(a, -T / 2 + row * 5 + 0.5, b - a, 4.1);
        }
      c.strokeStyle = 'rgba(225,200,175,.5)';
      c.lineWidth = 0.9;
      c.beginPath();
      for (const y of [-2.5, 2.5]) (c.moveTo(0, y), c.lineTo(len, y));
      c.stroke();
    },
  },
  marble: {
    col: '#ece8e2', ink: '#5b5661', t: T, pier: '#d9b35c',
    look: (c, len, r) => {
      for (let d = 6; d < len; d += 13 + r() * 12) line(c, 1, 'rgba(120,120,140,.45)', [d, -6, d + 5 + r() * 8, r() * 3], [d + 7, 1, d + 4, 6]);
      for (let d = 40; d < len - 10; d += 40) line(c, 1.6, 'rgba(90,84,100,.6)', [d, -T / 2 + 1, d, T / 2 - 1]);
      line(c, 1.6, '#d9b35c', [0, -4.5, len, -4.5], [0, 4.5, len, 4.5]);
    },
  },
  wood: { col: '#8a5a2e', ink: '#2b1608', t: 13, pier: '#5d3a1d', look: (c, len, r) => (line(c, 1.3, 'rgba(45,24,8,.6)', [0, -2.2, len, -2.2], [0, 2.2, len, 2.2]), joints(c, len, r, 'rgba(45,24,8,.75)', 26, 24, 6.5), line(c, 1.3, 'rgba(255,215,160,.35)', [0, -5.2, len, -5.2])) },
  timber: {
    col: '#e4d8bd', ink: '#2b1608', t: T, pier: '#5d3a1d',
    look: (c, len) => {
      line(c, 3, '#5d3a1d', [0, -6, len, -6], [0, 6, len, 6]);
      const n = Math.max(1, Math.round(len / 32));
      for (let k = 0; k <= n; k++) {
        const d = (k / n) * len;
        line(c, 5, '#5d3a1d', [d, -7, d, 7]);
        if (k < n) line(c, 2.6, '#7a4f29', k % 2 ? [d, 6, d + len / n, -6] : [d, -6, d + len / n, 6]);
      }
    },
  },
  ice: {
    col: '#a9dcee', ink: '#2f6d87', t: 16, pier: '#cdeef8',
    look: (c, len, r) => {
      for (let d = 0; d < len; d += 11 + r() * 10) (poly(c, [[d, -8], [Math.min(len, d + 9), -8], [Math.min(len, d + 4), 7]], 'rgba(255,255,255,.45)', null), line(c, 1.1, 'rgba(50,120,150,.55)', [d + 5, -7, d + 1, 7]));
      line(c, 2, 'rgba(255,255,255,.85)', [0, -6, len, -6]);
    },
  },
  bones: {
    col: '#6b5c47', ink: '#241a10', t: 17, pier: '#d8cdb2',
    look: (c, len, r) => {
      for (let d = 4; d < len - 6; d += 9) line(c, 3, pick(r, ['#d8cdb2', '#c7baa0', '#e6dcc4']), [d, -6 + r() * 4, Math.min(len, d + 10), 2 + r() * 4]);
      for (let d = 13; d < len - 6; d += 25) (disc(c, d, 0, 6.6, '#ece3cd', '#4a3f2e', 1.4), disc(c, d - 2.4, 0.5, 1.6, '#241a10', null), disc(c, d + 2.4, 0.5, 1.6, '#241a10', null));
    },
  },
  low: { col: '#b9ae9a', ink: '#3a3027', t: 9, pier: '#8c806c', look: (c, len, r) => (joints(c, len, r, 'rgba(58,46,36,.6)', 15, 9, 4), line(c, 1.3, 'rgba(255,248,228,.6)', [0, -3, len, -3])) },
};
function joints(c: Ctx, len: number, r: R, col: string, min: number, more: number, h: number) {
  c.strokeStyle = col;
  c.lineWidth = 1.6;
  c.beginPath();
  for (let d = min - 3 + r() * 8; d < len - 8; d += min + r() * more) (c.moveTo(d, -h), c.lineTo(d, h));
  c.stroke();
}
function blocks(c: Ctx, len: number, r: R, col: string) {
  line(c, 1.6, 'rgba(255,248,228,.45)', [0, -T / 2 + 1.5, len, -T / 2 + 1.5]);
  joints(c, len, r, col, 17, 12, T / 2 - 1);
}
function tint(c: Ctx, len: number, r: R, cols: string[]) {
  for (let d = 0; d < len; ) {
    const w = Math.min(len - d, 12 + r() * 16);
    c.fillStyle = pick(r, cols);
    c.fillRect(d, -T / 2 + 1, w, T - 2);
    d += w;
  }
}

/** Punkte entlang der Mauer, etwa alle step Pixel, Anfang und Ende immer dabei */
function trail(segs: Seg[], step: number, jitter = 0): { x: number; y: number; r: number; n: number }[] {
  return segs.flatMap((s) => {
    const rd = seeded(s), n = Math.max(1, Math.round(s.len / step));
    return Array.from({ length: n + 1 }, (_, k) => {
      const d = (k / n) * s.len, o = (rd() - 0.5) * jitter;
      return { x: s.x + Math.cos(s.angle) * d - Math.sin(s.angle) * o, y: s.y + Math.sin(s.angle) * d + Math.cos(s.angle) * o, r: rd(), n: k };
    });
  });
}
const seeded = (s: Seg) => rng(Math.round((s.x / S) * 311 + (s.y / S) * 17 + s.angle * 7));
const along = (c: Ctx, segs: Seg[], draw: (len: number, r: R) => void) => {
  for (const s of segs) at(c, s.x, s.y, () => draw(s.len, seeded(s)), s.angle);
};

/** Arten aus einzelnen Teilen: pass 0 = Umriss mit Schatten, pass 1 = Körper */
const LOOSE: Partial<Record<WallStyle, { pier: string; draw: (c: Ctx, segs: Seg[], pass: 0 | 1) => void }>> = {
  cave: {
    pier: '#6e6459',
    draw: (c, segs, pass) => {
      const pts = trail(segs, 9, 7);
      c.fillStyle = pass ? '#6a6056' : '#1d1713';
      c.beginPath();
      for (const q of pts) (c.moveTo(q.x + 30, q.y), c.arc(q.x, q.y, 10 + q.r * 5 + (pass ? 0 : 3), 0, TAU));
      c.fill();
      if (!pass) return;
      for (const q of pts) {
        const a = q.r * 6, R = 6 + q.r * 4;
        poly(c, Array.from({ length: 5 }, (_, k): P => [q.x - 2 + Math.cos(a + k * 1.26) * R, q.y - 2 + Math.sin(a + k * 1.26) * R * 0.8]), q.n % 2 ? '#857a6d' : '#7a6f63', 'rgba(30,22,16,.4)', 1);
      }
      for (const q of pts) if (q.n % 3 === 1) disc(c, q.x - 4, q.y - 5, 2.4, 'rgba(255,245,225,.25)', null);
    },
  },
  hedge: {
    pier: '#5f8034',
    draw: (c, segs, pass) => {
      const pts = trail(segs, 11, 3);
      if (!pass) {
        c.fillStyle = '#22361a';
        c.beginPath();
        for (const q of pts) (c.moveTo(q.x + 20, q.y), c.arc(q.x, q.y, 13 + q.r * 2.5, 0, TAU));
        c.fill();
      } else for (const q of pts) at(c, q.x, q.y, () => leaves(c, 13, 6, ['#8aa84e', '#76963f', '#5f8034', '#4b6b2b'], Math.round(q.r * 900)));
    },
  },
  palisade: {
    pier: '#5d3a1d',
    draw: (c, segs, pass) => {
      for (const q of trail(segs, 13)) {
        if (!pass) disc(c, q.x, q.y, 9.5, '#26140a', null);
        else (disc(c, q.x, q.y, 7.6, q.r > 0.5 ? '#a8763f' : '#94652f', null), disc(c, q.x, q.y, 4.4, '#c79d66', 'rgba(90,56,24,.7)', 1.2), disc(c, q.x, q.y, 1.3, '#6b4322', null));
      }
    },
  },
  ruin: {
    pier: '#8c806c',
    draw: (c, segs, pass) =>
      along(c, segs, (len, r) => {
        for (let d = 1; d < len - 4; ) {
          const w = Math.min(len - d, 9 + r() * 13), y = (r() - 0.5) * 5, h = 8 + r() * 6, a = (r() - 0.5) * 0.35, gone = r() < 0.24, col = pick(r, ['#b3a791', '#a39781', '#bfb49f']);
          at(c, d + w / 2, y, () => {
            if (gone) return void (pass && (disc(c, -3, 3, 2.6, '#8f846f', '#2a211b', 1.2), disc(c, 4, -3, 2, '#a39781', '#2a211b', 1.2)));
            box(c, -w / 2, -h / 2, w - 1, h, 2, pass ? col : '#2a211b', '#2a211b', pass ? 1.8 : 3);
          }, a);
          d += w;
        }
      }),
  },
  fence: {
    pier: '#6b4322',
    draw: (c, segs, pass) =>
      along(c, segs, (len) => {
        line(c, pass ? 3 : 5.5, pass ? '#a0703f' : '#26140a', [0, -3, len, -3], [0, 3, len, 3]);
        const n = Math.max(1, Math.round(len / 32));
        for (let k = 0; k <= n; k++) (rr(c, (k / n) * len - 4.5, -6.5, 9, 13, 2), (c.fillStyle = pass ? '#7d4f29' : '#26140a'), c.fill(), pass && ((c.strokeStyle = '#26140a'), (c.lineWidth = 1.6), c.stroke()));
      }),
  },
  bars: {
    pier: '#5b6066',
    draw: (c, segs, pass) => {
      along(c, segs, (len) => line(c, pass ? 3.4 : 6.5, pass ? '#7b8087' : '#15171a', [0, 0, len, 0]));
      for (const q of trail(segs, 11)) pass ? (disc(c, q.x, q.y, 4, '#8d949b', '#15171a', 1.5), disc(c, q.x - 1, q.y - 1, 1.2, 'rgba(255,255,255,.7)', null)) : disc(c, q.x, q.y, 5, '#15171a', null);
    },
  },
  magic: {
    pier: '#8f887b',
    draw: (c, segs, pass) => {
      c.lineCap = 'round';
      along(c, segs, (len, r) => {
        if (!pass) return;
        for (const [w, col] of [[18, 'rgba(130,90,255,.22)'], [11, 'rgba(150,120,255,.4)'], [5, '#a98bff'], [2, '#f3edff']] as const) line(c, w, col, [0, 0, len, 0]);
        for (let d = 8; d < len; d += 15) { const y = (r() - 0.5) * 16; disc(c, d, y, 1.6, '#e4d8ff', null); }
      });
      c.lineCap = 'butt';
    },
  },
};

function strokes(c: Ctx, segs: Seg[], w: number, col: string) {
  c.lineWidth = w;
  c.strokeStyle = col;
  for (const round of [false, true]) {
    const path = new Path2D();
    for (const s of segs) if (!!s.round === round) (path.moveTo(s.x, s.y), path.lineTo(s.x + Math.cos(s.angle) * s.len, s.y + Math.sin(s.angle) * s.len));
    c.lineCap = round ? 'round' : 'square';
    c.stroke(path);
  }
  c.lineCap = 'butt';
}
const pierOf = (s: WallStyle) => SOLID[s]?.pier ?? LOOSE[s]?.pier ?? '#8c806c';

/** Umriss: einmal mit Schatten; danach ohne, sonst fällt der Schatten der Schrägen auf die geraden Mauern */
function base(c: Ctx, style: WallStyle, segs: Seg[], scale: number, shadow: boolean) {
  const solid = SOLID[style];
  const draw = () => (solid ? strokes(c, segs, solid.t + 5, solid.ink) : LOOSE[style]!.draw(c, segs, 0));
  if (shadow) shadowed(c, 9 * scale, 5 * scale, 7 * scale, solid || style === 'cave' || style === 'hedge' ? 0.6 : 0.4, draw);
  else draw();
}
function body(c: Ctx, style: WallStyle, segs: Seg[]) {
  const solid = SOLID[style];
  if (!solid) return LOOSE[style]!.draw(c, segs, 1);
  strokes(c, segs, solid.t, solid.col);
  along(c, segs, (len, r) => solid.look(c, len, r, solid.t));
}
export function drawStyle(c: Ctx, style: WallStyle, segs: Seg[], scale: number) {
  base(c, style, segs, scale, true);
  body(c, style, segs);
}

export function walls(c: Ctx, p: MapPlan, scale: number) {
  const groups = new Map<WallStyle, Seg[]>(WALL_STYLE_KEYS.map((s) => [s, []]));
  for (const r of trimRuns(p, wallRuns(p, ['wall', 'secret'], (k) => styleOf(p, k)))) groups.get(r.group)!.push({ x: r.x1 * S, y: r.y1 * S, angle: r.y1 === r.y2 ? 0 : Math.PI / 2, len: (r.x2 - r.x1 + r.y2 - r.y1) * S });
  // runde Ecken als kurze Stücke mit runden Enden
  for (const r of arcWalls(p, (k) => styleOf(p, k))) groups.get(r.group)!.push({ x: r.x1 * S, y: r.y1 * S, angle: Math.atan2(r.y2 - r.y1, r.x2 - r.x1), len: Math.hypot(r.x2 - r.x1, r.y2 - r.y1) * S, round: true });
  const angleOf = (l: MapPlan['lines'][number]) => Math.atan2(l.y2 - l.y1, l.x2 - l.x1);
  // schräge Mauern: volle Stücke zwischen den Türen und Fenstern (Geheimtüren sehen aus wie Mauer)
  for (const l of p.lines) {
    const piece = (a: number, b: number) => {
      const q = onLine(l, a);
      if (b > a) groups.get(l.style)!.push({ x: q.x * S, y: q.y * S, angle: angleOf(l), len: (b - a) * S, round: true });
    };
    let from = 0;
    for (const h of l.holes) {
      if (h.kind === 'secret') continue;
      piece(from, h.at - holeWidth(h) / 2);
      from = h.at + holeWidth(h) / 2;
    }
    piece(from, lineLength(l));
  }
  // niedrige und durchsichtige Arten zuletzt gelistet, damit sie an volle Mauern anstoßen statt sie zu überdecken
  const used = [...groups].filter(([, segs]) => segs.length).reverse();
  for (const [style, segs] of used) base(c, style, segs, scale, true);
  for (const [style, segs] of used) (base(c, style, segs, scale, false), body(c, style, segs));

  const holes = openings(p).map(({ key, n, kind }) => {
    const e = parseEdge(key), h = e.dir === 'h';
    return { kind: kind as string, style: styleOf(p, key), n, x: e.i + (h ? n / 2 : 0), y: e.j + (h ? 0 : n / 2), angle: h ? 0 : Math.PI / 2 };
  });
  for (const l of p.lines) for (const h of l.holes) holes.push({ kind: h.kind, style: l.style, n: holeWidth(h), ...onLine(l, h.at), angle: angleOf(l) });
  for (const { kind, style, n, x: hx, y: hy, angle } of holes) {
    if (kind !== 'door' && kind !== 'window' && kind !== 'gate') continue;
    const L = n * S;
    c.save();
    c.translate(hx * S, hy * S);
    c.rotate(angle);
    if (kind === 'door') {
      const iron = style === 'bars';
      // ab 2 Feldern zwei Flügel
      const leaves = n > 1 ? 2 : 1, w = (L - 10 - (leaves - 1) * 2) / leaves;
      for (let k = 0; k < leaves; k++) {
        const x = -L / 2 + 5 + k * (w + 2);
        c.fillStyle = iron ? '#5b6066' : '#6d3f1c';
        shadowed(c, 6 * scale, 3 * scale, 4 * scale, 0.5, () => (rr(c, x, -6, w, 12, 2), c.fill()));
        c.strokeStyle = iron ? '#15171a' : '#33190a';
        c.lineWidth = 2;
        c.stroke();
        c.fillStyle = 'rgba(255,205,140,.3)';
        c.fillRect(x + 2, -4.5, w - 4, 2.5);
        c.fillStyle = '#2d2a28';
        const bands = Math.max(2, Math.round(w / S) + 1);
        for (let b = 0; b < bands; b++) c.fillRect(x + 9 + (b * (w - 22)) / (bands - 1), -6, 4, 12);
        // Griffe, wo die Flügel zusammentreffen
        if (leaves > 1) disc(c, k ? x + 5 : x + w - 5, 0, 2.4, '#d9b35c', '#2d2a28', 1);
      }
    } else if (kind === 'gate') {
      // Fallgitter von oben: zwei Schienen, dazwischen dicke Stäbe
      shadowed(c, 5 * scale, 2 * scale, 3 * scale, 0.5, () => ((c.fillStyle = '#23262a'), c.fillRect(-L / 2 + 4, -5, L - 8, 10)));
      c.fillStyle = '#59616a';
      c.fillRect(-L / 2 + 4, -5, L - 8, 2.5);
      c.fillRect(-L / 2 + 4, 2.5, L - 8, 2.5);
      const bars = n * 5 - 1;
      for (let k = 0; k <= bars; k++) disc(c, -L / 2 + 11 + (k * (L - 22)) / bars, 0, 4.2, '#8d97a1', '#15171a');
    } else {
      c.fillStyle = '#2a211b';
      c.fillRect(-L / 2, -6, L, 12);
      c.fillStyle = '#a9d8e6';
      c.fillRect(-L / 2 + 4, -3.5, L - 8, 7);
      c.fillStyle = '#2a211b';
      // Sprossen: in der Mitte jedes Felds und dazwischen
      for (let k = 1; k < n * 2; k++) c.fillRect(-L / 2 + (k * S) / 2 - 1.5, -5, 3, 10);
    }
    c.fillStyle = pierOf(style);
    c.strokeStyle = '#2a211b';
    c.lineWidth = 2;
    for (const x of [-L / 2 - 5, L / 2 - 5]) (c.fillRect(x, -9, 10, 18), c.strokeRect(x, -9, 10, 18));
    c.restore();
  }
}
