import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins, Trash2 } from 'lucide-react';
import type { LootInput } from '@zauberbuch/shared';
import { CoinInputs, LootItemInput, useLootSuggestions } from './LootItemInput';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

type LootRow = { name: string; qty: number; target: string; magicItemId: string | null; catalogId: string | null; keyId: string | null };
/**
 * Beute verteilen: Münzen in die Gruppenkasse, aufgeteilt oder an einen Charakter; Gegenstände (mit Verweis auf
 * magische Gegenstände bzw. Wiki-Ausrüstung) in die Gruppenkasse oder direkt an Charaktere. Genutzt nach Kämpfen und
 * beim Abschluss von Quests (dann mit EP-Teil als children; leer abschicken erlaubt).
 */
export function LootDialog({ storyId, title, chars, splitAmong = [], intro, allowEmpty = false, submitLabel, onClose, onSubmit, children }: { storyId: string; title: string; chars: { id: string; name: string }[]; splitAmong?: string[]; intro?: ReactNode; allowEmpty?: boolean; submitLabel?: string; onClose: () => void; onSubmit: (loot: LootInput | null) => Promise<void>; children?: ReactNode }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [coins, setCoins] = useState<Record<'pp' | 'gp' | 'ep' | 'sp' | 'cp', number>>({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
  const [coinsTarget, setCoinsTarget] = useState('party');
  const [items, setItems] = useState<LootRow[]>([{ name: '', qty: 1, target: 'party', magicItemId: null, catalogId: null, keyId: null }]);
  const suggest = useLootSuggestions(storyId);
  const [busy, setBusy] = useState(false);
  const filled = items.filter((i) => i.name.trim());
  const empty = filled.length === 0 && Object.values(coins).every((n) => n <= 0);
  const setRow = (i: number, patch: Partial<LootRow>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (empty && !allowEmpty) return;
    setBusy(true);
    try {
      await onSubmit(empty ? null : { coins, coinsTarget, splitAmong: coinsTarget === 'split' ? splitAmong : [], items: filled.map((i) => ({ ...i, name: i.name.trim() })) });
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const TargetSelect = ({ value, onChange, coinsMode }: { value: string; onChange: (v: string) => void; coinsMode?: boolean }) => (
    <select className="input !w-auto" value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('loot.target')}>
      <option value="party">{t('loot.toParty')}</option>
      {coinsMode && (splitAmong.length || chars.length) > 1 && <option value="split">{t('loot.split', { count: splitAmong.length || chars.length })}</option>}
      {chars.map((c) => (
        <option key={c.id} value={c.id}>
          → {c.name}
        </option>
      ))}
    </select>
  );
  return (
    <Modal open onClose={onClose} title={title} size="max-w-2xl">
      <form className="space-y-4" onSubmit={submit}>
        {intro}
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('loot.hint')}</p>
        <fieldset>
          <legend className="label flex items-center gap-2">
            {t('loot.coins')}
            <TargetSelect value={coinsTarget} onChange={setCoinsTarget} coinsMode />
          </legend>
          <CoinInputs value={coins} onChange={setCoins} />
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="label">{t('loot.items')}</legend>
          {items.map((it, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2">
              <input className="input !w-20 text-center" type="number" min={1} max={100000} value={it.qty} onChange={(e) => setRow(i, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} aria-label={t('loot.qty')} />
              <LootItemInput value={it} suggest={suggest} onChange={(v) => setRow(i, v)} />
              <TargetSelect value={it.target} onChange={(v) => setRow(i, { target: v })} />
              {items.length > 1 && (
                <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {items.length < 30 && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => setItems([...items, { name: '', qty: 1, target: items[items.length - 1]?.target ?? 'party', magicItemId: null, catalogId: null, keyId: null }])}>
              + {t('loot.addItem')}
            </button>
          )}
        </fieldset>
        {children}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || (empty && !allowEmpty)}>
            {busy ? <Spinner className="h-4 w-4" /> : <Coins className="h-4 w-4" />}
            {submitLabel ?? t('loot.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
