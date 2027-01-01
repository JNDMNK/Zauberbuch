import type { MapGrid, MapWall } from './maps';
import { METERS_PER_CELL, blocksSight, blocksStep } from './maps';
import type { Daylight } from './daylight';
import { perHeight, sightWalls, tokenHeight, type Relief } from './relief';
import { blockerIndex, lineOfSight, toCell, type Lighting, type LightSource } from './vision';
import { tokenAnchor, tokenDistanceM } from './tactics';

/**
 * Sichtlinie und Deckung zwischen zwei Figuren (SRD 5.1). Der Angreifer wählt die günstigste Ecke seiner Felder; von
 * dort gehen vier Linien zu den Ecken eines Felds des Ziels: keine verdeckt = keine Deckung, ein bis zwei = halbe,
 * drei = Dreivierteldeckung, alle vier = volle Deckung. Andere Kreaturen geben höchstens halbe Deckung, ein Fenster
 * (Schießscharte) Dreivierteldeckung.
 */
export const COVER_LEVELS = ['none', 'half', 'threeQuarters', 'total'] as const;
export type Cover = (typeof COVER_LEVELS)[number];
/** Bonus auf RK und Geschicklichkeitsrettungswürfe (volle Deckung: nicht direkt anvisierbar) */
export const COVER_BONUS: Record<Cover, number | null> = { none: 0, half: 2, threeQuarters: 5, total: null };

type P = { x: number; y: number };
export type SightToken = P & { id: string; size?: number };

/** Ecken und Hindernisse etwas nach innen: Linien, die nur an einer Kante entlanglaufen, gelten als frei */
const INSET = 0.06;
const BODY = 0.15;

const cornersOf = (i: number, j: number): P[] => [
  { x: i + INSET, y: j + INSET },
  { x: i + 1 - INSET, y: j + INSET },
  { x: i + INSET, y: j + 1 - INSET },
  { x: i + 1 - INSET, y: j + 1 - INSET },
];
/** belegte Felder (auch über den Kartenrand hinaus, damit jede Figur mindestens ein Feld hat) */
function footprint(g: MapGrid, t: P & { size?: number }): { i: number; j: number }[] {
  const a = tokenAnchor(g, t);
  const s = t.size ?? 1;
  return Array.from({ length: s * s }, (_, k) => ({ i: a.i + (k % s), j: a.j + Math.floor(k / s) }));
}
/** Schneidet die Strecke das Innere des Rechtecks? */
function hitsBox(a: P, b: P, x0: number, y0: number, x1: number, y1: number) {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, x0, x1],
    [a.y, b.y - a.y, y0, y1],
  ] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const u = (lo - p) / d;
    const v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 - t0 > 1e-9;
}

export interface CoverResult {
  cover: Cover;
  /** woher die Deckung kommt */
  reason: 'wall' | 'window' | 'creature' | 'cliff' | null;
  /** Kennungen der Figuren, die im Weg stehen */
  creatures: string[];
}

