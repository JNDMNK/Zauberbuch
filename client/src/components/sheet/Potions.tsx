import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlaskConical } from 'lucide-react';
import { applyHealing, healRoll, healTarget, isDead, type CharacterSheet } from '@zauberbuch/shared';
import { errorMessage } from '../../lib/errors';
import { formatDice } from '../../lib/damage';
import { asLocale } from '../../lib/spellText';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { roll, RollResultCards, type RollOut } from './Casting';
import { useSheet } from './SheetContext';
import { OwnField, ownOk, parseOwn } from '../rolls/OwnRoll';

export function DrinkButton({ name, onClick, className = '' }: { name: string; onClick: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={`btn-secondary shrink-0 !px-2 !py-0.5 text-xs print:hidden ${className}`} onClick={onClick} aria-label={t('potion.drinkName', { name })} title={t('potion.drinkName', { name })}>
      <FlaskConical className="h-3.5 w-3.5" />
      {t('potion.drink')}
    </button>
  );
}

/**
 * Heiltrank trinken: würfelt die Heilung (in einer Geschichte im gemeinsamen Würfelverlauf), trägt sie im Bogen ein und
 * nimmt den Trank heraus. `take` liefert den Bogen ohne den Trank (null = nicht mehr da); `spend` gibt einen magischen
 * Gegenstand vorher auf dem Server ab.
 */
export function DrinkDialog({ name, dice, take = (s) => s, spend, onClose }: { name: string; dice: string; take?: (sheet: CharacterSheet) => CharacterSheet | null; spend?: () => Promise<void>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { sheet, set, storyId } = useSheet();
  // während gewürfelt wird, kann sich der Bogen ändern: immer vom neuesten Stand ausgehen
  const latest = useRef(sheet);
  latest.current = sheet;
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState('');
  const [done, setDone] = useState<{ roll: RollOut; gained: number; hp: number; max: number } | null>(null);
  const { hp, max } = healTarget(sheet);
  const dead = isDead(sheet);

  const drink = async () => {
    const what = healRoll(dice);
    if (!what) return;
    if (!take(latest.current)) return void toast.error(t('potion.gone', { name }));
    setBusy(true);
    try {
      const r = await roll(storyId, what.pool, what.modifier, 'normal', `${name} – ${t('damageType.healing')}`.slice(0, 120), sheet.identity.name, parseOwn(own, 0) ?? undefined);
      await spend?.();
      const taken = take(latest.current);
      if (!taken) return void toast.error(t('potion.gone', { name }));
      const healed = applyHealing(taken, r.total);
      set([], healed.sheet);
      setDone({ roll: r, gained: healed.gained, ...healTarget(healed.sheet) });
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={t('potion.title', { name })} size="max-w-md">
      {done ? (
        <div className="space-y-3" aria-live="polite">
          <RollResultCards results={[done.roll]} />
          <p className="font-semibold text-emerald-800 dark:text-emerald-300">{t('potion.healed', { count: done.gained, hp: done.max > 0 ? `${done.hp}/${done.max}` : done.hp })}</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-parchment-700 dark:text-parchment-400">{t('damageType.healing')}</dt>
            <dd className="font-semibold">{formatDice(dice, asLocale(i18n.language), t)}</dd>
            <dt className="text-parchment-700 dark:text-parchment-400">{sheet.wildShape.active ? t('potion.hpForm', { form: sheet.wildShape.form }) : t('sheet.hpCurrent')}</dt>
            <dd className="font-semibold tabular-nums">{max > 0 ? `${hp}/${max}` : hp}</dd>
          </dl>
          {dead ? <p className="text-sm font-semibold text-red-800 dark:text-red-300">{t('potion.dead')}</p> : max > 0 && hp >= max && <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">{t('potion.full')}</p>}
          {!dead && <OwnField label={t('rolls.ownHealing')} value={own} onChange={setOwn} min={0} />}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('potion.hint')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={busy || dead || !ownOk(own, 0)} onClick={() => void drink()}>
              {busy ? <Spinner className="h-4 w-4" /> : <FlaskConical className="h-4 w-4" />}
              {t('potion.drink')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
