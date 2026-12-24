import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { EyeOff, Hourglass, Plus, X } from 'lucide-react';
import { EFFECT_RESTS, MAX_EFFECT_HOURS, type CharacterEffectsDto, type EffectRest } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { effectTime } from '../../lib/effectTime';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { useSheet } from './SheetContext';
import { Box } from './fields';

function useEffects(characterId: string | null | undefined, storyId: string | null) {
  const [data, setData] = useState<CharacterEffectsDto | null>(null);
  const load = useCallback(() => {
    if (characterId) api.effects(characterId).then(setData, () => undefined);
  }, [characterId]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);
  useLiveEvent((e) => (e.type === 'effects' && e.characterId === characterId) || (e.type === 'calendar' && e.storyId === storyId), load);
  return { data, setData };
}

/** Kurzform auf dem DM-Bildschirm */
export function EffectBadge({ effect: e }: { effect: { name: string; note: string; remaining: number | null; hidden: boolean } }) {
  const { t } = useTranslation();
  return (
    <span className="badge bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" title={[e.note, e.hidden ? t('effects.hidden') : ''].filter(Boolean).join(' · ') || undefined}>
      {e.hidden ? <EyeOff className="mr-0.5 inline h-3 w-3" aria-label={t('effects.hidden')} /> : <Hourglass className="mr-0.5 inline h-3 w-3" />}
      {e.name}
      {e.remaining !== null && <span className="ml-1 opacity-75">{effectTime(t, Math.max(0, e.remaining))}</span>}
    </span>
  );
}

