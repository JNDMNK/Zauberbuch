import { z } from 'zod';
import type { MapGrid, MapTemplateDto, MapWall } from './maps';
import { TEMPLATE_SHAPES, templateCells, templateFrame } from './tactics';
import { blockerIndex, lineOfSight, toCell } from './vision';

/**
 * Zauberflächen, die bleiben: geteilte Schablonen mit Dauer in Runden, die auf Wunsch mit einer Figur wandern und die
 * Sicht nehmen. SRD 5.1: Nebelwolke und magische Dunkelheit sind „komplett verschleiert“. Niemand sieht hinein, hindurch
 * oder heraus, auch nicht mit Dunkelsicht; Dunkelheit löscht dazu gewöhnliche Lichtquellen in ihrer Fläche.
 */
export const ZONE_SIGHTS = ['clear', 'fog', 'dark'] as const;
export type ZoneSight = (typeof ZONE_SIGHTS)[number];
export const MAX_ZONES = 20;
export const MAX_ZONE_ROUNDS = 1000;

type P = { x: number; y: number };
const unit = z.number().min(0).max(1);
const rounds = z.number().int().min(1).max(MAX_ZONE_ROUNDS).nullable();
const follow = z.string().min(1).max(64).nullable();
const label = z.string().trim().max(60);

/** für alle sichtbare Zauber-Schablone (Ursprung/Ziel in Bildkoordinaten) */
export const mapTemplateShareSchema = z.object({
  shape: z.enum(TEMPLATE_SHAPES),
  size: z.number().min(1).max(100),
  ox: unit,
  oy: unit,
  tx: unit,
  ty: unit,
  label: label.default(''),
  /** verbleibende Runden, null = bis sie jemand entfernt */
  rounds: rounds.default(null),
  /** Kennung der Figur, mit der die Fläche wandert */
  follow: follow.default(null),
  sight: z.enum(ZONE_SIGHTS).default('clear'),
});
/** nur die genannten Felder ändern (bewusst ohne Vorgaben) */
export const mapTemplateEditSchema = z
  .object({ label: label.optional(), rounds: rounds.optional(), follow: follow.optional(), sight: z.enum(ZONE_SIGHTS).optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type MapTemplateEdit = z.infer<typeof mapTemplateEditSchema>;

export type ZoneShape = Pick<MapTemplateDto, 'shape' | 'size' | 'ox' | 'oy' | 'tx' | 'ty'>;
export const zoneCells = (g: MapGrid, zn: ZoneShape) => templateCells(g, zn.shape, { x: zn.ox, y: zn.oy }, { x: zn.tx, y: zn.ty }, zn.size);

/** Umriss als Vieleck in Rasterkoordinaten, Rundungen in kurzen Stücken; dieselbe Form wie `templatePath` */
export function zoneOutline(g: MapGrid, zn: ZoneShape): P[] {
  const { o, L, dx, dy, sx, sy } = templateFrame(g, { x: zn.ox, y: zn.oy }, { x: zn.tx, y: zn.ty }, zn.size);
  const arc = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, k) => from + ((to - from) * k) / n).map((a) => ({ x: o.x + Math.cos(a) * L, y: o.y + Math.sin(a) * L }));
  if (zn.shape === 'sphere') return arc(0, 2 * Math.PI, 40).slice(0, -1);
  if (zn.shape === 'cube') return [o, { x: o.x + sx * L, y: o.y }, { x: o.x + sx * L, y: o.y + sy * L }, { x: o.x, y: o.y + sy * L }];
  if (zn.shape === 'cone') {
    const a = Math.atan2(dy, dx), half = Math.atan(0.5);
    return [o, ...arc(a - half, a + half, 8)];
  }
  return [[-0.5, -0.5], [L - 0.5, -0.5], [L - 0.5, 0.5], [-0.5, 0.5]].map(([along, side]) => ({ x: o.x + dx * along - dy * side, y: o.y + dy * along + dx * side }));
}

/** Was den Blick nimmt: Felder in den Flächen und ihre Ränder als Sichthindernis */
export interface Veil {
  cells: Set<number>;
  walls: MapWall[];
}
export function veilOf(g: MapGrid, zones: ZoneShape[]): Veil | null {
  if (!zones.length) return null;
  const share = (p: P) => ({ x: g.gridX0 + p.x * g.cell, y: (g.gridY0 + p.y * g.cell) / g.aspect });
  const walls = zones.flatMap((zn, n) => {
    const pts = zoneOutline(g, zn).map(share);
    return pts.map((a, k): MapWall => {
      const b = pts[(k + 1) % pts.length];
      return { id: `zone-${n}-${k}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind: 'wall', open: false, locked: false, secret: false, gate: false };
    });
  });
  return { cells: new Set(zones.flatMap((zn) => [...zoneCells(g, zn)])), walls };
}
/** Feld eines Punkts (Bildanteile) liegt in der Fläche? */
export function inVeil(g: MapGrid, veil: Veil | null, p: P): boolean {
  if (!veil) return false;
  const c = toCell(g, p.x, p.y), i = Math.floor(c.x), j = Math.floor(c.y);
  return i >= 0 && j >= 0 && i < g.cols && j < g.rows && veil.cells.has(j * g.cols + i);
}
/** Nimmt Nebel oder Dunkelheit den Blick zwischen zwei Figuren? */
export const veiledBetween = (g: MapGrid, veil: Veil | null, a: P, b: P): boolean => !!veil && (inVeil(g, veil, a) || inVeil(g, veil, b) || !lineOfSight(blockerIndex(g, veil.walls), toCell(g, a.x, a.y), toCell(g, b.x, b.y)));

// ---------------------------------------------------------------- Vorgaben aus dem Zauber

/** Dauer in Runden (1 Minute = 10 Runden); ab einer Stunde, „sofort“ oder unbekannt: null */
export function spellRounds(...texts: (string | null | undefined)[]): number | null {
  for (const text of texts) {
    const m = /(\d+|eine?|one|a)\s*-?\s*(runden?|rounds?|minuten?|minutes?)/i.exec(text ?? '');
    if (!m) continue;
    const n = /^\d/.test(m[1]) ? Number(m[1]) : 1;
    return Math.min(MAX_ZONE_ROUNDS, /^min/i.test(m[2]) ? n * 10 : n) || null;
  }
  return null;
}
/** Nimmt der Zauber die Sicht? Nach Namen und Beschreibung (deutsch und englisch) */
export function spellSight(names: (string | null | undefined)[], descriptions: (string | null | undefined)[]): ZoneSight {
  if (names.some((n) => /^(magische )?(dunkelheit|darkness)$/i.test(n?.trim() ?? ''))) return 'dark';
  if (names.some((n) => /(nebelwolke|stinkende wolke|todeswolke|fog cloud|stinking cloud|cloudkill)/i.test(n ?? ''))) return 'fog';
  return descriptions.some((d) => /(heavily obscured|(komplett|stark|schwer|vollständig) verschleiert)/i.test(d ?? '')) ? 'fog' : 'clear';
}

// ---------------------------------------------------------------- Dauer im Kampf

/**
 * Zug weiter: Eine Runde vergeht, sobald die Reihe wieder bei dem ankommt, in dessen Zug die Fläche entstand
 * (`anchor`). Gibt es ihn im Kampf nicht (mehr), zählt der Beginn einer neuen Runde.
 */
export function roundPasses(anchor: string | null, order: Set<string>, passed: Set<string>, wrapped: boolean): boolean {
  return anchor && order.has(anchor) ? passed.has(anchor) : wrapped;
}
