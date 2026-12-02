import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Dices, Shuffle } from 'lucide-react';
import { RANDOM_DIFFICULTIES, TERRAINS, type EncounterDto, type EncounterSuggestion, type RandomDifficulty, type Terrain } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useStoredFlag } from '../../hooks/useStoredFlag';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

const RATING_CLS: Record<string, string> = { trivial: 'bg-slate-200 text-slate-800', low: 'bg-emerald-100 text-emerald-900', moderate: 'bg-amber-100 text-amber-900', high: 'bg-orange-200 text-orange-900', beyond: 'bg-red-200 text-red-900', none: 'bg-slate-100' };

/** DM: Zufallsbegegnung nach Gebiet und Schwierigkeit – Vorschläge übernehmen fügt die Monster dem Kampf hinzu */
export function RandomEncounterDialog({ enc, onClose, onDone }: { enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [terrain, setTerrain] = useState<Terrain>(() => (localStorage.getItem('random-terrain') as Terrain) || 'forest');
  const [difficulty, setDifficulty] = useState<RandomDifficulty>('moderate');
  const [builtin, setBuiltin] = useStoredFlag('random-builtin', true);
  const [database, setDatabase] = useStoredFlag('random-db', true);
  const [result, setResult] = useState<{ levels: number[]; poolSize: number; suggestions: EncounterSuggestion[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const roll = async () => {
    setBusy(true);
    try {
      try {
        localStorage.setItem('random-terrain', terrain);
      } catch {
        /* egal */
      }
      setResult(await api.randomEncounter({ storyId: enc.storyId, terrain, difficulty, builtin, database }));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const accept = async (s: EncounterSuggestion) => {
    setBusy(true);
    try {
      let last: EncounterDto | null = null;
      for (const g of s.groups)
        last = (await api.addMonster(enc.id, { name: g.name, count: g.count, hpMax: g.hp, ac: g.ac, cr: g.cr, initiativeBonus: g.init, rollInitiative: 'each', templateId: g.templateId ?? null })).encounter;
      if (last) onDone(last);
      toast.success(t('random.added'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const chip = (active: boolean) => `rounded-full border px-2.5 py-1 text-xs ${active ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700'}`;
  return (
    <Modal open onClose={onClose} title={t('random.title')} size="max-w-2xl">
      <div className="space-y-3" data-testid="random-encounter">
        <div>
          <p className="label">{t('random.terrain')}</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('random.terrain')}>
            {TERRAINS.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={terrain === x} className={chip(terrain === x)} onClick={() => setTerrain(x)}>
                {t(`random.terrains.${x}`)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label">{t('random.difficulty')}</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('random.difficulty')}>
            {RANDOM_DIFFICULTIES.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={difficulty === x} className={chip(difficulty === x)} onClick={() => setDifficulty(x)}>
                {t(`random.difficulties.${x}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={database} onChange={(e) => setDatabase(e.target.checked)} />
            {t('random.useDb')}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={builtin} onChange={(e) => setBuiltin(e.target.checked)} />
            {t('random.useBuiltin')}
          </label>
          <button type="button" className="btn-primary ml-auto" disabled={busy || (!builtin && !database)} onClick={() => void roll()}>
            {busy ? <Spinner className="h-4 w-4" /> : result ? <Shuffle className="h-4 w-4" /> : <Dices className="h-4 w-4" />}
            {t(result ? 'random.again' : 'random.roll')}
          </button>
        </div>
        {result && (
          <div className="space-y-2">
            <p className="text-xs text-parchment-700 dark:text-parchment-400">
              {result.levels.length ? t('random.party', { levels: result.levels.join(', '), count: result.poolSize }) : t('random.noParty')}
            </p>
            {result.suggestions.length === 0 && result.levels.length > 0 && <p className="parchment p-3 text-sm italic">{t('random.none')}</p>}
            {result.suggestions.map((s, i) => (
              <div key={i} className="parchment flex flex-wrap items-center gap-3 p-3" data-testid="random-suggestion">
                <ul className="min-w-0 flex-1 space-y-0.5 text-sm">
                  {s.groups.map((g) => (
                    <li key={g.name}>
                      <strong>{g.count}×</strong> {g.name} <span className="text-xs text-parchment-700 dark:text-parchment-400">· HG {g.cr} · RK {g.ac ?? '–'} · {g.hp} LP{g.templateId ? ` · ${t('random.fromDb')}` : ''}</span>
                    </li>
                  ))}
                </ul>
                <span className={`badge ${RATING_CLS[s.rating] ?? ''}`}>{t(`combat.difficulty.rating.${s.rating}`)}</span>
                <span className="text-xs tabular-nums">{s.totalXp.toLocaleString()} EP</span>
                <button type="button" className="btn-secondary !py-1" disabled={busy} onClick={() => void accept(s)}>
                  <Check className="h-4 w-4" />
                  {t('random.accept')}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('random.hint')}</p>
      </div>
    </Modal>
  );
}
