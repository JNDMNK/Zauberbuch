import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Search, X } from 'lucide-react';
import { findSheetSpell, spellLimit, type SheetSpell, type SpellChoice, type SpellChoiceRules, type SpellClass, type SpellDto, type SpellPick } from '@zauberbuch/shared';
import { useClassSpells } from '../hooks/useClassSpells';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { castingTimeLabel, durationLabel, rangeLabel } from '../lib/spellDisplay';
import { asLocale, resolveText } from '../lib/spellText';
import { Markdown } from './Markdown';
import { Alert, Spinner } from './ui';

const toPick = (s: SpellDto, lang: 'de' | 'en'): SpellPick => ({
  slug: s.slug,
  level: s.level,
  name: resolveText(s, lang).t.name,
  names: [s.translations.de?.name, s.translations.en?.name].filter((n): n is string => !!n),
});

/** Zauberbeschreibung zum Nachlesen, ohne den Dialog zu verlassen */
function SpellDetails({ spell }: { spell: SpellDto }) {
  const { t, i18n } = useTranslation();
  const [full, setFull] = useState<SpellDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    api.spell(spell.slug, ctrl.signal).then(
      (r) => setFull(r.spell),
      (err) => !ctrl.signal.aborted && setError(err),
    );
    return () => ctrl.abort();
  }, [spell.slug]);
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!full) return <Spinner />;
  const text = resolveText(full, asLocale(i18n.language)).t;
  return (
    <div className="mt-1 space-y-1 border-t border-parchment-300/70 pt-2 text-sm dark:border-night-700">
      <p className="text-xs text-parchment-700 dark:text-parchment-400">{[castingTimeLabel(t, full, text), rangeLabel(full, text), durationLabel(full, text)].filter(Boolean).join(' · ')}</p>
      <Markdown className="!text-sm">{text.description ?? ''}</Markdown>
      {text.higherLevels && (
        <Markdown className="!text-sm">{`**${t('spell.higherLevels')}:** ${text.higherLevels}`}</Markdown>
      )}
    </div>
  );
}

