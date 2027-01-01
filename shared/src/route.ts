import { z } from 'zod';

/**
 * Reiseroute auf einer Karte: Der DM zeichnet den Weg einer Reise ein (Punkte als Anteil des Bildes). Wo die Gruppe steht,
 * folgt aus der zurückgelegten Strecke: nach der halben Strecke steht sie auf der Hälfte des gezeichneten Wegs.
 */
export const MAX_ROUTE_POINTS = 300;
export const routePointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type RoutePoint = z.infer<typeof routePointSchema>;
/** leer oder mindestens Start und Ziel */
export const routeSchema = z.array(routePointSchema).max(MAX_ROUTE_POINTS).refine((l) => l.length !== 1, { message: 'A route needs at least two points' });

/** Reise, wie sie auf der Karte erscheint (MapViewer, Tisch-Anzeige) */
export interface MapJourneyDto {
  id: string;
  name: string;
  from: string;
  to: string;
  distance: number;
  travelled: number;
  days: number;
  /** zurückgelegter Weg, endet am Standort der Gruppe */
  done: RoutePoint[];
  /** Weg bis zum Ziel ab dem Standort; leer, wenn angekommen oder wenn Spieler ihn nicht sehen sollen */
  ahead: RoutePoint[];
  /** Nachtlager: Standort am Ende jedes Reisetags (ohne den letzten, dort steht die Gruppe) */
  camps: RoutePoint[];
}

const gap = (a: RoutePoint, b: RoutePoint, aspect: number) => Math.hypot(b.x - a.x, (b.y - a.y) * aspect);

/** Länge in Bildbreiten (aspect = Höhe zu Breite des Bildes) */
export const routeLength = (l: RoutePoint[], aspect: number) => l.slice(1).reduce((n, p, i) => n + gap(l[i], p, aspect), 0);

/** Weg nach einer Länge teilen: beide Teile enthalten die Trennstelle */
export function splitRoute(l: RoutePoint[], aspect: number, length: number): { done: RoutePoint[]; ahead: RoutePoint[] } {
  if (!l.length) return { done: [], ahead: [] };
  let rest = Math.max(0, length);
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], d = gap(a, b, aspect);
    if (rest < d) {
      const at = { x: a.x + ((b.x - a.x) * rest) / d, y: a.y + ((b.y - a.y) * rest) / d };
      return { done: rest > 0 ? [...l.slice(0, i), at] : l.slice(0, i), ahead: [at, ...l.slice(i)] };
    }
    rest -= d;
  }
  return { done: l, ahead: [] };
}

/** Standort nach einem Anteil (0 bis 1) des Wegs */
export const routeAt = (l: RoutePoint[], aspect: number, share: number): RoutePoint => splitRoute(l, aspect, routeLength(l, aspect) * Math.min(1, share)).done.at(-1)!;

/** Freihand gezeichnete Linie ausdünnen (Douglas-Peucker), damit sie sich danach noch bearbeiten lässt */
export function simplifyRoute(l: RoutePoint[], aspect: number, tolerance: number): RoutePoint[] {
  if (l.length < 3) return l;
  const a = l[0], b = l[l.length - 1], len = gap(a, b, aspect);
  let far = 0, max = 0;
  for (let i = 1; i < l.length - 1; i++) {
    const p = l[i];
    const d = len ? Math.abs((b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)) * aspect / len : gap(a, p, aspect);
    if (d > max) ((max = d), (far = i));
  }
  if (max <= tolerance) return [a, b];
  return [...simplifyRoute(l.slice(0, far + 1), aspect, tolerance).slice(0, -1), ...simplifyRoute(l.slice(far), aspect, tolerance)];
}

/** Reise für die Karte aufbereiten; null ohne gezeichneten Weg */
export function mapJourney(j: { id: string; name: string; from: string; to: string; distance: number; travelled: number; kmPerDay: number[]; route: RoutePoint[] }, aspect: number, showAhead: boolean): MapJourneyDto | null {
  if (j.route.length < 2) return null;
  const share = Math.min(1, j.travelled / j.distance);
  const { done, ahead } = splitRoute(j.route, aspect, share >= 1 ? Infinity : routeLength(j.route, aspect) * share);
  let km = 0;
  const camps = j.kmPerDay.slice(0, -1).map((d) => routeAt(j.route, aspect, (km += d) / j.distance));
  return { id: j.id, name: j.name, from: j.from, to: j.to, distance: j.distance, travelled: j.travelled, days: j.kmPerDay.length, done, ahead: showAhead ? ahead : [], camps };
}
