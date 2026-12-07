import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { BookOpen, Castle, Contact, Map as MapIcon, ScrollText, Search, Sparkles, UserRound } from 'lucide-react';
import type { SearchHitDto, SearchKind } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { Modal } from './Modal';
import { Spinner } from './ui';

const ICON: Record<SearchKind, ComponentType<{ className?: string }>> = { spell: Sparkles, character: UserRound, story: Castle, npc: Contact, map: MapIcon, quest: ScrollText, wiki: BookOpen };

/** Schnellsuche: Taste / oder Strg/⌘+K öffnet sie überall; Pfeiltasten wählen, Enter öffnet */
export function QuickSearch() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHitDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('zauberbuch:search', onOpen);
    return () => (window.removeEventListener('keydown', onKey), window.removeEventListener('zauberbuch:search', onOpen));
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setHits(null);
    const n = ++seq.current;
    setBusy(true);
    const timer = setTimeout(() => {
      api.search(term, i18n.language === 'en' ? 'en' : 'de').then(
        (r) => n === seq.current && (setHits(r.hits), setSel(0)),
        () => n === seq.current && setHits([]),
      ).finally(() => n === seq.current && setBusy(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [q, i18n.language]);

  const close = () => (setOpen(false), setQ(''), setHits(null));
  const go = (h: SearchHitDto) => (close(), navigate(h.link));
  const list = hits ?? [];
  const subtitle = (h: SearchHitDto) => (h.kind === 'spell' ? (h.subtitle === '0' ? t('quickSearch.cantrip') : t('quickSearch.level', { level: h.subtitle })) : h.kind === 'wiki' ? t(`wiki.kinds.${h.subtitle}`, { defaultValue: h.subtitle }) : h.subtitle);
  if (!open) return null;
  // als Portal: die Kopfzeile (backdrop-blur) würde ein festes Overlay sonst auf ihre Höhe beschneiden
  return createPortal(
    <Modal open={open} onClose={close} title={t('quickSearch.title')} size="max-w-xl">
      <div className="space-y-2" data-testid="quick-search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" />
          <input
            className="input !pl-9"
            autoFocus
            value={q}
            placeholder={t('quickSearch.placeholder')}
            aria-label={t('quickSearch.title')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(list.length - 1, s + 1)));
              else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
              else if (e.key === 'Enter' && list[sel]) (e.preventDefault(), go(list[sel]));
            }}
          />
          {busy && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />}
        </div>
        {hits === null ? (
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('quickSearch.hint')}</p>
        ) : list.length === 0 ? (
          <p className="py-4 text-center text-sm italic">{t('quickSearch.none')}</p>
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto" role="listbox" aria-label={t('quickSearch.results')}>
            {list.map((h, i) => {
              const Icon = ICON[h.kind];
              const first = i === 0 || list[i - 1].kind !== h.kind;
              return (
                <li key={`${h.kind}:${h.id}`} role="presentation">
                  {first && <p className="label mb-0.5 mt-2">{t(`quickSearch.kinds.${h.kind}`)}</p>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === sel}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => go(h)}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${i === sel ? 'bg-parchment-300/70 dark:bg-night-700' : ''}`}
                  >
                    <Icon className="h-4 w-4 shrink-0 opacity-70" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{h.title}</span>
                    {h.subtitle && <span className="shrink-0 truncate text-xs text-parchment-700 dark:text-parchment-400">{subtitle(h)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>,
    document.body,
  );
}

/** Lupe in der Kopfzeile */
export function SearchButton() {
  const { t } = useTranslation();
  return (
    <button type="button" className="btn-icon" onClick={() => window.dispatchEvent(new Event('zauberbuch:search'))} title={`${t('quickSearch.title')} (/)`} aria-label={t('quickSearch.title')}>
      <Search className="h-5 w-5" />
    </button>
  );
}