function SpellOption({ spell, name, checked, disabled, onToggle, showLevel }: { spell: SpellDto; name: string; checked: boolean; disabled: boolean; onToggle: () => void; showLevel: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <li className={`rounded-lg border px-2 py-1 ${checked ? 'border-parchment-800 bg-parchment-200 dark:border-parchment-300 dark:bg-night-700' : 'border-parchment-400/70 dark:border-night-700'}`}>
      <div className="flex items-center gap-2">
        <label className={`flex min-w-0 flex-1 items-center gap-2 py-1 ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-parchment-800 dark:accent-parchment-300" checked={checked} disabled={disabled} onChange={onToggle} aria-label={name} />
          <span className="min-w-0">
            <span className="font-semibold">{name}</span>{' '}
            <span className="text-xs text-parchment-700 dark:text-parchment-400">
              {[showLevel ? (spell.level === 0 ? t('spell.cantrip') : t('spell.levelOrdinal', { level: spell.level })) : '', t(`school.${spell.school}`), spell.concentration ? t('spell.concentration') : '', spell.ritual ? t('spell.ritual') : '']
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </label>
        <button type="button" className="btn-icon h-8 w-8 shrink-0" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t('spellChoice.details', { name })} title={t('spellChoice.details', { name })}>
          <Info className="h-4 w-4" />
        </button>
      </div>
      {open && <SpellDetails spell={spell} />}
    </li>
  );
}

/**
 * Zauber wählen (Assistent und Stufenaufstieg): Zaubertricks und Zauber der Klasse bis zum erlaubten Grad, mit Zähler.
 * Was schon im Bogen steht, wird nicht noch einmal angeboten – außer bei vorbereitenden Klassen, wenn es noch nicht
 * vorbereitet ist. `choice` muss schon an die Regeln angepasst sein (clampSpellChoice).
 */
export function SpellPicker({ rules, choice, onChange, lists, wikiClassId, storyId, sheetSpells = [], otherClasses = false }: {
  rules: SpellChoiceRules;
  choice: SpellChoice;
  onChange: (choice: SpellChoice) => void;
  lists: SpellClass[];
  wikiClassId?: string;
  storyId?: string | null;
  sheetSpells?: SheetSpell[];
  /** „Auch Zauber anderer Klassen“ anbieten (Magische Geheimnisse, eigene Klassen) */
  otherClasses?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = asLocale(i18n.language);
  const [query, setQuery] = useState('');
  const [grade, setGrade] = useState<number | null>(null);
  const [all, setAll] = useState(false);

  const limit = spellLimit(rules, choice);
  const grades = useMemo(
    () => [...(rules.cantrips !== 0 ? [0] : []), ...(rules.spells !== 0 || rules.swap ? Array.from({ length: rules.maxGrade }, (_, i) => i + 1) : [])],
    [rules.cantrips, rules.spells, rules.swap, rules.maxGrade],
  );
  const { spells, error } = useClassSpells({ lists, wikiClassId, storyId, levels: grades, all: all && otherClasses });

  const options = useMemo(
    () =>
      (spells ?? [])
        .map((spell) => ({ spell, pick: toPick(spell, lang) }))
        .filter(({ pick }) => {
          const row = findSheetSpell(sheetSpells, pick);
          return !row || (rules.kind === 'prepared' && pick.level > 0 && !row.prepared && !row.extra);
        })
        .sort((a, b) => a.pick.level - b.pick.level || a.pick.name.localeCompare(b.pick.name, lang)),
    [spells, sheetSpells, rules.kind, lang],
  );
  const current = grade !== null && grades.includes(grade) ? grade : (grades[0] ?? 0);
  const q = query.trim().toLocaleLowerCase(lang);
  const shown = options.filter(({ pick }) => (q ? pick.names.some((n) => n.toLocaleLowerCase(lang).includes(q)) : pick.level === current));

  const chosen = [...choice.cantrips, ...choice.spells];
  const isChosen = (slug: string) => chosen.some((s) => s.slug === slug);
  const full = (level: number) => (level === 0 ? rules.cantrips !== null && choice.cantrips.length >= rules.cantrips : limit !== null && choice.spells.length >= limit);
  const toggle = (p: SpellPick) => {
    const key = p.level === 0 ? 'cantrips' : 'spells';
    const on = isChosen(p.slug);
    if (!on && full(p.level)) return;
    onChange({ ...choice, [key]: on ? choice[key].filter((s) => s.slug !== p.slug) : [...choice[key], p], prepare: on ? choice.prepare.filter((k) => k !== `slug:${p.slug}`) : choice.prepare });
  };

  const swappable = rules.swap ? sheetSpells.filter((s) => s.rid && s.level > 0 && !s.extra && s.name.trim()) : [];
  // Zauberbuch: neu gewählte und schon vorhandene, noch nicht vorbereitete Zauber
  const book =
    rules.prepare > 0
      ? [...sheetSpells.filter((s) => s.rid && s.level > 0 && !s.extra && !s.prepared && s.name.trim()).map((s) => ({ key: `rid:${s.rid}`, name: s.name })), ...choice.spells.map((s) => ({ key: `slug:${s.slug}`, name: s.name }))]
      : [];

  const counter = (count: number, max: number | null, label: string) => (
    <span className={`rounded-full border px-2.5 py-0.5 tabular-nums ${max !== null && count >= max ? 'border-emerald-700 text-emerald-800 dark:border-emerald-500 dark:text-emerald-300' : 'border-parchment-400 dark:border-night-700'}`}>
      {label}: <strong>{max === null ? count : t('spellChoice.of', { count, max })}</strong>
    </span>
  );

  return (
    <div className="space-y-3" data-testid="spell-picker">
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t(`spellChoice.hint.${rules.kind}`)}</p>
      {swappable.length > 0 && (
        <div className="max-w-md">
          <label htmlFor="sp-swap" className="label">
            {t('spellChoice.swap')}
          </label>
          <select id="sp-swap" className="input" value={choice.replace ?? ''} onChange={(e) => onChange({ ...choice, replace: e.target.value || null })}>
            <option value="">{t('spellChoice.swapNone')}</option>
            {swappable.map((s) => (
              <option key={s.rid} value={s.rid}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-sm" role="status">
        {rules.cantrips !== 0 && counter(choice.cantrips.length, rules.cantrips, t('sheet.cantrips'))}
        {limit !== 0 && counter(choice.spells.length, limit, t(`spellChoice.count.${rules.kind}`))}
      </div>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('spellChoice.chosen')}>
          {chosen.map((s) => (
            <li key={s.slug}>
              <button type="button" className="inline-flex items-center gap-1 rounded-full bg-parchment-800 px-3 py-1 text-sm text-parchment-50 dark:bg-parchment-300 dark:text-ink" onClick={() => toggle(s)} aria-label={t('spellChoice.remove', { name: s.name })}>
                {s.name}
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {book.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t('spellChoice.prepare', { count: choice.prepare.length, max: rules.prepare })}</legend>
          <div className="flex flex-wrap gap-1.5">
            {book.map((b) => {
              const on = choice.prepare.includes(b.key);
              return (
                <label key={b.key} className="chip-check">
                  <input type="checkbox" checked={on} disabled={!on && choice.prepare.length >= rules.prepare} onChange={() => onChange({ ...choice, prepare: on ? choice.prepare.filter((k) => k !== b.key) : [...choice.prepare, b.key] })} />
                  {b.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {(rules.cantrips !== 0 || limit !== 0) && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('spellChoice.grades')}>
              {grades
                .filter((g) => g === 0 || limit !== 0)
                .map((g) => (
                  <button key={g} type="button" className={!q && g === current ? 'btn-primary !px-3 !py-1' : 'btn-secondary !px-3 !py-1'} aria-pressed={!q && g === current} onClick={() => (setGrade(g), setQuery(''))}>
                    {g === 0 ? t('sheet.cantrips') : t('spell.levelOrdinal', { level: g })}
                  </button>
                ))}
            </div>
            <div className="relative min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" />
              <input type="search" className="input !pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('spellChoice.search')} aria-label={t('spellChoice.search')} />
            </div>
          </div>
          {otherClasses && (
            <label className="chip-check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              {t('spellChoice.otherClasses')}
            </label>
          )}
          {error ? (
            <Alert>{errorMessage(t, error)}</Alert>
          ) : !spells ? (
            <Spinner />
          ) : shown.length === 0 ? (
            <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t(q ? 'spellChoice.noMatch' : 'spellChoice.none')}</p>
          ) : (
            <ul className="grid grid-cols-1 items-start gap-1.5 md:grid-cols-2">
              {shown.map(({ spell, pick }) => (
                <SpellOption key={pick.slug} spell={spell} name={pick.name} showLevel={!!q} checked={isChosen(pick.slug)} disabled={!isChosen(pick.slug) && full(pick.level)} onToggle={() => toggle(pick)} />
              ))}
            </ul>
          )}
        </>
      )}

      <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('spellChoice.later')}</p>
    </div>
  );
}
