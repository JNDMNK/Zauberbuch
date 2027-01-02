import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CloudSun, Footprints, Plus, Route, Skull, Sun, Swords, Trash2, Undo2, Utensils } from 'lucide-react';
import { PACE_KM, TERRAINS, TRAVEL_PACES, daysLeft, formatDistance, kmPerDay, type JourneyDay, type JourneyDto, type Terrain, type TravelPace, type TravelStateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { OwnField, ownOk, parseOwn } from '../rolls/OwnRoll';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, Checkbox, PageSpinner, Spinner } from '../ui';
import { JourneyRoute } from './JourneyRoute';
import { useDayToasts } from './RouteLayer';

/**
 * Infotafel → Welt → Reisen: Reise mit Strecke, Tempo und Gelände; der DM lässt Tag für Tag vergehen (Wetter,
 * Begegnungswurf, Rationen, Kalender). Spieler sehen Fortschritt, Wetter und Vorräte.
 */
export function TravelPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [st, setSt] = useState<TravelStateDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => {
    api.travel(storyId).then(setSt, setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'travel' || e.type === 'party') && e.storyId === storyId, load);

  const run = async <T,>(fn: () => Promise<T>, pick: (r: T) => TravelStateDto) => {
    setBusy(true);
    try {
      const r = await fn();
      setSt(pick(r));
      return r;
    } catch (err) {
      toast.error(errorMessage(t, err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!st) return <PageSpinner />;
  const editable = st.isDm && st.canEdit && !readOnly;
  const active = st.journeys.find((j) => j.active);
  const past = st.journeys.filter((j) => !j.active);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-display text-xl font-bold">
          <Route className="h-5 w-5" />
          {t('travel.title')}
        </h2>
        {editable && (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            {t('travel.new')}
          </button>
        )}
      </div>
      {active ? <JourneyCard j={active} st={st} editable={editable} busy={busy} run={run} storyId={storyId} /> : <p className="parchment p-5 italic text-parchment-700 dark:text-parchment-400">{t(st.isDm ? 'travel.emptyDm' : 'travel.empty')}</p>}
      <Supplies st={st} />
      {past.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-display text-lg font-bold">{t('travel.past')}</h3>
          {past.map((j) => (
            <JourneyCard key={j.id} j={j} st={st} editable={editable} busy={busy} run={run} storyId={storyId} compact />
          ))}
        </section>
      )}
      {creating && <JourneyForm storyId={storyId} busy={busy} run={run} onClose={() => setCreating(false)} />}
    </div>
  );
}

type Run = <T>(fn: () => Promise<T>, pick: (r: T) => TravelStateDto) => Promise<T | null>;

function Supplies({ st }: { st: TravelStateDto }) {
  const { t } = useTranslation();
  if (!st.supplies.length) return null;
  return (
    <section className="parchment p-4" data-testid="travel-supplies">
      <h3 className="mb-2 flex items-center gap-2 font-display font-bold">
        <Utensils className="h-4 w-4" />
        {t('travel.supplies')}
      </h3>
      <div className="flex flex-wrap gap-2 text-sm">
        {st.supplies.map((s) => (
          <span key={s.name} className={`badge ${s.rations === 0 ? 'bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-100' : 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-100'}`}>
            {s.name}: {t('travel.rations', { count: s.rations })}
          </span>
        ))}
        <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-100">
          {t('travel.partyRations')}: {t('travel.rations', { count: st.partyRations })}
        </span>
      </div>
    </section>
  );
}

