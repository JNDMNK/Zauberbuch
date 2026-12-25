import { z } from 'zod';

/**
 * Objekte für den Karten-Editor.
 * w × h in Feldern; light = helles Licht in Metern; blocks = versperrt Sicht und Weg; flat = liegt unter den anderen;
 * tall = ragt über die anderen; container = kann Gegenstände enthalten; lever = schaltet Türen, Gittertore und Lichter;
 * passage = kann auf eine andere Karte führen (Treppe, Leiter, Falltür); board = kann ein schwarzes Brett der Quests zeigen
 */
export interface ThingInfo {
  w: number;
  h: number;
  light?: number;
  blocks?: boolean;
  flat?: boolean;
  tall?: boolean;
  container?: boolean;
  lever?: boolean;
  passage?: boolean;
  board?: boolean;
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
  stairs: { w: 1, h: 2, group: 'dungeon', flat: true, passage: true },
  torch: { w: 1, h: 1, group: 'light', light: 6 },
  candles: { w: 1, h: 1, group: 'light', light: 1.5 },
  fire: { w: 1, h: 1, group: 'light', light: 6 },
  pillar: { w: 1, h: 1, group: 'dungeon', blocks: true },
  statue: { w: 1, h: 1, group: 'dungeon', blocks: true },
  altar: { w: 2, h: 1, group: 'dungeon' },
  tomb: { w: 1, h: 2, group: 'storage', container: true },
  well: { w: 2, h: 2, group: 'outside', passage: true },
  tree: { w: 2, h: 2, group: 'nature', tall: true },
  bush: { w: 1, h: 1, group: 'nature' },
  rock: { w: 1, h: 1, group: 'nature', blocks: true },
  bones: { w: 1, h: 1, group: 'dungeon', flat: true },
  // Möbel
  armchair: { w: 1, h: 1, group: 'furniture' },
  stool: { w: 1, h: 1, group: 'furniture' },
  bench: { w: 2, h: 1, group: 'furniture' },
  throne: { w: 1, h: 1, group: 'furniture' },
  desk: { w: 2, h: 1, group: 'furniture' },
  banquet: { w: 4, h: 2, group: 'furniture' },
  doublebed: { w: 2, h: 2, group: 'furniture' },
  bedroll: { w: 1, h: 2, group: 'furniture', flat: true },
  roundrug: { w: 2, h: 2, group: 'furniture', flat: true },
  fur: { w: 2, h: 2, group: 'furniture', flat: true },
  bathtub: { w: 1, h: 2, group: 'furniture' },
  mirror: { w: 1, h: 1, group: 'furniture' },
  lectern: { w: 1, h: 1, group: 'furniture' },
  plant: { w: 1, h: 1, group: 'furniture' },
  // Behälter
  bigchest: { w: 2, h: 1, group: 'storage', container: true },
  wardrobe: { w: 2, h: 1, group: 'storage', container: true },
  drawers: { w: 1, h: 1, group: 'storage', container: true },
  sack: { w: 1, h: 1, group: 'storage', container: true },
  basket: { w: 1, h: 1, group: 'storage', container: true },
  urn: { w: 1, h: 1, group: 'storage', container: true },
  barrels: { w: 2, h: 2, group: 'storage', container: true },
  crates: { w: 2, h: 2, group: 'storage', container: true },
  potions: { w: 2, h: 1, group: 'storage', container: true },
  weapons: { w: 2, h: 1, group: 'storage', container: true },
  gold: { w: 1, h: 1, group: 'storage', container: true },
  coffin: { w: 1, h: 2, group: 'storage', container: true },
  backpack: { w: 1, h: 1, group: 'storage', container: true },
  // Licht
  lantern: { w: 1, h: 1, group: 'light', light: 9 },
  brazier: { w: 1, h: 1, group: 'light', light: 6 },
  fireplace: { w: 2, h: 1, group: 'light', light: 6 },
  chandelier: { w: 2, h: 2, group: 'light', light: 6, tall: true },
  crystals: { w: 1, h: 1, group: 'light', light: 3 },
  // Handwerk und Magie
  anvil: { w: 1, h: 1, group: 'craft' },
  forge: { w: 2, h: 2, group: 'craft', light: 6 },
  workbench: { w: 2, h: 1, group: 'craft' },
  grindstone: { w: 1, h: 1, group: 'craft' },
  stove: { w: 1, h: 1, group: 'craft', light: 1.5 },
  loom: { w: 2, h: 1, group: 'craft' },
  cauldron: { w: 1, h: 1, group: 'craft', light: 1.5 },
  alchemy: { w: 2, h: 1, group: 'craft' },
  maptable: { w: 2, h: 2, group: 'craft' },
  globe: { w: 1, h: 1, group: 'craft' },
  orb: { w: 1, h: 1, group: 'craft' },
  ritual: { w: 3, h: 3, group: 'craft', flat: true },
  portal: { w: 2, h: 2, group: 'craft', light: 3, passage: true },
  // Verlies
  spiral: { w: 2, h: 2, group: 'dungeon', flat: true, passage: true },
  ladder: { w: 1, h: 1, group: 'dungeon', flat: true, passage: true },
  trapdoor: { w: 1, h: 1, group: 'dungeon', flat: true, passage: true },
  grate: { w: 1, h: 1, group: 'dungeon', flat: true, passage: true },
  pit: { w: 2, h: 2, group: 'dungeon', flat: true, passage: true },
  spikes: { w: 1, h: 1, group: 'dungeon', flat: true },
  lever: { w: 1, h: 1, group: 'dungeon', lever: true },
  chains: { w: 1, h: 1, group: 'dungeon', flat: true },
  cage: { w: 2, h: 2, group: 'dungeon' },
  rack: { w: 1, h: 2, group: 'dungeon' },
  brokenpillar: { w: 2, h: 1, group: 'dungeon' },
  bigstatue: { w: 2, h: 2, group: 'dungeon', blocks: true },
  obelisk: { w: 1, h: 1, group: 'dungeon', blocks: true },
  skulls: { w: 1, h: 1, group: 'dungeon' },
  web: { w: 2, h: 2, group: 'dungeon', flat: true },
  blood: { w: 1, h: 1, group: 'dungeon', flat: true },
  // Natur
  pine: { w: 2, h: 2, group: 'nature', tall: true },
  deadtree: { w: 2, h: 2, group: 'nature', tall: true },
  stump: { w: 1, h: 1, group: 'nature' },
  log: { w: 3, h: 1, group: 'nature' },
  boulder: { w: 2, h: 2, group: 'nature', blocks: true },
  stalagmite: { w: 1, h: 1, group: 'nature', blocks: true },
  mushrooms: { w: 1, h: 1, group: 'nature' },
  flowers: { w: 1, h: 1, group: 'nature', flat: true },
  reeds: { w: 1, h: 1, group: 'nature' },
  cactus: { w: 1, h: 1, group: 'nature' },
  hedge: { w: 2, h: 1, group: 'nature', blocks: true },
  // Draußen
  fountain: { w: 3, h: 3, group: 'outside' },
  stall: { w: 3, h: 2, group: 'outside' },
  cart: { w: 2, h: 3, group: 'outside' },
  tent: { w: 3, h: 3, group: 'outside' },
  boat: { w: 2, h: 4, group: 'outside' },
  bridge: { w: 2, h: 3, group: 'outside', flat: true },
  fence: { w: 2, h: 1, group: 'outside' },
  signpost: { w: 1, h: 1, group: 'outside' },
  gravestone: { w: 1, h: 1, group: 'outside' },
  hay: { w: 1, h: 1, group: 'outside' },
  field: { w: 2, h: 2, group: 'outside', flat: true },
  trough: { w: 2, h: 1, group: 'outside' },
  dummy: { w: 1, h: 1, group: 'outside' },
  target: { w: 1, h: 1, group: 'outside' },
  ballista: { w: 2, h: 2, group: 'outside' },
  banner: { w: 1, h: 1, group: 'outside' },
  // zweite Runde: Möbel
  sofa: { w: 2, h: 1, group: 'furniture' },
  squaretable: { w: 1, h: 1, group: 'furniture' },
  longtable: { w: 3, h: 1, group: 'furniture' },
  gametable: { w: 1, h: 1, group: 'furniture' },
  bunk: { w: 1, h: 2, group: 'furniture' },
  cradle: { w: 1, h: 1, group: 'furniture' },
  hammock: { w: 1, h: 2, group: 'furniture' },
  runner: { w: 1, h: 3, group: 'furniture', flat: true },
  cushion: { w: 1, h: 1, group: 'furniture', flat: true },
  screen: { w: 2, h: 1, group: 'furniture' },
  clock: { w: 1, h: 1, group: 'furniture' },
  harp: { w: 1, h: 1, group: 'furniture' },
  spinet: { w: 2, h: 2, group: 'furniture' },
  washstand: { w: 1, h: 1, group: 'furniture' },
  privy: { w: 1, h: 1, group: 'furniture' },
  // Behälter
  ironchest: { w: 1, h: 1, group: 'storage', container: true },
  openchest: { w: 1, h: 1, group: 'storage', container: true },
  mimic: { w: 1, h: 1, group: 'storage', container: true },
  safe: { w: 1, h: 1, group: 'storage', container: true },
  jars: { w: 1, h: 1, group: 'storage', container: true },
  winerack: { w: 2, h: 1, group: 'storage', container: true },
  scrolls: { w: 2, h: 1, group: 'storage', container: true },
  books: { w: 1, h: 1, group: 'storage', container: true },
  sacks: { w: 2, h: 1, group: 'storage', container: true },
  nest: { w: 2, h: 2, group: 'storage', container: true },
  opentomb: { w: 1, h: 2, group: 'storage', container: true },
  skeleton: { w: 1, h: 2, group: 'storage', flat: true, container: true },
  // Licht
  streetlamp: { w: 1, h: 1, group: 'light', light: 9 },
  candelabra: { w: 1, h: 1, group: 'light', light: 3 },
  bonfire: { w: 2, h: 2, group: 'light', light: 12 },
  glowshrooms: { w: 1, h: 1, group: 'light', light: 1.5 },
  wisp: { w: 1, h: 1, group: 'light', light: 3 },
  // Handwerk und Magie
  kiln: { w: 2, h: 2, group: 'craft', light: 3 },
  spinwheel: { w: 1, h: 1, group: 'craft' },
  millstone: { w: 2, h: 2, group: 'craft' },
  butcher: { w: 1, h: 1, group: 'craft' },
  tanning: { w: 1, h: 1, group: 'craft' },
  telescope: { w: 1, h: 1, group: 'craft' },
  runestone: { w: 1, h: 1, group: 'craft', blocks: true },
  teleporter: { w: 2, h: 2, group: 'craft', flat: true, light: 1.5, passage: true },
  sacrifice: { w: 2, h: 1, group: 'craft' },
  // Verlies
  widestairs: { w: 2, h: 2, group: 'dungeon', flat: true, passage: true },
  plate: { w: 1, h: 1, group: 'dungeon', flat: true },
  crack: { w: 2, h: 1, group: 'dungeon', flat: true },
  debris: { w: 2, h: 2, group: 'dungeon' },
  rails: { w: 1, h: 2, group: 'dungeon', flat: true },
  minecart: { w: 1, h: 1, group: 'dungeon', container: true },
  gargoyle: { w: 1, h: 1, group: 'dungeon', blocks: true },
  stocks: { w: 2, h: 1, group: 'dungeon' },
  gallows: { w: 2, h: 2, group: 'dungeon' },
  cocoon: { w: 1, h: 1, group: 'dungeon', container: true },
  slime: { w: 1, h: 1, group: 'dungeon', flat: true },
  tentacles: { w: 2, h: 2, group: 'dungeon' },
  dragonbones: { w: 4, h: 3, group: 'dungeon', flat: true },
  // Natur
  autumn: { w: 2, h: 2, group: 'nature', tall: true },
  cherry: { w: 2, h: 2, group: 'nature', tall: true },
  palm: { w: 2, h: 2, group: 'nature', tall: true },
  willow: { w: 3, h: 3, group: 'nature', tall: true },
  bigshroom: { w: 2, h: 2, group: 'nature', tall: true },
  fern: { w: 1, h: 1, group: 'nature' },
  roots: { w: 2, h: 2, group: 'nature', flat: true },
  vines: { w: 2, h: 1, group: 'nature', flat: true },
  lilies: { w: 1, h: 1, group: 'nature', flat: true },
  pebbles: { w: 1, h: 1, group: 'nature', flat: true },
  icespikes: { w: 1, h: 1, group: 'nature', blocks: true },
  pumpkins: { w: 1, h: 1, group: 'nature' },
  geyser: { w: 1, h: 1, group: 'nature' },
  // Draußen
  wagon: { w: 2, h: 4, group: 'outside' },
  barrow: { w: 1, h: 1, group: 'outside' },
  roundtent: { w: 3, h: 3, group: 'outside' },
  woodpile: { w: 2, h: 1, group: 'outside' },
  laundry: { w: 3, h: 1, group: 'outside' },
  beehive: { w: 1, h: 1, group: 'outside' },
  scarecrow: { w: 1, h: 1, group: 'outside' },
  barricade: { w: 2, h: 1, group: 'outside' },
  cannon: { w: 1, h: 2, group: 'outside' },
  catapult: { w: 2, h: 3, group: 'outside' },
  anchor: { w: 1, h: 1, group: 'outside' },
  mast: { w: 1, h: 1, group: 'outside', blocks: true },
  notice: { w: 1, h: 1, group: 'outside', board: true },
  horse: { w: 1, h: 2, group: 'outside' },
} as const satisfies Record<string, ThingInfo & { group: ThingGroup }>;
/** eingebaute Objekte */
export type ThingType = keyof typeof THINGS;
export const THING_TYPES = Object.keys(THINGS) as [ThingType, ...ThingType[]];
export const isThingType = (t: string): t is ThingType => Object.hasOwn(THINGS, t);

