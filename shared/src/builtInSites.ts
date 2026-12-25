import { addRoom, addThing, emptyPlan, paintFloor, setEdges, setHeight, setRamp, toggleTarget, type EdgeKind, type Floor, type MapPlan, type WallStyle } from './mapPlan';
import type { RampKind } from './relief';
import { ROOMS, make, type Put } from './builtInRooms';

type Step = (p: MapPlan) => MapPlan;
const build = (w: number, h: number, ...steps: Step[]) => (): MapPlan => steps.reduce((p, f) => f(p), emptyPlan(w, h));
const room = (i: number, j: number, w: number, h: number, f: Floor, style: WallStyle = 'stone', bevel = false): Step => (p) => addRoom(p, i, j, w, h, f, bevel, style);
const fill = (i: number, j: number, w: number, h: number, f: Floor): Step => (p) => paintFloor(p, i, j, w, h, f);
const lift = (i: number, j: number, w: number, h: number, level: number): Step => (p) => setHeight(p, i, j, w, h, level);
const edge = (kind: EdgeKind | null, keys: string[], style?: WallStyle): Step => (p) => setEdges(p, keys, kind, style);
const ramp = (kind: RampKind, ...keys: string[]): Step => (p) => keys.reduce((q, k) => setRamp(q, k, kind), p);
const put = (...things: Put[]): Step => (p) => things.reduce((q, [type, i, j, rot]) => addThing(q, type, i, j, rot), p);
/** alle Hebel schalten diese Tore */
const wire = (...keys: string[]): Step => (p) => p.things.filter((t) => t.type === 'lever').reduce((q, t) => keys.reduce((x, k) => toggleTarget(x, t.id, `plan-${k}`), q), p);
/** waagerechte Kanten nebeneinander */
const across = (j: number, from: number, to: number) => Array.from({ length: to - from }, (_, n) => `h${from + n},${j}`);

/** Gelände aus einer Höhenkarte: Ziffer = Stufe, „.“ = gehört nicht dazu; floors = Boden je Stufe */
const land = (rows: string[], floors: string, ...steps: Step[]) => (): MapPlan => {
  const cells = rows.join('');
  const p: MapPlan = { ...emptyPlan(rows[0].length, rows.length), floor: cells.replace(/\d/g, (d) => floors[Number(d)]), heights: cells.replace(/\./g, '0') };
  return steps.reduce((q, f) => f(q), p);
};

