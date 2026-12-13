import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, Check, HelpCircle, MapPin, Pencil, Plus, Repeat, RotateCcw, Trash2, X } from 'lucide-react';
import type { RsvpStatus, SeriesDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';

const STATUS_ICON = { yes: Check, maybe: HelpCircle, no: X } as const;
const STATUS_CLS: Record<RsvpStatus, string> = { yes: 'bg-emerald-600 text-white border-emerald-600', maybe: 'bg-amber-500 text-white border-amber-500', no: 'bg-red-600 text-white border-red-600' };

/** feste Spielabende (Serien) mit Zu-/Absage je Termin */
export function SeriesPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [data, setData] = useState<{ series: SeriesDto[]; canManage: boolean } | null>(null);
  const [edit, setEdit] = useState<SeriesDto | 'new' | null>(null);
  const load = useCallback(() => void api.series(storyId).then(setData, () => undefined), [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'polls' && e.storyId === storyId, load);
  const replace = (s: SeriesDto) => setData((d) => (d ? { ...d, series: d.series.map((x) => (x.id === s.id ? s : x)) } : d));
  const run = (p: Promise<{ series: SeriesDto }>) => void p.then((r) => replace(r.series), (err) => toast.error(errorMessage(t, err)));
  const fmt = (date: string, time: string) => {
    const [y, m, d] = date.split('-').map(Number);
    return `${new Date(y, m - 1, d).toLocaleDateString(i18n.language, { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${time}`;
  };
  if (!data) return null;
  const manage = data.canManage && !readOnly;
  if (!data.series.length && !manage) return null;
  return (
    <div className="space-y-3" data-testid="series">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t('series.hint')}</p>
        {manage && (
          <button type="button" className="btn-secondary !py-1" onClick={() => setEdit('new')}>
            <Plus className="h-4 w-4" />
            {t('series.add')}
          </button>
        )}
      </div>
      {data.series.map((s) => (
        <section key={s.id} className={`parchment space-y-2 p-4 ${s.active ? '' : 'opacity-60'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Repeat className="h-4 w-4" />
            <h3 className="font-display text-lg font-bold">{s.title}</h3>
            <span className="text-sm text-parchment-700 dark:text-parchment-400">
              {t(s.intervalWeeks === 1 ? 'series.weekly' : 'series.everyN', { n: s.intervalWeeks })} · {s.time}
              {s.location && (
                <>
                  {' · '}
                  <MapPin className="inline h-3.5 w-3.5" /> {s.location}
                </>
              )}
            </span>
            {!s.active && <span className="badge bg-parchment-200 text-parchment-900">{t('series.paused')}</span>}
            {manage && (
              <span className="ml-auto flex gap-1">
                <button type="button" className="btn-icon h-8 w-8" onClick={() => setEdit(s)} aria-label={t('common.edit')}>
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => window.confirm(t('series.deleteConfirm', { name: s.title })) && void api.deleteSeries(s.id).then(load)} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </span>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {s.next.slice(0, 6).map((o) => {
              const yes = o.rsvps.filter((r) => r.status === 'yes');
              const open = s.members.filter((m) => !o.rsvps.some((r) => r.userId === m.userId));
              return (
                <li key={o.date} className={`rounded-md border border-parchment-400/50 p-2 text-sm dark:border-night-700 ${o.skipped ? 'bg-parchment-200/60 line-through decoration-red-600 dark:bg-night-900/60' : 'bg-parchment-100/60 dark:bg-night-900/40'}`} data-testid="series-date">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 font-semibold">{fmt(o.date, s.time)}</span>
                    {o.skipped ? (
                      <span className="text-xs font-bold text-red-700 no-underline dark:text-red-400">{t('series.cancelled')}</span>
                    ) : (
                      <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('series.count', { yes: yes.length, total: new Set([...s.members.map((m) => m.userId), ...o.rsvps.map((r) => r.userId)]).size })}</span>
                    )}
                    {manage && (
                      <button type="button" className="btn-icon h-7 w-7" onClick={() => run(api.seriesSkip(s.id, o.date, !o.skipped))} title={t(o.skipped ? 'series.restore' : 'series.cancel')} aria-label={t(o.skipped ? 'series.restore' : 'series.cancel')}>
                        {o.skipped ? <RotateCcw className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                  {!o.skipped && (
                    <>
                      {!readOnly && (
                        <div className="mt-1.5 flex gap-1" role="radiogroup" aria-label={t('series.myAnswer')}>
                          {(['yes', 'maybe', 'no'] as const).map((st) => {
                            const Icon = STATUS_ICON[st];
                            return (
                              <button key={st} type="button" role="radio" aria-checked={o.mine === st} className={`flex flex-1 items-center justify-center gap-1 rounded-full border px-2 py-0.5 text-xs ${o.mine === st ? STATUS_CLS[st] : 'border-parchment-500/60 hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700'}`} onClick={() => run(api.seriesRsvp(s.id, { date: o.date, status: st }))}>
                                <Icon className="h-3.5 w-3.5" />
                                {t(`series.status.${st}`)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">
                        {o.rsvps.map((r) => `${r.username} ${r.status === 'yes' ? '✓' : r.status === 'no' ? '✗' : '?'}${r.note ? ` (${r.note})` : ''}`).join(', ')}
                        {open.length > 0 && <span className="italic"> · {t('series.open', { names: open.map((m) => m.username).join(', ') })}</span>}
                      </p>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {data.series.length === 0 && manage && <p className="parchment px-4 py-3 text-center text-sm italic">{t('series.empty')}</p>}
      {edit && <SeriesForm storyId={storyId} series={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), load())} />}
    </div>
  );
}

function SeriesForm({ storyId, series, onClose, onSaved }: { storyId: string; series: SeriesDto | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const today = new Date();
  const [title, setTitle] = useState(series?.title ?? t('series.defaultTitle'));
  const [startDate, setStartDate] = useState(series?.startDate ?? `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  const [time, setTime] = useState(series?.time ?? '19:00');
  const [intervalWeeks, setIntervalWeeks] = useState(series?.intervalWeeks ?? 2);
  const [location, setLocation] = useState(series?.location ?? '');
  const [active, setActive] = useState(series?.active ?? true);
  return (
    <Modal open onClose={onClose} title={series ? t('series.edit') : t('series.add')} size="max-w-md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const input = { title: title.trim(), startDate, time, intervalWeeks, location: location.trim() };
            if (series) await api.updateSeries(series.id, { ...input, active });
            else await api.createSeries(storyId, input);
            onSaved();
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
        }}
      >
        <label className="block">
          <span className="label">{t('series.title')}</span>
          <input className="input" value={title} maxLength={100} required onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="label">{t('series.first')}</span>
            <input className="input" type="date" value={startDate} required onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">{t('series.time')}</span>
            <input className="input" type="time" value={time} required onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className="label">{t('series.interval')}</span>
          <select className="input" value={intervalWeeks} onChange={(e) => setIntervalWeeks(Number(e.target.value))}>
            {[1, 2, 3, 4, 6, 8].map((n) => (
              <option key={n} value={n}>
                {t(n === 1 ? 'series.weekly' : 'series.everyN', { n })}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">{t('series.location')}</span>
          <input className="input" value={location} maxLength={120} placeholder={t('series.locationPlaceholder')} onChange={(e) => setLocation(e.target.value)} />
        </label>
        {series && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            {t('series.active')}
          </label>
        )}
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('series.formHint')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary">
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