// ---------------------------------------------------------------- Eigene Objekte aus dem Baukasten

export const OWN_MAX_SIZE = 6;
export const OWN_MAX_PARTS = 60;
/** Größe der gemeinsamen Sammlung */
export const OWN_MAX_COUNT = 300;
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
/** So steht ein eigenes Objekt in der Sammlung und als Kopie im Bauplan (damit eine Karte für sich vollständig ist) */
export const ownThingSchema = z.object({
  name: z.string().trim().min(1).max(60),
  w: side,
  h: side,
  /** helles Licht in Metern, 0 = keins */
  light: z.number().min(0).max(36).default(0),
  blocks: z.boolean().default(false),
  flat: z.boolean().default(false),
  container: z.boolean().default(false),
  lever: z.boolean().default(false),
  passage: z.boolean().default(false),
  board: z.boolean().default(false),
  parts: z.array(partSchema).min(1).max(OWN_MAX_PARTS),
});
export type OwnThing = z.output<typeof ownThingSchema>;
export type OwnThingDto = OwnThing & { id: string };

/** Objekte im Bauplan verweisen mit „own-<id>“ auf ein eigenes Objekt */
export const ownType = (id: string) => `own-${id}`;
export const ownIdOf = (type: string) => (type.startsWith('own-') ? type.slice(4) : null);
