import { THINGS, allNooks, cliffAt, derivePlan, floorAt, floorAtPoint, halfCell, isThingType, lightPolygons, planGrid, planRelief, sightPath, sizeOf, thingInfo, ownIdOf, type Floor, type MapPlan, type OwnThing, type Thing, type WallStyle } from '@zauberbuch/shared';
import { S, canvas, nookPath, rng, type Ctx } from './sketch';
import { DRAW } from './things';
import { SOFT, isWet, tile } from './tiles';
import { contact, ground, sunShadows } from './ground';
import { drawRelief } from './relief';
import { drawStyle, shadowed, walls } from './walls';
import { drawOwn } from './own';

/** Zeichnet einen Bauplan. Alle Böden und Objekte entstehen hier im Code, es werden keine fremden Grafiken benutzt. */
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
  // runde Ecken: im Zwickel liegt der Boden von der anderen Seite
  for (const { arc, floor } of allNooks(p)) {
    c.fillStyle = patOf(floor);
    c.fill(nookPath(arc));
  }
  const blob = (a: Floor, b: Floor, key: string, x: number, y: number, dx: number, dy: number, seed: number) => {
    // an gerundeten Bergen endet der Boden sauber an der Felskante
    if (p.edges[key] || (p.rounds && !isWet(a) && !isWet(b) && cliffAt(p, key))) return;
    const pa = SOFT[a], pb = SOFT[b];
    if (!pa || !pb || a === b || pa === pb) return;
    const [top, low, dir] = pa > pb ? ([a, b, 1] as const) : ([b, a, -1] as const);
    // Wasser an tiefem Wasser geht ohne Uferlinie ineinander über
    const wet = isWet(low) && !(low === 'O' && top === 'o');
    const i = Math.round(x / S), j = Math.round(y / S);
    for (const pass of wet ? [0, 1] : [1]) {
      const r = rng(seed);
      c.fillStyle = pass ? patOf(top) : low === 'o' || low === 'O' ? 'rgba(214,232,226,.5)' : low === 'f' ? 'rgba(214,255,120,.55)' : 'rgba(40,16,10,.7)';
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
  c.strokeStyle = 'rgba(20,16,14,.6)';
  c.lineWidth = 6;
  c.lineCap = 'square';
  c.beginPath();
  for (const { v, i, j, a, b } of pairs) {
    if (isWet(a) === isWet(b) || SOFT[isWet(a) ? b : a]) continue;
    c.moveTo(i * S, j * S);
    c.lineTo((i + (v ? 0 : 1)) * S, (j + (v ? 1 : 0)) * S);
  }
  c.stroke();
  for (const { v, i, j, a, b } of pairs) blob(a, b, `${v ? 'v' : 'h'}${i},${j}`, i * S, j * S, v ? 0 : 1, v ? 1 : 0, v ? i * 7919 + j * 31 : i * 104729 + j * 17);
}

type Owned = Pick<MapPlan, 'own'>;
const defOf = (p: Owned, type: string): OwnThing | undefined => p.own[ownIdOf(type) ?? ''];

export function drawThing(c: Ctx, p: Owned, t: Pick<Thing, 'type' | 'i' | 'j' | 'rot'>, scale = 1) {
  const s = sizeOf(p, t);
  const info = thingInfo(p, t.type);
  const L = spriteFor(p, t.type);
  if (!L) return;
  c.save();
  c.translate((t.i + s.w / 2) * S, (t.j + s.h / 2) * S);
  c.rotate((t.rot * Math.PI) / 2);
  const draw = () => c.drawImage(L, -L.width / 4, -L.height / 4, L.width / 2, L.height / 2);
  // Schatten einmal für die ganze Form, nicht für jeden Strich
  if (info.flat || info.light) draw();
  else shadowed(c, 7 * scale, 4 * scale, 6 * scale, 0.55, draw);
  c.restore();
}
/** fertig gezeichnete Objekte in doppelter Auflösung */
const sprites = new Map<string, HTMLCanvasElement>();
const ownSprites = new WeakMap<OwnThing, HTMLCanvasElement>();
function spriteFor(p: Owned, type: string): HTMLCanvasElement | null {
  const def = defOf(p, type);
  const known = def ? ownSprites.get(def) : sprites.get(type);
  if (known) return known;
  if (!def && !isThingType(type)) return null;
  const { w, h, light } = thingInfo(p, type);
  // Lichtschein reicht über das Objekt hinaus
  const m = light ? 2 * S : 24;
  const cv = canvas((w * S + m) * 2, (h * S + m) * 2);
  const c = cv.getContext('2d')!;
  c.scale(2, 2);
  c.translate((w * S + m) / 2, (h * S + m) / 2);
  if (def) drawOwn(c, def);
  else if (isThingType(type)) DRAW[type](c, w * S, h * S);
  if (def) ownSprites.set(def, cv);
  else sprites.set(type, cv);
  return cv;
}

/** trägt das Objekt einen gemalten Lichtschein? */
const shines = (p: Owned, type: string) => !!thingInfo(p, type).light || !!defOf(p, type)?.parts.some((x) => x.thing && 'light' in THINGS[x.thing]);

/** ganze Karte zeichnen; px = Pixel je Feld */
export function renderPlan(p: MapPlan, px: number, target?: HTMLCanvasElement, grid = false): HTMLCanvasElement {
  const cv = target ?? canvas(1, 1);
  const W = Math.round(p.cols * px), H = Math.round(p.rows * px);
  if (cv.width !== W || cv.height !== H) ((cv.width = W), (cv.height = H));
  const c = cv.getContext('2d')!;
  const k = px / S;
  c.setTransform(k, 0, 0, k, 0, 0);
  const solid = derivePlan(p).walls;
  floors(c, p);
  ground(c, p);
  drawRelief(c, p, k);
  contact(c, p, solid);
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
  // gemalter Schein endet an Mauern: Leuchtendes nur dort zeichnen, wohin sein Licht fällt (und im eigenen Feld)
  const g = planGrid(p);
  const lamps = p.things.filter((t) => shines(p, t.type));
  const centre = (t: Thing) => { const s = sizeOf(p, t); return { x: (t.i + s.w / 2) / p.cols, y: (t.j + s.h / 2) / p.rows, radius: 1.5 + Math.max(s.w, s.h) / 2 }; };
  const shapes = lamps.length ? lightPolygons(g, solid, lamps.map(centre), planRelief(p)) : [];
  const falls = new Map(lamps.map((t, n) => [t, shapes[n]]));
  const place = (t: Thing) => {
    const shape = falls.get(t);
    if (!shape) return drawThing(c, p, t, k);
    const s = sizeOf(p, t), clip = new Path2D(sightPath([shape], (x) => x * S, (y) => y * S));
    clip.rect(t.i * S, t.j * S, s.w * S, s.h * S);
    c.save();
    c.clip(clip);
    drawThing(c, p, t, k);
    c.restore();
  };
  for (const t of p.things) if (thingInfo(p, t.type).flat) place(t);
  sunShadows(c, p, solid);
  walls(c, p, k);
  const tall = (t: Thing) => (thingInfo(p, t.type).tall ? 1 : 0);
  for (const t of [...p.things].sort((a, b) => tall(a) - tall(b))) if (!thingInfo(p, t.type).flat) place(t);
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
export function thingSwatch(p: Owned, type: string, cv: HTMLCanvasElement) {
  const c = cv.getContext('2d')!;
  const { w, h } = thingInfo(p, type);
  const k = Math.min(cv.width / (w * S + 6), cv.height / (h * S + 6));
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(k, 0, 0, k, (cv.width - w * S * k) / 2, (cv.height - h * S * k) / 2);
  drawThing(c, p, { type, i: 0, j: 0, rot: 0 }, k);
}
/** kurzes Mauerstück auf hellem Grund */
export function wallSwatch(style: WallStyle, cv: HTMLCanvasElement) {
  const c = cv.getContext('2d')!;
  const k = cv.width / 88;
  c.scale(k, k);
  c.fillStyle = '#b9a27c';
  c.fillRect(0, 0, 88, 88);
  drawStyle(c, style, [{ x: -30, y: 44, angle: 0, len: 148 }], k);
}
