import { z } from 'zod';
import { mapFoeSchema, type MapFoe, cellAt, cellRect, gridOf, hazardOfFloor, mapPlanSchema, mapStartSchema, mapTokenSchema, mapWallSchema, monsterStatsSchema, planRelief, reachableCells, sizeToCells, snapToGrid, LIQUIDS, type MapGrid, type MapPlan, type MapStart, type MapToken, type StartSide } from '@zauberbuch/shared';
import type { StoryMap } from '@prisma/client';
import { prisma } from './prisma';
import { badRequest } from './errors';
import { publishToStory } from './events';
import { companionSize, isCompanionToken, withSheetValues } from './companions';
import { updateExplored } from '../routes/maps';

const parseTokens = (raw: string): MapToken[] => {
  try {
    return z.array(mapTokenSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};

/** Freies Feld nahe der Kartenmitte (spiralförmig), damit neue Figuren nicht übereinander stehen */
export function freeSpot(g: MapGrid, taken: Set<string>, size: number, near?: { x: number; y: number }, ok?: (index: number) => boolean): { x: number; y: number } {
  const c = near ? cellAt(g, near.x, near.y) : null;
  const ci = c ? c.i : Math.floor(g.cols / 2);
  const cj = c ? c.j : Math.floor(g.rows / 2);
  const fits = (i: number, j: number) => {
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) if (i + a >= g.cols || j + b >= g.rows || i + a < 0 || j + b < 0 || taken.has(`${i + a},${j + b}`) || (ok && !ok((j + b) * g.cols + i + a))) return false;
    return true;
  };
  for (let r = 0; r < Math.max(g.cols, g.rows); r++)
    for (let di = -r; di <= r; di++)
      for (const dj of [-r, r, ...Array.from({ length: Math.max(0, 2 * r - 1) }, (_, k) => k - r + 1)]) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di;
        const j = cj + dj;
        if (!fits(i, j)) continue;
        for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) taken.add(`${i + a},${j + b}`);
        const tl = cellRect(g, i, j);
        const br = cellRect(g, i + size - 1, j + size - 1);
        return snapToGrid(g, (tl.x0 + br.x1) / 2, (tl.y0 + br.y1) / 2, size);
      }
  // nirgends guter Boden frei: dann irgendwo
  return ok ? freeSpot(g, taken, size, near) : { x: 0.5, y: 0.5 };
}

/** belegte Felder einer Figur */
export function occupy(g: MapGrid, t: MapToken, taken: Set<string>) {
  const c = cellAt(g, t.x - ((t.size - 1) * g.cell) / 2, t.y - ((t.size - 1) * g.cell) / g.aspect / 2);
  if (!c) return;
  for (let a = 0; a < t.size; a++) for (let b = 0; b < t.size; b++) taken.add(`${c.i + a},${c.j + b}`);
}

