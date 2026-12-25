import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Flame, FlaskConical } from 'lucide-react';
import { HAZARDS, type Locale, type MapHazard, type StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { formatDice } from '../../lib/damage';
import { useToast } from '../../context/ToastContext';
import { useCombatNotices } from '../combat/useCombatNotices';

/** Schadensvorschläge durch Lava und Säure (nur DM): Schaden anpassen, halbieren, anwenden oder verwerfen */
export function HazardBox({ map, onChange }: { map: StoryMapDto; onChange?: (m: StoryMapDto) => void }) {
  const { t } = useTranslation();
  if (!map.hazards.length) return null;
  return (
    <ul className="space-y-1.5" role="status" aria-label={t('maps.hazard.title')} data-testid="hazards">
      {map.hazards.map((h) => (
        <HazardRow key={h.id} map={map} h={h} onChange={onChange} />
      ))}
    </ul>
  );
}

function HazardRow({ map, h, onChange }: { map: StoryMapDto; h: MapHazard; onChange?: (m: StoryMapDto) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const showNotices = useCombatNotices();
  const [amount, setAmount] = useState(String(h.amount));
  const [busy, setBusy] = useState(false);
  const Icon = h.kind === 'lava' ? Flame : FlaskConical;
  const value = /^\d{1,4}$/.test(amount) ? Number(amount) : null;
  const run = async (n: number | null) => {
    setBusy(true);
    try {
      if (n === null) onChange?.((await api.dismissHazard(map.id, h.id)).map);
      else {
        const r = await api.applyHazard(map.id, h.id, n);
        toast.success(t('maps.hazard.applied', { name: h.name, n }));
        showNotices(r.notices);
        onChange?.(r.map);
      }
    } catch (err) {
      setBusy(false);
      toast.error(errorMessage(t, err));
    }
  };
  const small = 'btn-secondary min-h-9 !px-2.5 !py-0.5 text-sm';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-orange-600 bg-orange-100 px-3 py-1.5 text-sm text-orange-950 dark:bg-orange-950 dark:text-orange-100">
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-[12rem] flex-1">
        <strong>{t(`maps.hazard.${h.reason}.${h.kind}`, { name: h.name })}</strong>
        <span className="block text-xs">
          {formatDice(h.dice, i18n.language as Locale, t)} = {h.total} {t(`damageType.${HAZARDS[h.kind].type}`)}
          {h.defense && ` · ${t(`maps.hazard.${h.defense}`, { n: h.amount })}`}
        </span>
      </span>
      <form
        className="flex flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (value !== null) void run(value);
        }}
      >
        <input className="input h-9 !w-16 !px-2 !py-0.5 text-center" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.trim())} aria-label={t('maps.hazard.amount', { name: h.name })} aria-invalid={value === null} />
        <button type="submit" className="btn-primary min-h-9 !px-2.5 !py-0.5 text-sm" disabled={busy || value === null}>
          {t('maps.hazard.apply')}
        </button>
        <button type="button" className={small} disabled={busy || value === null} onClick={() => setAmount(String(Math.floor((value ?? 0) / 2)))}>
          {t('maps.hazard.half')}
        </button>
        <button type="button" className={small} disabled={busy} onClick={() => void run(null)}>
          {t('maps.hazard.dismiss')}
        </button>
      </form>
    </li>
  );
}
