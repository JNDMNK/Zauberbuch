import sharp from 'sharp';
import { LIGHT_PX, drawRoof, glowLamp, inPolygon, lightPolygons, lightSvg, roofArea, sightPath, type Building, type Daylight, type Lighting, type MapGlow, type MapGrid, type MapPlan, type MapWall, type Relief, type Roofed, type SightArea } from '@zauberbuch/shared';

/** Lichtstimmung und Dächer als Bilder; was Spieler nicht sehen dürfen, wird hier ausgeblendet (Regeln in shared/mood.ts) */

/** begrenzter Zwischenspeicher, das am längsten Unbenutzte fällt heraus */
export function remember<T>(max: number) {
  const store = new Map<string, T>();
  return (key: string, make: () => T): T => {
    const hit = store.has(key) ? store.get(key)! : make();
    store.delete(key);
    store.set(key, hit);
    if (store.size > max) store.delete(store.keys().next().value!);
    return hit;
  };
}

export interface ClosedRoof {
  building: Building;
  /** steht gerade jemand mit Blick darauf davor? sonst nur erinnert und abgedunkelt */
  now: boolean;
}

/** Sichtbereich als Inhalt einer SVG-Maske (weiß = zu sehen) */
const seenShape = (area: SightArea, id: string, fx: (x: number) => number, fy: (y: number) => number) =>
  `<clipPath id="${id}"><path d="${sightPath(area.lit, fx, fy)}"/></clipPath>|<path fill="#fff" d="${sightPath(area.near, fx, fy)}"/>${area.lit.length ? `<path fill="#fff" clip-path="url(#${id})" d="${sightPath(area.far, fx, fy)}"/>` : ''}`.split('|');

const roofs = remember<Promise<{ png: string; box: [number, number, number, number]; sides: [number, number, number, number][] }>>(16);

/**
 * Dächer über das fertige Spielerbild, in Bildpunkten. Wohin die Gruppe gerade sieht (durch ein Fenster), bleibt offen,
 * die Mauern selbst bleiben bedeckt.
 */
export async function roofOverlay(key: string, plan: MapPlan, walls: MapWall[], roofed: Roofed, list: ClosedRoof[], area: SightArea, w: number, h: number): Promise<Buffer | null> {
  if (!list.length) return null;
  const kx = w / plan.cols, ky = h / plan.rows, fx = (x: number) => x * kx, fy = (y: number) => y * ky;
  const drawn = await Promise.all(
    list.map(({ building }) =>
      roofs(`${key}:${building.cells[0]}`, async () => {
        const r = drawRoof(plan, roofed, building, walls);
        const png = await sharp(Buffer.from(r.data.buffer), { raw: { width: Math.round(r.w * r.px), height: Math.round(r.h * r.px), channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
        return { png: png.toString('base64'), box: [r.x, r.y, r.w, r.h], sides: r.sides };
      }),
    ),
  );
  const [clip, seen] = seenShape(area, 'lit', fx, fy);
  const parts = drawn.map(({ png, box: [x, y, bw, bh], sides }, n) => ({
    defs: `<mask id="m${n}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/><g filter="url(#neg)">${seen}</g><path fill="none" stroke="#fff" stroke-width="${0.42 * kx}" stroke-linecap="square" d="${sides.map(([a, b, c, d]) => `M${fx(a)} ${fy(b)}L${fx(c)} ${fy(d)}`).join('')}"/></mask>`,
    draw: `<g mask="url(#m${n})"><image x="${fx(x)}" y="${fy(y)}" width="${fx(bw)}" height="${fy(bh)}" preserveAspectRatio="none" ${list[n].now ? '' : 'filter="url(#dim)" '}xlink:href="data:image/png;base64,${png}"/></g>`,
  }));
  const tone = (k: number) => ['R', 'G', 'B'].map((c) => `<feFunc${c} type="linear" slope="${k}"/>`).join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><defs>${clip}<filter id="dim" color-interpolation-filters="sRGB"><feComponentTransfer>${tone(0.3)}</feComponentTransfer></filter><filter id="neg" color-interpolation-filters="sRGB"><feComponentTransfer>${tone(0)}</feComponentTransfer></filter>${parts.map((p) => p.defs).join('')}</defs>${parts.map((p) => p.draw).join('')}</svg>`,
  );
}

export interface LightInput {
  g: MapGrid;
  walls: MapWall[];
  lighting: Lighting;
  day: Daylight | null;
  glows: MapGlow[];
  relief: Relief | null;
  dm: boolean;
  /** Spieler: nur hier das echte Licht zeigen; sonst verriete das Bild Räume hinter dem Nebel */
  only: { cells: boolean[]; area?: SightArea } | null;
  roofed: Roofed | null;
  roofs: ClosedRoof[];
}
/** Erinnertes ist schon dunkel eingebrannt, dort gilt überall derselbe Ton */
const REMEMBERED: Record<Lighting, string> = { bright: '#fff', dim: '#b0b4d4', dark: '#9698b4' };

/** Lampen, deren Schein auf ein gerade sichtbares Feld fällt; andere schimmerten sonst am Mauerrand durch */
function reaching({ g, walls, glows, relief, only }: LightInput): MapGlow[] {
  const cells = only?.cells ?? [];
  const shapes = lightPolygons(g, walls, glows.map((l) => glowLamp(g, l)), relief);
  return glows.filter((l, n) => {
    if (l.r <= 0) return false;
    for (let j = Math.max(0, Math.floor(l.y - l.r)); j < Math.min(g.rows, l.y + l.r); j++)
      for (let i = Math.max(0, Math.floor(l.x - l.r)); i < Math.min(g.cols, l.x + l.r); i++) if (cells[j * g.cols + i] && inPolygon(shapes[n], { x: i + 0.5, y: j + 0.5 })) return true;
    return false;
  });
}

export async function lightImage(o: LightInput): Promise<Buffer> {
  const { g } = o, W = g.cols * LIGHT_PX, H = g.rows * LIGHT_PX, f = (v: number) => v * LIGHT_PX;
  const area = o.roofed ? o.roofs.flatMap((r) => roofArea(g, o.roofed!, r.building)) : [];
  const lit = await sharp(Buffer.from(lightSvg(g, o.walls, o.lighting, o.day, o.only ? reaching(o) : o.glows, o.relief, o.dm))).removeAlpha().blur(1.4).png().toBuffer();
  if (!o.only) return lit;
  const [clip, seen] =
    o.only.area
      ? seenShape(o.only.area, 'lit', f, f)
      : ['', `<path fill="#fff" d="${o.only.cells.map((v, n) => (v ? `M${f(n % g.cols)} ${f(Math.floor(n / g.cols))}h${LIGHT_PX}v${LIGHT_PX}h-${LIGHT_PX}z` : '')).join('')}"/>`];
  const sky = o.lighting === 'dark' ? '#4e5070' : o.lighting === 'dim' ? '#b0b4d4' : '#fff';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}"><defs>${clip}<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${seen}</mask></defs><rect width="${W}" height="${H}" fill="${REMEMBERED[o.lighting]}"/>${area.length ? `<path fill="${sky}" d="${sightPath(area, f, f)}"/>` : ''}<image width="${W}" height="${H}" mask="url(#m)" xlink:href="data:image/png;base64,${lit.toString('base64')}"/></svg>`;
  return sharp(Buffer.from(svg)).removeAlpha().png().toBuffer();
}
