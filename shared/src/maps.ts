import { z } from 'zod';

/**
 * Karten je Geschichte: Bild (aus den DM-Notizen hochgeladen), Markierungen und Nebel des Krieges als Raster
 * (cols × rows Zellen, aufgedeckt = 1). Spieler erhalten ein Bild mit eingebranntem Nebel. Dazu Spielfiguren und Pings.
 */
export const MAP_COLORS = ['red', 'blue', 'green', 'amber', 'purple', 'black'] as const;

export const mapMarkerSchema = z.object({
  id: z.string().min(1).max(40),
  /** Position relativ zur Bildgröße (0–1) */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().trim().max(80),
  color: z.enum(MAP_COLORS).default('red'),
  /** für Spieler sichtbar */
  visible: z.boolean().default(true),
  /** nur für den DM */
  note: z.string().max(1000).default(''),
});
export type MapMarker = z.output<typeof mapMarkerSchema>;

/** Spielfigur: Charakter der Gruppe (Besitzer darf sie bewegen) oder freie Figur (Monster, NSC) */
export const mapTokenSchema = z.object({
  id: z.string().min(1).max(40),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().trim().min(1).max(40),
  color: z.enum(MAP_COLORS).default('blue'),
  characterId: z.string().min(1).max(64).nullable().default(null),
  /** für Spieler sichtbar */
  visible: z.boolean().default(true),
});
export type MapToken = z.output<typeof mapTokenSchema>;
export const mapTokenMoveSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const mapPingSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

export const mapCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  imageUrl: z.string().regex(/^\/api\/dm-notes\/images\/[a-z0-9]{10,40}$/),
  cols: z.number().int().min(4).max(80),
  rows: z.number().int().min(4).max(120),
});

export const mapUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    shown: z.boolean().optional(),
    fogEnabled: z.boolean().optional(),
    markers: z.array(mapMarkerSchema).max(200).optional(),
    tokens: z.array(mapTokenSchema).max(100).optional(),
    /** Nebel: aufgedeckte Zellen als Base64-Bitfolge */
    fog: z.string().max(4000).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export interface StoryMapDto {
  id: string;
  name: string;
  imageUrl: string;
  cols: number;
  rows: number;
  /** für Spieler freigegeben */
  shown: boolean;
  fogEnabled: boolean;
  fog: string;
  markers: MapMarker[];
  /** mine = gehört einem eigenen Charakter (darf bewegt werden) */
  tokens: (MapToken & { mine: boolean })[];
  updatedAt: string;
}

/** Zellen (true = aufgedeckt) ↔ Base64-Bitfolge */
export function encodeFog(cells: boolean[]): string {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  cells.forEach((v, i) => {
    if (v) bytes[i >> 3] |= 1 << (i & 7);
  });
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
}

export function decodeFog(fog: string, count: number): boolean[] {
  let bin = '';
  try {
    bin = typeof atob === 'function' ? atob(fog) : Buffer.from(fog, 'base64').toString('binary');
  } catch {
    bin = '';
  }
  return Array.from({ length: count }, (_, i) => ((bin.charCodeAt(i >> 3) || 0) >> (i & 7)) & 1).map(Boolean);
}
