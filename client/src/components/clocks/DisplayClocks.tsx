import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ClockFaceDto } from '@zauberbuch/shared';
import { ClockFace } from './ClockFace';

/** Uhren auf der Tisch-Anzeige: groß über dem ganzen Bild oder klein unten links; bewegt sich eine kleine, erscheint sie kurz groß */
export function DisplayClocks({ clocks }: { clocks: ClockFaceDto[] }) {
  const { t } = useTranslation();
  const before = useRef<Map<string, number> | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => {
    const old = before.current;
    before.current = new Map(clocks.map((c) => [c.id, c.filled]));
    const hit = old && clocks.find((c) => c.tv === 'edge' && old.has(c.id) && old.get(c.id) !== c.filled);
    if (hit) setMoved(hit.id);
  }, [clocks]);
  const state = clocks.map((c) => `${c.id}:${c.filled}`).join();
  useEffect(() => {
    if (!moved) return;
    const h = window.setTimeout(() => setMoved(null), 4000);
    return () => window.clearTimeout(h);
  }, [moved, state]);

  const large = clocks.filter((c) => c.tv === 'large');
  const edge = clocks.filter((c) => c.tv === 'edge');
  const pop = edge.find((c) => c.id === moved);
  const count = (c: ClockFaceDto) => (c.filled >= c.segments ? t('clocks.full') : t('clocks.count', { filled: c.filled, segments: c.segments }));
  // viele große Uhren teilen sich die Breite
  const size = large.length <= 2 ? 'h-[min(52vh,38vw)] w-[min(52vh,38vw)]' : 'h-[min(28vh,24vw)] w-[min(28vh,24vw)]';
  return (
    // der Fernseher ist immer dunkel, auch wenn der Browser hell eingestellt ist
    <div className="dark">
      {/* solange große Uhren das Bild füllen, schimmerten kleine nur dahinter durch */}
      {edge.length > 0 && large.length === 0 && (
        <ul className="pointer-events-none fixed bottom-[calc(1rem+var(--sab))] left-[calc(1rem+var(--sal))] z-30 flex max-w-[45vw] flex-col gap-2" data-testid="display-clocks-edge">
          {edge.map((c) => (
            <li key={c.id} className="flex items-center gap-3 self-start rounded-2xl bg-black/75 py-2 pl-2 pr-5 shadow-xl">
              <ClockFace clock={c} className="h-16 w-16" />
              <div className="min-w-0">
                <p className="truncate font-display text-2xl font-bold">{c.name}</p>
                <p className="text-lg tabular-nums text-parchment-300">{count(c)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {large.length > 0 && (
        <div className="safe-frame pointer-events-none fixed inset-0 z-30 flex flex-wrap content-center items-center justify-center gap-x-[6vw] gap-y-6 bg-black/85 p-6" data-testid="display-clocks-large">
          {large.map((c) => (
            <BigClock key={c.id} clock={c} count={count(c)} size={size} title={large.length <= 2 ? 'text-6xl' : 'text-3xl'} />
          ))}
        </div>
      )}
      {pop && large.length === 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center" aria-live="polite" data-testid="display-clock-moved">
          <div className="rounded-3xl bg-black/85 px-12 py-8 shadow-2xl">
            <BigClock clock={pop} count={count(pop)} size="h-[40vh] w-[40vh]" title="text-5xl" />
          </div>
        </div>
      )}
    </div>
  );
}

function BigClock({ clock, count, size, title }: { clock: ClockFaceDto; count: string; size: string; title: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-4 text-center">
      <p className={`max-w-[44vw] break-words font-display font-bold tracking-wide ${title}`}>{clock.name}</p>
      <ClockFace clock={clock} className={size} />
      <p className="font-display text-4xl font-bold tabular-nums text-parchment-200">{count}</p>
    </div>
  );
}
