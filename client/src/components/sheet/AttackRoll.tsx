import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices } from 'lucide-react';
import { abilityModifier, attackBonus, attackDamageRoll, formatModifier, spendAmmo, type BeastAttack, type SheetAttack } from '@zauberbuch/shared';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { roll, RollResultCards, type RollMode, type RollOut } from './Casting';
import { useSheet } from './SheetContext';
import { OwnField, ownOk, parseOwn } from '../rolls/OwnRoll';

/**
 * Waffenangriff würfeln: Angriff (W20 + Angriffsbonus, Vorteil/Nachteil) und Schaden aus dem Schadensfeld.
 * Natürliche 20 = kritischer Treffer (Schadenswürfel doppelt), natürliche 1 = daneben (kein Schaden).
 */
export function AttackRollButton({ attack }: { attack: SheetAttack }) {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const [open, setOpen] = useState(false);
  const name = attack.name || t('sheet.attack.name');
  return (
    <>
      <button type="button" className="btn-icon h-7 w-7 print:hidden" onClick={() => setOpen(true)} title={t('attackRoll.button', { name })} aria-label={t('attackRoll.button', { name })}>
        <Dices className="h-4 w-4" />
      </button>
      {open && (
        <AttackRollDialog
          name={name}
          bonus={attackBonus(sheet, attack)}
          damage={attack.damage}
          mod={attack.ability === 'none' ? 0 : abilityModifier(sheet.abilities[attack.ability])}
          damageType={attack.damageType}
          ammo={attack.ammo}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Angriff eines Begleiters oder der Tiergestalt (fester Bonus, Schaden inkl. Modifikator) */
export function BeastAttackButton({ attack, owner }: { attack: BeastAttack; owner: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const name = `${owner}: ${attack.name || t('sheet.attack.name')}`;
  return (
    <>
      <button type="button" className="btn-icon h-7 w-7 print:hidden" onClick={() => setOpen(true)} title={t('attackRoll.button', { name })} aria-label={t('attackRoll.button', { name })}>
        <Dices className="h-4 w-4" />
      </button>
      {open && <AttackRollDialog name={name} bonus={attack.bonus} damage={attack.damage} mod={0} damageType={attack.damageType} onClose={() => setOpen(false)} />}
    </>
  );
}

export function AttackRollDialog({ name, bonus, damage, mod, damageType, ammo = '', onClose, onDone }: { name: string; bonus: number; damage: string; mod: number; damageType: string; ammo?: string; onClose: () => void; /** Angriff gewürfelt */ onDone?: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, set, storyId, readOnly } = useSheet();
  const [mode, setMode] = useState<RollMode>('normal');
  const [results, setResults] = useState<RollOut[] | null>(null);
  const [busy, setBusy] = useState(false);
  const charName = sheet.identity.name;
  const preview = attackDamageRoll(damage, mod);
  const typeLabel = damageType ? ` (${damageType})` : '';
  const ammoLeft = ammo.trim() ? [...sheet.inventory, ...sheet.extraEquipment].filter((i) => i.name.trim().toLocaleLowerCase('de') === ammo.trim().toLocaleLowerCase('de')).reduce((n, i) => n + i.qty, 0) : null;

  const [ownAttack, setOwnAttack] = useState('');
  const [ownDamage, setOwnDamage] = useState('');
  const own = { attack: parseOwn(ownAttack), damage: parseOwn(ownDamage, 0) };
  const ownReady = ownOk(ownAttack) && ownOk(ownDamage, 0) && (own.attack !== null || own.damage !== null);

  /** manual: nur die eingetragenen Ergebnisse festhalten, die App würfelt nichts dazu */
  const go = async (withAttack: boolean, manual = false) => {
    // Munition: ein Schuss wird abgezogen; ohne Vorrat kein Angriff
    if (withAttack && ammo.trim() && !readOnly) {
      const next = spendAmmo(sheet, ammo);
      if (!next) {
        toast.error(t('ammo.empty', { name: ammo }));
        return;
      }
      set([], next);
    }
    setBusy(true);
    try {
      const out: RollOut[] = [];
      let crit = false;
      let hit = true;
      if (withAttack) {
        const a = await roll(storyId, { '20': 1 }, bonus, mode, `${name} – ${t('attackRoll.attack')}${mode !== 'normal' ? ` (${t(`cast.modes.${mode}`)})` : ''}`, charName, manual ? own.attack! : undefined);
        const nat = a.dice.find((d) => d.sides === 20)?.value;
        crit = nat === 20;
        hit = nat !== 1;
        out.push(a);
      }
      const dmg = attackDamageRoll(damage, mod, crit);
      if (dmg && hit && (!manual || own.damage !== null)) out.push(await roll(storyId, dmg.pool, dmg.modifier, 'normal', `${name} – ${t('attackRoll.damage')}${typeLabel}${crit ? ` – ${t('cast.crit')}` : ''}`, charName, manual ? own.damage! : undefined));
      setResults(out);
      setOwnAttack('');
      setOwnDamage('');
      if (withAttack) onDone?.();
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
            <dd className="font-semibold">{preview ? `${preview.expression}${typeLabel}` : <span className="font-normal italic">{damage ? t('attackRoll.damageUnreadable', { text: damage }) : t('attackRoll.noDamage')}</span>}</dd>
            {ammoLeft !== null && (
              <>
                <dt className="text-parchment-700 dark:text-parchment-400">{t('ammo.label')}</dt>
                <dd className={`font-semibold ${ammoLeft === 0 ? 'text-red-800 dark:text-red-300' : ''}`} data-testid="ammo-left">
                  {t('ammo.left', { name: ammo, count: ammoLeft })}
                </dd>
              </>
            )}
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
          <form
            className="space-y-2 border-t border-parchment-400/50 pt-3 dark:border-night-700"
            onSubmit={(e) => {
              e.preventDefault();
              if (ownReady && !busy) void go(own.attack !== null, true);
            }}
          >
            <OwnField label={t('rolls.ownAttack')} value={ownAttack} onChange={setOwnAttack} />
            {preview && <OwnField label={t('rolls.ownDamage')} value={ownDamage} onChange={setOwnDamage} min={0} />}
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 text-xs text-parchment-700 dark:text-parchment-400">{t('attackRoll.ownHint')}</p>
              <button type="submit" className="btn-secondary" disabled={busy || !ownReady}>
                {t('rolls.enter')}
              </button>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
}
