import { z } from 'zod';
import { abilityModifier, proficiencyBonus, type CharacterSheet } from './character';
import { blocksStep, doorLockSchema, type MapGrid, type MapToken, type MapWall } from './maps';
import { patchSchema } from './patch';
import { tokenAnchor } from './tactics';
import { blockerIndex, lineOfSight } from './vision';

/**
 * Schlüssel und Schlösser: Der DM legt Schlüssel an und ordnet sie Türen zu. Im Bogen, in Truhen und in der Gruppenkasse
 * ist ein Schlüssel ein Gegenstand mit `keyId`; nur diese Kennung zählt, nicht der Name. Ohne Schlüssel lässt sich ein
 * Schloss knacken, wenn es einen SG hat.
 */
export const MAX_KEYS = 300;
export const doorKeyInputSchema = z.object({ name: z.string().trim().min(1).max(120) });
export const doorKeyGiveSchema = z.object({ characterIds: z.array(z.string().min(1).max(64)).min(1).max(50) });

/** Verwaltung durch den DM: wohin der Schlüssel gehört und wo er gerade steckt */
export interface DoorKeyDto {
  id: string;
  name: string;
  /** Türen je Karte, in deren Schloss er passt */
  doors: { mapId: string; map: string; count: number }[];
  holders: { id: string; name: string }[];
  /** Behälter, in denen er liegt */
  chests: { map: string; name: string }[];
  inStash: boolean;
}

/** DM: Schloss einer Tür einstellen; reset erlaubt allen einen neuen Versuch */
export const doorLockUpdateSchema = patchSchema(doorLockSchema.omit({ tried: true })).extend({ reset: z.boolean().optional() });
export type DoorLockUpdate = z.input<typeof doorLockUpdateSchema>;

/** Spieler: aufschließen oder knacken; mit `total` gilt der selbst gewürfelte Wert */
export const doorUnlockSchema = z.object({ characterId: z.string().min(1).max(64), how: z.enum(['key', 'pick']), total: z.number().int().min(-20).max(99).optional() });
export type DoorUnlockInput = z.input<typeof doorUnlockSchema>;

/** was ein Spieler an einer verschlossenen Tür tun kann; weder der SG noch der gesuchte Schlüssel stehen darin */
export interface DoorLockViewDto {
  /** das Schloss lässt sich überhaupt knacken */
  pickable: boolean;
  /** eigene Charaktere auf der Karte */
  characters: { id: string; name: string; near: boolean; key: boolean; tool: boolean; bonus: number; tried: boolean }[];
}
export interface DoorUnlockResult {
  success: boolean;
  roll: number | null;
  bonus: number | null;
  total: number | null;
}

const TOOL = /diebeswerkzeug|thieves.{0,2}\s*tools/i;
/** Schlösser knacken: Geschicklichkeit, mit Übung im Diebeswerkzeug plus Übungsbonus (Expertise doppelt) */
export function lockpicking(sheet: CharacterSheet): { tool: boolean; bonus: number } {
  const trained = sheet.proficiencies.tools.split(/[\n,;]/).filter((x) => TOOL.test(x));
  const level = trained.some((x) => /expertise/i.test(x)) ? 2 : trained.length ? 1 : 0;
  // wer geübt ist, hat sein Werkzeug dabei, auch wenn es nicht im Inventar steht
  const tool = level > 0 || [...sheet.inventory, ...sheet.extraEquipment].some((i) => TOOL.test(i.name) && i.qty > 0);
  return { tool, bonus: abilityModifier(sheet.abilities.dex) + level * proficiencyBonus(sheet) };
}
export const holdsKey = (sheet: Pick<CharacterSheet, 'inventory' | 'extraEquipment'>, keyId: string) => [...sheet.inventory, ...sheet.extraEquipment].some((i) => i.keyId === keyId && i.qty > 0);

/** Steht die Figur an der Tür? Direkt davor oder schräg daneben, ohne Mauer dazwischen; bei breiten Türen zählt die ganze Breite */
export function atDoor(g: MapGrid, walls: MapWall[], token: Pick<MapToken, 'x' | 'y' | 'size'>, door: MapWall): boolean {
  const cell = (x: number, y: number) => ({ x: (x - g.gridX0) / g.cell, y: (y * g.aspect - g.gridY0) / g.cell });
  const a = cell(door.x1, door.y1), b = cell(door.x2, door.y2);
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  // blockerIndex lässt durch, was die Sicht frei lässt: Fenster und Gitter halten hier trotzdem auf
  const idx = blockerIndex(g, walls.filter((w) => w.id !== door.id && blocksStep(w)).map((w) => ({ ...w, kind: 'wall' as const })));
  const t = tokenAnchor(g, token), n = token.size ?? 1, inset = Math.min(0.3, len / 2);
  for (let j = t.j; j < t.j + n; j++)
    for (let i = t.i; i < t.i + n; i++) {
      const c = { x: i + 0.5, y: j + 0.5 };
      const along = ((c.x - a.x) * dx + (c.y - a.y) * dy) / len, off = ((c.x - a.x) * -dy + (c.y - a.y) * dx) / len;
      if (Math.hypot(along - Math.max(0, Math.min(len, along)), off) > 1) continue;
      // Punkt knapp vor der Tür, auf der Seite der Figur
      const s = Math.max(inset, Math.min(len - inset, along)), h = Math.sign(off) * 0.1;
      if (lineOfSight(idx, c, { x: a.x + (dx * s - dy * h) / len, y: a.y + (dy * s + dx * h) / len })) return true;
    }
  return false;
}
