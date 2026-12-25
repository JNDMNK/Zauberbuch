import { z } from 'zod';
import { cellAt, cellRect, gridOf, mapTokenSchema, monsterStatsSchema, sizeToCells, snapToGrid, type MapGrid, type MapToken } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { publishToStory } from './events';
import { updateExplored } from '../routes/maps';

const parseTokens = (raw: string): MapToken[] => {
  try {
    return z.array(mapTokenSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};

/** Freies Feld nahe der Kartenmitte (spiralförmig), damit neue Figuren nicht übereinander stehen */
export function freeSpot(g: MapGrid, taken: Set<string>, size: number, near?: { x: number; y: number }): { x: number; y: number } {
  const c = near ? cellAt(g, near.x, near.y) : null;
  const ci = c ? c.i : Math.floor(g.cols / 2);
  const cj = c ? c.j : Math.floor(g.rows / 2);
  const fits = (i: number, j: number) => {
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) if (i + a >= g.cols || j + b >= g.rows || i + a < 0 || j + b < 0 || taken.has(`${i + a},${j + b}`)) return false;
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
  return { x: 0.5, y: 0.5 };
}

/** belegte Felder einer Figur */
export function occupy(g: MapGrid, t: MapToken, taken: Set<string>) {
  const c = cellAt(g, t.x - ((t.size - 1) * g.cell) / 2, t.y - ((t.size - 1) * g.cell) / g.aspect / 2);
  if (!c) return;
  for (let a = 0; a < t.size; a++) for (let b = 0; b < t.size; b++) taken.add(`${c.i + a},${c.j + b}`);
}

/**
 * Figuren eines Kampfs auf der verknüpften Karte abgleichen: fehlende Teilnehmer bekommen eine Figur (Spieler blau,
 * Verbündete grün, Monster rot; Größe aus der Monster-Datenbank), Figuren entfernter Teilnehmer verschwinden.
 */
export async function syncEncounterTokens(encounterId: string) {
  const e = await prisma.encounter.findUnique({
    where: { id: encounterId },
    include: { map: true, combatants: { include: { character: { select: { id: true, name: true, data: true } }, template: { select: { stats: true } } }, orderBy: { createdAt: 'asc' } } },
  });
  if (!e?.map) return;
  const g = gridOf(e.map);
  const tokens = parseTokens(e.map.tokens);
  // Figuren gelöschter Teilnehmer entfernen (freie Figuren und Teilnehmer anderer Kämpfe bleiben)
  const referenced = tokens.map((t) => t.combatantId).filter((x): x is string => !!x);
  const existing = new Set((await prisma.combatant.findMany({ where: { id: { in: referenced } }, select: { id: true } })).map((c) => c.id));
  const kept = tokens.filter((t) => !t.combatantId || existing.has(t.combatantId));
  const taken = new Set<string>();
  for (const t of kept) occupy(g, t, taken);
  const have = new Set(kept.map((t) => t.combatantId).filter(Boolean));
  for (const c of e.combatants) {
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
    const pos = freeSpot(g, taken, size);
    kept.push({ id: `c${c.id}`, ...pos, label: (name || '—').slice(0, 40), color: c.kind === 'character' ? 'blue' : c.kind === 'ally' ? 'green' : 'red', characterId: c.kind === 'character' ? c.characterId : null, visible: true, size, combatantId: c.id, light: 0, darkvision: 0 });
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
  const kept = tokens.filter((t) => !t.combatantId || !ids.has(t.combatantId));
  if (kept.length === tokens.length) return;
  await prisma.storyMap.update({ where: { id: map.id }, data: { tokens: JSON.stringify(kept) } });
  publishToStory(map.storyId, { type: 'maps', storyId: map.storyId });
}
