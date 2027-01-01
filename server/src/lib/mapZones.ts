import { z } from 'zod';
import type { StoryMap } from '@prisma/client';
import { ZONE_SIGHTS, TEMPLATE_SHAPES, gridOf, mapTokenSchema, roundPasses, type MapTemplateDto, type MapToken } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { conflict } from './errors';
import { publishToStory } from './events';
import { updateExplored } from '../routes/maps';

/**
 * Geteilte Schablonen (StoryMap.templates), die bleiben: Dauer in Runden und Flächen, die mit einer Figur wandern.
 * Wandernde Flächen speichern den Platz ihrer Figur beim Anheften (fx, fy) und rücken beim Lesen um deren Weg nach. So
 * stimmt ihr Ort, egal wodurch sich die Figur bewegt. Steht die Figur nicht mehr auf der Karte, ruht die Fläche.
 */
const storedZoneSchema = z.object({
  id: z.string(),
  shape: z.enum(TEMPLATE_SHAPES),
  size: z.number(),
  ox: z.number(),
  oy: z.number(),
  tx: z.number(),
  ty: z.number(),
  label: z.string().default(''),
  by: z.string().default(''),
  byName: z.string().default(''),
  rounds: z.number().int().nullable().default(null),
  follow: z.string().nullable().default(null),
  sight: z.enum(ZONE_SIGHTS).catch('clear').default('clear'),
  fx: z.number().optional(),
  fy: z.number().optional(),
  /** Kampf und Teilnehmer, in dessen Zug die Fläche entstand: danach zählt die Dauer */
  encounterId: z.string().nullable().default(null),
  anchor: z.string().nullable().default(null),
});
export type StoredZone = z.output<typeof storedZoneSchema>;
type Carrier = Pick<MapToken, 'id' | 'x' | 'y'>;

