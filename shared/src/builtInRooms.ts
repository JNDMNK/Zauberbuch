import { addRoom, addThing, emptyPlan, joinOpenings, paintFloor, samplePlans, setEdges, toggleTarget, type EdgeKind, type Floor, type MapPlan, type WallStyle } from './mapPlan';
import type { ThingType } from './mapThings';
import { cutPiece } from './planPiece';

export type Put = [type: ThingType, i: number, j: number, rot?: number];
interface Spec {
  floor: Floor;
  wall?: WallStyle;
  bevel?: boolean;
  /** andere Böden: Spalte, Zeile, Breite, Höhe, Boden */
  fill?: [number, number, number, number, Floor][];
  edges: Partial<Record<EdgeKind, string[]>>;
  /** Drehung 0 = Rücken nach oben, 1 = rechts, 2 = unten, 3 = links */
  things: Put[];
}
export const make = (w: number, h: number, s: Spec) => (): MapPlan => {
  let p = addRoom(emptyPlan(w, h), 0, 0, w, h, s.floor, s.bevel, s.wall);
  for (const [i, j, fw, fh, f] of s.fill ?? []) p = paintFloor(p, i, j, fw, fh, f);
  for (const [kind, keys] of Object.entries(s.edges)) p = joinOpenings(setEdges(p, keys, kind as EdgeKind), keys);
  for (const [type, i, j, rot] of s.things) p = addThing(p, type, i, j, rot);
  return p;
};

/** drei Zellen hinter Gittern; der Hebel im Gang öffnet alle Gittertore */
const jail = (): MapPlan => {
  let p = make(9, 6, {
    floor: 's',
    wall: 'darkstone',
    fill: [[0, 0, 9, 3, 'M']],
    edges: { door: ['v0,4'] },
    things: [
      ['bedroll', 0, 0], ['chains', 2, 0], ['bones', 5, 0], ['chains', 3, 0], ['bedroll', 8, 0], ['blood', 6, 1],
      ['lever', 8, 4, 1], ['squaretable', 6, 5], ['stool', 5, 5], ['torch', 3, 5], ['weapons', 1, 5, 2],
    ],
  })();
  p = setEdges(p, ['v3,0', 'v3,1', 'v3,2', 'v6,0', 'v6,1', 'v6,2'], 'wall', 'darkstone');
  p = setEdges(p, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `h${i},3`), 'wall', 'bars');
  const gates = ['h1,3', 'h4,3', 'h7,3'];
  p = setEdges(p, gates, 'gate');
  const lever = p.things.find((t) => t.type === 'lever')!.id;
  return gates.reduce((q, k) => toggleTarget(q, lever, `plan-${k}`), p);
};

/** Höhle mit unregelmäßigem Rand und Lagerplatz */
const camp = (): MapPlan => {
  const shape = ['..hhhh...', '.hhhhhhh.', 'hhhhhhhhh', 'hhhhhhhhh', 'hhhhhhhh.', '.hhhhhh..', '...hh....'];
  const cols = 9, rows = shape.length;
  let p: MapPlan = { ...emptyPlan(cols, rows), floor: shape.join('') };
  const at = (i: number, j: number) => shape[j]?.[i] ?? '.';
  const rim: string[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      if (at(i, j) !== at(i, j - 1)) rim.push(`h${i},${j}`);
      if (at(i, j) !== at(i - 1, j)) rim.push(`v${i},${j}`);
    }
  p = setEdges(p, rim, 'wall', 'cave');
  // offener Zugang unten
  p = setEdges(p, ['h3,7', 'h4,7'], null);
  const things: Put[] = [['fire', 4, 3], ['bedroll', 2, 1], ['bedroll', 6, 1], ['bedroll', 1, 3], ['fur', 6, 3], ['log', 3, 4], ['sacks', 3, 0], ['crate', 8, 2], ['chest', 8, 3, 1], ['bones', 2, 5], ['stalagmite', 0, 2], ['mushrooms', 6, 5]];
  for (const [type, i, j, rot] of things) p = addThing(p, type, i, j, rot);
  return p;
};

