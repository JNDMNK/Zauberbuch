import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Flame, Footprints, Minus, Pencil, Plus, Trash2, Tv } from 'lucide-react';
import { CLOCK_MAX, CLOCK_MIN, CLOCK_TONES, CLOCK_TV, type ClockDto, type ClockInput } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Alert, PageSpinner } from '../ui';
import { ClockFace } from './ClockFace';
import { useClocks } from './useClocks';

/** DM-Bereich → Uhren: Fortschrittsuhren anlegen, stellen, für Spieler freigeben und auf den Fernseher bringen */
export function ClocksPanel({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { clocks, error, load, tick, update } = useClocks(storyId);
  const [edit, setEdit] = useState<ClockDto | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async (list: ClockInput[]) => {
    setBusy(true);
    try {
      for (const c of list) await api.createClock(storyId, c);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
      load();
    }
  };
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!clocks) return <PageSpinner />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('clocks.hint')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => setEdit('new')}>
          <Plus className="h-4 w-4" />
          {t('clocks.add')}
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void create([{ name: t('clocks.presets.ritual'), segments: 6, tone: 'danger' }])}>
          <Flame className="h-4 w-4" />
          {t('clocks.presets.ritual')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={busy}
          title={t('clocks.presets.chaseHint')}
          onClick={() =>
            void create([
              { name: t('clocks.presets.escape'), segments: 6, tone: 'progress' },
              { name: t('clocks.presets.pursuers'), segments: 6, tone: 'danger' },
            ])
          }
        >
          <Footprints className="h-4 w-4" />
          {t('clocks.presets.chase')}
        </button>
      </div>
      {clocks.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t('clocks.empty')}</div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {clocks.map((c) => {
            const full = c.filled >= c.segments;
            return (
              <li key={c.id} className="parchment space-y-3 p-4" data-testid="clock-card">
                <div className="flex items-start gap-2">
                  <h3 className="min-w-0 flex-1 break-words font-display text-lg font-bold">{c.name}</h3>
                  <button type="button" className="btn-icon h-8 w-8" onClick={() => setEdit(c)} aria-label={`${t('common.edit')}: ${c.name}`}>
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center gap-4">
                  <ClockFace clock={c} className="h-28 w-28" onPick={(filled) => update(c, { filled })} />
                  <div className="space-y-2">
                    <p className="font-display text-xl font-bold tabular-nums">{t('clocks.count', { filled: c.filled, segments: c.segments })}</p>
                    <div className="flex gap-2">
                      <button type="button" className="btn-secondary !px-3" disabled={c.filled <= 0} onClick={() => tick(c, -1)} aria-label={t('clocks.back', { name: c.name })}>
                        <Minus className="h-5 w-5" />
                      </button>
                      <button type="button" className="btn-primary !px-3" disabled={full} onClick={() => tick(c, 1)} aria-label={t('clocks.forward', { name: c.name })}>
                        <Plus className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                </div>
                {(full || c.note) && (
                  <p className={`whitespace-pre-wrap text-sm ${full ? 'font-semibold' : ''}`}>
                    {full && `${t('clocks.full')} `}
                    {c.note}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-parchment-400/50 pt-3 text-sm dark:border-night-700">
                  <button type="button" className="btn-ghost !px-2 !py-1" aria-pressed={c.visible} onClick={() => update(c, { visible: !c.visible })}>
                    {c.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    {t(c.visible ? 'clocks.visible' : 'clocks.hidden')}
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('clocks.tv.label')}>
                    <Tv className="h-4 w-4" aria-hidden="true" />
                    {CLOCK_TV.map((k) => (
                      <label key={k} className="chip-check !py-0.5">
                        <input type="radio" name={`tv-${c.id}`} checked={c.tv === k} onChange={() => update(c, { tv: k })} />
                        {t(`clocks.tv.${k}`)}
                      </label>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('clocks.tv.hint')}</p>
      {edit && <ClockForm storyId={storyId} clock={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), load())} />}
    </div>
  );
}

function ClockForm({ storyId, clock, onClose, onSaved }: { storyId: string; clock: ClockDto | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [f, setF] = useState({ name: clock?.name ?? '', segments: clock?.segments ?? 6, tone: clock?.tone ?? ('danger' as const), note: clock?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const run = async (p: Promise<unknown>) => {
    setBusy(true);
    try {
      await p;
      onSaved();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={clock ? t('clocks.edit', { name: clock.name }) : t('clocks.add')} size="max-w-lg">
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), void run(clock ? api.updateClock(clock.id, f) : api.createClock(storyId, f)))}>
        <label className="block">
          <span className="label">{t('clocks.name')}</span>
          <input className="input" value={f.name} maxLength={60} required autoFocus placeholder={t('clocks.namePlaceholder')} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <div className="flex items-center gap-4">
          <ClockFace clock={{ ...f, filled: Math.min(clock?.filled ?? 1, f.segments) }} className="h-16 w-16" />
          <label className="flex-1">
            <span className="label">{t('clocks.segments', { n: f.segments })}</span>
            <input type="range" className="w-full" min={CLOCK_MIN} max={CLOCK_MAX} value={f.segments} onChange={(e) => setF({ ...f, segments: Number(e.target.value) })} />
          </label>
        </div>
        <fieldset>
          <legend className="label">{t('clocks.tone')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {CLOCK_TONES.map((k) => (
              <label key={k} className="chip-check">
                <input type="radio" name="tone" checked={f.tone === k} onChange={() => setF({ ...f, tone: k })} />
                {t(`clocks.tones.${k}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          <span className="label">{t('clocks.note')}</span>
          <textarea className="input min-h-[4rem]" value={f.note} maxLength={500} placeholder={t('clocks.notePlaceholder')} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
        <div className="flex justify-end gap-2">
          {clock && (
            <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" disabled={busy} onClick={() => window.confirm(t('clocks.deleteConfirm', { name: clock.name })) && void run(api.deleteClock(clock.id))}>
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !f.name.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
