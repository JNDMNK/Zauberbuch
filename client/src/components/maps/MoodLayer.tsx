import { useEffect, useMemo, useRef } from 'react';
import { LIGHT_PX, decodeFog, gridOf, lightTint, type MapGlow, type StoryMapDto } from '@zauberbuch/shared';
import { gridBoxStyle } from './gridStyle';

/**
 * Lichtstimmung über dem Kartenbild. Unten das Licht vom Server (multipliziert), das an den Lampen flackert und über das
 * Wolkenschatten ziehen, darüber Flammen, Funken, Rauch und nachts Glühwürmchen. Beides steht unter den Figuren.
 * `still` (Bewegung reduzieren oder abgeschaltet): ein festes Bild.
 */
export function MoodLayer({ map, still }: { map: StoryMapDto; still: boolean }) {
  return (
    <>
      <LightLayer map={map} still={still} />
      {!still && <FlameLayer map={map} />}
    </>
  );
}

// ---------------------------------------------------------------- Rauschen und Takt

const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
/** weiches Rauschen 0–1 über die Zeit */
const wave = (t: number, seed: number) => {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return rnd(i + seed * 57.3) * (1 - u) + rnd(i + 1 + seed * 57.3) * u;
};
/** fester Startwert je Lampe, damit nicht alle im Gleichtakt flackern */
const seedOf = (l: MapGlow) => Math.round(l.x * 7.3 + l.y * 31.7) % 97;

/** Zeichnet in festem Takt, nur solange die Fläche zu sehen ist; braucht ein Bild lange, wird der Takt langsamer */
function animate(cv: HTMLCanvasElement, fps: number, draw: (seconds: number, now: number) => void) {
  let raf = 0, last = 0, cost = 0, visible = true;
  const frame = (now: number) => {
    raf = visible ? requestAnimationFrame(frame) : 0;
    if (now - last < Math.max(1000 / fps, cost * 8) - 4) return;
    last = now;
    const start = performance.now();
    draw(now / 1000, now);
    cost += (performance.now() - start - cost) * 0.2;
  };
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  });
  seen.observe(cv);
  raf = requestAnimationFrame(frame);
  return () => (cancelAnimationFrame(raf), seen.disconnect());
}

const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** kachelbare Wolkenschatten; heller Grund = kein Schatten */
let cloudTile: HTMLCanvasElement | null = null;
const CLOUD = 192;
function clouds() {
  if (cloudTile) return cloudTile;
  const cv = canvas(CLOUD, CLOUD), c = cv.getContext('2d')!, img = c.createImageData(CLOUD, CLOUD);
  const noise = (x: number, y: number, n: number, s: number) => {
    const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h);
    const at = (a: number, b: number) => rnd(((a + n) % n) + ((b + n) % n) * 31 + s * 977);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  for (let y = 0; y < CLOUD; y++)
    for (let x = 0; x < CLOUD; x++) {
      const v = [3, 6, 12].reduce((sum, n, k) => sum + noise((x / CLOUD) * n, (y / CLOUD) * n, n, k) * [0.6, 0.28, 0.12][k], 0);
      const a = Math.min(1, Math.max(0, (v - 0.52) / 0.16));
      img.data.set([34, 44, 74, a * a * (3 - 2 * a) * 74], (y * CLOUD + x) * 4);
    }
  c.putImageData(img, 0, 0);
  return (cloudTile = cv);
}

