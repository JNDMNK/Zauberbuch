import { useTranslation } from 'react-i18next';
import { EyeOff, Minus, Plus, Tv } from 'lucide-react';
import { useClocks } from './useClocks';
import { ClockFace } from './ClockFace';

/** Fortschrittsuhren als schmale Leiste: DM stellt sie weiter, Spieler sehen die freigegebenen. Ohne Uhren unsichtbar. */
export function ClockStrip({ storyId, className = '' }: { storyId: string; className?: string }) {
  const { t } = useTranslation();
  const { clocks, canManage, tick } = useClocks(storyId);
  if (!clocks?.length) return null;
  return (
    <ul className={`flex flex-wrap gap-2 ${className}`} aria-label={t('clocks.title')} data-testid="clock-strip">
      {clocks.map((c) => {
        const full = c.filled >= c.segments;
        return (
          <li key={c.id} className={`flex max-w-full items-center gap-2 rounded-lg border bg-parchment-50/60 px-2 py-1 dark:bg-night-800/60 ${full ? 'border-red-700' : 'border-parchment-400/60 dark:border-night-700'}`} title={c.note || undefined}>
            <ClockFace clock={c} className="h-9 w-9" />
            <div className="min-w-0">
              <p className="flex items-center gap-1 text-sm font-semibold">
                <span className="truncate">{c.name}</span>
                {canManage && !c.visible && <EyeOff className="h-3 w-3 shrink-0 opacity-70" aria-label={t('clocks.hidden')} />}
                {canManage && c.tv !== 'off' && <Tv className="h-3 w-3 shrink-0 opacity-70" aria-label={t('clocks.onTv')} />}
              </p>
              <p className="text-xs tabular-nums text-parchment-700 dark:text-parchment-400">{full ? t('clocks.full') : t('clocks.count', { filled: c.filled, segments: c.segments })}</p>
            </div>
            {canManage && (
              <div className="flex">
                <button type="button" className="btn-icon h-8 w-8" disabled={c.filled <= 0} onClick={() => tick(c, -1)} aria-label={t('clocks.back', { name: c.name })}>
                  <Minus className="h-4 w-4" />
                </button>
                <button type="button" className="btn-icon h-8 w-8" disabled={full} onClick={() => tick(c, 1)} aria-label={t('clocks.forward', { name: c.name })}>
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
