import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Dices, Eye, EyeOff, Flame, Heart, MonitorCog, PawPrint, Plus, Search, Skull, Star, Swords } from 'lucide-react';
import { localized, type DiceRollDto, type DmScreenDto, type WikiEntryDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { useLiveEvent } from '../hooks/useLiveEvents';
import { useActiveStory } from '../hooks/useActiveStory';
import { Markdown } from '../components/Markdown';
import { EffectBadge, EffectsDialog } from '../components/sheet/Effects';
import { PageSpinner } from '../components/ui';

type RuleEntry = Extract<WikiEntryDto, { kind: 'rule' }>;

const QUICK: { key: string; pool: Record<string, number>; mode?: 'advantage' | 'disadvantage' }[] = [
  { key: 'd20', pool: { '20': 1 } },
  { key: 'd20adv', pool: { '20': 1 }, mode: 'advantage' },
  { key: 'd20dis', pool: { '20': 1 }, mode: 'disadvantage' },
  { key: 'd100', pool: { '100': 1 } },
  { key: '2d6', pool: { '6': 2 } },
  { key: 'd4', pool: { '4': 1 } },
];
const DCS = [5, 10, 15, 20, 25, 30] as const;

function hpTone(cur: number, max: number) {
  if (max <= 0) return 'bg-parchment-400';
  const r = cur / max;
  return r <= 0 ? 'bg-red-900' : r < 0.25 ? 'bg-red-600' : r < 0.5 ? 'bg-amber-500' : 'bg-emerald-600';
}

/** DM-Bildschirm: Gruppe auf einen Blick, verdeckte Schnellwürfe, SG-Tabelle und Regel-Spickzettel */
export function DmScreenPage({ embedded = false }: { embedded?: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const params = useParams();
  const { story: active, stories } = useActiveStory();
  const dmStories = useMemo(() => (stories ?? []).filter((s) => s.role === 'dm'), [stories]);
  const storyId = params.storyId ?? (active?.role === 'dm' ? active.id : dmStories[0]?.id);
  const [data, setData] = useState<DmScreenDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<RuleEntry[]>([]);
  const [openRule, setOpenRule] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [rolls, setRolls] = useState<DiceRollDto[]>([]);

  const load = useCallback(() => {
    if (!storyId) return;
    api.dmScreen(storyId).then(
      (r) => (setData(r), setError(null)),
      (err) => setError(errorMessage(t, err)),
    );
  }, [storyId, t]);
  useEffect(load, [load]);
  // Charakterbögen melden Änderungen nur an ihre Besitzer – daher zusätzlich regelmäßig nachladen
  useEffect(() => {
    const id = window.setInterval(load, 20_000);
    return () => window.clearInterval(id);
  }, [load]);
  useLiveEvent((e) => (e.type === 'combat' || e.type === 'effects' || e.type === 'calendar') && e.storyId === storyId, load);
  const [effectFor, setEffectFor] = useState<string | null>(null);
  useEffect(() => {
    api.wiki().then((r) => setRules(r.entries.filter((e): e is RuleEntry => e.kind === 'rule')), () => setRules([]));
  }, []);

  const quickRoll = async (q: (typeof QUICK)[number]) => {
    if (!storyId) return;
    try {
      const r = await api.serverRoll(storyId, { pool: q.pool as Record<'20', number>, modifier: 0, mode: q.mode ?? 'normal', label: t('dmScreen.hiddenRoll'), visibility: 'dm' });
      setRolls((l) => [r.roll, ...l].slice(0, 8));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  if (stories && dmStories.length === 0) return <p className="card p-6">{t('dmScreen.noStory')}</p>;
  if (error) return <p className="card p-6 text-red-800 dark:text-red-300">{error}</p>;
  if (!data) return <PageSpinner />;

  const name = (e: RuleEntry) => localized(e.name, e.nameEn, i18n.language);
  const shownRules = rules
    .filter((e) => ['condition', 'combat', 'adventuring', 'resting'].includes(e.data.category ?? ''))
    .filter((e) => !filter.trim() || name(e).toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => (a.data.category ?? '').localeCompare(b.data.category ?? '') || name(a).localeCompare(name(b), i18n.language));
  const byCategory = new Map<string, RuleEntry[]>();
  for (const e of shownRules) byCategory.set(e.data.category ?? '', [...(byCategory.get(e.data.category ?? '') ?? []), e]);

  return (
    <div className="space-y-4" data-testid="dm-screen">
      {effectFor && <EffectsDialog characters={data.characters} characterId={effectFor} onClose={() => (setEffectFor(null), load())} />}
      {!embedded && <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 font-display text-3xl font-bold">
          <MonitorCog className="h-7 w-7" />
          {t('dmScreen.title')}
        </h1>
        {dmStories.length > 1 ? (
          <select className="input !w-auto" value={storyId} onChange={(e) => (window.location.href = `/dm-screen/${e.target.value}`)} aria-label={t('dmScreen.story')}>
            {dmStories.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{data.storyName}</span>
        )}
        <Link to={`/board/${data.storyId}`} className="btn-ghost ml-auto">
          {t('dmScreen.toBoard')}
        </Link>
      </div>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {data.encounter && (
            <Link to={embedded ? `/dm/${data.storyId}/combat/${data.encounter.id}` : `/combat/${data.encounter.id}`} className="card flex flex-wrap items-center gap-3 border-red-700/40 p-3 hover:bg-parchment-100 dark:hover:bg-night-700" data-testid="dm-screen-encounter">
              <Swords className="h-5 w-5 text-red-800 dark:text-red-300" />
              <span className="font-display font-bold">{data.encounter.name}</span>
              <span className="text-sm">{t('dmScreen.round', { n: data.encounter.round })}</span>
              {data.encounter.turn && <span className="text-sm">· {t('dmScreen.turn', { name: data.encounter.turn })}</span>}
            </Link>
          )}

          <section className="card overflow-x-auto p-3">
            <h2 className="mb-2 font-display text-lg font-bold">{t('dmScreen.party')}</h2>
            {data.characters.length === 0 ? (
              <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('dmScreen.noCharacters')}</p>
            ) : (
              <table className="w-full min-w-[46rem] text-sm" data-testid="dm-screen-party">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-parchment-700 dark:text-parchment-400">
                    <th className="py-1 pr-2">{t('dmScreen.col.name')}</th>
                    <th className="px-1 text-center">{t('dmScreen.col.ac')}</th>
                    <th className="px-1">{t('dmScreen.col.hp')}</th>
                    <th className="px-1 text-center" title={t('dmScreen.col.perceptionLong')}>
                      <Eye className="mx-auto h-4 w-4" />
                    </th>
                    <th className="px-1 text-center" title={t('dmScreen.col.insightLong')}>
                      {t('dmScreen.col.insight')}
                    </th>
                    <th className="px-1 text-center" title={t('dmScreen.col.investigationLong')}>
                      {t('dmScreen.col.investigation')}
                    </th>
                    <th className="px-1 text-center">{t('dmScreen.col.dc')}</th>
                    <th className="px-1">{t('dmScreen.col.senses')}</th>
                    <th className="pl-1">{t('dmScreen.col.notes')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-parchment-300/70 dark:divide-night-700">
                  {data.characters.map((c) => (
                    <tr key={c.id} className="align-top">
                      <td className="py-1.5 pr-2">
                        <Link to={`/characters/${c.id}`} className="font-semibold hover:underline">
                          {c.name}
                        </Link>
                        <span className="block text-xs text-parchment-700 dark:text-parchment-400">
                          {[c.classLevel || t('dmScreen.level', { n: c.level }), c.owner].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                      <td className="px-1 text-center font-display text-lg font-bold">{c.ac || '–'}</td>
                      <td className="min-w-[8rem] px-1">
                        <span className="font-semibold tabular-nums">
                          {c.hpCurrent}/{c.hpMax}
                        </span>
                        {c.hpTemp > 0 && <span className="text-xs text-sky-700 dark:text-sky-300"> +{c.hpTemp}</span>}
                        <span className="mt-1 block h-1.5 overflow-hidden rounded bg-parchment-300 dark:bg-night-700">
                          <span className={`block h-full ${hpTone(c.hpCurrent, c.hpMax)}`} style={{ width: `${c.hpMax > 0 ? Math.max(0, Math.min(100, (c.hpCurrent / c.hpMax) * 100)) : 0}%` }} />
                        </span>
                      </td>
                      <td className="px-1 text-center font-display text-lg font-bold">{c.passivePerception}</td>
                      <td className="px-1 text-center">{c.passiveInsight}</td>
                      <td className="px-1 text-center">{c.passiveInvestigation}</td>
                      <td className="px-1 text-center">{c.spellSaveDc ?? '–'}</td>
                      <td className="px-1 text-xs">
                        {c.darkvision > 0 && <span className="block">{t('dmScreen.darkvision', { m: c.darkvision })}</span>}
                        {c.speed && <span className="block">{c.speed}</span>}
                        {c.languages && <span className="block text-parchment-700 dark:text-parchment-400" title={c.languages}>{c.languages.length > 40 ? `${c.languages.slice(0, 40)}…` : c.languages}</span>}
                      </td>
                      <td className="pl-1">
                        <span className="flex flex-wrap gap-1">
                          {c.inspiration && (
                            <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100" title={t('inspiration.has')}>
                              <Star className="h-3 w-3" />
                            </span>
                          )}
                          {c.concentration && (
                            <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">
                              <Flame className="mr-0.5 inline h-3 w-3" />
                              {c.concentration}
                            </span>
                          )}
                          {c.wildShape && (
                            <span className="badge bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                              <PawPrint className="mr-0.5 inline h-3 w-3" />
                              {c.wildShape}
                            </span>
                          )}
                          {c.effects.map((e) => (
                            <EffectBadge key={e.id} effect={e} />
                          ))}
                          {c.deathSaves && (
                            <span className="badge bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200">
                              <Skull className="mr-0.5 inline h-3 w-3" />
                              {t('dmScreen.deathSaves', { s: c.deathSaves.successes, f: c.deathSaves.failures })}
                            </span>
                          )}
                          <button type="button" className="badge border border-dashed border-parchment-500 hover:bg-parchment-200 dark:hover:bg-night-700" onClick={() => setEffectFor(c.id)} aria-label={`${t('effects.manage')}: ${c.name}`}>
                            <Plus className="mr-0.5 inline h-3 w-3" />
                            {t('effects.one')}
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('dmScreen.passiveHint')}</p>
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="card space-y-2 p-3">
              <h2 className="flex items-center gap-1.5 font-display text-lg font-bold">
                <EyeOff className="h-4 w-4" />
                {t('dmScreen.quickRolls')}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {QUICK.map((q) => (
                  <button key={q.key} type="button" className="btn-secondary !px-2.5 !py-1 text-sm" onClick={() => void quickRoll(q)}>
                    <Dices className="h-4 w-4" />
                    {t(`dmScreen.rolls.${q.key}`)}
                  </button>
                ))}
              </div>
              {rolls.length > 0 && (
                <ul className="divide-y divide-parchment-300/70 text-sm dark:divide-night-700" data-testid="dm-screen-rolls">
                  {rolls.map((r) => (
                    <li key={r.id} className="flex items-center gap-2 py-1">
                      <span className="w-10 text-right font-display text-lg font-bold tabular-nums">{r.total}</span>
                      <span className="text-xs text-parchment-700 dark:text-parchment-400">
                        {r.expression}
                        {r.mode !== 'normal' && ` (${t(`dice.${r.mode}`)})`} · {r.dice.map((d) => (d.dropped !== undefined ? `${d.value}/${d.dropped}` : d.value)).join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('dmScreen.quickHint')}</p>
            </section>
            <section className="card p-3">
              <h2 className="mb-2 font-display text-lg font-bold">{t('dmScreen.dcTitle')}</h2>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-parchment-300/70 dark:divide-night-700">
                  {DCS.map((dc) => (
                    <tr key={dc}>
                      <td className="py-1">{t(`dmScreen.dc.${dc}`)}</td>
                      <td className="py-1 text-right font-display text-lg font-bold">{dc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('dmScreen.coverHint')}</p>
            </section>
          </div>
        </div>

        <aside className="card space-y-3 p-3 xl:col-span-4" data-testid="dm-screen-rules">
          <h2 className="font-display text-lg font-bold">{t('dmScreen.rules')}</h2>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 opacity-60" />
            <input className="input !pl-8" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('dmScreen.rulesFilter')} aria-label={t('dmScreen.rulesFilter')} />
          </label>
          {[...byCategory].map(([cat, list]) => (
            <div key={cat}>
              <p className="sheet-label mb-1">{t(`wiki.rule.categories.${cat}`, { defaultValue: cat })}</p>
              <div className="flex flex-wrap gap-1.5">
                {list.map((e) => (
                  <button key={e.id} type="button" className={`chip-check !py-0.5 text-sm ${openRule === e.id ? '!border-parchment-800 !bg-parchment-800 !text-parchment-50 dark:!bg-parchment-300 dark:!text-night-900' : ''}`} aria-expanded={openRule === e.id} onClick={() => setOpenRule((o) => (o === e.id ? null : e.id))}>
                    {name(e)}
                  </button>
                ))}
              </div>
              {list.some((e) => e.id === openRule) &&
                list
                  .filter((e) => e.id === openRule)
                  .map((e) => (
                    <div key={e.id} className="mt-2 rounded-lg border border-parchment-400/60 bg-parchment-50 p-3 text-sm dark:border-night-700 dark:bg-night-900" data-testid="dm-screen-rule">
                      <p className="mb-1 font-semibold">{localized(e.summary, e.summaryEn, i18n.language)}</p>
                      <Markdown className="prose-sm">{localized(e.description, e.descriptionEn, i18n.language)}</Markdown>
                    </div>
                  ))}
            </div>
          ))}
          {shownRules.length === 0 && <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('dmScreen.noRules')}</p>}
          <p className="flex items-center gap-1 text-xs text-parchment-700 dark:text-parchment-400">
            <Heart className="h-3 w-3" />
            {t('dmScreen.rulesHint')}
          </p>
        </aside>
      </div>
    </div>
  );
}