const list = <S extends z.ZodType>(raw: string, schema: S): z.output<S>[] => {
  try {
    return z.array(schema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};
export const startsOf = (m: Pick<StoryMap, 'starts'>): MapStart[] => list(m.starts, mapStartSchema);
export const foesOf = (m: Pick<StoryMap, 'foes'>): MapFoe[] => list(m.foes, mapFoeSchema);
/** Teilnehmer → Platz, an den der DM das Monster beim Bauen gestellt hat */
const foeSpots = (m: Pick<StoryMap, 'foes'>) => new Map(foesOf(m).flatMap((f) => (f.combatantId ? [[f.combatantId, { x: f.x, y: f.y }] as const] : [])));
/** Monster, deren Teilnehmer es nicht mehr gibt, warten wieder an ihrem Platz (Start zurückgenommen, laufender Kampf gelöscht) */
export async function freeFoes(mapIds: string[], combatantIds: string[]) {
  const gone = new Set(combatantIds);
  for (const m of await prisma.storyMap.findMany({ where: { id: { in: mapIds } }, select: { id: true, storyId: true, foes: true } })) {
    const foes = foesOf(m);
    if (!foes.some((f) => f.combatantId && gone.has(f.combatantId))) continue;
    await prisma.storyMap.update({ where: { id: m.id }, data: { foes: JSON.stringify(foes.map((f) => (f.combatantId && gone.has(f.combatantId) ? { ...f, combatantId: null } : f))) } });
    publishToStory(m.storyId, { type: 'maps', storyId: m.storyId });
  }
}
export const sideOf = (kind: string): StartSide => (kind === 'monster' ? 'foe' : 'party');
/** So weit (in Metern) reicht ein Startplatz, wenn mehr Figuren als Plätze da sind */
const START_REACH = 18;

/**
 * Aufstellung auf einer Karte: eine Figur je Startplatz ihrer Seite, weitere daneben im selben Raum (nicht hinter Mauern
 * oder geschlossenen Türen). Ohne Startplätze nahe der Kartenmitte. Fels, Wasser, Abgrund, Lava und Säure bleiben frei,
 * außer der DM hat den Startplatz selbst dorthin gelegt.
 */
function placer(m: StoryMap, taken: Set<string>) {
  const g = gridOf(m);
  let plan: MapPlan | null = null;
  try {
    plan = m.plan ? mapPlanSchema.parse(JSON.parse(m.plan)) : null;
  } catch {
    plan = null;
  }
  const dry = (n: number) => {
    const f = plan!.floor[n];
    return f !== '.' && f !== 'N' && !(LIQUIDS as readonly string[]).includes(f) && !hazardOfFloor(f);
  };
  const ok = plan ? dry : undefined;
  const walls = list(m.walls, mapWallSchema), relief = plan && planRelief(plan);
  const starts = startsOf(m).map((s) => ({ ...s, used: 0, cell: cellAt(g, s.x, s.y) }));
  const near = new Map<string, Map<number, number>>();
  const around = (s: MapStart) => {
    if (!near.has(s.id)) near.set(s.id, reachableCells(g, walls, { ...snapToGrid(g, s.x, s.y, 1), size: 1 }, START_REACH, ok, undefined, relief));
    return near.get(s.id)!;
  };
  const isFree = (i: number, j: number) => i >= 0 && j >= 0 && i < g.cols && j < g.rows && !taken.has(`${i},${j}`);
  /** at = Platz genau dieser Figur, Startplätze ihrer Seite zählen dann nicht */
  return (side: StartSide, size: number, at?: { x: number; y: number }): { x: number; y: number } => {
    let best: { score: number; i: number; j: number; start: (typeof starts)[number] } | null = null;
    const own = at && cellAt(g, at.x - ((size - 1) * g.cell) / 2, at.y - ((size - 1) * g.cell) / g.aspect / 2);
    const free = own && Array.from({ length: size * size }, (_, n) => isFree(own.i + (n % size), own.j + Math.floor(n / size))).every(Boolean);
    const mine = at ? [{ id: `at${at.x},${at.y}`, ...at, side, used: 0, cell: cellAt(g, at.x, at.y) }].filter((s) => s.cell) : starts.filter((s) => s.side === side && s.cell).sort((a, b) => a.used - b.used);
    // der Normalfall zuerst: ein freier Platz für eine Figur, die auf ein Feld passt
    const direct = size === 1 && !at ? mine.find((s) => isFree(s.cell!.i, s.cell!.j)) : undefined;
    if (free) best = { score: 0, ...own, start: mine[0] };
    else if (direct) best = { score: 0, ...direct.cell!, start: direct };
    else
      for (const s of mine) {
        const reach = around(s);
        for (const k of reach.keys()) {
          const i = k % g.cols, j = Math.floor(k / g.cols);
          let score = Infinity;
          for (let a = 0; a < size; a++)
            for (let b = 0; b < size; b++) {
              const d = isFree(i + a, j + b) ? reach.get((j + b) * g.cols + i + a) : undefined;
              score = d === undefined ? NaN : Math.min(score, d);
            }
          // bei gleichem Weg das Feld, das dem Startplatz am nächsten liegt
          score += Math.hypot(i + (size - 1) / 2 - s.cell!.i, j + (size - 1) / 2 - s.cell!.j) / 1000;
          if (score < (best?.score ?? Infinity)) best = { score, i, j, start: s };
        }
      }
    if (!best) return freeSpot(g, taken, size, mine[0], ok);
    best.start.used++;
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) taken.add(`${best.i + a},${best.j + b}`);
    const tl = cellRect(g, best.i, best.j), br = cellRect(g, best.i + size - 1, best.j + size - 1);
    return snapToGrid(g, (tl.x0 + br.x1) / 2, (tl.y0 + br.y1) / 2, size);
  };
}

/** Begleiter zuletzt: ihr Platz richtet sich nach dem ihres Charakters */
const companionsLast = <T extends { masterId: string | null }>(l: T[]) => [...l].sort((a, b) => Number(!!a.masterId) - Number(!!b.masterId));

/** Alle Figuren eines Kampfs auf die Startplätze ihrer Seite stellen; ohne Plätze bleibt eine Seite, wo sie ist */
export async function moveToStarts(encounterId: string) {
  await syncEncounterTokens(encounterId);
  const e = await prisma.encounter.findUnique({ where: { id: encounterId }, include: { map: true, combatants: { orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, characterId: true, masterId: true } } } });
  const sides = new Set(e?.map ? startsOf(e.map).map((s) => s.side) : []);
  const spots = e?.map ? foeSpots(e.map) : new Map<string, { x: number; y: number }>();
  if (!e?.map || (!sides.size && !e.combatants.some((c) => spots.has(c.id)))) throw badRequest('no_starts', 'The map has no start places');
  const g = gridOf(e.map);
  const tokens = parseTokens(e.map.tokens);
  const side = new Map(e.combatants.filter((c) => spots.has(c.id) || sides.has(sideOf(c.kind))).map((c) => [c.id, sideOf(c.kind)]));
  const taken = new Set<string>();
  for (const t of tokens) if (!side.has(t.combatantId ?? '')) occupy(g, t, taken);
  const place = placer(e.map, taken);
  const at = new Map<string, { x: number; y: number }>();
  for (const c of companionsLast(e.combatants)) {
    const t = side.has(c.id) && tokens.find((x) => x.combatantId === c.id);
    if (!t) continue;
    // Begleiter stehen bei ihrem Charakter
    const hero = c.masterId ? tokens.find((x) => x.characterId === c.masterId) : undefined;
    at.set(t.id, place(side.get(c.id)!, t.size, hero ? { x: hero.x, y: hero.y, ...at.get(hero.id) } : spots.get(c.id)));
  }
  await updateExplored(await prisma.storyMap.update({ where: { id: e.map.id }, data: { tokens: JSON.stringify(tokens.map((t) => ({ ...t, ...at.get(t.id) }))) } }));
  publishToStory(e.storyId, { type: 'maps', storyId: e.storyId });
}