/** Verlauf zum Abdunkeln: an der Lampe voll, nach außen rasch schwächer */
let dimTile: HTMLCanvasElement | null = null;
function dimmer() {
  if (dimTile) return dimTile;
  const cv = canvas(64, 64), c = cv.getContext('2d')!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, a] of [[0, 1], [0.35, 0.62], [0.7, 0.2], [1, 0]]) g.addColorStop(o, `rgba(20,6,0,${a})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return (dimTile = cv);
}

const FADE_MS = 300;

function LightLayer({ map, still }: { map: StoryMapDto; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = gridOf(map), w = g.cols * LIGHT_PX, h = g.rows * LIGHT_PX;
  /** Felder, über die Wolkenschatten ziehen (auch über geschlossene Dächer) */
  const sky = useMemo(() => {
    if (still || !map.nature || map.lighting !== 'bright') return null;
    const cells = decodeFog(map.nature.sky, g.cols * g.rows), roof = decodeFog(map.covered, g.cols * g.rows);
    if (!cells.some(Boolean)) return null;
    const cv = canvas(g.cols * 4, g.rows * 4), c = cv.getContext('2d')!;
    cells.forEach((v, n) => (v || roof[n]) && c.fillRect((n % g.cols) * 4, Math.floor(n / g.cols) * 4, 4, 4));
    return cv;
  }, [still, map.nature?.sky, map.covered, map.lighting, g.cols, g.rows]);
  const live = useRef({ glows: map.glows, sky });
  live.current = { glows: map.glows, sky };
  /** altes und neues Lichtbild: beim Wechsel weich überblenden */
  const images = useRef<{ now: HTMLImageElement | null; old: HTMLImageElement | null; at: number }>({ now: null, old: null, at: 0 });
  const redraw = useRef<() => void>(() => undefined);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const c = cv.getContext('2d')!, veil = canvas(w, h), v = veil.getContext('2d')!;
    const draw = (t: number, now: number) => {
      const { glows, sky: open } = live.current, im = images.current;
      c.fillStyle = '#fff';
      c.fillRect(0, 0, w, h);
      const k = still ? 1 : Math.min(1, (now - im.at) / FADE_MS);
      if (im.old && k < 1) c.drawImage(im.old, 0, 0, w, h);
      c.globalAlpha = k;
      if (im.now) c.drawImage(im.now, 0, 0, w, h);
      c.globalAlpha = 1;
      if (still) return;
      for (const l of glows) {
        if (l.day || !l.r) continue;
        const s = seedOf(l), calm = lightTint(l.type)[2] > 160 ? 0.35 : 1, r = l.r * LIGHT_PX * 0.85;
        c.globalAlpha = (0.02 + wave(t * 5.5, s) * 0.13 + wave(t * 1.3, s + 40) * 0.07) * calm;
        c.drawImage(dimmer(), l.x * LIGHT_PX - r, l.y * LIGHT_PX - r, r * 2, r * 2);
      }
      c.globalAlpha = 1;
      if (!open) return;
      v.globalCompositeOperation = 'source-over';
      v.clearRect(0, 0, w, h);
      // eine Kachel deckt 26 Felder, der Wind weht nach rechts unten
      const size = 26 * LIGHT_PX, dx = (t * 0.32 * LIGHT_PX) % size, dy = (t * 0.13 * LIGHT_PX) % size;
      for (let y = dy - size; y < h; y += size) for (let x = dx - size; x < w; x += size) v.drawImage(clouds(), x, y, size, size);
      v.globalCompositeOperation = 'destination-in';
      v.drawImage(open, 0, 0, w, h);
      c.drawImage(veil, 0, 0);
    };
    redraw.current = () => draw(0, 0);
    if (!still) return animate(cv, 15, draw);
    draw(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, w, h, !map.lightUrl && !sky]);

  useEffect(() => {
    if (!map.lightUrl) return void (images.current = { now: null, old: null, at: 0 });
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (gone) return;
      images.current = { now: img, old: images.current.now, at: performance.now() };
      if (still) redraw.current();
      if (ref.current) ((ref.current.dataset.ready = '1'), (ref.current.style.opacity = '1'));
    };
    img.src = map.lightUrl;
    return () => void (gone = true);
  }, [map.lightUrl, still]);

  if (!map.lightUrl && !sky) return null;
  return <canvas ref={ref} width={w} height={h} className="pointer-events-none absolute mix-blend-multiply transition-opacity duration-300" style={{ ...gridBoxStyle(g), opacity: map.lightUrl && !images.current.now ? 0 : 1 }} aria-hidden="true" data-testid="light-layer" />;
}

// ---------------------------------------------------------------- Flammen

/** Flammen je Objekt: Lage in Feldern von der Mitte aus (ungedreht) und Größe */
const ring = (n: number, r: number, size: number, from = 0): [number, number, number][] => Array.from({ length: n }, (_, k) => [Math.cos(from + (k * 2 * Math.PI) / n) * r, Math.sin(from + (k * 2 * Math.PI) / n) * r, size]);
const FLAMES: Record<string, [number, number, number][]> = {
  torch: [[0, 0, 0.55]],
  light: [[0, 0, 0.5]],
  brazier: [[0, 0, 0.7]],
  fire: [[0, 0, 1]],
  bonfire: [[-0.22, 0.12, 1.15], [0.24, 0.1, 1.1], [0, -0.08, 1.7]],
  fireplace: [[-0.34, 0.1, 0.6], [0, 0.08, 0.85], [0.34, 0.1, 0.6]],
  forge: [[0, -0.1, 0.8]],
  kiln: [[0, 0.72, 0.5]],
  stove: [[0, 0.1, 0.35]],
  candles: [[-0.14, 0.08, 0.2], [0.125, 0.11, 0.2], [0, -0.125, 0.2]],
  chandelier: ring(8, 0.62, 0.2, 0.39),
  candelabra: [...ring(5, 0.28, 0.19, -1.57), [0, 0, 0.22]],
};
const SPARKS: Record<string, number> = { fire: 7, bonfire: 14, brazier: 4, torch: 3, light: 2, forge: 8, fireplace: 4 };
const SMOKE: Record<string, number> = { bonfire: 5, fire: 4 };
/** Pixelgrenze wie bei `LiquidLayer` */
const MAX_PIXELS = 2_500_000;

type Dot = { x: number; y: number; r: number; seed: number };

/** Glühwürmchen in dunkler Natur */
function fireflies(map: StoryMapDto): { green: Set<number>; dots: Dot[] } {
  if (!map.nature || map.lighting === 'bright') return { green: new Set(), dots: [] };
  const green = decodeFog(map.nature.green, map.cols * map.rows).flatMap((v, n) => (v ? [n] : []));
  const n = Math.min(26, Math.round(green.length / 9));
  const dots = Array.from({ length: n }, (_, k) => {
    const c = green[Math.floor(rnd(k + 3) * green.length)];
    return { x: (c % map.cols) + 0.5, y: Math.floor(c / map.cols) + 0.5, r: 0.7, seed: k * 3.7 };
  });
  return { green: new Set(green), dots };
}

function FlameLayer({ map }: { map: StoryMapDto }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = gridOf(map);
  const flies = useMemo(() => fireflies(map), [map.nature?.green, map.lighting, map.cols, map.rows]);
  const live = useRef({ glows: map.glows, flies });
  live.current = { glows: map.glows, flies };
  const any = flies.dots.length > 0 || map.glows.some((l) => l.type !== 'token');

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const c = cv.getContext('2d')!;
    const size = () => {
      const k = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, cv.clientWidth * cv.clientHeight)));
      const w = Math.max(1, Math.round(cv.clientWidth * k)), h = Math.max(1, Math.round(cv.clientHeight * k));
      if (cv.width !== w || cv.height !== h) ((cv.width = w), (cv.height = h));
    };
    size();
    const resized = new ResizeObserver(size);
    resized.observe(cv);
    let dirty: [number, number, number, number][] = [];
    const stop = animate(cv, 24, (t) => {
      const { glows, flies: { green, dots } } = live.current, q = cv.width / g.cols;
      c.setTransform(1, 0, 0, 1, 0, 0);
      for (const [x, y, w, h] of dirty) c.clearRect(x * q - 1, y * q - 1, w * q + 2, h * q + 2);
      dirty = [];
      c.setTransform(q, 0, 0, cv.height / g.rows, 0, 0);
      for (const l of glows) {
        if (l.type === 'token') continue;
        dirty.push([l.x - 1.6, l.y - 2.6, 3.6, 4.2]);
        drawGlow(c, l, t);
      }
      for (const d of dots) {
        const s = d.seed, on = Math.max(0, Math.sin(t * (0.5 + rnd(s) * 0.4) + s * 5)) ** 2;
        const x = d.x + Math.sin(t * 0.31 + s) * d.r + Math.sin(t * 0.83 + s * 2) * 0.2, y = d.y + Math.cos(t * 0.27 + s * 1.7) * d.r;
        // nur über der Wiese: nicht in Häuser, übers Wasser oder in den Nebel
        if (![[-0.25, 0], [0.25, 0], [0, -0.25], [0, 0.25]].every(([a, b]) => green.has(Math.floor(y + b) * g.cols + Math.floor(x + a)))) continue;
        dirty.push([x - 0.3, y - 0.3, 0.6, 0.6]);
        soft(c, x, y, 0.24, '214,255,120', on * 0.55);
        c.fillStyle = `rgba(246,255,190,${on})`;
        dot(c, x, y, 0.035);
      }
      cv.dataset.running = '1';
    });
    return () => (stop(), resized.disconnect());
  }, [any, g.cols, g.rows]);

  if (!any) return null;
  return <canvas ref={ref} className="pointer-events-none absolute" style={gridBoxStyle(g)} aria-hidden="true" data-testid="flame-layer" />;
}

const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => (c.beginPath(), c.arc(x, y, r, 0, 7), c.fill());
function soft(c: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, a: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${col},${a})`);
  g.addColorStop(1, `rgba(${col},0)`);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