function EffectList({ data, setData }: { data: CharacterEffectsDto; setData: (d: CharacterEffectsDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const run = (p: Promise<CharacterEffectsDto>) => void p.then(setData, (err) => toast.error(errorMessage(t, err)));
  if (!data.effects.length) return <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('effects.empty')}</p>;
  return (
    <ul className="space-y-1.5">
      {data.effects.map((e) => (
        <li key={e.id} className="flex items-start gap-2 text-sm">
          <div className="min-w-0 flex-1 break-words">
            <span className="font-semibold">{e.name}</span>
            {e.hidden && (
              <span className="ml-1 badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">
                <EyeOff className="mr-0.5 inline h-3 w-3" />
                {t('effects.hidden')}
              </span>
            )}
            <span className="block text-xs text-parchment-700 dark:text-parchment-400" title={e.until ? t('effects.until', { date: e.until, hour: e.untilHour }) : undefined}>
              {[e.remaining !== null ? t('effects.left', { time: effectTime(t, Math.max(0, e.remaining)) }) : '', e.rest !== 'none' ? t(`effects.restEnds.${e.rest}`) : '', e.remaining === null && e.rest === 'none' ? t('effects.untilEnded') : ''].filter(Boolean).join(' · ')}
            </span>
            {e.note && <span className="block text-xs">{e.note}</span>}
          </div>
          {data.isDm && e.hidden && (
            <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs print:hidden" onClick={() => run(api.revealEffect(e.id, false))}>
              {t('effects.reveal')}
            </button>
          )}
          {e.canEnd && (
            <button type="button" className="btn-icon h-7 w-7 shrink-0 print:hidden" onClick={() => run(api.endEffect(e.id))} title={t('effects.end')} aria-label={`${t('effects.end')}: ${e.name}`}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const PRESETS = [1, 8, 24] as const;

function EffectForm({ isDm, timed, characters, initial, onAdded }: { isDm: boolean; timed: boolean; characters?: { id: string; name: string }[]; initial: string; onAdded: (d: CharacterEffectsDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<1 | 24>(1);
  const [rest, setRest] = useState<EffectRest>('none');
  const [hidden, setHidden] = useState(false);
  const [who, setWho] = useState<Set<string>>(new Set([initial]));
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const hours = timed && Number(amount) > 0 ? Math.min(MAX_EFFECT_HOURS, Number(amount) * unit) : null;
    setBusy(true);
    try {
      for (const id of who) {
        const r = await api.addEffect(id, { name, note, hours, rest, hidden });
        if (id === initial) onAdded(r);
      }
      toast.success(t('effects.added', { name: name.trim() }));
      setName('');
      setNote('');
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className={`space-y-3 ${characters ? 'border-t border-parchment-400/50 pt-3 dark:border-night-700' : ''}`}>
      <label className="block">
        <span className="label">{t('effects.name')}</span>
        <input className="input" required value={name} maxLength={100} placeholder={t('effects.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
      </label>
      {timed ? (
        <fieldset>
          <legend className="label">{t('effects.duration')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <input className="input !w-20" inputMode="numeric" value={amount} placeholder="∞" onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label={t('effects.duration')} />
            <select className="input !w-auto" value={unit} onChange={(e) => setUnit(Number(e.target.value) as 1 | 24)} aria-label={t('effects.unit')}>
              <option value={1}>{t('effects.unitHours')}</option>
              <option value={24}>{t('effects.unitDays')}</option>
            </select>
            {PRESETS.map((h) => (
              <button key={h} type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => (setAmount(String(h)), setUnit(1))}>
                {t('effects.hours', { count: h })}
              </button>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('effects.noStory')}</p>
      )}
      <label className="block">
        <span className="label">{t('effects.rest')}</span>
        <select className="input" value={rest} onChange={(e) => setRest(e.target.value as EffectRest)}>
          {EFFECT_RESTS.map((r) => (
            <option key={r} value={r}>
              {t(`effects.restOptions.${r}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">{t('effects.note')}</span>
        <input className="input" value={note} maxLength={300} placeholder={t('effects.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
      </label>
      {characters && characters.length > 1 && (
        <fieldset>
          <legend className="label">{t('effects.who')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {characters.map((c) => (
              <label key={c.id} className="chip-check !px-2.5 text-sm">
                <input type="checkbox" checked={who.has(c.id)} onChange={(e) => setWho((s) => (e.target.checked ? new Set([...s, c.id]) : new Set([...s].filter((x) => x !== c.id))))} />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {isDm && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          <EyeOff className="h-4 w-4" />
          {t('effects.hide')}
        </label>
      )}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={busy || !name.trim() || !who.size}>
          <Plus className="h-4 w-4" />
          {t('effects.add')}
        </button>
      </div>
    </form>
  );
}

/** DM-Bildschirm: Effekte eines Charakters verwalten, neue auch für mehrere eintragen */
export function EffectsDialog({ characters, characterId, onClose }: { characters: { id: string; name: string }[]; characterId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { data, setData } = useEffects(characterId, null);
  return (
    <Modal open onClose={onClose} title={`${t('effects.title')}: ${characters.find((c) => c.id === characterId)?.name ?? ''}`} size="max-w-lg">
      {!data ? (
        <Spinner />
      ) : (
        <div className="space-y-4" data-testid="effects-dialog">
          <EffectList data={data} setData={setData} />
          <EffectForm isDm timed characters={characters} initial={characterId} onAdded={setData} />
        </div>
      )}
    </Modal>
  );
}

/** Kasten „Laufende Effekte“ auf dem Bogen */
export function EffectsBox() {
  const { t } = useTranslation();
  const { characterId, storyId } = useSheet();
  const { data, setData } = useEffects(characterId, storyId);
  const [adding, setAdding] = useState(false);
  if (!characterId || !data || (!data.effects.length && !data.canAdd)) return null;
  return (
    <Box label={t('effects.title')} className={data.effects.length ? '' : 'print:hidden'}>
      <div data-testid="effects-box">
        <EffectList data={data} setData={setData} />
        {data.canAdd && (
          <button type="button" className="btn-ghost mt-2 !px-2 !py-0.5 text-xs print:hidden" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" />
            {t('effects.add')}
          </button>
        )}
      </div>
      {adding && (
        <Modal open onClose={() => setAdding(false)} title={t('effects.title')} size="max-w-lg">
          <EffectForm isDm={data.isDm} timed={!!storyId} initial={characterId} onAdded={(d) => (setData(d), setAdding(false))} />
        </Modal>
      )}
    </Box>
  );
}
