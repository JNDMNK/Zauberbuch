import type { Journey } from '@prisma/client';
import { mapJourney, routeSchema, type JourneyDay, type RoutePoint, type StoryMapDto } from '@zauberbuch/shared';
import { prisma } from './prisma';

/** Gespeicherte Reisen lesen und ihren Weg auf die Karte bringen (Karten, Tisch-Anzeige, Reise-Modus) */
const json = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const daysOf = (j: Pick<Journey, 'days'>): JourneyDay[] => {
  const v = json(j.days);
  return Array.isArray(v) ? v : [];
};

export const routeOf = (j: Pick<Journey, 'route'>): RoutePoint[] => routeSchema.safeParse(json(j.route)).data ?? [];

/** Laufende Reise auf der Karte ergänzen; Spieler und Tisch-Anzeige: nur öffentliche und höchstens so weit, wie der DM zeigt */
export async function withJourney(dto: StoryMapDto, dm: boolean): Promise<StoryMapDto> {
  const j = await prisma.journey.findFirst({ where: { mapId: dto.id, active: true, ...(dm ? {} : { public: true }) } });
  return j ? { ...dto, journey: mapJourney({ ...j, kmPerDay: daysOf(j).map((d) => d.km), route: routeOf(j) }, dto.aspect, dm || j.routeAhead) } : dto;
}

/** Karte vergrößert oder zugeschnitten: eingezeichnete Wege rücken mit */
export async function moveRoutes(mapId: string, pull: (l: RoutePoint[]) => RoutePoint[]) {
  for (const j of await prisma.journey.findMany({ where: { mapId }, select: { id: true, route: true } })) await prisma.journey.update({ where: { id: j.id }, data: { route: JSON.stringify(pull(routeOf(j))) } });
}
