import { z } from 'zod';

/** Zeichnungen auf Karten: Striche mit Stift oder Pfeil, die alle live sehen. Punkte sind Anteile der Bildbreite und -höhe. */
export const DRAW_COLORS = ['red', 'blue', 'green', 'yellow', 'white', 'black'] as const;
export type DrawColor = (typeof DRAW_COLORS)[number];
/** Punkte je Strich; längere Striche dünnt `thinStroke` aus */
export const MAX_STROKE_POINTS = 500;
export const MAX_MAP_STROKES = 300;

const share = z.number().min(0).max(1);
export const mapStrokeSchema = z.object({
  /** vergibt der Browser, damit der fertige Strich den live gezeigten ersetzt */
  id: z.string().regex(/^[a-z0-9]{8,32}$/),
  color: z.enum(DRAW_COLORS),
  thick: z.boolean().default(false),
  /** Spitze am Ende */
  arrow: z.boolean().default(false),
  /** x und y abwechselnd */
  points: z.array(share).min(4).max(MAX_STROKE_POINTS * 2).refine((p) => p.length % 2 === 0, 'points must be pairs'),
});
export type MapStroke = z.output<typeof mapStrokeSchema>;
export type MapStrokeDto = MapStroke & { userId: string; by: string };

/** jeden zweiten Punkt weglassen, bis der Strich passt; Anfang und Ende bleiben */
export function thinStroke(points: number[], max = MAX_STROKE_POINTS): number[] {
  let p = points;
  while (p.length / 2 > max) {
    const last = p.length / 2 - 1;
    p = p.filter((_, n) => (n >> 1) % 2 === 0 || n >> 1 === last);
  }
  return p;
}
