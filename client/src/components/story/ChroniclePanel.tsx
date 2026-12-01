import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ScrollText, Swords } from 'lucide-react';
import type { CalendarDto, ChronicleEntryDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Alert, PageSpinner } from '../ui';

const ICON = { session: ScrollText, quest: CheckCircle2, encounter: Swords, event: CalendarDays };

/** Infotafel → Chronik: Zeitstrahl der Kampagne (Sitzungsberichte, abgeschlossene Quests, Kämpfe, Kalender) */
export function ChroniclePanel({ storyId }: { storyId: string }) {
  const { t, i18n } = useTranslation();
  const [entries, setEntries] = useState<ChronicleEntryDto[] | null>(null);
  const [cal, setCal] = useState<CalendarDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    api.chronicle(storyId).then((r) => setEntries(r.entries), setError);
    api.calendar(storyId).then(setCal, () => setCal(null));
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => ['board', 'quests', 'combat', 'calendar'].includes(e.type) && 'storyId' in e && e.storyId === storyId, load);
  const gameDate = (d: ChronicleEntryDto['gameDate']) => (d ? `${d.day}. ${cal?.config.months[d.month]?.name ?? d.month + 1} ${d.year}${cal?.config.yearSuffix ? ` ${cal.config.yearSuffix}` : ''}` : null);
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!entries) return <PageSpinner />;
  if (!entries.length) return <div className="parchment px-6 py-10 text-center italic">{t('chronicle.empty')}</div>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('chronicle.hint')}</p>
      <ol className="relative space-y-4 border-l-2 border-parchment-400/70 pl-6 dark:border-night-700">
        {entries.map((e) => {
          const Icon = ICON[e.kind];
          return (
            <li key={e.id} className="relative">
              <span className="absolute -left-[2.15rem] top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-parchment-400 bg-parchment-50 dark:border-night-700 dark:bg-night-800">
                <Icon className="h-4 w-4" />
              </span>
              <div className="parchment p-3">
                <p className="text-xs text-parchment-700 dark:text-parchment-400">
                  {t(`chronicle.kinds.${e.kind}`)} · {gameDate(e.gameDate) ?? new Date(e.at).toLocaleDateString(i18n.language, { dateStyle: 'medium' })}
                </p>
                <h3 className="font-display font-bold">{e.link ? <Link to={e.link} className="hover:underline">{e.title}</Link> : e.title}</h3>
                {e.text && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm">{e.text}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