/** Figur eines Teilnehmers, der den Kampf verlässt: Stand der Charakter schon vorher auf der Karte, bleibt er dort (eigens aufgestellte heißen „c“ + Teilnehmer) */
const released = (t: MapToken): MapToken[] => ((t.characterId || t.companion) && t.id !== `c${t.combatantId}` ? [{ ...t, combatantId: null }] : []);

/** Figuren zu verborgenen bzw. aufgedeckten Teilnehmern passend aus- oder einblenden */
export async function showTokens(encounterId: string, combatantIds: string[], visible: boolean) {
  const e = await prisma.encounter.findUnique({ where: { id: encounterId }, select: { storyId: true, map: { select: { id: true, tokens: true } } } });
  if (!e?.map || !combatantIds.length) return;
  const tokens = parseTokens(e.map.tokens);
  if (!tokens.some((t) => combatantIds.includes(t.combatantId ?? '') && t.visible !== visible)) return;
  await prisma.storyMap.update({ where: { id: e.map.id }, data: { tokens: JSON.stringify(tokens.map((t) => (combatantIds.includes(t.combatantId ?? '') ? { ...t, visible } : t))) } });
  publishToStory(e.storyId, { type: 'maps', storyId: e.storyId });
}

/**
 * Figuren eines Kampfs auf der verknüpften Karte abgleichen: fehlende Teilnehmer bekommen eine Figur (Spieler blau,
 * Verbündete grün, Monster rot; Größe aus der Monster-Datenbank) auf einem Startplatz ihrer Seite, Figuren entfernter
 * Teilnehmer verschwinden.
 */
