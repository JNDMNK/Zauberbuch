import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Scan, Tv } from 'lucide-react';
import { clampTvFrame, gridOf, TV_MODES, TV_RATIO, tvFocus, tvFrameAround, type StoryMapDto, type TvFrame, type TvMode, type TvView } from '@zauberbuch/shared';
import { MENU_ITEM } from '../DropdownMenu';

const CORNERS = [
  ['nw', 'left-0 top-0 cursor-nwse-resize'],
  ['ne', 'left-full top-0 cursor-nesw-resize'],
  ['sw', 'left-0 top-full cursor-nesw-resize'],
  ['se', 'left-full top-full cursor-nwse-resize'],
] as const;
type Part = 'move' | (typeof CORNERS)[number][0];
const EDGES = ['inset-x-0 -top-2 h-4', 'inset-x-0 -bottom-2 h-4', 'inset-y-0 -left-2 w-4', 'inset-y-0 -right-2 w-4'];
/** kleinster Rahmen in Feldern */
const MIN_FIELDS = 6;

/** Auswahl im Menü „Zeigen“: welchen Ausschnitt der Karte der Fernseher zeigt */
export function TvViewMenu({ map, inCombat, onPick }: { map: StoryMapDto; inCombat: boolean; onPick: (v: TvView) => void }) {
  const { t } = useTranslation();
  const pick = (mode: TvMode) => {
    const frame = mode === 'frame' && !map.tvView.frame ? tvFrameAround(tvFocus(gridOf(map), map.tokens, inCombat)?.ideal ?? null, map.aspect) : map.tvView.frame;
    onPick({ mode, frame });
  };
  return (
    <div role="group" aria-label={t('maps.tv.title')} className="mt-1 border-t border-parchment-400/60 pt-1 dark:border-night-700">
      <p className="px-3 pb-0.5 pt-1 text-xs font-semibold">{t('maps.tv.title')}</p>
      {TV_MODES.map((mode) => (
        <button key={mode} type="button" role="menuitemradio" aria-checked={map.tvView.mode === mode} aria-label={t(`maps.tv.${mode}`)} className={MENU_ITEM} onClick={() => pick(mode)}>
          <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${map.tvView.mode === mode ? 'border-[5px] border-sky-600' : 'border-parchment-600'}`} aria-hidden="true" />
          <span>
            {t(`maps.tv.${mode}`)}
            {mode === 'auto' && <span className="block text-xs text-parchment-700 dark:text-parchment-400">{t('maps.tv.autoHint')}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** DM: Rahmen auf der Karte, den der Fernseher zeigt; an Rand und Schild verschieben, an den Ecken größer und kleiner */
export function TvFrameLayer({ map, aspect, stage, active, onSave, onWhole }: { map: StoryMapDto; aspect: number; stage: RefObject<HTMLDivElement | null>; /** greifbar (sonst nur zu sehen, während ein anderes Werkzeug gewählt ist) */ active: boolean; onSave: (f: TvFrame) => Promise<void>; onWhole: () => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<TvFrame | null>(null);
  const [drag, setDrag] = useState<{ part: Part; x: number; y: number; from: TvFrame } | null>(null);
  const f = draft ?? map.tvView.frame;
  if (!f) return null;
  const minW = Math.min(1, aspect / TV_RATIO, MIN_FIELDS * gridOf(map).cell);
  const height = (w: number) => (w * TV_RATIO) / aspect;
  /** dx und dy als Anteil des Bildes; beim Ziehen an einer Ecke bleibt die gegenüberliegende stehen */
  const moved = (from: TvFrame, part: Part, dx: number, dy: number): TvFrame => {
    if (part === 'move') return clampTvFrame({ ...from, x: from.x + dx, y: from.y + dy }, aspect, minW);
    const west = part.endsWith('w'), north = part.startsWith('n');
    const right = from.x + from.w, bottom = from.y + height(from.w);
    const grow = Math.max(from.w + (west ? -dx : dx), ((height(from.w) + (north ? -dy : dy)) * aspect) / TV_RATIO);
    const room = Math.min(west ? right : 1 - from.x, ((north ? bottom : 1 - from.y) * aspect) / TV_RATIO);
    const w = Math.min(room, Math.max(minW, grow));
    return clampTvFrame({ x: west ? right - w : from.x, y: north ? bottom - height(w) : from.y, w }, aspect, minW);
  };
  const store = (next: TvFrame) => {
    setDraft(next);
    void onSave(next).finally(() => setDraft((d) => (d === next ? null : d)));
  };
  const grab = (part: Part) => ({
    style: { touchAction: 'none' as const },
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ part, x: e.clientX, y: e.clientY, from: f });
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const r = stage.current?.getBoundingClientRect();
      if (drag && r) setDraft(moved(drag.from, drag.part, (e.clientX - drag.x) / r.width, (e.clientY - drag.y) / r.height));
    },
    onPointerUp: () => {
      setDrag(null);
      if (drag && draft) store(draft);
    },
    onPointerCancel: () => (setDrag(null), setDraft(null)),
  });
  const keys = (part: Part) => (e: KeyboardEvent) => {
    const step = gridOf(map).cell, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step / aspect], ArrowDown: [0, step / aspect] }[e.key];
    if (!d) return;
    e.preventDefault();
    store(moved(f, part, d[0], d[1]));
  };
  const box = { left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${height(f.w) * 100}%` };
  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-[4] overflow-hidden" aria-hidden="true">
        <div className="absolute border-2 border-sky-400" style={{ ...box, boxShadow: '0 0 0 200vmax rgba(0,0,0,0.45)' }} data-testid="tv-frame" />
      </div>
      {active && (
        <div className="pointer-events-none absolute z-[4]" style={box}>
          {EDGES.map((cls) => (
            <span key={cls} className={`pointer-events-auto absolute cursor-move ${cls}`} {...grab('move')} />
          ))}
        </div>
      )}
      {active && (
        <div className="pointer-events-none absolute z-[21]" style={box}>
          <div className={`absolute left-3 flex items-stretch overflow-hidden rounded bg-sky-700 text-xs font-semibold text-white shadow ${f.y > 0.06 ? 'bottom-full' : 'top-0'}`}>
            <button type="button" className="pointer-events-auto flex cursor-move items-center gap-1 whitespace-nowrap px-2 py-1" title={t('maps.tv.moveHint')} {...grab('move')} onKeyDown={keys('move')}>
              <Tv className="h-3.5 w-3.5" />
              {t('maps.tv.frameLabel')}
            </button>
            <button type="button" className="pointer-events-auto border-l border-white/40 px-2 hover:bg-sky-800" title={t('maps.tv.backToAll')} aria-label={t('maps.tv.backToAll')} onClick={onWhole}>
              <Scan className="h-3.5 w-3.5" />
            </button>
          </div>
          {CORNERS.map(([part, cls]) => (
            <button key={part} type="button" className={`pointer-events-auto absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center ${cls}`} aria-label={t('maps.tv.resize')} title={t('maps.tv.resize')} data-testid={`tv-frame-${part}`} {...grab(part)} onKeyDown={keys(part)}>
              <span className="h-3.5 w-3.5 rounded-full border-2 border-sky-700 bg-white shadow" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
