import { z } from 'zod';

/**
 * Objekte für den Karten-Editor.
 * w × h in Feldern; light = helles Licht in Metern; blocks = versperrt Sicht und Weg; flat = liegt unter den anderen;
 * tall = ragt über die anderen; container = kann Gegenstände enthalten
 */
export interface ThingInfo {
  w: number;
  h: number;
  light?: number;
  blocks?: boolean;
  flat?: boolean;
  tall?: boolean;
  container?: boolean;
}
export const THING_GROUPS = ['furniture', 'storage', 'light', 'craft', 'dungeon', 'nature', 'outside'] as const;
export type ThingGroup = (typeof THING_GROUPS)[number];

export const THINGS = {
  table: { w: 2, h: 1, group: 'furniture' },
  round: { w: 1, h: 1, group: 'furniture' },
  chair: { w: 1, h: 1, group: 'furniture' },
  counter: { w: 3, h: 1, group: 'furniture' },
  bed: { w: 1, h: 2, group: 'furniture' },
  shelf: { w: 2, h: 1, group: 'storage', container: true },
  rug: { w: 3, h: 2, group: 'furniture', flat: true },
  chest: { w: 1, h: 1, group: 'storage', container: true },
  barrel: { w: 1, h: 1, group: 'storage', container: true },
  crate: { w: 1, h: 1, group: 'storage', container: true },
  stairs: { w: 1, h: 2, group: 'dungeon', flat: true },
  torch: { w: 1, h: 1, group: 'light', light: 6 },
  candles: { w: 1, h: 1, group: 'light', light: 1.5 },
  fire: { w: 1, h: 1, group: 'light', light: 6 },
  pillar: { w: 1, h: 1, group: 'dungeon', blocks: true },
  statue: { w: 1, h: 1, group: 'dungeon', blocks: true },
  altar: { w: 2, h: 1, group: 'dungeon' },
  tomb: { w: 1, h: 2, group: 'storage', container: true },
  well: { w: 2, h: 2, group: 'outside' },
  tree: { w: 2, h: 2, group: 'nature', tall: true },
  bush: { w: 1, h: 1, group: 'nature' },
  rock: { w: 1, h: 1, group: 'nature', blocks: true },
  bones: { w: 1, h: 1, group: 'dungeon', flat: true },
} as const satisfies Record<string, ThingInfo & { group: ThingGroup }>;
/** eingebaute Objekte */
export type ThingType = keyof typeof THINGS;
export const THING_TYPES = Object.keys(THINGS) as [ThingType, ...ThingType[]];
export const isThingType = (t: string): t is ThingType => Object.hasOwn(THINGS, t);

// ---------------------------------------------------------------- Eigene Objekte aus dem Baukasten

export const OWN_MAX_SIZE = 6;
export const OWN_MAX_PARTS = 60;
export const PART_SHAPES = ['rect', 'rounded', 'oval', 'triangle', 'hexagon', 'star', 'ring', 'cross'] as const;
export type PartShape = (typeof PART_SHAPES)[number];
export const MATERIALS = ['wood', 'darkwood', 'stone', 'darkstone', 'iron', 'gold', 'bone', 'leather', 'red', 'blue', 'green', 'purple', 'white', 'black', 'water', 'leaf', 'ember', 'crystal'] as const;
export type Material = (typeof MATERIALS)[number];

/** Baustein: Form mit Material oder ein eingebautes Objekt (thing); x, y = Mitte in Feldern, a = Drehung in Grad */
const partSchema = z.object({
  shape: z.enum([...PART_SHAPES, 'thing']),
  mat: z.enum(MATERIALS).default('wood'),
  thing: z.enum(THING_TYPES).optional(),
  x: z.number().min(-1).max(OWN_MAX_SIZE + 1),
  y: z.number().min(-1).max(OWN_MAX_SIZE + 1),
  w: z.number().min(0.05).max(OWN_MAX_SIZE),
  h: z.number().min(0.05).max(OWN_MAX_SIZE),
  a: z.number().int().min(0).max(359).default(0),
}).refine((p) => p.shape !== 'thing' || !!p.thing, { message: 'thing missing' });
export type ThingPart = z.output<typeof partSchema>;

const side = z.number().int().min(1).max(OWN_MAX_SIZE);
export const ownThingInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  w: side,
  h: side,
  /** helles Licht in Metern, 0 = keins */
  light: z.number().min(0).max(36).default(0),
  blocks: z.boolean().default(false),
  flat: z.boolean().default(false),
  container: z.boolean().default(false),
  parts: z.array(partSchema).min(1).max(OWN_MAX_PARTS),
});
export type OwnThingInput = z.output<typeof ownThingInputSchema>;
/** So steht ein eigenes Objekt im Bauplan: als Kopie, damit eine Karte auch ohne die Sammlung vollständig ist */
export const ownThingSchema = ownThingInputSchema;
export type OwnThing = OwnThingInput;
/** Eintrag in der Sammlung eines DM */
export type OwnThingDto = OwnThingInput & { id: string };

/** Objekte im Bauplan verweisen mit „own-<id>“ auf ein eigenes Objekt */
export const ownType = (id: string) => `own-${id}`;
export const ownIdOf = (type: string) => (type.startsWith('own-') ? type.slice(4) : null);
