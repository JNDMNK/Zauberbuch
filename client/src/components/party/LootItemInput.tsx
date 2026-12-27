import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { api } from '../../lib/api';

export type LootSuggestion = { kind: 'magic' | 'catalog' | 'key'; id: string; name: string; hint: string; search: string };
type Named = { name: string; magicItemId: string | null; catalogId: string | null; /** Schlüssel für Türen auf Karten */ keyId: string | null };
/** Bibliothek: null = lädt noch, 'error' = nicht erreichbar (dann bleibt nur die freie Eingabe) */
export type LootLibrary = LootSuggestion[] | null | 'error';

const MAX_SHOWN = 100;
/** ohne Akzente und Umlaut-Punkte, damit „rustung“ auch „Rüstung“ findet */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

/** Bibliothek für Beute: magische Gegenstände sowie Rüstung, Waffen und Ausrüstung der Geschichte */
export function useLootSuggestions(storyId: string): LootLibrary {
  const { t, i18n } = useTranslation();
  const [suggest, setSuggest] = useState<LootLibrary>(null);
  useEffect(() => {
    if (!storyId) return;
    let live = true;
    const en = i18n.language === 'en';
    const entry = (kind: LootSuggestion['kind'], x: { id: string; name: string; nameEn: string }, hint: string): LootSuggestion => ({ kind, id: x.id, name: (en && x.nameEn) || x.name, hint, search: fold(`${x.name} ${x.nameEn} ${hint}`) });
    void Promise.allSettled([api.items(storyId), api.catalog(storyId), api.keys(storyId)]).then(([m, c, k]) => {
      if (!live) return;
      if (m.status === 'rejected' && c.status === 'rejected') return setSuggest('error');
      setSuggest(
        [
          ...(k.status === 'fulfilled' ? k.value.keys.map((x) => entry('key', { ...x, nameEn: '' }, t('locks.key'))) : []),
          ...(m.status === 'fulfilled' ? m.value.items.map((x) => entry('magic', x, t(x.unknown ? 'loot.magicUnknown' : 'loot.magic'))) : []),
          ...(c.status === 'fulfilled' ? c.value.items.map((x) => entry('catalog', x, t(`catalog.categories.${x.category}`))) : []),
        ].sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
      );
    });
    return () => {
      live = false;
    };
  }, [storyId, i18n.language, t]);
  return suggest;
}

/** alle Wörter müssen vorkommen (Reihenfolge egal); Treffer am Namensanfang zuerst */
function searchLibrary(list: LootSuggestion[], query: string): LootSuggestion[] {
  const q = fold(query.trim());
  if (!q) return list;
  const words = q.split(/\s+/);
  const rank = (x: LootSuggestion) => {
    const n = fold(x.name);
    return n === q ? 0 : n.startsWith(q) ? 1 : words.every((w) => n.includes(w)) ? 2 : 3;
  };
  return list.filter((x) => words.every((w) => x.search.includes(w))).sort((a, b) => rank(a) - rank(b));
}

/**
 * Gegenstand aus der Bibliothek wählen: Das leere Feld zeigt alles, Tippen filtert, Pfeiltasten und Enter wählen. Was
 * nicht in der Bibliothek steht, bleibt als freier Text stehen; ein gewählter Eintrag bleibt verknüpft.
 */
export function LootItemInput({ value, suggest, onChange }: { value: Named; suggest: LootLibrary; onChange: (v: Named) => void }) {
  const { t } = useTranslation();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const linked = !!(value.magicItemId || value.catalogId || value.keyId);
  const library = Array.isArray(suggest) ? suggest : null;
  const matches = useMemo(() => (open && library && !linked ? searchLibrary(library, value.name) : []), [open, library, linked, value.name]);
  const shown = matches.slice(0, MAX_SHOWN);
  const show = shown.length > 0;
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);
  const pick = (m: LootSuggestion) => (onChange({ name: m.name, magicItemId: m.kind === 'magic' ? m.id : null, catalogId: m.kind === 'catalog' ? m.id : null, keyId: m.kind === 'key' ? m.id : null }), setOpen(false), setAt(-1));
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!show) return setOpen(true);
      setAt((i) => (e.key === 'ArrowDown' ? (i + 1) % shown.length : i <= 0 ? shown.length - 1 : i - 1));
    } else if (e.key === 'Enter' && show) {
      // Enter wählt aus, statt das ganze Formular abzuschicken
      e.preventDefault();
      const exact = fold(shown[0].name) === fold(value.name.trim()) ? shown[0] : undefined;
      const m = shown[at] ?? exact;
      if (m) pick(m);
      else setOpen(false);
    } else if (e.key === 'Escape' && show) {
      // nur die Liste schließen, nicht das Fenster
      e.nativeEvent.stopImmediatePropagation();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className="relative min-w-[9rem] flex-1">
      <Search className="pointer-events-none absolute left-2.5 top-3.5 h-4 w-4 text-parchment-600 dark:text-parchment-500" aria-hidden="true" />
      <input
        className={`input !pl-8 ${linked ? '!pr-20' : ''}`}
        value={value.name}
        maxLength={150}
        placeholder={t('loot.itemPlaceholder')}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && at >= 0 ? `${listId}-${at}` : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => (setOpen(false), setAt(-1))}
        onKeyDown={onKeyDown}
        onChange={(e) => (setOpen(true), setAt(-1), onChange({ name: e.target.value, magicItemId: null, catalogId: null, keyId: null }))}
        aria-label={t('loot.itemName')}
      />
      {linked && <span className="absolute right-2 top-5 -translate-y-1/2 rounded bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">{value.keyId ? t('locks.key') : value.magicItemId ? t('loot.magic') : t('loot.linked')}</span>}
      {suggest === 'error' && <p className="mt-1 text-xs text-red-700 dark:text-red-400">{t('loot.libraryError')}</p>}
      {library && !linked && !show && value.name.trim() !== '' && !searchLibrary(library, value.name).length && <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('loot.notInLibrary')}</p>}
      {show && (
        <ul ref={listRef} id={listId} className="parchment absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto p-1 text-sm shadow-xl" role="listbox" aria-label={t('loot.library')} onMouseDown={(e) => e.preventDefault()}>
          {shown.map((m, i) => (
            <li key={m.kind + m.id} id={`${listId}-${i}`} role="option" aria-selected={i === at} className={`flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-parchment-200 dark:hover:bg-night-700 ${i === at ? 'bg-parchment-200 dark:bg-night-700' : ''}`} onClick={() => pick(m)}>
              <span className="min-w-0 flex-1 break-words">{m.name}</span>
              <span className="shrink-0 text-xs text-parchment-700 dark:text-parchment-400">{m.hint}</span>
            </li>
          ))}
          {matches.length > shown.length && <li role="presentation" className="px-2 py-1 text-xs italic">{t('loot.more', { count: matches.length - shown.length })}</li>}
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