function JourneyCard({ j, st, editable, busy, run, storyId, compact }: { j: JourneyDto; st: TravelStateDto; editable: boolean; busy: boolean; run: Run; storyId: string; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const announce = useDayToasts();
  const [note, setNote] = useState('');
  const [d100, setD100] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [open, setOpen] = useState(!compact);
  const dist = (km: number) => formatDistance(km, i18n.language);
  const pct = Math.min(100, Math.round((j.travelled / j.distance) * 100));
  const arrived = j.travelled >= j.distance;
  const travel = async () => {
    const r = await run(() => api.travelDay(j.id, note.trim(), parseOwn(d100, 1, 100) ?? undefined), (x) => x.state);
    if (!r) return;
    setNote('');
    setD100('');
    announce(r.day, false);
  };
  return (
    <section className="parchment space-y-3 p-5" data-testid="journey-card">
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <h3 className="font-display text-lg font-bold">{j.name}</h3>
          {(j.from || j.to) && (
            <p className="text-sm text-parchment-700 dark:text-parchment-400">
              {j.from || '?'} → {j.to || '?'}
            </p>
          )}
        </button>
        {editable && (
          <div className="flex gap-1">
            {!j.active && (
              <button type="button" className="btn-ghost !py-1 text-sm" disabled={busy} onClick={() => void run(() => api.updateJourney(j.id, { active: true }), (r) => r)}>
                {t('travel.resume')}
              </button>
            )}
            <button type="button" className="btn-ghost !p-1.5 text-red-700 dark:text-red-400" onClick={() => setConfirmDelete(true)} aria-label={t('common.delete')} title={t('common.delete')}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      <div>
        <div className="h-3 overflow-hidden rounded-full bg-parchment-300 dark:bg-night-700" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-sm" data-testid="journey-progress">
          {t('travel.progress', { done: dist(j.travelled), total: dist(j.distance), days: j.days.length })}
          {!arrived && ` · ${t('travel.daysLeft', { count: daysLeft(j) })}`}
          {arrived && <strong className="ml-1 text-emerald-700 dark:text-emerald-400">{t('travel.arrived')}</strong>}
        </p>
      </div>
      {open && (
        <>
          {editable && j.active ? (
            <JourneySettings j={j} busy={busy} run={run} />
          ) : (
            <p className="text-sm text-parchment-700 dark:text-parchment-400">
              {t(`travel.paces.${j.pace}`)} · {t(`random.terrains.${j.terrain}`)}
              {j.difficult && ` · ${t('travel.difficult')}`}
            </p>
          )}
          {j.active && <JourneyRoute j={j} storyId={storyId} editable={editable} busy={busy} save={(patch) => run(() => api.updateJourney(j.id, patch), (r) => r)} />}
          {editable && j.active && !arrived && (
            <div className="flex flex-wrap items-center gap-2 border-t border-parchment-300/70 pt-3 dark:border-night-700">
              <input className="input min-w-[12rem] flex-1" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('travel.notePlaceholder')} aria-label={t('travel.note')} />
              {j.encounterChance > 0 && <OwnField label={t('travel.ownEncounter')} value={d100} onChange={setD100} min={1} max={100} />}
              <button type="button" className="btn-primary" disabled={busy || !ownOk(d100, 1, 100)} onClick={() => void travel()}>
                {busy ? <Spinner className="h-4 w-4" /> : <Footprints className="h-4 w-4" />}
                {t('travel.travelDay')}
              </button>
            </div>
          )}
          {j.days.length > 0 && (
            <ol className="space-y-2" data-testid="journey-days">
              {[...j.days].reverse().map((d) => (
                <DayRow key={d.day} d={d} storyId={storyId} isDm={st.isDm} />
              ))}
            </ol>
          )}
          {editable && j.days.length > 0 && (
            <button type="button" className="btn-ghost text-sm" disabled={busy} onClick={() => void run(() => api.undoTravelDay(j.id), (r) => r)}>
              <Undo2 className="h-4 w-4" />
              {t('travel.undo')}
            </button>
          )}
        </>
      )}
      <ConfirmDialog open={confirmDelete} title={t('travel.deleteTitle')} message={t('travel.deleteMessage', { name: j.name })} busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void run(() => api.deleteJourney(j.id), (r) => r).then(() => setConfirmDelete(false))} />
    </section>
  );
}

function JourneySettings({ j, busy, run }: { j: JourneyDto; busy: boolean; run: Run }) {
  const { t, i18n } = useTranslation();
  const save = (patch: Parameters<typeof api.updateJourney>[1]) => void run(() => api.updateJourney(j.id, patch), (r) => r);
  return (
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <div>
        <label htmlFor={`pace-${j.id}`} className="label">
          {t('travel.pace')}
        </label>
        <select id={`pace-${j.id}`} className="input" value={j.pace} disabled={busy} onChange={(e) => save({ pace: e.target.value as TravelPace })}>
          {TRAVEL_PACES.map((p) => (
            <option key={p} value={p}>
              {t(`travel.paces.${p}`)} ({formatDistance(PACE_KM[p], i18n.language)}/{t('travel.dayShort')})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`terrain-${j.id}`} className="label">
          {t('random.terrain')}
        </label>
        <select id={`terrain-${j.id}`} className="input" value={j.terrain} disabled={busy} onChange={(e) => save({ terrain: e.target.value as Terrain })}>
          {TERRAINS.map((x) => (
            <option key={x} value={x}>
              {t(`random.terrains.${x}`)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`chance-${j.id}`} className="label">
          {t('travel.encounterChance')}
        </label>
        <input id={`chance-${j.id}`} type="number" min={0} max={100} className="input w-24" defaultValue={j.encounterChance} disabled={busy} onBlur={(e) => Number(e.target.value) !== j.encounterChance && save({ encounterChance: Math.max(0, Math.min(100, Number.parseInt(e.target.value, 10) || 0)) })} />
      </div>
      <Checkbox label={t('travel.difficult')} checked={j.difficult} onChange={(v) => save({ difficult: v })} />
      <Checkbox label={t('travel.autoRations')} checked={j.rations} onChange={(v) => save({ rations: v })} />
      <Checkbox label={t('travel.showWeather')} checked={j.showWeather} onChange={(v) => save({ showWeather: v })} />
      <Checkbox label={t('travel.public')} checked={j.public} onChange={(v) => save({ public: v })} />
      <p className="w-full text-xs text-parchment-700 dark:text-parchment-400">
        {t(`travel.paceHint.${j.pace}`)} · {t('travel.perDay', { km: formatDistance(kmPerDay(j.pace, j.difficult), i18n.language) })}
      </p>
    </div>
  );
}

function DayRow({ d, storyId, isDm }: { d: JourneyDay; storyId: string; isDm: boolean }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const w = d.weather;
  const startEncounter = async () => {
    if (!d.encounter) return;
    setBusy(true);
    try {
      const { encounter } = await api.createEncounter(storyId, t('travel.encounterName', { day: d.day }));
      for (const g of d.encounter.groups) await api.addMonster(encounter.id, { name: g.name, count: g.count, hpMax: g.hp, ac: g.ac, cr: g.cr, initiativeBonus: g.init, rollInitiative: 'each', templateId: g.templateId ?? null });
      navigate(`/combat/${encounter.id}`);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-lg border border-parchment-300/70 p-3 text-sm dark:border-night-700" data-testid="journey-day">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="font-display">{t('travel.dayN', { day: d.day })}</strong>
        {d.date && <span className="text-parchment-700 dark:text-parchment-400">{d.date}</span>}
        <span>{formatDistance(d.km, i18n.language)}</span>
        <span className="flex items-center gap-1">
          {w.precipitation === 'none' ? <Sun className="h-4 w-4" /> : <CloudSun className="h-4 w-4" />}
          {t(`travel.weather.temp.${w.temperature}`)}, {t(`travel.weather.wind.${w.wind}`)}, {t(`travel.weather.prec.${w.precipitation}`)}
        </span>
      </div>
      {(d.fromParty.length > 0 || d.hungry.length > 0) && (
        <p className="mt-1">
          <Utensils className="mr-1 inline h-3.5 w-3.5" />
          {d.fromParty.length > 0 && t('travel.fromParty', { names: d.fromParty.join(', ') })}
          {d.hungry.length > 0 && <span className="text-red-700 dark:text-red-400"> {t('travel.hungry', { names: d.hungry.join(', ') })}</span>}
        </p>
      )}
      {d.note && <p className="mt-1 italic">{d.note}</p>}
      {isDm && (
        <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="journey-encounter">
          {d.encounter ? (
            <>
              <Skull className="h-4 w-4 text-red-700 dark:text-red-400" />
              <span>
                {t('travel.encounterRolled', { roll: d.encounterRoll })}: {d.encounter.groups.map((g) => `${g.count}× ${g.name}`).join(', ')}
              </span>
              <button type="button" className="btn-secondary !py-0.5 text-xs" disabled={busy} onClick={() => void startEncounter()}>
                <Swords className="h-3.5 w-3.5" />
                {t('travel.startEncounter')}
              </button>
            </>
          ) : (
            <span className="text-parchment-700 dark:text-parchment-400">{t('travel.noEncounter', { roll: d.encounterRoll })}</span>
          )}
        </div>
      )}
    </li>
  );
}

function JourneyForm({ storyId, busy, run, onClose }: { storyId: string; busy: boolean; run: Run; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith('en');
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [distance, setDistance] = useState('');
  const [pace, setPace] = useState<TravelPace>('normal');
  const [terrain, setTerrain] = useState<Terrain>('grassland');
  const [difficult, setDifficult] = useState(false);
  const [chance, setChance] = useState(15);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number.parseFloat(distance.replace(',', '.'));
    const km = en ? n * 1.5 : n;
    const r = await run(() => api.createJourney(storyId, { name: name.trim(), from, to, distance: km, pace, terrain, difficult, encounterChance: chance }), (x) => x.state);
    if (r) onClose();
  };
  const valid = name.trim() && Number.parseFloat(distance.replace(',', '.')) > 0;
  return (
    <Modal open title={t('travel.new')} onClose={onClose} size="max-w-lg">
      <form className="space-y-3" onSubmit={submit}>
        <input id="journey-name" className="input" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} placeholder={t('travel.namePlaceholder')} aria-label={t('travel.name')} />
        <div className="grid grid-cols-2 gap-3">
          <input className="input" value={from} maxLength={120} onChange={(e) => setFrom(e.target.value)} placeholder={t('travel.from')} aria-label={t('travel.from')} />
          <input className="input" value={to} maxLength={120} onChange={(e) => setTo(e.target.value)} placeholder={t('travel.to')} aria-label={t('travel.to')} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="journey-distance" className="label">
              {t(en ? 'travel.distanceMi' : 'travel.distanceKm')}
            </label>
            <input id="journey-distance" className="input" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value.replace(/[^\d.,]/g, '').slice(0, 8))} />
          </div>
          <div>
            <label htmlFor="journey-chance" className="label">
              {t('travel.encounterChance')}
            </label>
            <input id="journey-chance" type="number" min={0} max={100} className="input" value={chance} onChange={(e) => setChance(Math.max(0, Math.min(100, Number.parseInt(e.target.value, 10) || 0)))} />
          </div>
          <div>
            <label htmlFor="journey-pace" className="label">
              {t('travel.pace')}
            </label>
            <select id="journey-pace" className="input" value={pace} onChange={(e) => setPace(e.target.value as TravelPace)}>
              {TRAVEL_PACES.map((p) => (
                <option key={p} value={p}>
                  {t(`travel.paces.${p}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="journey-terrain" className="label">
              {t('random.terrain')}
            </label>
            <select id="journey-terrain" className="input" value={terrain} onChange={(e) => setTerrain(e.target.value as Terrain)}>
              {TERRAINS.map((x) => (
                <option key={x} value={x}>
                  {t(`random.terrains.${x}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Checkbox label={t('travel.difficult')} checked={difficult} onChange={setDifficult} />
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('travel.formHint')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !valid}>
            <Route className="h-4 w-4" />
            {t('travel.start')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