/** Deckung, die `to` gegenüber `from` hat; `others` = mögliche Hindernisse (Figuren) */
export function coverBetween(g: MapGrid, walls: MapWall[], from: SightToken, to: SightToken, others: SightToken[] = [], relief: Relief | null = null): CoverResult {
  const height = tokenHeight(g, relief, from);
  // wer höher steht, ist von unten nicht zu sehen
  if (tokenHeight(g, relief, to) > height) return { cover: 'total', reason: 'cliff', creatures: [] };
  const solid = blockerIndex(g, sightWalls(g, walls, relief, height));
  const windows = blockerIndex(
    g,
    walls.filter((w) => blocksStep(w) && !blocksSight(w)).map((w) => ({ ...w, kind: 'wall' as const })),
  );
  const fromCells = footprint(g, from);
  const toCells = footprint(g, to);
  const taken = new Set([...fromCells, ...toCells].map((c) => `${c.i}:${c.j}`));
  const bodies = others
    .filter((o) => o.id !== from.id && o.id !== to.id)
    // wer auf demselben Feld steht (Reiter, Vertrauter …), ist kein Hindernis
    .filter((o) => !footprint(g, o).some((c) => taken.has(`${c.i}:${c.j}`)))
    .map((o) => ({ id: o.id, a: tokenAnchor(g, o), s: o.size ?? 1 }));

  let best: (CoverResult & { score: number }) | null = null;
  for (const fc of fromCells) {
    const centre = { x: fc.i + 0.5, y: fc.j + 0.5 };
    for (const start of cornersOf(fc.i, fc.j)) {
      // eine Mauer quer durchs eigene Feld: die Ecke dahinter steht nicht zur Wahl
      if (!lineOfSight(solid, centre, start)) continue;
      for (const tc of toCells) {
        let blocked = 0;
        let framed = 0;
        const inWay = new Set<string>();
        let crossed = 0;
        for (const end of cornersOf(tc.i, tc.j)) {
          if (!lineOfSight(solid, start, end)) {
            blocked++;
            continue;
          }
          if (!lineOfSight(windows, start, end)) framed++;
          const hit = bodies.filter((b) => hitsBox(start, end, b.a.i + BODY, b.a.j + BODY, b.a.i + b.s - BODY, b.a.j + b.s - BODY));
          if (hit.length) crossed++;
          hit.forEach((h) => inWay.add(h.id));
        }
        const open = 4 - blocked;
        let level = blocked === 0 ? 0 : blocked <= 2 ? 1 : blocked === 3 ? 2 : 3;
        let reason: CoverResult['reason'] = level ? 'wall' : null;
        if (open > 0 && framed === open && level < 2) ((level = 2), (reason = 'window'));
        if (crossed > 0 && level < 1) ((level = 1), (reason = 'creature'));
        const score = level * 100 + blocked * 10 + crossed;
        if (!best || score < best.score) best = { cover: COVER_LEVELS[level], reason, creatures: reason === 'creature' ? [...inWay] : [], score };
        if (score === 0) return { cover: 'none', reason: null, creatures: [] };
      }
    }
  }
  if (!best) return { cover: 'total', reason: 'wall', creatures: [] };
  return { cover: best.cover, reason: best.reason, creatures: best.creatures };
}

/** Helligkeit am Ort einer Figur: Kartenlicht bzw. Tageslicht im Raum, dazu Lichtquellen (hell bis r, dämmrig bis 2r) mit freier Linie */
export function lightAt(g: MapGrid, walls: MapWall[], lighting: Lighting, lights: LightSource[], p: P, day: Daylight | null = null, relief: Relief | null = null): Lighting {
  const c = toCell(g, p.x, p.y);
  let level: Lighting = day ? day.at(c) : lighting;
  if (level === 'bright') return 'bright';
  const idxAt = perHeight(g, walls, relief, (w) => blockerIndex(g, w));
  for (const l of lights) {
    if (l.bright <= 0) continue;
    const s = toCell(g, l.x, l.y);
    const d = Math.hypot(c.x - s.x, c.y - s.y) * METERS_PER_CELL;
    const half = METERS_PER_CELL / 2;
    if (d > l.bright * 2 + half || !lineOfSight(idxAt(s), s, c)) continue;
    if (d <= l.bright + half) return 'bright';
    level = 'dim';
  }
  return level;
}

/** Eine Richtung: sieht A das Ziel B, und welche Deckung hat B? */
export interface SightDirection extends CoverResult {
  /** null = nicht feststellbar (Spieler: Dunkelsicht einer fremden Figur ist unbekannt) */
  sees: boolean | null;
  /** warum nicht gesehen */
  blockedBy: 'cover' | 'dark' | 'zone' | null;
  light: Lighting;
}
export interface SightDto {
  fromId: string;
  toId: string;
  distanceM: number;
  forth: SightDirection;
  back: SightDirection;
}

export function sightBetween(g: MapGrid, walls: MapWall[], from: SightToken, to: SightToken, others: SightToken[], light: Lighting, darkvision: number | null, relief: Relief | null = null, veiled = false): SightDirection {
  const c = coverBetween(g, walls, from, to, others, relief);
  if (c.cover === 'total') return { ...c, sees: false, blockedBy: 'cover', light };
  if (veiled) return { ...c, sees: false, blockedBy: 'zone', light };
  if (light !== 'dark') return { ...c, sees: true, blockedBy: null, light };
  if (darkvision === null) return { ...c, sees: null, blockedBy: null, light };
  const sees = darkvision > 0 && tokenDistanceM(g, from, to) <= darkvision;
  return { ...c, sees, blockedBy: sees ? null : 'dark', light };
}
