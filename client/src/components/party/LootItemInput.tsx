import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';

export type LootSuggestion = { kind: 'magic' | 'catalog'; id: string; name: string; hint: string };
type Named = { name: string; magicItemId: string | null; catalogId: string | null };

/** Vorschläge für Beute: magische Gegenstände und die Wiki-Ausrüstung der Geschichte */
export function useLootSuggestions(storyId: string): LootSuggestion[] {
  const { t, i18n } = useTranslation();
  const [suggest, setSuggest] = useState<LootSuggestion[]>([]);
  useEffect(() => {
    const en = i18n.language === 'en';
    void Promise.all([api.items(storyId).catch(() => ({ items: [] })), api.catalog(storyId).catch(() => ({ items: [] }))]).then(([m, c]) => {
      setSuggest([
        ...m.items.map((x) => ({ kind: 'magic' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t('loot.magic') })),
        ...c.items.map((x) => ({ kind: 'catalog' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t(`catalog.categories.${x.category}`) })),
      ]);
    });
  }, [storyId, i18n.language, t]);
  return suggest;
}

/** Name eines Gegenstands mit Vorschlägen beim Tippen; ein gewählter Vorschlag bleibt verknüpft */
export function LootItemInput({ value, suggest, onChange }: { value: Named; suggest: LootSuggestion[]; onChange: (v: Named) => void }) {
  const { t } = useTranslation();
  const [focus, setFocus] = useState(false);
  const linked = !!(value.magicItemId || value.catalogId);
  const q = value.name.trim().toLocaleLowerCase();
  const matches = focus && !linked && q.length >= 2 ? suggest.filter((x) => x.name.toLocaleLowerCase().includes(q)).slice(0, 8) : [];
  return (
    <div className="relative min-w-[9rem] flex-1">
      <input
        className="input"
        value={value.name}
        maxLength={150}
        placeholder={t('loot.itemPlaceholder')}
        onFocus={() => setFocus(true)}
        onBlur={() => window.setTimeout(() => setFocus(false), 150)}
        onChange={(e) => (setFocus(true), onChange({ name: e.target.value, magicItemId: null, catalogId: null }))}
        aria-label={t('loot.itemName')}
      />
      {linked && <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">{value.magicItemId ? t('loot.magic') : t('loot.linked')}</span>}
      {matches.length > 0 && (
        <ul className="parchment absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto p-1 text-sm shadow-xl" role="listbox">
          {matches.map((m) => (
            <li key={m.kind + m.id}>
              <button type="button" role="option" aria-selected={false} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-parchment-200 dark:hover:bg-night-700" onMouseDown={(e) => e.preventDefault()} onClick={() => (onChange({ name: m.name, magicItemId: m.kind === 'magic' ? m.id : null, catalogId: m.kind === 'catalog' ? m.id : null }), setFocus(false))}>
                <span className="flex-1">{m.name}</span>
                <span className="text-xs text-parchment-700 dark:text-parchment-400">{m.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
/** fünf Felder für Münzen */
export function CoinInputs({ value, onChange }: { value: Record<(typeof COINS)[number], number>; onChange: (v: Record<(typeof COINS)[number], number>) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-5 gap-2">
      {COINS.map((k) => (
        <label key={k} className="text-center text-xs font-semibold">
          {t(`party.coinShort.${k}`)}
          <input type="number" min={0} max={1000000} className="input mt-1 text-center" value={value[k] || ''} placeholder="0" onChange={(e) => onChange({ ...value, [k]: Math.max(0, Math.min(1_000_000, Math.floor(Number(e.target.value) || 0))) })} aria-label={t(`party.coin.${k}`)} />
        </label>
      ))}
    </div>
  );
}