export async function syncEncounterTokens(encounterId: string) {
  const e = await prisma.encounter.findUnique({
    where: { id: encounterId },
    include: { map: true, combatants: { include: { character: { select: { id: true, name: true, data: true } }, template: { select: { stats: true } }, master: { select: { data: true } } }, orderBy: { createdAt: 'asc' } } },
  });
  if (!e?.map) return;
  const combatants = companionsLast(e.combatants.map(withSheetValues));
  const g = gridOf(e.map);
  const tokens = parseTokens(e.map.tokens);
  // Figuren gelöschter Teilnehmer entfernen (freie Figuren und Teilnehmer anderer Kämpfe bleiben)
  const referenced = tokens.map((t) => t.combatantId).filter((x): x is string => !!x);
  const existing = new Set((await prisma.combatant.findMany({ where: { id: { in: referenced } }, select: { id: true } })).map((c) => c.id));
  const kept = tokens.flatMap((t) => (!t.combatantId || existing.has(t.combatantId) ? [t] : released(t)));
  // steht ein Charakter schon auf der Karte (erkundet, aus einem beendeten Kampf), kämpft er von dort aus weiter
  const busy = new Set((await prisma.combatant.findMany({ where: { id: { in: referenced }, encounter: { ended: false } }, select: { id: true } })).map((c) => c.id));
  const joined = new Set(kept.map((t) => t.combatantId));
  for (const c of combatants) {
    if ((!c.characterId && !c.masterId) || joined.has(c.id)) continue;
    const n = kept.findIndex((t) => (c.masterId ? isCompanionToken(t, c) : t.characterId === c.characterId) && (!t.combatantId || !busy.has(t.combatantId)));
    if (n >= 0) kept[n] = { ...kept[n], combatantId: c.id };
  }
  const taken = new Set<string>(), spots = foeSpots(e.map);
  for (const t of kept) occupy(g, t, taken);
  const place = placer(e.map, taken);
  const have = new Set(kept.map((t) => t.combatantId).filter(Boolean));
  for (const c of combatants) {
    if (have.has(c.id)) continue;
    let name = c.name;
    let size = 1;
    if (c.kind === 'character' && c.character) {
      try {
        name = (JSON.parse(c.character.data) as { identity?: { name?: string } }).identity?.name || c.character.name || name;
      } catch {
        name = c.character.name || name;
      }
    } else if (c.template) {
      try {
        size = sizeToCells(monsterStatsSchema.parse(JSON.parse(c.template.stats)).size);
      } catch {
        size = 1;
      }
    }
    if (c.masterId) size = companionSize(c.companion);
    // Begleiter stehen neben ihrem Charakter
    const hero = c.masterId ? kept.find((t) => t.characterId === c.masterId) : undefined;
    const pos = place(sideOf(c.kind), size, hero ? { x: hero.x, y: hero.y } : spots.get(c.id));
    kept.push({ id: `c${c.id}`, ...pos, label: (name || '—').slice(0, 40), color: c.kind === 'character' ? 'blue' : c.kind === 'ally' ? 'green' : 'red', characterId: c.kind === 'character' ? c.characterId : null, visible: !c.hidden, size, combatantId: c.id, npcId: null, light: 0, darkvision: 0, ...(c.masterId ? { companion: { characterId: c.masterId, rid: c.companionRid } } : {}) });
  }
  // automatischer Nebel: was die neuen Figuren sehen, ist gleich erkundet
  await updateExplored(await prisma.storyMap.update({ where: { id: e.map.id }, data: { tokens: JSON.stringify(kept) } }));
  publishToStory(e.storyId, { type: 'maps', storyId: e.storyId });
}

/** Figuren eines Kampfs von einer Karte entfernen (Kampf gelöscht oder mit einer anderen Karte verknüpft) */
export async function removeEncounterTokens(mapId: string, encounterId: string) {
  const [map, combatants] = await Promise.all([
    prisma.storyMap.findUnique({ where: { id: mapId }, select: { id: true, storyId: true, tokens: true } }),
    prisma.combatant.findMany({ where: { encounterId }, select: { id: true } }),
  ]);
  if (!map) return;
  const ids = new Set(combatants.map((c) => c.id));
  const tokens = parseTokens(map.tokens);
  if (!tokens.some((t) => t.combatantId && ids.has(t.combatantId))) return;
  const kept = tokens.flatMap((t) => (!t.combatantId || !ids.has(t.combatantId) ? [t] : released(t)));
  await prisma.storyMap.update({ where: { id: map.id }, data: { tokens: JSON.stringify(kept) } });
  publishToStory(map.storyId, { type: 'maps', storyId: map.storyId });
}