const FORTRESS = {
  gatehouse: build(12, 8,
    room(0, 0, 4, 8, 's', 'stone', true), room(8, 0, 4, 8, 's', 'stone', true), room(4, 1, 4, 6, 'c'),
    edge('gate', ['h5,1', 'h6,1', 'h5,7', 'h6,7']), edge('door', ['v4,3', 'v8,3']), edge('window', ['h1,0', 'h2,0', 'h9,0', 'h10,0']),
    put(['lever', 0, 3, 3], ['weapons', 1, 1], ['spiral', 1, 5], ['stool', 2, 4], ['torch', 0, 5], ['ballista', 9, 1], ['squaretable', 10, 4], ['stool', 9, 4], ['barrel', 9, 6], ['crate', 10, 6], ['torch', 11, 5], ['torch', 4, 5], ['torch', 7, 5]),
    wire('h5,1', 'h6,1', 'h5,7', 'h6,7')),
  tower: make(7, 7, {
    floor: 's',
    bevel: true,
    edges: { door: ['h3,7'], window: ['v0,3', 'v7,3', 'h3,0'] },
    things: [['ballista', 3, 1], ['spiral', 1, 4], ['weapons', 6, 3, 1], ['barrel', 5, 5], ['crate', 1, 2], ['torch', 5, 1], ['stool', 4, 4]],
  }),
  rampart: build(12, 4,
    fill(0, 0, 12, 2, 's'), fill(0, 2, 12, 2, 'c'), fill(5, 2, 2, 1, 's'), lift(0, 0, 12, 2, 2), lift(5, 2, 2, 1, 1),
    edge('wall', across(0, 0, 12), 'low'), ramp('stairs', 'h5,2', 'h6,2', 'h5,3', 'h6,3'),
    put(['ballista', 1, 0], ['brazier', 4, 0], ['brazier', 7, 0], ['cannon', 9, 0], ['banner', 11, 0], ['weapons', 8, 2], ['crates', 0, 2], ['barrel', 3, 2])),
  keep: build(11, 11,
    room(0, 0, 11, 7, 's', 'darkstone'), room(0, 7, 4, 4, 'c', 'darkstone'), room(4, 7, 3, 4, 's', 'darkstone'), room(7, 7, 4, 4, 'w', 'darkstone'),
    edge('door', ['h5,11', 'h5,7', 'v4,9', 'v7,9']), edge('window', ['h2,0', 'h8,0', 'v0,2', 'v0,4', 'v11,3', 'v11,8']),
    put(['fireplace', 4, 0], ['banquet', 3, 3], ['bench', 3, 2], ['bench', 5, 2], ['bench', 3, 5, 2], ['bench', 5, 5, 2], ['throne', 0, 3, 3], ['banner', 1, 0], ['banner', 7, 0], ['spiral', 9, 0], ['weapons', 10, 3, 1], ['torch', 0, 6], ['torch', 10, 6],
      ['barrels', 0, 9], ['crate', 0, 7], ['sacks', 1, 7], ['torch', 4, 7], ['statue', 6, 7], ['bed', 10, 7], ['chest', 10, 10, 1], ['desk', 7, 10, 2], ['candles', 8, 7])),
  barracks: make(10, 6, {
    floor: 'w',
    edges: { door: ['h4,6'], window: ['h2,0', 'h5,0', 'v10,3'] },
    things: [['bunk', 0, 0], ['bunk', 1, 0], ['bunk', 3, 0], ['bunk', 4, 0], ['bunk', 6, 0], ['bunk', 7, 0], ['weapons', 8, 0], ['longtable', 3, 3], ['stool', 2, 3], ['stool', 6, 3], ['chest', 0, 3, 3], ['chest', 0, 4, 3], ['dummy', 8, 3], ['brazier', 9, 5], ['torch', 0, 5]],
  }),
  armory: make(6, 5, {
    floor: 'c',
    wall: 'darkstone',
    edges: { door: ['v0,2'] },
    things: [['weapons', 0, 0], ['weapons', 2, 0], ['weapons', 4, 0], ['weapons', 5, 2, 1], ['bigchest', 1, 4, 2], ['ironchest', 3, 4, 2], ['grindstone', 5, 4], ['dummy', 3, 2], ['torch', 0, 4]],
  }),
  yard: build(12, 10,
    room(0, 0, 12, 10, 'c'), fill(0, 0, 5, 5, 'e'), edge('gate', ['h5,10', 'h6,10']), edge('door', ['v0,7', 'v12,4']),
    put(['dummy', 1, 1], ['dummy', 3, 1], ['target', 0, 3, 3], ['target', 4, 0], ['weapons', 1, 0], ['well', 5, 4], ['cart', 10, 6], ['stall', 7, 0], ['trough', 1, 9, 2], ['hay', 0, 9], ['barrel', 11, 0], ['crate', 11, 1], ['brazier', 4, 9], ['brazier', 7, 9], ['tree', 1, 5])),
  palisade: build(14, 12,
    room(0, 0, 14, 12, 'e', 'palisade'), fill(3, 4, 8, 5, 'g'), fill(6, 5, 2, 7, 'e'), edge('gate', ['h6,12', 'h7,12']),
    ...([[0, 0], [11, 0], [0, 10], [11, 10]] as const).flatMap(([i, j]) => [fill(i, j, 3, 2, 'w'), lift(i, j, 3, 2, 1)]),
    ramp('climb', 'h1,2', 'h12,2', 'h1,10', 'h12,10'),
    put(['tent', 3, 2], ['tent', 8, 2], ['bonfire', 6, 6], ['log', 9, 7], ['log', 2, 7], ['ballista', 0, 0], ['ballista', 12, 0], ['brazier', 2, 10], ['brazier', 11, 10], ['crates', 0, 4], ['barrel', 0, 6], ['weapons', 13, 4, 1], ['woodpile', 6, 0], ['banner', 5, 11], ['banner', 8, 11])),
  ruin: build(12, 10,
    room(0, 0, 12, 10, 'M', 'ruin'), room(0, 0, 5, 5, 's', 'ruin', true), fill(8, 0, 4, 3, 'r'), fill(4, 6, 2, 2, 'r'), fill(9, 7, 3, 3, 'g'), fill(6, 3, 2, 2, 'g'),
    edge(null, ['h5,10', 'h6,10', 'h7,10', 'v12,1', 'v12,2', 'v12,7', 'h9,0', 'v5,2', 'v5,3', 'v0,7']), edge('wall', ['h1,0', 'h2,0', 'h3,0', 'v0,1', 'v0,2', 'h0,10', 'h1,10', 'h2,10', 'v0,9', 'v0,8'], 'stone'),
    put(['spiral', 1, 1], ['debris', 9, 1], ['brokenpillar', 7, 5], ['pillar', 4, 8], ['pillar', 8, 8], ['pillar', 4, 5], ['deadtree', 10, 8], ['skeleton', 2, 6], ['vines', 6, 0], ['web', 0, 3], ['bush', 11, 5], ['mushrooms', 0, 9], ['openchest', 3, 3])),
  castle: build(24, 17,
    room(2, 2, 20, 13, 'c'), fill(6, 9, 3, 5, 'e'),
    ...([[0, 0], [19, 0], [0, 12], [19, 12]] as const).map(([i, j]) => room(i, j, 5, 5, 's', 'stone', true)),
    room(8, 2, 8, 6, 'm', 'darkstone'), room(17, 5, 5, 6, 'w'), room(2, 5, 4, 6, 'j', 'wood'), room(10, 13, 4, 4, 's'),
    edge('door', ['v5,3', 'v19,3', 'v5,13', 'v19,13', 'h11,8', 'h12,8', 'v17,8', 'v6,8']), edge('gate', ['h11,13', 'h12,13', 'h11,17', 'h12,17']), edge('window', ['v8,4', 'v16,4', 'v22,7']),
    put(['throne', 11, 2], ['brazier', 10, 2], ['brazier', 12, 2], ['banner', 8, 2], ['banner', 15, 2], ['runner', 11, 4], ['pillar', 9, 4], ['pillar', 14, 4], ['pillar', 9, 6], ['pillar', 14, 6], ['torch', 8, 7], ['torch', 15, 7],
      ['bunk', 17, 5], ['bunk', 18, 5], ['bunk', 20, 5], ['bunk', 21, 5], ['round', 20, 8], ['stool', 19, 8], ['chest', 21, 10, 1], ['weapons', 18, 10, 2], ['torch', 17, 10],
      ['horse', 2, 5], ['horse', 4, 5], ['hay', 3, 5], ['hay', 5, 10], ['trough', 2, 10, 2],
      ['ballista', 1, 1], ['torch', 2, 3], ['ballista', 21, 1], ['torch', 21, 3], ['spiral', 1, 13], ['torch', 2, 15], ['spiral', 21, 13], ['torch', 21, 15],
      ['well', 14, 10], ['dummy', 6, 10], ['dummy', 8, 10], ['target', 7, 13, 2], ['cart', 16, 11, 1], ['lever', 9, 14, 1], ['torch', 10, 15], ['torch', 13, 15], ['brazier', 10, 12], ['brazier', 13, 12]),
    wire('h11,13', 'h12,13', 'h11,17', 'h12,17')),
  mountainfort: build(20, 16,
    fill(1, 0, 18, 15, 'g'), fill(0, 3, 20, 9, 'g'), fill(2, 1, 16, 12, 'v'), fill(1, 4, 18, 7, 'v'), fill(9, 13, 2, 3, 'e'),
    lift(1, 0, 18, 15, 1), lift(0, 3, 20, 9, 1), lift(2, 1, 16, 12, 2), lift(1, 4, 18, 7, 2), lift(4, 2, 12, 9, 3), lift(3, 4, 14, 6, 3),
    ramp('ramp', 'h9,15', 'h10,15', 'h4,13', 'h5,13'), ramp('stairs', 'v17,7', 'v17,8'), ramp('climb', 'h9,11'),
    room(5, 2, 10, 4, 's', 'darkstone'), room(5, 6, 10, 4, 'c', 'darkstone'),
    edge('door', ['h9,6', 'h10,6']), edge('gate', ['v15,7', 'v15,8']), edge('window', ['v5,3', 'v15,3', 'h8,10', 'h11,10']),
    put(['fireplace', 9, 2], ['longtable', 6, 4], ['bench', 6, 3], ['weapons', 5, 2], ['bunk', 13, 2], ['bunk', 14, 2], ['spiral', 11, 2], ['chest', 14, 5, 1], ['torch', 5, 5],
      ['well', 6, 7], ['ballista', 10, 8], ['brazier', 14, 6], ['brazier', 14, 9], ['crates', 12, 6], ['banner', 16, 6], ['banner', 16, 9], ['pine', 2, 2], ['pine', 16, 11], ['pine', 1, 13], ['pine', 12, 13], ['signpost', 8, 14], ['bush', 19, 6], ['bush', 0, 7])),
} satisfies Record<string, () => MapPlan>;

