import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, RotateCcw, Trash2 } from 'lucide-react';
import { sizeToCells, type MapFoe, type MonsterTemplateDto } from '@zauberbuch/shared';
import { Spinner } from '../../ui';
import { SearchBox, matchScore } from './controls';

/** Monster-Datenbank zum Aufstellen: antippen, dann auf die Karte tippen */
export function FoePalette({ list, value, hidden, onPick, onHidden }: { /** null = lädt noch */ list: MonsterTemplateDto[] | null; value: string | null; hidden: boolean; onPick: (m: MonsterTemplateDto) => void; onHidden: (v: boolean) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const shown = useMemo(() => (list ?? []).map((m) => ({ m, n: q.trim() ? matchScore(q, m.name, '') : 1 })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.m), [list, q]);
  if (!list) return <Spinner className="mx-auto my-3 h-5 w-5" />;
  if (!list.length)
    return (
      <p className="py-2 text-sm">
        {t('bestiary.noTemplatesYet')}{' '}
        <Link to="/combat/bestiary" target="_blank" className="underline">
          {t('bestiary.toDatabase')}
        </Link>
      </p>
    );
  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        <SearchBox value={q} onChange={setQ} label={t('maps.foe.search')} />
        <button type="button" className={`${hidden ? 'chip-on' : 'chip-off'} min-h-11 shrink-0`} aria-pressed={hidden} onClick={() => onHidden(!hidden)} title={t('maps.foe.hiddenHint')}>
          <EyeOff className="mr-1 inline h-4 w-4" />
          {t('maps.foe.hide')}
        </button>
      </div>
      <div role="radiogroup" aria-label={t('maps.foe.monster')} className="grid grid-cols-1 gap-1.5 pb-2 sm:grid-cols-2 lg:grid-cols-1">
        {shown.map((m) => {
          const n = sizeToCells(m.stats.size);
          return (
            <button key={m.id} type="button" role="radio" aria-checked={value === m.id} aria-label={m.name} onClick={() => onPick(m)} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5 text-left ${value === m.id ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-400/70 hover:bg-parchment-200/80 dark:border-night-700 dark:hover:bg-night-700'}`}>
              <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
              <span className="shrink-0 text-xs opacity-80">{[m.stats.cr && `${t('maps.foe.cr')} ${m.stats.cr}`, `${m.hp} ${t('bestiary.hpShort')}`, n > 1 && `${n} × ${n}`].filter(Boolean).join(' · ')}</span>
            </button>
          );
        })}
        {!shown.length && <p className="py-2 text-sm">{t('bestiary.noMatch')}</p>}
      </div>
    </>
  );
}

/** angetipptes Monster */
export function FoePick({ foe, onHidden, onAgain, onRemove }: { foe: MapFoe; onHidden: () => void; onAgain: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const wide = 'btn-secondary min-h-11 w-full';
  return (
    <>
      {foe.combatantId ? (
        <>
          <p className="text-sm">{t('maps.foe.used')}</p>
          <button type="button" className={wide} onClick={onAgain}>
            <RotateCcw className="h-4 w-4" />
            {t('maps.foe.again')}
          </button>
        </>
      ) : (
        <button type="button" className={`${foe.hidden ? 'btn-primary' : 'btn-secondary'} min-h-11 w-full`} aria-pressed={foe.hidden} onClick={onHidden} title={t('maps.foe.hiddenHint')}>
          {foe.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {t('maps.foe.hide')}
        </button>
      )}
      <button type="button" className={`${wide} text-red-800 dark:text-red-300`} onClick={onRemove}>
        <Trash2 className="h-4 w-4" />
        {t('common.delete')}
      </button>
    </>
  );
}
