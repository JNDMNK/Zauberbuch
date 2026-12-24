import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, XCircle } from 'lucide-react';
import type { PrepCheckDto, PrepItemDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useLiveEvent } from '../../hooks/useLiveEvents';

const ICON = {
  missing: <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />,
  warn: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />,
  ok: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />,
};
const RELEVANT = new Set(['plans', 'polls', 'maps', 'combat', 'handout', 'quests', 'game_night', 'board', 'character', 'party']);

/** DM: Was fehlt noch für den nächsten Spielabend? Eine Zeile als Zusammenfassung, aufgeklappt mit Verweisen */
export function PrepCheck({ storyId, planId, onNavigate }: { storyId: string; planId: string | null; onNavigate?: () => void }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<PrepCheckDto | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const load = useCallback(() => {
    api.prepCheck(storyId, planId).then(setData, () => undefined);
  }, [storyId, planId]);
  useEffect(load, [load]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // viele Ereignisse kurz hintereinander (z. B. Kampf) nur einmal nachladen
  useLiveEvent(
    (e) => RELEVANT.has(e.type) && (!('storyId' in e) || e.storyId === storyId),
    () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(load, 800);
    },
  );
  if (!data) return null;
  const missing = data.items.filter((i) => i.level === 'missing').length;
  const warn = data.items.filter((i) => i.level === 'warn').length;
  const text = (i: PrepItemDto) => {
    const body = t(`prep.items.${i.code}`, {
      names: i.names.join(', '),
      count: i.count ?? i.names.length,
      date: i.at ? new Date(i.at).toLocaleString(i18n.language, i.code === 'date' ? { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long' }) : '',
    });
    return i.step && i.stepKind ? `${t('prep.step', { n: i.step, kind: t(`plan.kinds.${i.stepKind}`) })} ${body}` : body;
  };
  return (
    <section className="rounded-lg border border-parchment-400/60 bg-parchment-100/60 dark:border-night-700 dark:bg-night-900/40" data-testid="prep-check">
      <button type="button" className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <ClipboardCheck className="h-4 w-4" />
        <span className="font-semibold">{t('prep.title')}</span>
        <span className={`text-sm ${missing ? 'font-semibold text-red-800 dark:text-red-300' : warn ? 'text-amber-800 dark:text-amber-300' : 'text-emerald-800 dark:text-emerald-300'}`}>
          {missing || warn ? [missing && t('prep.missing', { count: missing }), warn && t('prep.warn', { count: warn })].filter(Boolean).join(' · ') : t('prep.ready')}
        </span>
      </button>
      {open && (
        <ul className="space-y-1 px-3 pb-3 text-sm">
          {data.items.map((i, n) => (
            <li key={n} className="flex items-start gap-2">
              {ICON[i.level]}
              <span className="min-w-0 flex-1">
                <span className="sr-only">{t(`prep.level.${i.level}`)}: </span>
                {text(i)}
              </span>
              {i.link && (
                <Link to={i.link} className="shrink-0 underline" onClick={onNavigate}>
                  {t('prep.go')}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
