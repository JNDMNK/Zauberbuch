import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Minus, Plus } from 'lucide-react';
import { PLAN_MAX, PLAN_MIN, resizePlan, type MapPlan } from '@zauberbuch/shared';
import { Modal } from '../../Modal';
import { Swatch } from './controls';
import { renderPlan } from './paint';

const SIDES = ['top', 'bottom', 'left', 'right'] as const;
type Side = (typeof SIDES)[number];
const none: Record<Side, number> = { top: 0, left: 0, right: 0, bottom: 0 };

/** Karte an jeder Seite um Felder vergrößern oder beschneiden, mit Vorschau */
export function ResizeDialog({ plan, onApply, onClose }: { plan: MapPlan; onApply: (p: MapPlan) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const s = (k: string, o?: Record<string, unknown>) => t(`maps.builder.resize.${k}`, o);
  const [by, setBy] = useState(none);
  const cols = plan.cols + by.left + by.right, rows = plan.rows + by.top + by.bottom;
  const next = useMemo(() => resizePlan(plan, by), [plan, by]);
  const change = (k: Side, d: number) => {
    const v = { ...by, [k]: by[k] + d };
    const w = plan.cols + v.left + v.right, h = plan.rows + v.top + v.bottom;
    if (w >= PLAN_MIN && h >= PLAN_MIN && w <= PLAN_MAX && h <= PLAN_MAX) setBy(v);
  };
  const lost = (['things', 'traps', 'notes', 'letters', 'starts', 'foes', 'ways'] as const).flatMap((k) => {
    const count = (plan[k]?.length ?? 0) - (next[k]?.length ?? 0);
    return count > 0 ? [s(`lost.${k}`, { count })] : [];
  });
  const step = (k: Side, d: 1 | -1) => {
    const I = d > 0 ? Plus : Minus;
    const [now, min, max] = k === 'left' || k === 'right' ? [cols, PLAN_MIN, PLAN_MAX] : [rows, PLAN_MIN, PLAN_MAX];
    return (
      <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" disabled={d > 0 ? now >= max : now <= min} onClick={() => change(k, d)} aria-label={`${s(k)}: ${s(d > 0 ? 'more' : 'less')}`}>
        <I className="h-4 w-4" />
      </button>
    );
  };
  return (
    <Modal open title={s('title')} onClose={onClose} size="max-w-lg">
      <div className="space-y-4" data-testid="resize-dialog">
        <p className="text-sm">{s('hint')}</p>
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {SIDES.map((k) => (
            <div key={k} role="group" aria-label={s(k)} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 font-semibold">{s(k)}</span>
              {step(k, -1)}
              <span className="w-9 text-center font-semibold tabular-nums">{by[k] > 0 ? `+${by[k]}` : by[k] < 0 ? `−${-by[k]}` : 0}</span>
              {step(k, 1)}
            </div>
          ))}
        </div>
        <p className="text-center font-semibold" role="status">
          {plan.cols} × {plan.rows} → {cols} × {rows}
        </p>
        <div className="grid place-items-center overflow-hidden rounded-lg bg-[#15110f] p-2">
          {/* Größe je Fassung neu, deshalb der Schlüssel */}
          <Swatch
            key={`${by.left},${by.top},${by.right},${by.bottom}`}
            w={Math.round(Math.min(420, (230 * cols) / rows))}
            h={Math.round((Math.min(420, (230 * cols) / rows) * rows) / cols)}
            draw={(c) => (renderPlan(next, c.width / cols, c), (c.style.width = 'auto'), (c.style.height = 'auto'), (c.style.maxWidth = '100%'), (c.style.maxHeight = '230px'))}
          />
        </div>
        {lost.length > 0 && <p className="font-semibold text-red-800 dark:text-red-300">{s('losing', { list: lost.join(', ') })}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary min-h-11" disabled={SIDES.every((k) => !by[k])} onClick={() => onApply(next)}>
            <Check className="h-4 w-4" />
            {s('apply')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