/** mitgelieferte Räume; die ersten fünf sind aus den Beispielkarten geschnitten */
export const ROOMS = {
  taproom: () => cutPiece(samplePlans.tavern(), { i: 3, j: 2, w: 10, h: 10 }),
  kitchen: () => cutPiece(samplePlans.tavern(), { i: 13, j: 2, w: 5, h: 4 }),
  bedroom: () => cutPiece(samplePlans.tavern(), { i: 13, j: 6, w: 5, h: 6 }),
  shrine: () => cutPiece(samplePlans.crypt(), { i: 10, j: 4, w: 8, h: 9 }),
  vault: () => cutPiece(samplePlans.crypt(), { i: 20, j: 5, w: 3, h: 7 }),
  guard: make(7, 6, {
    floor: 'c',
    edges: { door: ['h3,6'], window: ['v7,2'] },
    things: [['bunk', 0, 0], ['bunk', 1, 0], ['bunk', 2, 0], ['weapons', 4, 0], ['torch', 6, 0], ['round', 4, 3], ['stool', 3, 3], ['stool', 5, 3], ['stool', 4, 2], ['chest', 0, 3, 3], ['barrel', 0, 5], ['brazier', 6, 5]],
  }),
  jail,
  treasury: make(6, 6, {
    floor: 'm',
    wall: 'darkstone',
    edges: { door: ['h3,6'] },
    things: [['bigchest', 2, 0], ['gold', 0, 0], ['gold', 1, 1], ['gold', 5, 0], ['ironchest', 0, 2, 3], ['chest', 5, 2, 1], ['statue', 1, 4], ['statue', 4, 4], ['roundrug', 2, 2], ['torch', 0, 5], ['torch', 5, 5], ['urn', 4, 0]],
  }),
  ritual: make(9, 9, {
    floor: 's',
    wall: 'darkstone',
    bevel: true,
    edges: { door: ['h4,9'] },
    things: [['ritual', 3, 3], ['obelisk', 2, 2], ['obelisk', 6, 2], ['obelisk', 2, 6], ['obelisk', 6, 6], ['altar', 3, 0], ['candles', 5, 0], ['candles', 1, 4], ['candles', 7, 4], ['brazier', 0, 3], ['brazier', 8, 3], ['skulls', 0, 5], ['skulls', 8, 5], ['blood', 4, 1]],
  }),
  laboratory: make(7, 6, {
    floor: 'k',
    edges: { door: ['v0,4'], window: ['h5,0'] },
    things: [['potions', 0, 0], ['shelf', 2, 0], ['alchemy', 3, 3], ['cauldron', 6, 0], ['alchemy', 6, 2, 1], ['books', 0, 2, 3], ['globe', 6, 5], ['workbench', 3, 5, 2], ['crystals', 5, 5], ['orb', 2, 5], ['stool', 3, 2]],
  }),
  library: make(9, 7, {
    floor: 'p',
    wall: 'timber',
    edges: { door: ['h4,7'], window: ['v9,3'] },
    things: [['shelf', 0, 0], ['shelf', 2, 0], ['shelf', 5, 0], ['shelf', 7, 0], ['lectern', 4, 0], ['shelf', 1, 2], ['shelf', 1, 4], ['shelf', 6, 2], ['shelf', 6, 4], ['rug', 3, 3], ['desk', 7, 6, 2], ['candelabra', 6, 6], ['armchair', 0, 6, 3], ['scrolls', 1, 6, 2], ['candelabra', 0, 2]],
  }),
  throne: make(9, 12, {
    floor: 'm',
    edges: { door: ['h4,12', 'v0,2'], window: ['v0,5', 'v0,9', 'v9,5', 'v9,9'] },
    fill: [[3, 0, 3, 2, 'i']],
    things: [['throne', 4, 0], ['brazier', 3, 0], ['brazier', 5, 0], ['runner', 4, 2], ['runner', 4, 5], ['runner', 4, 8], ['pillar', 2, 3], ['pillar', 6, 3], ['pillar', 2, 6], ['pillar', 6, 6], ['pillar', 2, 9], ['pillar', 6, 9], ['banner', 1, 0], ['banner', 7, 0], ['torch', 0, 11], ['torch', 8, 11], ['statue', 8, 2]],
  }),
  chapel: make(7, 10, {
    floor: 'm',
    wall: 'sandstone',
    edges: { door: ['h3,10'], window: ['v0,3', 'v0,6', 'v7,3', 'v7,6'] },
    things: [['bigstatue', 0, 0], ['altar', 3, 1], ['candelabra', 2, 1], ['candelabra', 5, 1], ['lectern', 5, 2], ['runner', 3, 3], ['runner', 3, 6], ...[4, 5, 6, 7].flatMap((j): Put[] => [['bench', 1, j], ['bench', 4, j]]), ['candles', 0, 9], ['candles', 6, 9]],
  }),
  smithy: make(7, 6, {
    floor: 'c',
    wall: 'brick',
    edges: { door: ['h1,6', 'h2,6'], window: ['v7,3'] },
    things: [['forge', 0, 0], ['anvil', 3, 1], ['grindstone', 2, 0], ['workbench', 4, 0], ['weapons', 6, 1, 1], ['trough', 0, 3, 3], ['barrel', 6, 0], ['crates', 5, 4], ['sack', 4, 5]],
  }),
  storeroom: make(7, 5, {
    floor: 'w',
    wall: 'timber',
    edges: { door: ['v0,2'] },
    things: [['barrels', 0, 0], ['crates', 2, 0], ['winerack', 4, 0], ['shelf', 6, 1, 1], ['sacks', 1, 4, 2], ['crate', 3, 4], ['barrel', 4, 4], ['barrel', 5, 4], ['jars', 0, 4], ['lantern', 6, 4], ['basket', 6, 0]],
  }),
  stable: () => setEdges(make(9, 6, {
    floor: 'e',
    wall: 'wood',
    fill: [[0, 0, 9, 3, 'j']],
    edges: { door: ['h4,6', 'h5,6'] },
    things: [['horse', 1, 0], ['horse', 4, 0], ['hay', 0, 0], ['hay', 3, 0], ['hay', 6, 0], ['trough', 7, 0], ['woodpile', 0, 5], ['barrow', 8, 5], ['sack', 7, 5], ['lantern', 2, 5]],
  })(), ['v3,0', 'v3,1', 'v3,2', 'v6,0', 'v6,1', 'v6,2'], 'wall', 'fence'),
  bath: make(8, 7, {
    floor: 'i',
    wall: 'marble',
    fill: [[2, 2, 4, 3, 'o']],
    edges: { door: ['h1,7'], window: ['v8,3'] },
    things: [['bench', 0, 2, 3], ['bench', 7, 2, 1], ['pillar', 1, 1], ['pillar', 6, 1], ['pillar', 1, 5], ['pillar', 6, 5], ['plant', 0, 0], ['plant', 7, 0], ['brazier', 7, 6], ['screen', 3, 6, 2], ['basket', 5, 6], ['mirror', 4, 0]],
  }),
  camp,
} satisfies Record<string, () => MapPlan>;
