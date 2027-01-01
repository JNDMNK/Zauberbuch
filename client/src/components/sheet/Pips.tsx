import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';

/** Vorrat zum Abstreichen (Ressourcen, Ladungen): bis 12 als anklickbare Kreise, darüber als Zähler */
export function Pips({ name, max, left, disabled, onChange }: { name: string; max: number; left: number; disabled: boolean; /** neuer Rest */ onChange: (left: number) => void }) {
  const { t } = useTranslation();
  if (max <= 12)
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label={`${name}: ${left}/${max}`}>
        {Array.from({ length: max }, (_, k) => {
          const available = k < left;
          return (
            <button
              key={k}
              type="button"
              disabled={disabled}
              onClick={() => onChange(available ? k : k + 1)}
              className={`h-5 w-5 rounded-full border-2 transition ${available ? 'border-parchment-800 bg-parchment-700 dark:border-parchment-300 dark:bg-parchment-400' : 'border-parchment-500 bg-transparent'}`}
              aria-label={t(available ? 'rest.useOne' : 'rest.regainOne')}
              title={t(available ? 'rest.useOne' : 'rest.regainOne')}
            />
          );
        })}
      </div>
    );
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`${name}: ${left}/${max}`}>
      <button type="button" className="btn-icon h-7 w-7" disabled={disabled || left <= 0} onClick={() => onChange(left - 1)} aria-label={t('rest.useOne')}>
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-[4rem] text-center font-display text-lg font-bold tabular-nums">
        {left}/{max}
      </span>
      <button type="button" className="btn-icon h-7 w-7" disabled={disabled || left >= max} onClick={() => onChange(left + 1)} aria-label={t('rest.regainOne')}>
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
