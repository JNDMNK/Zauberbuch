import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Eye, EyeOff, X } from 'lucide-react';
import { COVER_BONUS, type Cover, type SightDirection, type SightDto, type StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';

export type SightPick = { from: string; to: string | null };

/** Ergebnis vom Server; wird neu gerechnet, sobald sich auf der Karte etwas ändert (Figur, Tür, Licht) */
export function useSight(map: StoryMapDto, pick: SightPick | null) {
  const { t } = useTranslation();
  const [sight, setSight] = useState<SightDto | null>(null);
  const [error, setError] = useState('');
  const from = pick?.from;
  const to = pick?.to;
  useEffect(() => {
    if (!from || !to) return (setSight(null), setError(''));
    const ctrl = new AbortController();
    api.mapSight(map.id, from, to, ctrl.signal).then(
      (r) => (setSight(r.sight), setError('')),
      (err) => (err as Error).name !== 'AbortError' && (setSight(null), setError(errorMessage(t, err))),
    );
    return () => ctrl.abort();
  }, [map, from, to, t]);
  // Ergebnis des vorigen Paars nicht mehr zeigen, während neu gerechnet wird
  return { sight: sight && sight.fromId === from && sight.toId === to ? sight : null, error };
}

const COLOR: Record<Cover, string> = { none: '#22c55e', half: '#facc15', threeQuarters: '#f97316', total: '#dc2626' };
const colorOf = (d: SightDirection) => (d.sees === false ? COLOR.total : COLOR[d.cover]);

/** Linie zwischen den beiden Figuren mit dem Ergebnis am Ziel */
export function SightLineLayer({ map, pick, sight }: { map: StoryMapDto; pick: SightPick; sight: SightDto | null }) {
  const { t } = useTranslation();
  const a = map.tokens.find((x) => x.id === pick.from);
  const b = map.tokens.find((x) => x.id === pick.to);
  if (!a || !b) return null;
  const d = sight?.forth;
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 z-[6] h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <line x1={a.x * 1000} y1={a.y * 1000} x2={b.x * 1000} y2={b.y * 1000} stroke="#1c1917" strokeOpacity="0.6" strokeWidth="6" vectorEffect="non-scaling-stroke" />
        <line x1={a.x * 1000} y1={a.y * 1000} x2={b.x * 1000} y2={b.y * 1000} stroke={d ? colorOf(d) : '#e7e5e4'} strokeWidth="3" strokeDasharray={d?.sees === false ? '6 6' : undefined} vectorEffect="non-scaling-stroke" data-testid="sight-line" />
      </svg>
      {d && (
        <span
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-bold text-neutral-900 shadow"
          style={{ left: `${((a.x + b.x) / 2) * 100}%`, top: `${((a.y + b.y) / 2) * 100}%`, background: d.sees === false ? '#fecaca' : COLOR[d.cover] }}
        >
          {d.blockedBy === 'dark' ? t('maps.sight.dark') : d.blockedBy === 'zone' ? t('maps.sight.zone') : t(`maps.sight.cover.${d.cover}`)}
        </span>
      )}
    </>
  );
}

function Direction({ map, fromId, toId, d }: { map: StoryMapDto; fromId: string; toId: string; d: SightDirection }) {
  const { t } = useTranslation();
  const name = (id: string) => map.tokens.find((x) => x.id === id)?.label ?? '?';
  const bonus = COVER_BONUS[d.cover];
  const Icon = d.sees === false ? EyeOff : Eye;
  const parts = [
    d.sees === null ? t('maps.sight.unknown') : d.sees ? t('maps.sight.sees') : t(d.blockedBy === 'dark' ? 'maps.sight.tooDark' : d.blockedBy === 'zone' ? 'maps.sight.inZone' : 'maps.sight.noLine'),
    d.cover !== 'total' && (d.cover === 'none' ? t('maps.sight.cover.none') : `${t(`maps.sight.cover.${d.cover}`)} (${t('maps.sight.bonus', { bonus })})`),
    d.reason === 'cliff' && t('maps.sight.cliff'),
    d.reason === 'window' && t('maps.sight.window'),
    d.reason === 'creature' && t('maps.sight.creature', { names: d.creatures.map(name).join(', ') }),
    d.cover === 'total' && t('maps.sight.noTarget'),
    d.sees && d.light === 'dim' && t('maps.sight.dim'),
  ].filter(Boolean);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className={`h-4 w-4 shrink-0 ${d.sees === false ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`} />
      <span>
        <strong>
          {name(fromId)} → {name(toId)}:
        </strong>{' '}
        {parts.join(' · ')}
      </span>
    </span>
  );
}

/** Zeile unter der Werkzeugleiste: Anleitung, danach beide Richtungen */
export function SightPanel({ map, pick, sight, error, onChange }: { map: StoryMapDto; pick: SightPick | null; sight: SightDto | null; error: string; onChange: (p: SightPick | null) => void }) {
  const { t, i18n } = useTranslation();
  const from = map.tokens.find((x) => x.id === pick?.from);
  if (!pick || !from) return <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.sight.hint')}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" role="status" data-testid="sight-result">
      {!pick.to ? (
        <span className="text-parchment-700 dark:text-parchment-400">{t('maps.sight.pickTarget', { name: from.label })}</span>
      ) : error ? (
        <span className="text-red-700 dark:text-red-400">{error}</span>
      ) : sight ? (
        <>
          <Direction map={map} fromId={sight.fromId} toId={sight.toId} d={sight.forth} />
          <Direction map={map} fromId={sight.toId} toId={sight.fromId} d={sight.back} />
          <span className="tabular-nums">{t('maps.sight.distance', { m: sight.distanceM.toLocaleString(i18n.language) })}</span>
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => onChange({ from: sight.toId, to: sight.fromId })}>
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {t('maps.sight.swap')}
          </button>
        </>
      ) : null}
      <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => onChange(null)}>
        <X className="h-3.5 w-3.5" />
        {t('maps.sight.clear')}
      </button>
    </div>
  );
}
