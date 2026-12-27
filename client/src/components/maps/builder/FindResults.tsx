import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BUILT_IN_GROUPS, FLOORS, RAMP_KINDS, THING_TYPES, WALL_STYLE_KEYS, type Floor, type MapPlan, type RampKind, type RoomTemplateDto, type StartSide, type WallStyle } from '@zauberbuch/shared';
import { Bomb, BrickWall, Copy, DoorClosed, Eraser, Fence, Flag, House, KeyRound, LayoutTemplate, Mail, MousePointer2, Mountain, Scaling, Signpost, Skull, SquareDashed, SquareRoundCorner, StickyNote, Trees, VenetianMask, Grid2x2 } from 'lucide-react';
import { Swatch, ThingSwatch, Tile, matchScore, useThingName, useThingScore } from './controls';
import { floorSwatch, wallSwatch } from './paint';

/** was ein Treffer der Suche einstellt */
export type Found =
  | { kind: 'tool'; tool: 'pick' | 'room' | 'roof' | 'select' | 'resize' | 'erase' | 'height' | 'scatter' }
  | { kind: 'opening'; edge: 'wall' | 'round' | 'door' | 'gate' | 'secret' | 'window' | 'lock' }
  | { kind: 'rise'; rise: RampKind }
  | { kind: 'mark'; mark: 'trap' | 'note' | 'letter' | 'way' | 'monster' | StartSide }
  | { kind: 'floor'; floor: Floor }
  | { kind: 'wall'; style: WallStyle }
  | { kind: 'room'; make: () => MapPlan; id: string | null }
  | { kind: 'thing'; type: string };
type Hit = { key: string; name: string; words: string; found: Found; pic: ReactNode };
const TOOLS = { pick: MousePointer2, room: SquareDashed, roof: House, select: Copy, resize: Scaling, erase: Eraser, height: Mountain, scatter: Trees } as const;
const OPENINGS = { wall: BrickWall, round: SquareRoundCorner, door: DoorClosed, gate: Fence, secret: VenetianMask, window: Grid2x2, lock: KeyRound } as const;
const MARKS = { trap: Bomb, note: StickyNote, letter: Mail, way: Signpost, party: Flag, foe: Flag, monster: Skull } as const;

/** Treffer der Suche über alles im Editor: Werkzeuge, Türen, Aufgänge, Böden, Mauerarten, Vorlagen und Objekte */
export function FindResults({ q, own, types, rooms, onPick }: { q: string; own: MapPlan['own']; types: string[]; rooms: RoomTemplateDto[]; onPick: (f: Found) => void }) {
  const { t } = useTranslation();
  const b = (k: string) => t(`maps.builder.${k}`);
  const words = (k: string) => t(`maps.builder.find.words.${k}`, { defaultValue: '' });
  const thingName = useThingName(own);
  const thingScore = useThingScore(own);
  const fixed = useMemo<Hit[]>(() => {
    const icon = (I: typeof House) => <span className="grid h-11 w-11 place-items-center"><I className="h-6 w-6" /></span>;
    const toolName = { pick: b('toolGroups.pick'), room: b('modes.room'), roof: b('tools.roof'), select: b('modes.select'), resize: b('resize.title'), erase: b('tools.erase'), height: b('tools.height'), scatter: b('tools.scatter') };
    const edgeName = (k: keyof typeof OPENINGS) => (k === 'lock' ? b('lock') : k === 'round' ? b('roundCorner') : t(`maps.wallModes.${k}`));
    const markName = { trap: t('maps.trap.trap'), note: t('maps.mapNote.note'), letter: t('letters.letterOrNote'), way: t('maps.link.link'), party: t('maps.start.party'), foe: t('maps.start.foe'), monster: t('maps.foe.monster') };
    const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as K[];
    return [
      ...keys(TOOLS).map((tool): Hit => ({ key: `tool-${tool}`, name: toolName[tool], words: words(tool), found: { kind: 'tool', tool }, pic: icon(TOOLS[tool]) })),
      ...keys(OPENINGS).map((edge): Hit => ({ key: `edge-${edge}`, name: edgeName(edge), words: words(edge === 'wall' ? 'edge' : edge), found: { kind: 'opening', edge }, pic: icon(OPENINGS[edge]) })),
      ...RAMP_KINDS.map((rise): Hit => ({ key: `rise-${rise}`, name: b(`rises.${rise}`), words: words(rise), found: { kind: 'rise', rise }, pic: icon(Mountain) })),
      ...keys(MARKS).map((mark): Hit => ({ key: `mark-${mark}`, name: markName[mark], words: words(mark), found: { kind: 'mark', mark }, pic: icon(MARKS[mark]) })),
      ...(Object.keys(FLOORS) as Floor[]).filter((f) => f !== '.').map((floor): Hit => ({ key: `floor-${floor}`, name: b(`floors.${FLOORS[floor].key}`), words: b('tools.floor'), found: { kind: 'floor', floor }, pic: <Swatch w={44} h={44} draw={(c) => floorSwatch(floor, c)} /> })),
      ...WALL_STYLE_KEYS.map((style): Hit => ({ key: `wall-${style}`, name: b(`wallStyles.${style}`), words: b('wallStyle'), found: { kind: 'wall', style }, pic: <Swatch w={44} h={44} draw={(c) => wallSwatch(style, c)} /> })),
      ...rooms.map((r): Hit => ({ key: `room-${r.id}`, name: r.name, words: b('area.rooms'), found: { kind: 'room', make: () => r.plan, id: r.id }, pic: icon(LayoutTemplate) })),
      ...Object.values(BUILT_IN_GROUPS).flatMap((g) => Object.entries<() => MapPlan>(g).map(([k, make]): Hit => ({ key: `built-${k}`, name: b(`area.builtIn.${k}`), words: b('area.rooms'), found: { kind: 'room', make, id: null }, pic: icon(LayoutTemplate) }))),
    ];
  }, [t, rooms]);
  // bei gleichem Treffer zuerst das Objekt: „Treppe“ meint meist die zum Aufstellen, nicht die am Hang
  const hits = [
    ...[...types, ...THING_TYPES].map((type) => ({ h: { key: `thing-${type}`, name: thingName(type), words: '', found: { kind: 'thing', type }, pic: <ThingSwatch own={own} type={type} /> } as Hit, n: thingScore(type, q) })),
    ...fixed.map((h) => ({ h, n: matchScore(q, h.name, h.words) })),
  ].filter((x) => x.n).sort((x, y) => y.n - x.n);
  if (!hits.length) return <p className="py-3 text-sm" role="status">{b('find.none')}</p>;
  return (
    <div role="group" aria-label={b('find.hits')} className="grid shrink-0 grid-cols-4 gap-1.5 pb-2 sm:grid-cols-6 lg:grid-cols-4" data-testid="find-results">
      {hits.map(({ h }) => (
        <Tile key={h.key} on={false} name={h.name} note={h.found.kind === 'thing' ? undefined : b(`find.kinds.${h.found.kind}`)} fill onClick={() => onPick(h.found)}>
          {h.pic}
        </Tile>
      ))}
    </div>
  );
}