function drawGlow(c: CanvasRenderingContext2D, l: MapGlow, t: number) {
  const seed = seedOf(l), spots = FLAMES[l.type], turn = (l.rot * Math.PI) / 2, cos = Math.cos(turn), sin = Math.sin(turn);
  // Kristalle, Portale, Laternen: nur ein atmender Schein
  if (!spots) return soft(c, l.x, l.y, 0.75, lightTint(l.type).join(','), 0.16 + Math.sin(t * 1.4 + seed) * 0.07);
  spots.forEach(([sx, sy, k], n) => {
    const x = l.x + sx * cos - sy * sin, y = l.y + sx * sin + sy * cos, s = seed + n * 5.1;
    soft(c, x, y, k * 0.75, '255,160,70', 0.2 + wave(t * 7, s) * 0.14);
    const sway = (wave(t * 4, s + 2) - 0.5) * 0.24 * k;
    for (const [col, m] of [['#e2541a', 1], ['#f79a28', 0.7], ['#ffeaa6', 0.4]] as const) {
      const h = 0.4 * k * m * (0.8 + wave(t * 9, s + m) * 0.55), w = 0.19 * k * m, by = y + 0.07 * k, tip = x + sway * (1.2 - m * 0.4);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(tip, by - h);
      c.bezierCurveTo(x + w * 1.1, by - h * 0.35, x + w, by + w * 0.8, x, by + w * 0.8);
      c.bezierCurveTo(x - w, by + w * 0.8, x - w * 1.1, by - h * 0.35, tip, by - h);
      c.fill();
    }
  });
  const big = l.type === 'bonfire' ? 1.5 : l.type === 'fire' ? 1 : 0.65;
  const cx = l.x + (spots[0] && l.type === 'kiln' ? -0.72 * sin : 0), cy = l.y;
  for (let n = 0; n < (SPARKS[l.type] ?? 0); n++) {
    const a = (t * (0.35 + (n % 3) * 0.12) + n * 0.37 + rnd(seed)) % 1;
    c.fillStyle = `rgba(255,${Math.round(190 - a * 90)},70,${(1 - a) * 0.9})`;
    dot(c, cx + Math.sin(n * 2.4 + a * 5) * 0.24 * (0.4 + a) * big, cy - a * 1.15 * big, 0.026 * (1 - a * 0.5));
  }
  for (let n = 0; n < (SMOKE[l.type] ?? 0); n++) {
    const a = (t * 0.16 + n / SMOKE[l.type]) % 1;
    soft(c, cx + a * 0.45 + Math.sin(a * 5 + n) * 0.1, cy - 0.3 - a * 1.6, 0.15 + a * 0.4, '190,180,175', 0.17 * Math.sin(a * Math.PI));
  }
}
