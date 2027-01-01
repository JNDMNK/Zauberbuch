import type { MapStroke as Row } from '@prisma/client';
import { mapStrokeSchema, type MapStrokeDto } from '@zauberbuch/shared';
import { prisma } from './prisma';

const pointsOf = (r: Row): number[] => {
  try {
    return mapStrokeSchema.shape.points.safeParse(JSON.parse(r.points)).data ?? [];
  } catch {
    return [];
  }
};
export const strokeDto = (r: Row): MapStrokeDto => ({ id: r.id, color: r.color as MapStrokeDto['color'], thick: r.thick, arrow: r.arrow, points: pointsOf(r), userId: r.userId, by: r.username });

/** Zeichnungen auf einer Karte, älteste zuerst */
export const strokesOf = async (mapId: string) => (await prisma.mapStroke.findMany({ where: { mapId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(strokeDto).filter((s) => s.points.length);

/** Größe der Karte geändert: alle Punkte rücken mit */
export async function moveStrokes(mapId: string, move: (p: { x: number; y: number }) => { x: number; y: number }) {
  for (const s of await strokesOf(mapId)) {
    const points = s.points.flatMap((x, n) => {
      if (n % 2) return [];
      const p = move({ x, y: s.points[n + 1] });
      return [p.x, p.y];
    });
    await prisma.mapStroke.update({ where: { id: s.id }, data: { points: JSON.stringify(points) } });
  }
}
