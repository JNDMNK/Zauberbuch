import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices } from 'lucide-react';
import { abilityModifier, attackBonus, attackDamageRoll, formatModifier, type SheetAttack } from '@zauberbuch/shared';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { roll, RollResultCards, type RollMode, type RollOut } from './Casting';
import { useSheet } from './SheetContext';

/**
 * Waffenangriff würfeln: Angriff (W20 + Angriffsbonus, Vorteil/Nachteil) und Schaden aus dem Schadensfeld.
 * Natürliche 20 = kritischer Treffer (Schadenswürfel doppelt), natürliche 1 = daneben (kein Schaden).
 */
export function AttackRollButton({ attack }: { attack: SheetAttack }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-icon h-7 w-7 print:hidden" onClick={() => setOpen(true)} title={t('attackRoll.button', { name: attack.name || t('sheet.attack.name') })} aria-label={t('attackRoll.button', { name: attack.name || t('sheet.attack.name') })}>
        <Dices className="h-4 w-4" />
      </button>
      {open && <AttackRollDialog attack={attack} onClose={() => setOpen(false)} />}
    </>
  );
}

function AttackRollDialog({ attack, onClose }: { attack: SheetAttack; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, storyId } = useSheet();
  const [mode, setMode] = useState<RollMode>('normal');
  const [results, setResults] = useState<RollOut[] | null>(null);
  const [busy, setBusy] = useState(false);
  const bonus = attackBonus(sheet, attack);
  const mod = attack.ability === 'none' ? 0 : abilityModifier(sheet.abilities[attack.ability]);
  const name = attack.name || t('sheet.attack.name');
  const charName = sheet.identity.name;
  const preview = attackDamageRoll(attack.damage, mod);
  const typeLabel = attack.damageType ? ` (${attack.damageType})` : '';

  const go = async (withAttack: boolean, forceCrit = false) => {
    setBusy(true);
    try {
      const out: RollOut[] = [];
      let crit = forceCrit;
      let hit = true;
      if (withAttack) {
        const a = await roll(storyId, { '20': 1 }, bonus, mode, `${name} – ${t('attackRoll.attack')}${mode !== 'normal' ? ` (${t(`cast.modes.${mode}`)})` : ''}`, charName);
        const nat = a.dice.find((d) => d.sides === 20)?.value;
        crit = nat === 20;
        hit = nat !== 1;
        out.push(a);
      }
      const dmg = attackDamageRoll(attack.damage, mod, crit);
      if (dmg && hit) out.push(await roll(storyId, dmg.pool, dmg.modifier, 'normal', `${name} – ${t('attackRoll.damage')}${typeLabel}${crit ? ` – ${t('cast.crit')}` : ''}`, charName));
      setResults(out);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const nat = results?.[0]?.label.includes(t('attackRoll.attack')) ? results[0].dice.find((d) => d.sides === 20)?.value : undefined;
  return (
    <Modal open onClose={onClose} title={t('attackRoll.title', { name })} size="max-w-md">
      {results ? (
        <div className="space-y-3" aria-live="polite">
          <RollResultCards results={results} />
          {nat === 20 && <p className="font-semibold text-emerald-800 dark:text-emerald-300">{t('attackRoll.crit')}</p>}
          {nat === 1 && <p className="font-semibold text-red-800 dark:text-red-300">{t('attackRoll.fumble')}</p>}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(storyId ? 'cast.rolledShared' : 'cast.rolledLocal')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setResults(null)}>
              {t('attackRoll.again')}
            </button>
            <button type="button" className="btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-parchment-700 dark:text-parchment-400">{t('attackRoll.attack')}</dt>
            <dd className="font-semibold">1W20 {formatModifier(bonus)}</dd>
            <dt className="text-parchment-700 dark:text-parchment-400">{t('attackRoll.damage')}</dt>
            <dd className="font-semibold">{preview ? `${preview.expression}${typeLabel}` : <span className="font-normal italic">{attack.damage ? t('attackRoll.damageUnreadable', { text: attack.damage }) : t('attackRoll.noDamage')}</span>}</dd>
          </dl>
          <fieldset>
            <legend className="label">{t('cast.mode')}</legend>
            <div className="flex flex-wrap gap-2">
              {(['normal', 'advantage', 'disadvantage'] as const).map((m) => (
                <label key={m} className="chip-check">
                  <input type="radio" name="atk-mode" checked={mode === m} onChange={() => setMode(m)} />
                  {t(`cast.modes.${m}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('attackRoll.hint')}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {preview && (
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void go(false)}>
                {t('attackRoll.damageOnly')}
              </button>
            )}
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void go(true)}>
              {busy ? <Spinner className="h-4 w-4" /> : <Dices className="h-4 w-4" />}
              {t(preview ? 'attackRoll.rollBoth' : 'attackRoll.rollAttack')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
