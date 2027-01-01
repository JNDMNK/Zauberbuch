import { useTranslation } from 'react-i18next';
import { LETTER_REACH, canReach, gridOf, letterSpot, type LetterKind, type MapLetter, type StoryMapDto } from '@zauberbuch/shared';
import { LetterIcon } from './LetterView';

type Spot = MapLetter & { title: string; kind: LetterKind; board: string | null };

/** Symbol eines Briefs; hängt er an einem Brett, etwas kleiner und versetzt, damit das Brett anklickbar bleibt */
function LetterMark({ l, near, active, onOpen, side = 0 }: { l: Spot; near: boolean; active: boolean; onOpen?: () => void; /** wievielter Brief an derselben Stelle */ side?: number }) {
  const { t } = useTranslation();
  const label = `${t(`letters.kinds.${l.kind}`)}${l.title ? `: ${l.title}` : ''}`;
  return (
    <button
      type="button"
      className={`absolute z-[7] flex items-center justify-center rounded border-2 border-amber-900 text-amber-950 shadow ${l.board ? 'h-6 w-6' : 'h-7 w-7'} ${l.kind === 'note' ? 'bg-[#f8e9a8]' : 'bg-[#f6ecd2]'} ${active ? '' : 'pointer-events-none'}`}
      style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, transform: `translate(calc(-50% + ${(l.board ? 16 : 0) + side * 14}px), calc(-50% + ${l.board ? 14 : 0}px))` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onOpen}
      tabIndex={onOpen ? undefined : -1}
      title={label}
      aria-label={label}
      data-testid="map-letter-mark"
    >
      {near && <span className="pointer-events-none absolute inset-[-4px] animate-pulse rounded ring-4 ring-amber-400" aria-hidden="true" />}
      <LetterIcon kind={l.kind} />
    </button>
  );
}

const sameSpot = (map: { cols: number; rows: number }, a: MapLetter, b: MapLetter) => Math.hypot((a.x - b.x) * map.cols, (a.y - b.y) * map.rows) < 0.4;

/**
 * Briefe und Zettel auf der Karte. Spieler sehen nur, dass dort etwas liegt; was an einem Brett hängt, das sie öffnen
 * dürfen, lesen sie dort. Hervorgehoben, sobald ihre Figur nah genug steht.
 */
export function LettersLayer({ map, manage, active, onOpen }: { map: StoryMapDto; manage: boolean; active: boolean; onOpen?: (l: MapLetter) => void }) {
  const g = gridOf(map);
  const list = map.letters.filter((l) => manage || !l.board);
  return (
    <>
      {list.map((l, i) => (
        <LetterMark key={l.id} l={l} side={list.slice(0, i).filter((x) => sameSpot(g, x, l)).length} near={!manage && !!onOpen && map.tokens.some((k) => k.mine && !k.companion && canReach(g, map.walls, k, letterSpot(g, l), LETTER_REACH))} active={active} onOpen={onOpen && (() => onOpen(l))} />
      ))}
    </>
  );
}

/** Dieselben Symbole im Editor, genau an ihrer Stelle */
export function PlanLetters({ letters, about }: { letters: MapLetter[]; about: (id: string) => { title: string; kind: LetterKind } | undefined }) {
  return (
    <>
      {letters.map((l) => (
        <LetterMark key={l.id} l={{ ...l, title: '', kind: 'letter', ...about(l.letterId), board: null }} near={false} active={false} />
      ))}
    </>
  );
}
