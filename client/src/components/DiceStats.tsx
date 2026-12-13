import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudRain, Sparkles } from 'lucide-react';
import type { DiceStatsDto, DiceStatsRange, DiceStatsRow } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { useLiveEvent } from '../hooks/useLiveEvents';
import { Spinner } from './ui';

const who = (r: DiceStatsRow) => r.characterName || r.username;
const fmt = (n: number | null, lang: string) => (n === null ? '–' : n.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Glückspilz / Pechvogel als zwei Kärtchen */
export function LuckCards({ stats, big = false }: { stats: DiceStatsDto; big?: boolean }) {
  const { t, i18n } = useTranslation();
  if (!stats.lucky && !stats.unlucky) return null;
  const card = (r: DiceStatsRow, kind: 'lucky' | 'unlucky') => (
    <div
      key={kind}
      className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${kind === 'lucky' ? 'border-emerald-500/50 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100' : 'border-sky-500/50 bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-100'}`}
      data-testid={`dice-${kind}`}
    >
      {kind === 'lucky' ? <Sparkles className={big ? 'h-10 w-10' : 'h-5 w-5'} /> : <CloudRain className={big ? 'h-10 w-10' : 'h-5 w-5'} />}
      <div>
        <p className={`font-display font-bold ${big ? 'text-3xl' : 'text-sm'}`}>{t(`diceStats.${kind}`)}</p>
        <p className={big ? 'text-2xl' : 'text-sm'}>
          {who(r)} · {t('diceStats.avg', { avg: fmt(r.avgD20, i18n.language) })}
          {r.nat20 > 0 && ` · ${t('diceStats.nat20', { count: r.nat20 })}`}
          {r.nat1 > 0 && ` · ${t('diceStats.nat1', { count: r.nat1 })}`}
        </p>
      </div>
    </div>
  );
  return (
    <div className={`grid gap-2 ${big ? 'md:grid-cols-2 md:gap-6' : 'sm:grid-cols-2'}`}>
      {stats.lucky && card(stats.lucky, 'lucky')}
      {stats.unlucky && card(stats.unlucky, 'unlucky')}
    </div>
  );
}

export function DiceStatsTable({ stats, big = false }: { stats: DiceStatsDto; big?: boolean }) {
  const { t, i18n } = useTranslation();
  if (stats.rows.length === 0) return <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('diceStats.empty')}</p>;
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${big ? 'text-2xl' : 'text-sm'}`} data-testid="dice-stats-table">
        <thead>
          <tr className="text-left text-parchment-700 dark:text-parchment-400">
            <th className="py-1 pr-2 font-semibold">{t('diceStats.who')}</th>
            <th className="px-2 text-right font-semibold">{t('diceStats.rolls')}</th>
            <th className="px-2 text-right font-semibold">{t('diceStats.d20')}</th>
            <th className="px-2 text-right font-semibold">{t('diceStats.avgHead')}</th>
            <th className="px-2 text-right font-semibold">20</th>
            <th className="pl-2 text-right font-semibold">1</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-parchment-300/70 dark:divide-night-700">
          {stats.rows.map((r) => (
            <tr key={`${r.userId}-${r.characterName}`}>
              <td className="py-1 pr-2">
                <span className="font-semibold">{who(r)}</span>
                {r.characterName && <span className="text-xs text-parchment-700 dark:text-parchment-400"> ({r.username})</span>}
              </td>
              <td className="px-2 text-right tabular-nums">{r.rolls}</td>
              <td className="px-2 text-right tabular-nums">{r.d20Rolls}</td>
              <td className="px-2 text-right font-semibold tabular-nums">{fmt(r.avgD20, i18n.language)}</td>
              <td className="px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">{r.nat20}</td>
              <td className="pl-2 text-right tabular-nums text-red-700 dark:text-red-400">{r.nat1}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Würfelstatistik einer Geschichte mit Umschalter „Heute“ / „Gesamt“ */
export function DiceStatsView({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const [range, setRange] = useState<DiceStatsRange>('session');
  const [stats, setStats] = useState<DiceStatsDto | null>(null);
  const load = () => {
    api.diceStats(storyId, range).then(setStats, () => setStats({ range, rows: [], lucky: null, unlucky: null }));
  };
  useEffect(load, [storyId, range]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveEvent((e) => e.type === 'dice' && e.storyId === storyId, load);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('diceStats.range')}>
        {(['session', 'all'] as const).map((r) => (
          <label key={r} className="chip-check">
            <input type="radio" name={`dice-stats-${storyId}`} checked={range === r} onChange={() => setRange(r)} />
            {t(`diceStats.ranges.${r}`)}
          </label>
        ))}
      </div>
      {!stats ? (
        <Spinner />
      ) : (
        <>
          <LuckCards stats={stats} />
          <DiceStatsTable stats={stats} />
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(range === 'session' ? 'diceStats.sessionHint' : 'diceStats.allHint')}</p>
        </>
      )}
    </div>
  );
}