export function storedZones(raw: string): StoredZone[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.flatMap((x) => storedZoneSchema.safeParse(x).data ?? []) : [];
  } catch {
    return [];
  }
}
const parseTokens = (raw: string): MapToken[] => {
  try {
    return z.array(mapTokenSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};

/** Flächen an ihrem jetzigen Ort; solche, deren Figur fehlt, fallen weg */
export function placedZones(list: StoredZone[], tokens: Carrier[]): StoredZone[] {
  return list.flatMap((zn) => {
    if (!zn.follow) return [zn];
    const t = tokens.find((x) => x.id === zn.follow);
    if (!t) return [];
    const dx = t.x - (zn.fx ?? t.x), dy = t.y - (zn.fy ?? t.y);
    return [{ ...zn, ox: zn.ox + dx, oy: zn.oy + dy, tx: zn.tx + dx, ty: zn.ty + dy, fx: t.x, fy: t.y }];
  });
}
/** an eine Figur heften; eine Kugel hat sie dabei in der Mitte */
export function attached<T extends Omit<StoredZone, 'fx' | 'fy'>>(zn: T, t: Carrier | null): T & { fx?: number; fy?: number } {
  if (!t) return { ...zn, follow: null, fx: undefined, fy: undefined };
  const centre = zn.shape === 'sphere' ? { ox: t.x, oy: t.y, tx: t.x, ty: t.y } : {};
  return { ...zn, ...centre, follow: t.id, fx: t.x, fy: t.y };
}
export const zoneDto = ({ fx: _x, fy: _y, encounterId: _e, anchor: _a, ...zn }: StoredZone): MapTemplateDto => zn;

/** Flächen ändern, ohne gleichzeitige Änderungen zu überschreiben; fn: null = nichts zu tun */
export async function changeZones(mapId: string, fn: (all: StoredZone[], tokens: MapToken[]) => StoredZone[] | null): Promise<StoryMap | null> {
  for (let n = 0; n < 10; n++) {
    const m = await prisma.storyMap.findUnique({ where: { id: mapId }, select: { templates: true, tokens: true } });
    const next = m && fn(storedZones(m.templates), parseTokens(m.tokens));
    if (!next) return null;
    if ((await prisma.storyMap.updateMany({ where: { id: mapId, templates: m.templates }, data: { templates: JSON.stringify(next) } })).count)
      // verzogener Nebel gibt den Blick frei: was die Gruppe jetzt sieht, ist erkundet
      return updateExplored(await prisma.storyMap.findUniqueOrThrow({ where: { id: mapId } }));
  }
  throw conflict('zones_busy', 'Templates changed at the same time');
}

/** In welchem Kampf und in wessen Zug entsteht die Fläche gerade? */
export async function zoneClock(mapId: string): Promise<Pick<StoredZone, 'encounterId' | 'anchor'>> {
  const e = await prisma.encounter.findFirst({ where: { mapId, ended: false }, orderBy: { updatedAt: 'desc' }, select: { id: true, turnCombatantId: true } });
  return { encounterId: e?.id ?? null, anchor: e?.turnCombatantId ?? null };
}

interface Fight {
  id: string;
  storyId: string;
  mapId: string | null;
}
/** Flächen mit Dauer, die zu diesem Kampf zählen: eigene und solche, deren Kampf hier nicht (mehr) läuft */
async function countedBy(e: Fight) {
  const others = new Set((await prisma.encounter.findMany({ where: { mapId: e.mapId, ended: false, id: { not: e.id } }, select: { id: true } })).map((x) => x.id));
  return (zn: StoredZone) => zn.rounds !== null && !(zn.encounterId && others.has(zn.encounterId));
}

export interface ExpiredZone {
  label: string;
  shape: StoredZone['shape'];
  /** wandert mit einer verborgenen Figur: geht nur den DM etwas an */
  secret: boolean;
}
/** Zug weitergeschaltet: Dauer verringern, Abgelaufenes entfernen */
export async function tickZones(e: Fight, order: Set<string>, passed: Set<string>, wrapped: boolean): Promise<ExpiredZone[]> {
  if (!e.mapId) return [];
  const mine = await countedBy(e);
  let over: ExpiredZone[] = [];
  const changed = await changeZones(e.mapId, (all, tokens) => {
    over = [];
    if (!all.some((zn) => mine(zn) && roundPasses(zn.anchor, order, passed, wrapped))) return null;
    return all.flatMap((zn) => {
      if (!mine(zn) || !roundPasses(zn.anchor, order, passed, wrapped)) return [zn];
      if (zn.rounds! > 1) return [{ ...zn, rounds: zn.rounds! - 1, encounterId: e.id }];
      const carrier = zn.follow ? tokens.find((t) => t.id === zn.follow) : undefined;
      if (!zn.follow || carrier) over.push({ label: zn.label, shape: zn.shape, secret: !!carrier && !carrier.visible });
      return [];
    });
  });
  if (changed) publishToStory(e.storyId, { type: 'maps', storyId: e.storyId });
  return over;
}
/** Kampf beendet: Was nur einige Runden dauern sollte, ist vorbei */
export async function endZones(e: Fight) {
  if (!e.mapId) return;
  const mine = await countedBy(e);
  const changed = await changeZones(e.mapId, (all) => (all.some(mine) ? all.filter((zn) => !mine(zn)) : null));
  if (changed) publishToStory(e.storyId, { type: 'maps', storyId: e.storyId });
}

/** Kampfaktion zurücknehmen: abgelaufene Flächen kommen wieder, abgezählte Runden zurück; später Geändertes bleibt */
export async function revertZones(storyId: string, mapId: string, before: StoredZone[], after: StoredZone[]) {
  const changed = await changeZones(mapId, (now) => {
    const was = new Map(before.map((zn) => [zn.id, zn])), then = new Map(after.map((zn) => [zn.id, zn]));
    const back = before.filter((zn) => !then.has(zn.id) && !now.some((x) => x.id === zn.id));
    const kept = now.map((zn) => {
      const b = was.get(zn.id), a = then.get(zn.id);
      return b && a && b.rounds !== a.rounds && zn.rounds === a.rounds ? { ...zn, rounds: b.rounds } : zn;
    });
    return back.length || kept.some((zn, n) => zn !== now[n]) ? [...kept, ...back] : null;
  });
  if (changed) publishToStory(storyId, { type: 'maps', storyId });
}

type Spot = Pick<StoryMap, 'cols' | 'rows' | 'gridX0' | 'gridY0' | 'cell' | 'aspect'>;
/** Reise auf eine andere Karte: Flächen reisender Figuren kommen mit, in gleicher Lage zur Figur und in gleicher Größe */
export function travellingZones(from: Spot, to: Spot, zones: StoredZone[], arrived: Carrier[]): StoredZone[] {
  const a = gridOf(from), b = gridOf(to);
  return zones.flatMap((zn) => {
    const t = arrived.find((x) => x.id === zn.follow);
    if (!t) return [];
    const x = (v: number) => t.x + ((v - zn.fx!) / a.cell) * b.cell;
    const y = (v: number) => t.y + (((v - zn.fy!) * a.aspect) / a.cell) * (b.cell / b.aspect);
    return [{ ...zn, ox: x(zn.ox), oy: y(zn.oy), tx: x(zn.tx), ty: y(zn.ty), fx: t.x, fy: t.y }];
  });
}
