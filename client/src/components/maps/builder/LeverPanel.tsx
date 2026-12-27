import { useTranslation } from 'react-i18next';
import { Link2 } from 'lucide-react';
import { leverTargets, type LeverTarget, type MapPlan, type Thing } from '@zauberbuch/shared';

const KINDS = ['gate', 'door', 'secret', 'light'] as const satisfies readonly LeverTarget['kind'][];

/** Einstellungen eines gewählten Hebels: womit er verbunden ist und wer ihn umlegen darf */
export function LeverPanel({ plan, lever, wiring, onWire, onPlayers }: { plan: MapPlan; lever: Thing; wiring: boolean; onWire: (on: boolean) => void; onPlayers: (v: boolean) => void }) {
  const { t } = useTranslation();
  const linked = new Set(lever.lever?.targets);
  const hits = linked.size ? leverTargets(plan).filter((x) => linked.has(x.id)) : [];
  const list = KINDS.map((k) => [k, hits.filter((x) => x.kind === k).length] as const).filter(([, n]) => n);
  return (
    <section className="shrink-0 space-y-1.5 rounded-lg border border-parchment-400/60 p-2 text-sm dark:border-night-700" aria-label={t('maps.lever.lever')} data-testid="lever-panel">
      <p role="status">
        {wiring ? t('maps.lever.wireHint') : list.length ? t('maps.lever.moves', { list: list.map(([k, count]) => t(`maps.lever.count.${k}`, { count })).join(', ') }) : t('maps.lever.unlinked')}
      </p>
      <button type="button" className={`${wiring ? 'btn-primary' : 'btn-secondary'} min-h-11 w-full`} aria-pressed={wiring} onClick={() => onWire(!wiring)}>
        <Link2 className="h-4 w-4" />
        {t(wiring ? 'maps.lever.wireDone' : 'maps.lever.wire')}
      </button>
      {lever.lever && !wiring && (
        <label className="flex min-h-11 items-start gap-2.5 py-1">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={lever.lever.players} onChange={(e) => onPlayers(e.target.checked)} />
          <span>
            {t('maps.lever.players')}
            <span className="block text-xs opacity-80">{t('maps.lever.playersHint')}</span>
          </span>
        </label>
      )}
    </section>
  );
}