const MOUNTAIN = {
  hill: land(['..11111..', '.1111111.', '111222111', '112222211', '112222211', '111222111', '.1111111.', '...00....'], 'egg',
    ramp('ramp', 'h3,7', 'h4,7', 'h4,6'), ramp('climb', 'v2,3'),
    put(['pine', 1, 1], ['fire', 4, 3], ['log', 3, 5], ['bush', 0, 4], ['bush', 6, 6], ['rock', 7, 2], ['flowers', 6, 4], ['stump', 7, 5])),
  cliff: land(['333333333333', '333333333333', '333322223333', '222222222222', '222111111222', '111111111111', '000000000000'], 'ggvv',
    ramp('ramp', 'h5,6', 'h6,6', 'h10,3'), ramp('stairs', 'h1,5'), ramp('climb', 'h5,2', 'h8,4'),
    put(['pine', 0, 0], ['pine', 8, 0], ['rock', 3, 1], ['bush', 11, 5], ['bush', 3, 5], ['rock', 11, 6], ['pebbles', 6, 3], ['fire', 1, 3], ['bones', 7, 4], ['bush', 2, 6])),
  peak: land(['...111111111..', '..112222222111', '.1122333332221', '.1223344433321', '11233445544321', '11233455554321', '11233445444321', '.1223344433321', '.1122333332221', '..112222222111', '...111111111..', '.....1111.....', '.....00.......'], 'eggvnn',
    ramp('ramp', 'h5,12', 'h6,12', 'v2,5', 'v2,4', 'h6,2', 'v11,5'), ramp('stairs', 'h7,7'), ramp('climb', 'h9,10', 'h6,9'),
    put(['pine', 7, 10], ['banner', 6, 5], ['chest', 8, 4], ['bush', 0, 6], ['bush', 13, 2], ['bush', 12, 9], ['pebbles', 3, 6], ['pebbles', 9, 8], ['signpost', 5, 11], ['flowers', 5, 1], ['bones', 9, 6])),
  canyon: land(['22222000022222', '22221000012222', '22221000012222', '22222000022222', '22222222222222', '22222222222222', '22221000022222', '22221000012222', '22222100012222', '22222200012222'], 'vvg',
    ...[[6, 0, 2, 4], [6, 6, 2, 4]].map(([i, j, w, h]) => fill(i, j, w, h, 'o')), fill(5, 4, 4, 2, 'w'), fill(0, 4, 5, 2, 'e'), fill(9, 4, 5, 2, 'e'),
    edge('wall', [...across(4, 5, 9), ...across(6, 5, 9)], 'fence'), ramp('climb', 'v4,1', 'v10,2', 'v4,7', 'v10,7'), ramp('ramp', 'v5,1', 'v9,2', 'v5,6', 'v9,7', 'h5,8'),
    put(['pine', 0, 0], ['pine', 11, 0], ['pine', 0, 8], ['pine', 12, 7], ['rock', 2, 1], ['rock', 11, 6], ['bush', 2, 7], ['bush', 13, 3], ['bones', 8, 1], ['signpost', 3, 6], ['reeds', 5, 3])),
  pass: land(['443322233444', '443322223344', '443332223344', '433332223344', '433331113344', '433311113334', '443311133334', '443311133344', '443311113344', '443330003344', '433330003344', '433300003344', '433300033344', '443000033344'], 'eeevn',
    ramp('ramp', 'h5,4', 'h6,4', 'h7,4', 'h5,9', 'h6,9', 'h7,9', 'v2,1', 'v10,1'), ramp('climb', 'v7,6', 'v4,7'),
    put(['pine', 2, 3], ['pine', 8, 9], ['pine', 2, 11], ['boulder', 9, 5], ['barricade', 5, 6], ['pebbles', 6, 2], ['pebbles', 5, 11], ['bones', 5, 8], ['rock', 3, 8], ['signpost', 3, 13], ['bush', 8, 13], ['rock', 9, 2])),
  tarn: land(['..111111111..', '.11222222211.', '1122222222211', '1222222222221', '1222222222221', '1222222222221', '1122222222211', '.11122222111.', '..111111111..', '....00000....'], 'ggg',
    fill(4, 3, 5, 3, 'o'), fill(5, 2, 3, 1, 'o'), fill(5, 6, 3, 1, 'o'), fill(5, 4, 3, 1, 'O'), fill(6, 7, 1, 3, 'o'),
    ramp('ramp', 'h4,9', 'h5,9', 'v1,4'), ramp('stairs', 'h8,8'), ramp('climb', 'h9,1'),
    put(['pine', 2, 2], ['pine', 9, 2], ['tree', 10, 4], ['reeds', 4, 6], ['reeds', 8, 2], ['lilies', 7, 5], ['lilies', 5, 3], ['log', 1, 5], ['bush', 0, 3], ['bush', 12, 6], ['rock', 3, 8], ['flowers', 4, 1])),
  mine: land(['33333333333', '33333333333', '33300000333', '33300000333', '33333033333', '33333033333', '22200000222', '11000000011', '.000000000.'], 'eggv',
    fill(3, 2, 5, 2, 'h'), fill(5, 4, 1, 2, 'h'),
    edge('wall', [...across(2, 3, 8), 'v3,2', 'v3,3', 'v8,2', 'v8,3', 'h3,4', 'h4,4', 'h6,4', 'h7,4', 'v5,4', 'v5,5', 'v6,4', 'v6,5'], 'cave'),
    ramp('ramp', 'v2,7', 'v9,7'), ramp('stairs', 'h1,7', 'h9,7'), ramp('climb', 'h1,6', 'h9,6'),
    put(['rails', 5, 2], ['rails', 5, 4], ['rails', 5, 6], ['minecart', 5, 7], ['crystals', 3, 2], ['lantern', 7, 2], ['crate', 7, 3], ['pebbles', 3, 3], ['pine', 0, 0], ['pine', 8, 0], ['signpost', 3, 7], ['torch', 4, 6], ['torch', 6, 6], ['barrel', 7, 6], ['rock', 5, 0], ['stump', 2, 8])),
  volcano: land(['....111111....', '..1112222111..', '.112222222211.', '.112333333211.', '11223222232211', '11223222232211', '11223222232211', '.112333323211.', '.112222222211.', '..1112222111..', '....111111....', '.....0000.....'], 'vvzz',
    fill(5, 4, 4, 3, 'l'), fill(8, 7, 1, 4, 'l'), ramp('ramp', 'h6,11', 'h7,11', 'v2,5', 'v10,5'), ramp('climb', 'v5,5', 'h5,1'),
    put(['geyser', 11, 3], ['geyser', 3, 9], ['skulls', 4, 4], ['bones', 6, 8], ['stump', 2, 1], ['pebbles', 9, 2], ['pebbles', 1, 6], ['rock', 12, 5], ['rock', 5, 0], ['bones', 3, 5], ['chest', 9, 4])),
  stonecircle: land(['..1111111..', '.112222211.', '11222222211', '12222222221', '12222222221', '12222222221', '11222222211', '.112222211.', '..1111111..', '....000....'], 'egg',
    fill(4, 3, 3, 3, 'e'), fill(5, 6, 1, 3, 'e'), ramp('ramp', 'h4,9', 'h5,9', 'h6,9'), ramp('stairs', 'h5,8'), ramp('climb', 'v1,4', 'v10,4'),
    put(['fire', 5, 4], ['runestone', 5, 1], ['runestone', 3, 2], ['runestone', 7, 2], ['runestone', 2, 4], ['runestone', 8, 4], ['runestone', 3, 6], ['runestone', 7, 6], ['candles', 4, 3], ['candles', 6, 3], ['bush', 0, 5], ['bush', 9, 2], ['mushrooms', 2, 8], ['flowers', 6, 7])),
} satisfies Record<string, () => MapPlan>;

/** mitgelieferte Vorlagen, wie sie im Editor gruppiert sind */
export const BUILT_IN_GROUPS = { rooms: ROOMS, fortress: FORTRESS, mountain: MOUNTAIN } satisfies Record<string, Record<string, () => MapPlan>>;
export type BuiltInGroup = keyof typeof BUILT_IN_GROUPS;
export const BUILT_IN_ROOMS = { ...ROOMS, ...FORTRESS, ...MOUNTAIN };
