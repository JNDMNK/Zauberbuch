import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, BookOpen, Check, Pin, ScrollText, Tv } from 'lucide-react';
import { BOARD_REACH, canReach, gridOf, type DisplaySettingsDto, type MapBoardDto, type MapBoardViewDto, type StoryMapDto } from '@zauberbuch/shared';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { LetterIcon, MapLetterDialog } from '../letters/LetterView';
import { CorkBoard, QuestNote, RespondButtons, noteTilt } from '../quests/QuestBits';

/** Verknüpfte schwarze Bretter auf der Karte; bei Spielern hervorgehoben, sobald ihre Figur nah genug steht */
export function BoardsLayer({ map, manage, active, onOpen }: { map: StoryMapDto; manage: boolean; active: boolean; onOpen: (b: MapBoardDto) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {map.boards.map((b) => {
        const near = manage || map.tokens.some((k) => k.mine && !k.companion && canReach(gridOf(map), map.walls, k, b, BOARD_REACH));
        const label = `${t('maps.board.board')}: ${b.name}`;
        return (
          <button
            key={b.id}
            type="button"
            className={`absolute z-[7] flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#6b4423] text-white shadow ${near ? '' : 'opacity-70'} ${active ? '' : 'pointer-events-none'}`}
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onOpen(b)}
            title={`${label} · ${t(manage ? 'maps.board.show' : 'maps.board.open')}`}
            aria-label={label}
            data-testid="map-board"
          >
            {near && !manage && <span className="pointer-events-none absolute inset-[-4px] animate-pulse rounded-full ring-4 ring-amber-400" aria-hidden="true" />}
            <ScrollText className="h-4 w-4" />
          </button>
        );
      })}
    </>
  );
}

/** Spieler: Brett lesen und Zettel annehmen, nur auf dem eigenen Gerät */
export function BoardDialog({ mapId, thingId, onClose }: { mapId: string; thingId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [view, setView] = useState<MapBoardViewDto | null>(null);
  /** gerade gelesener Brief am Brett */
  const [letter, setLetter] = useState<string | null>(null);
  const load = useCallback(
    () =>
      void api.mapBoard(mapId, thingId).then(setView, (err) => {
        // zu weit weg, vom DM gesperrt oder gelöscht; ein Verbindungsfehler schließt das Fenster nicht
        if (!(err instanceof ApiError) || (err.status !== 403 && err.status !== 404)) return;
        toast.error(errorMessage(t, err));
        onClose();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId, thingId],
  );
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'quests' || e.type === 'maps', load);
  if (!view) return null;
  // danach geht es zurück zum Brett
  if (letter) return <MapLetterDialog mapId={mapId} markId={letter} onClose={() => (setLetter(null), load())} />;
  return (
    <Modal open onClose={onClose} title={t('maps.board.board')} size="max-w-5xl">
      <div className="space-y-3" data-testid="board-dialog">
        <CorkBoard board={view.board}>
          {view.letters.map((l) => (
            <BoardLetter key={l.id} letter={l} onOpen={() => setLetter(l.id)} />
          ))}
          {view.quests.length === 0 && view.letters.length > 0 ? null : view.quests.length === 0 ? (
            <li className="col-span-full rounded bg-[#f6ecd2]/80 p-4 text-center text-sm italic text-ink">{t('maps.board.empty')}</li>
          ) : (
            view.quests.map((q) => (
              <QuestNote key={q.id} quest={q} rotate={noteTilt(q.id)}>
                {q.myResponse === 'accepted' ? (
                  <p className="flex items-center justify-end gap-1 text-sm font-semibold text-emerald-800">
                    <Check className="h-4 w-4" />
                    {t('maps.board.taken')}
                  </p>
                ) : (
                  (q.offer?.kind === 'board' || q.offer?.open) && <RespondButtons quest={q} onDone={load} acceptOnly />
                )}
              </QuestNote>
            ))
          )}
        </CorkBoard>
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            <ArrowLeft className="h-4 w-4" />
            {t('maps.board.back')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Brief oder Zettel am Brett: Überschrift und Absender, ein Klick öffnet ihn */
function BoardLetter({ letter, onOpen }: { letter: MapBoardViewDto['letters'][number]; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <li className={`relative rounded-sm p-4 pt-6 text-ink shadow-[2px_4px_10px_rgba(0,0,0,0.35)] ${letter.kind === 'note' ? 'bg-[#f8e9a8]' : 'bg-[#f6ecd2]'}`} style={{ transform: `rotate(${noteTilt(letter.id)}deg)` }} data-testid="board-letter">
      <Pin className="absolute left-1/2 top-1 h-4 w-4 -translate-x-1/2 fill-red-700 text-red-900" aria-hidden="true" />
      <h4 className="flex items-start gap-2 font-display text-lg font-bold leading-tight">
        <LetterIcon kind={letter.kind} className="mt-0.5 h-5 w-5 shrink-0" />
        <span className="min-w-0 break-words">{letter.title}</span>
      </h4>
      {letter.sender && <p className="mt-1 text-sm italic">{letter.sender}</p>}
      <button type="button" className="btn-primary mt-3 !px-3 !py-1 text-sm" onClick={onOpen} aria-label={`${t('letters.read')}: ${letter.title}`}>
        <BookOpen className="h-4 w-4" />
        {t('letters.read')}
      </button>
    </li>
  );
}

/** DM: Hinweis, solange die Tisch-Anzeige ein Brett dieser Karte zeigt, mit dem Weg zurück */
export function BoardBar({ storyId, map }: { storyId: string; map: StoryMapDto }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [display, setDisplay] = useState<DisplaySettingsDto | null>(null);
  const load = useCallback(() => void api.displaySettings(storyId).then(setDisplay, () => undefined), [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'display' && e.storyId === storyId, load);
  const state = display?.path && display.mapId === map.id && display.state.kind === 'board' ? display.state : null;
  if (!state?.back) return null;
  const back = state.back;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-[#6b4423] bg-[#f6ecd2] px-3 py-1.5 text-sm text-ink" role="status" data-testid="board-bar">
      <Tv className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-[10rem] flex-1 font-semibold">{t('maps.board.onDisplay', { name: map.boards.find((b) => b.boardId === state.id)?.name ?? '' })}</span>
      <button type="button" className="btn-primary min-h-9 !px-2.5 !py-0.5 text-sm" onClick={() => void api.setDisplay(storyId, back).then(setDisplay, (err) => toast.error(errorMessage(t, err)))}>
        <ArrowLeft className="h-4 w-4" />
        {t('maps.board.back')}
      </button>
    </div>
  );
}
