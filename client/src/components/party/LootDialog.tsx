import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins, Trash2 } from 'lucide-react';
import type { LootInput } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

type LootRow = { name: string; qty: number; target: string; magicItemId: string | null; catalogId: string | null };
type LootSuggestion = { kind: 'magic' | 'catalog'; id: string; name: string; hint: string };
/**
 * Beute verteilen: Münzen in die Gruppenkasse, aufgeteilt oder an einen Charakter; Gegenstände (mit Verweis auf
 * magische Gegenstände bzw. Wiki-Ausrüstung) in die Gruppenkasse oder direkt an Charaktere. Genutzt nach Kämpfen und
 * beim Abschluss von Quests (dann mit EP-Teil als children; leer abschicken erlaubt).
 */
export function LootDialog({ storyId, title, chars, splitAmong = [], intro, allowEmpty = false, submitLabel, onClose, onSubmit, children }: { storyId: string; title: string; chars: { id: string; name: string }[]; splitAmong?: string[]; intro?: ReactNode; allowEmpty?: boolean; submitLabel?: string; onClose: () => void; onSubmit: (loot: LootInput | null) => Promise<void>; children?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [coins, setCoins] = useState<Record<'pp' | 'gp' | 'ep' | 'sp' | 'cp', number>>({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
  const [coinsTarget, setCoinsTarget] = useState('party');
  const [items, setItems] = useState<LootRow[]>([{ name: '', qty: 1, target: 'party', magicItemId: null, catalogId: null }]);
  const [suggest, setSuggest] = useState<LootSuggestion[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const en = i18n.language === 'en';
    void Promise.all([api.items(storyId).catch(() => ({ items: [] })), api.catalog(storyId).catch(() => ({ items: [] }))]).then(([m, c]) => {
      setSuggest([
        ...m.items.map((x) => ({ kind: 'magic' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t('loot.magic') })),
        ...c.items.map((x) => ({ kind: 'catalog' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t(`catalog.categories.${x.category}`) })),
      ]);
    });
  }, [storyId, i18n.language, t]);
  const filled = items.filter((i) => i.name.trim());
  const empty = filled.length === 0 && Object.values(coins).every((n) => n <= 0);
  const setRow = (i: number, patch: Partial<LootRow>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const matches = (q: string) => {
    const n = q.trim().toLocaleLowerCase();
    return n.length < 2 ? [] : suggest.filter((x) => x.name.toLocaleLowerCase().includes(n)).slice(0, 8);
  };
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
          <div className="grid grid-cols-5 gap-2">
            {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((k) => (
              <label key={k} className="text-center text-xs font-semibold">
                {t(`party.coinShort.${k}`)}
                <input type="number" min={0} max={1000000} className="input mt-1 text-center" value={coins[k] || ''} placeholder="0" onChange={(e) => setCoins({ ...coins, [k]: Math.max(0, Math.min(1_000_000, Math.floor(Number(e.target.value) || 0))) })} aria-label={t(`party.coin.${k}`)} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="label">{t('loot.items')}</legend>
          {items.map((it, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2">
              <input className="input !w-20 text-center" type="number" min={1} max={100000} value={it.qty} onChange={(e) => setRow(i, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} aria-label={t('loot.qty')} />
              <div className="relative min-w-[12rem] flex-1">
                <input
                  className="input"
                  value={it.name}
                  maxLength={150}
                  placeholder={t('loot.itemPlaceholder')}
                  onFocus={() => setFocus(i)}
                  onBlur={() => window.setTimeout(() => setFocus((f) => (f === i ? null : f)), 150)}
                  onChange={(e) => setRow(i, { name: e.target.value, magicItemId: null, catalogId: null })}
                  aria-label={t('loot.itemName')}
                />
                {(it.magicItemId || it.catalogId) && <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">{it.magicItemId ? t('loot.magic') : t('loot.linked')}</span>}
                {focus === i && !it.magicItemId && !it.catalogId && matches(it.name).length > 0 && (
                  <ul className="parchment absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto p-1 text-sm shadow-xl" role="listbox">
                    {matches(it.name).map((m) => (
                      <li key={m.kind + m.id}>
                        <button type="button" role="option" aria-selected={false} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-parchment-200 dark:hover:bg-night-700" onMouseDown={(e) => e.preventDefault()} onClick={() => (setRow(i, { name: m.name, magicItemId: m.kind === 'magic' ? m.id : null, catalogId: m.kind === 'catalog' ? m.id : null }), setFocus(null))}>
                          <span className="flex-1">{m.name}</span>
                          <span className="text-xs text-parchment-700 dark:text-parchment-400">{m.hint}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <TargetSelect value={it.target} onChange={(v) => setRow(i, { target: v })} />
              {items.length > 1 && (
                <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {items.length < 30 && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => setItems([...items, { name: '', qty: 1, target: items[items.length - 1]?.target ?? 'party', magicItemId: null, catalogId: null }])}>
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
