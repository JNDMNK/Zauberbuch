import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Printer } from 'lucide-react';
import type { Locale, SpellDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { resolveText } from '../lib/spellText';
import { castingTimeLabel, durationLabel, levelSchoolLabel, rangeLabel } from '../lib/spellDisplay';
import { SCHOOL_COLORS } from '../lib/schools';
import { printPage } from '../hooks/useLiveEvents';
import { Alert, PageSpinner } from '../components/ui';
import { Markdown } from '../components/Markdown';

type CardSpell = { spell: SpellDto } | { name: string; level: number };

const SIZES = [7.5, 7, 6.5, 6, 5.5, 5];

/** Eine Karte: verkleinert die Schrift, bis der Text passt; notfalls doppelt breit, sonst Hinweis „zu lang“ */
function SpellCard({ item, lang, cutLines }: { item: CardSpell; lang: Locale; cutLines: boolean }) {
  const { i18n } = useTranslation();
  const t = i18n.getFixedT(lang);
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [wide, setWide] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    setStep(0);
    setWide(false);
    setOverflow(false);
  }, [lang]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 1) return;
    if (step < SIZES.length - 1) setStep((s) => s + 1);
    else if (!wide) {
      setWide(true);
      setStep(0);
    } else setOverflow(true);
  });

  if (!('spell' in item))
    return (
      <div className={`spell-print-card ${cutLines ? 'cut' : ''}`}>
        <div className="p-[3mm]" style={{ fontSize: '8pt' }}>
          <p className="font-display text-[11pt] font-bold">{item.name}</p>
          <p className="italic">{item.level === 0 ? t('spell.cantrip') : t('spellCards.level', { level: item.level })}</p>
          <p className="mt-2 text-[7pt] opacity-70">{t('spellCards.notLinked')}</p>
        </div>
      </div>
    );
  const s = item.spell;
  const { t: text } = resolveText(s, lang);
  const comps = [s.components.verbal ? 'V' : '', s.components.somatic ? 'G' : '', s.components.material ? 'M' : ''].filter(Boolean).join(', ');
  return (
    <div className={`spell-print-card ${wide ? 'wide' : ''} ${cutLines ? 'cut' : ''} ${overflow ? 'too-long' : ''}`} style={{ ['--accent' as string]: SCHOOL_COLORS[s.school] }}>
      <div ref={ref} className="flex h-full flex-col overflow-hidden p-[2.5mm]" style={{ fontSize: `${SIZES[step]}pt`, lineHeight: 1.2 }}>
        <div className="border-b-[0.4mm] pb-[1mm]" style={{ borderColor: 'var(--accent)' }}>
          <p className="font-display font-bold leading-tight" style={{ fontSize: '1.45em' }}>
            {text.name}
            {(s.concentration || s.ritual) && (
              <span className="ml-1 align-middle font-sans" style={{ fontSize: '0.6em' }}>
                {s.concentration && <span className="mr-0.5 rounded-sm border px-[0.6mm]">{t('spellCards.c')}</span>}
                {s.ritual && <span className="rounded-sm border px-[0.6mm]">{t('spellCards.r')}</span>}
              </span>
            )}
          </p>
          <p className="italic" style={{ color: 'var(--accent)' }}>
            {levelSchoolLabel(t, s)}
          </p>
        </div>
        <dl className="my-[1mm] grid grid-cols-2 gap-x-[2mm] gap-y-[0.5mm]" style={{ fontSize: '0.92em' }}>
          {[
            [t('spell.castingTime'), castingTimeLabel(t, s, text)],
            [t('spell.range'), rangeLabel(s, text)],
            [t('spell.components'), comps + (s.components.material && text.materialDescription ? ` (${text.materialDescription})` : '')],
            [t('spell.duration'), durationLabel(s, text)],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="font-bold uppercase" style={{ fontSize: '0.75em', letterSpacing: '0.04em' }}>
                {k}
              </dt>
              <dd className="leading-tight">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="min-h-0 flex-1 border-t-[0.2mm] border-current/30 pt-[1mm]">
          {text.description && <Markdown className="spell-print-text">{text.description}</Markdown>}
          {text.higherLevels && (
            <div className="mt-[1mm]">
              <span className="font-bold italic">{t('spell.higherLevels')}. </span>
              <Markdown className="spell-print-text inline">{text.higherLevels}</Markdown>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Zauberkarten zum Ausdrucken (Spielkartenformat 63 × 88 mm, 9 je A4-Seite) */
export function SpellCardsPage() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const characterId = params.get('character');
  const onlyPrepared = params.get('prepared') === '1';
  const [items, setItems] = useState<CardSpell[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [lang, setLang] = useState<Locale>(i18n.language === 'en' ? 'en' : 'de');
  const [cutLines, setCutLines] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        if (characterId) {
          const { character } = await api.character(characterId);
          setTitle(character.data.identity.name || character.name);
          const list = character.data.spellcasting.spells.filter((s) => s.name.trim() && (!onlyPrepared || s.level === 0 || s.prepared || s.extra)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
          const loaded = await Promise.all(list.map(async (s) => (s.slug ? api.spell(s.slug).then((r) => ({ spell: r.spell }), () => ({ name: s.name, level: s.level })) : { name: s.name, level: s.level })));
          setItems(loaded);
        } else {
          setTitle(t('nav.favorites'));
          const all: SpellDto[] = [];
          for (let page = 1; page <= 20; page++) {
            const r = await api.spells(new URLSearchParams({ favorites: 'true', pageSize: '100', page: String(page) }));
            all.push(...r.items);
            if (page >= r.totalPages) break;
          }
          setItems(all.sort((a, b) => a.level - b.level).map((spell) => ({ spell })));
        }
      } catch (err) {
        setError(err);
      }
    })();
  }, [characterId, onlyPrepared, t]);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!items) return <PageSpinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to={characterId ? `/characters/${characterId}?tab=spells` : '/spellbook'} className="btn-ghost !px-2">
          <ArrowLeft className="h-4 w-4" />
          {t('common.back')}
        </Link>
        <h1 className="flex-1 font-display text-2xl font-bold">{t('spellCards.title', { name: title })}</h1>
        <div role="radiogroup" aria-label={t('spellCards.language')} className="flex overflow-hidden rounded-full border border-parchment-500/60 dark:border-night-700">
          {(['de', 'en'] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`px-3 py-1 text-sm ${lang === l ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : ''}`}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={cutLines} onChange={(e) => setCutLines(e.target.checked)} />
          {t('spellCards.cutLines')}
        </label>
        <button type="button" className="btn-primary" onClick={printPage} disabled={items.length === 0}>
          <Printer className="h-4 w-4" />
          {t('spellCards.print', { count: items.length })}
        </button>
      </div>
      <p className="text-sm text-parchment-700 dark:text-parchment-400 print:hidden">{t('spellCards.hint')}</p>
      {items.length === 0 ? (
        <p className="parchment p-8 text-center italic">{t('spellCards.empty')}</p>
      ) : (
        <div className="spell-print-sheet">
          {items.map((it, i) => (
            <SpellCard key={i} item={it} lang={lang} cutLines={cutLines} />
          ))}
        </div>
      )}
    </div>
  );
}
