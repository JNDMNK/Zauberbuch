import { useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble, ChevronLeft, ChevronRight, Clock, Eye, EyeOff, Hourglass, Pencil, Plus, Repeat, Settings, Trash2 } from 'lucide-react';
import {
  CALENDAR_PRESETS,
  dayNumber,
  eventOn,
  formatGameDate,
  nextOccurrence,
  weekdayOf,
  type CalendarConfig,
  type CalendarDto,
  type CalendarEventDto,
  type CalendarEventInput,
  type GameDate,
} from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Markdown } from '../Markdown';
import { Alert, PageSpinner, Spinner } from '../ui';

const KIND_CLS: Record<CalendarEventDto['kind'], string> = {
  holiday: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  quest: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  deadline: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  other: 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200',
};

/** Infotafel → Kalender: Spielwelt-Datum, Zeit vergehen lassen (DM), Monatsansicht, Ereignisse */
export function CalendarPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const toast = useToast();
  const [cal, setCal] = useState<CalendarDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [view, setView] = useState<{ year: number; month: number } | null>(null);
  const [dialog, setDialog] = useState<null | 'settings' | 'date' | { event: CalendarEventDto | null; day?: Pick<GameDate, 'year' | 'month' | 'day'> }>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.calendar(storyId).then((c) => (setCal(c), setView((v) => v ?? { year: c.now.year, month: c.now.month })), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'calendar' && e.storyId === storyId, load);

  const run = async (fn: () => Promise<CalendarDto>) => {
    setBusy(true);
    try {
      const c = await fn();
      setCal(c);
      if (c.endedEffects?.length) toast.show(t('effects.endedList', { list: c.endedEffects.map((e) => `${e.name} (${e.character})`).join(', ') }));
      return true;
    } catch (err) {
      toast.error(errorMessage(t, err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!cal || !view) return <PageSpinner />;
  const c = cal.config;
  const manage = cal.canManage && !readOnly;
  const today = dayNumber(c, cal.now);
  const upcoming = cal.events
    .map((e) => ({ e, at: nextOccurrence(c, e, cal.now) }))
    .filter((x): x is { e: CalendarEventDto; at: number } => x.at !== null)
    .sort((a, b) => a.at - b.at)
    .slice(0, 8);
  // Nach Zeitsprung oder neuem Datum zeigt die Monatsansicht den aktuellen Monat
  const follow = async (fn: () => Promise<CalendarDto>) => {
    let next: CalendarDto | null = null;
    const ok = await run(async () => (next = await fn()));
    if (ok && next) setView({ year: (next as CalendarDto).now.year, month: (next as CalendarDto).now.month });
    return ok;
  };
  const advance = (hours: number, rest?: 'long') => follow(() => api.advanceCalendar(storyId, hours, rest));
  const goToday = () => setView({ year: cal.now.year, month: cal.now.month });
  const shift = (d: number) => setView((v) => {
    if (!v) return v;
    let m = v.month + d;
    let y = v.year;
    if (m < 0) (m = c.months.length - 1, y--);
    if (m >= c.months.length) (m = 0, y++);
    return { year: y, month: m };
  });
  const monthDays = c.months[view.month]?.days ?? 30;
  const wd = c.weekdays.length || 7;
  const firstOffset = c.weekdays.length ? dayNumber(c, { year: view.year, month: view.month, day: 1, hour: 0 }) % wd : 0;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="parchment space-y-3 p-5">
          <div className="flex flex-wrap items-start gap-3">
            <Hourglass className="mt-1 h-6 w-6 shrink-0" />
            <div className="flex-1">
              <p className="sheet-label">{t('calendar.today')}</p>
              <p className="font-display text-2xl font-bold">{formatGameDate(c, cal.now)}</p>
              <p className="text-sm text-parchment-700 dark:text-parchment-400">
                {[weekdayOf(c, cal.now), t('calendar.hour', { hour: cal.now.hour })].filter(Boolean).join(' · ')}
              </p>
            </div>
            {manage && (
              <div className="flex gap-1">
                <button type="button" className="btn-icon" onClick={() => setDialog('date')} title={t('calendar.setDate')} aria-label={t('calendar.setDate')}>
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" className="btn-icon" onClick={() => setDialog('settings')} title={t('calendar.settings')} aria-label={t('calendar.settings')}>
                  <Settings className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
          {manage && (
            <div className="flex flex-wrap gap-2 border-t border-parchment-300/70 pt-3 dark:border-night-700">
              <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => void advance(1)}>
                <Clock className="h-4 w-4" />+1 {t('calendar.hourShort')}
              </button>
              <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => void advance(8, 'long')} title={t('calendar.longRestHint')}>
                <BedDouble className="h-4 w-4" />
                {t('calendar.longRest')}
              </button>
              <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => void advance(24)}>
                +1 {t('calendar.day')}
              </button>
              <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => void advance(24 * wd)}>
                +1 {t('calendar.week')}
              </button>
              <button type="button" className="btn-ghost !py-1 text-sm" disabled={busy} onClick={() => void advance(-24)} title={t('calendar.backHint')}>
                −1 {t('calendar.day')}
              </button>
            </div>
          )}
        </section>

        <section className="parchment p-4">
          <div className="mb-3 flex items-center gap-2">
            <button type="button" className="btn-icon" onClick={() => shift(-1)} aria-label={t('calendar.prevMonth')}>
              <ChevronLeft className="h-5 w-5" />
            </button>
            <h3 className="flex-1 text-center font-display text-lg font-bold">
              {c.months[view.month]?.name} {view.year}
              {c.yearSuffix ? ` ${c.yearSuffix}` : ''}
            </h3>
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={goToday}>
              {t('calendar.toToday')}
            </button>
            <button type="button" className="btn-icon" onClick={() => shift(1)} aria-label={t('calendar.nextMonth')}>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${wd}, minmax(0, 1fr))` }}>
            {c.weekdays.map((w) => (
              <div key={w} className="truncate text-center text-xs font-semibold text-parchment-700 dark:text-parchment-400" title={w}>
                {w.slice(0, 2)}
              </div>
            ))}
            {Array.from({ length: firstOffset }, (_, i) => (
              <div key={`e${i}`} />
            ))}
            {Array.from({ length: monthDays }, (_, i) => {
              const d = { year: view.year, month: view.month, day: i + 1 };
              const evs = cal.events.filter((e) => eventOn(e, d));
              const isToday = dayNumber(c, { ...d, hour: 0 }) === today;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={!manage && evs.length === 0}
                  onClick={() => (evs[0]?.questId ? navigate(`/board/${storyId}?tab=quests`) : setDialog({ event: evs[0] ?? null, day: d }))}
                  className={`flex min-h-[3.5rem] flex-col items-stretch rounded-md border p-1 text-left text-xs transition ${isToday ? 'border-red-700 ring-2 ring-red-700/40 dark:border-red-400' : 'border-parchment-300/70 dark:border-night-700'} ${manage || evs.length ? 'hover:bg-parchment-200/60 dark:hover:bg-night-700/60' : ''}`}
                  aria-label={`${i + 1}. ${c.months[view.month]?.name}${evs.length ? `: ${evs.map((e) => e.title).join(', ')}` : ''}`}
                >
                  <span className={`font-semibold ${isToday ? 'text-red-800 dark:text-red-300' : ''}`}>{i + 1}</span>
                  {evs.slice(0, 2).map((e) => (
                    <span key={e.id} className={`mt-0.5 truncate rounded px-1 ${KIND_CLS[e.kind]}`}>
                      {e.title}
                    </span>
                  ))}
                  {evs.length > 2 && <span className="opacity-70">+{evs.length - 2}</span>}
                </button>
              );
            })}
          </div>
          {manage && <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('calendar.clickDay')}</p>}
        </section>
      </div>

      <section className="parchment space-y-3 p-4">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 font-display text-lg font-bold">{t('calendar.upcoming')}</h3>
          {manage && (
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setDialog({ event: null, day: { year: cal.now.year, month: cal.now.month, day: cal.now.day } })}>
              <Plus className="h-4 w-4" />
              {t('calendar.newEvent')}
            </button>
          )}
        </div>
        {upcoming.length === 0 ? (
          <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('calendar.noEvents')}</p>
        ) : (
          <ul className="space-y-2">
            {upcoming.map(({ e, at }) => (
              <li key={e.id}>
                <button type="button" className="w-full rounded-lg border border-parchment-300/70 p-2 text-left hover:bg-parchment-200/50 dark:border-night-700 dark:hover:bg-night-700/50" onClick={() => (e.questId ? navigate(`/board/${storyId}?tab=quests`) : setDialog({ event: e }))}>
                  <span className="flex items-center gap-2">
                    <span className={`badge ${KIND_CLS[e.kind]}`}>{t(`calendar.kinds.${e.kind}`)}</span>
                    <span className="flex-1 truncate font-semibold">{e.title}</span>
                    {!e.public && <EyeOff className="h-3.5 w-3.5 opacity-60" aria-label={t('calendar.dmOnly')} />}
                    {e.yearly && <Repeat className="h-3.5 w-3.5 opacity-60" aria-label={t('calendar.yearly')} />}
                  </span>
                  <span className="text-xs text-parchment-700 dark:text-parchment-400">
                    {at === today ? t('calendar.isToday') : t('calendar.inDays', { count: at - today })} · {e.day}. {c.months[e.month]?.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog === 'settings' && <SettingsDialog config={c} onClose={() => setDialog(null)} onSave={async (cfg) => (await run(() => api.saveCalendarConfig(storyId, cfg))) && setDialog(null)} />}
      {dialog === 'date' && <DateDialog config={c} now={cal.now} onClose={() => setDialog(null)} onSave={async (d) => (await follow(() => api.setCalendarDate(storyId, d))) && setDialog(null)} />}
      {dialog && typeof dialog === 'object' && (
        <EventDialog
          config={c}
          event={dialog.event}
          day={dialog.day}
          manage={manage}
          onClose={() => setDialog(null)}
          onSave={async (input) => (await run(() => (dialog.event ? api.updateCalendarEvent(dialog.event.id, input) : api.addCalendarEvent(storyId, input)))) && setDialog(null)}
          onDelete={dialog.event ? async () => (await run(() => api.deleteCalendarEvent(dialog.event!.id))) && setDialog(null) : undefined}
        />
      )}
    </div>
  );
}

function SettingsDialog({ config, onClose, onSave }: { config: CalendarConfig; onClose: () => void; onSave: (c: CalendarConfig) => void }) {
  const { t } = useTranslation();
  const [months, setMonths] = useState(config.months.map((m) => ({ name: m.name, days: String(m.days) })));
  const [weekdays, setWeekdays] = useState(config.weekdays.join(', '));
  const [suffix, setSuffix] = useState(config.yearSuffix);
  const preset = (p: CalendarConfig) => (setMonths(p.months.map((m) => ({ name: m.name, days: String(m.days) }))), setWeekdays(p.weekdays.join(', ')));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      months: months.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim().slice(0, 40), days: Math.max(1, Math.min(100, Number.parseInt(m.days, 10) || 30)) })),
      weekdays: weekdays.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 14),
      yearSuffix: suffix.trim(),
    });
  };
  return (
    <Modal open onClose={onClose} title={t('calendar.settings')} size="max-w-xl">
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <span className="label !mb-0 self-center">{t('calendar.presets')}</span>
          <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => preset(CALENDAR_PRESETS.simple)}>
            {t('calendar.presetSimple')}
          </button>
          <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => preset(CALENDAR_PRESETS.gregorian)}>
            {t('calendar.presetGregorian')}
          </button>
        </div>
        <div>
          <span className="label">{t('calendar.months')}</span>
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {months.map((m, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-6 text-right text-xs tabular-nums opacity-70">{i + 1}.</span>
                <input className="input flex-1 !py-1" value={m.name} maxLength={40} onChange={(e) => setMonths((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label={t('calendar.monthName', { n: i + 1 })} />
                <input className="input !w-20 !py-1 text-center" inputMode="numeric" value={m.days} onChange={(e) => setMonths((l) => l.map((x, j) => (j === i ? { ...x, days: e.target.value.replace(/\D/g, '').slice(0, 3) } : x)))} aria-label={t('calendar.monthDays', { n: i + 1 })} />
                <span className="text-xs">{t('calendar.days')}</span>
                <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" disabled={months.length <= 1} onClick={() => setMonths((l) => l.filter((_, j) => j !== i))} aria-label={t('common.delete')}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-ghost mt-1 !py-1 text-sm" disabled={months.length >= 24} onClick={() => setMonths((l) => [...l, { name: '', days: '30' }])}>
            <Plus className="h-4 w-4" />
            {t('calendar.addMonth')}
          </button>
        </div>
        <div>
          <label htmlFor="cal-wd" className="label">
            {t('calendar.weekdays')}
          </label>
          <input id="cal-wd" className="input" value={weekdays} onChange={(e) => setWeekdays(e.target.value)} placeholder="Montag, Dienstag, …" />
        </div>
        <div>
          <label htmlFor="cal-suffix" className="label">
            {t('calendar.yearSuffix')}
          </label>
          <input id="cal-suffix" className="input !w-48" value={suffix} maxLength={40} onChange={(e) => setSuffix(e.target.value)} placeholder="NR" />
        </div>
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

function DateFields({ config, value, onChange, withHour = false }: { config: CalendarConfig; value: { year: string; month: number; day: string; hour?: string }; onChange: (v: { year: string; month: number; day: string; hour?: string }) => void; withHour?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm">
        {t('calendar.dayField')}
        <input className="input !w-16 text-center" inputMode="numeric" value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
      </label>
      <label className="text-sm">
        {t('calendar.monthField')}
        <select className="input !w-auto" value={value.month} onChange={(e) => onChange({ ...value, month: Number(e.target.value) })}>
          {config.months.map((m, i) => (
            <option key={i} value={i}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        {t('calendar.yearField')}
        <input className="input !w-24 text-center" inputMode="numeric" value={value.year} onChange={(e) => onChange({ ...value, year: e.target.value.replace(/[^\d-]/g, '').slice(0, 7) })} />
      </label>
      {withHour && (
        <label className="text-sm">
          {t('calendar.hourField')}
          <input className="input !w-16 text-center" inputMode="numeric" value={value.hour ?? ''} onChange={(e) => onChange({ ...value, hour: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
        </label>
      )}
    </div>
  );
}

function DateDialog({ config, now, onClose, onSave }: { config: CalendarConfig; now: GameDate; onClose: () => void; onSave: (d: GameDate) => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ year: String(now.year), month: now.month, day: String(now.day), hour: String(now.hour) });
  return (
    <Modal open onClose={onClose} title={t('calendar.setDate')} size="max-w-md">
      <div className="space-y-4">
        <DateFields config={config} value={v} onChange={(x) => setV({ ...v, ...x, hour: x.hour ?? v.hour })} withHour />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" onClick={() => onSave({ year: Number.parseInt(v.year, 10) || 1, month: v.month, day: Math.max(1, Number.parseInt(v.day, 10) || 1), hour: Math.min(23, Number.parseInt(v.hour, 10) || 0) })}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EventDialog({ config, event, day, manage, onClose, onSave, onDelete }: { config: CalendarConfig; event: CalendarEventDto | null; day?: Pick<GameDate, 'year' | 'month' | 'day'>; manage: boolean; onClose: () => void; onSave: (e: CalendarEventInput) => void; onDelete?: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(manage && !event);
  const start = event ?? { title: '', description: '', year: day?.year ?? 1, month: day?.month ?? 0, day: day?.day ?? 1, yearly: false, public: true, kind: 'other' as const };
  const [title, setTitle] = useState(start.title);
  const [description, setDescription] = useState(start.description);
  const [date, setDate] = useState({ year: String(start.year), month: start.month, day: String(start.day) });
  const [yearly, setYearly] = useState(start.yearly);
  const [pub, setPub] = useState(start.public);
  const [kind, setKind] = useState<CalendarEventDto['kind']>(start.kind);
  const [busy, setBusy] = useState(false);
  if (event && !editing)
    return (
      <Modal open onClose={onClose} title={event.title} size="max-w-md">
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`badge ${KIND_CLS[event.kind]}`}>{t(`calendar.kinds.${event.kind}`)}</span>
            {formatGameDate(config, { ...event, hour: 0 }).replace(event.yearly ? ` ${event.year}${config.yearSuffix ? ` ${config.yearSuffix}` : ''}` : '', '')}
            {event.yearly && <span className="flex items-center gap-1 text-xs"><Repeat className="h-3.5 w-3.5" />{t('calendar.yearly')}</span>}
            {!event.public && <span className="flex items-center gap-1 text-xs"><EyeOff className="h-3.5 w-3.5" />{t('calendar.dmOnly')}</span>}
          </p>
          {event.description ? <Markdown links>{event.description}</Markdown> : <p className="text-sm italic opacity-70">{t('calendar.noDescription')}</p>}
          <div className="flex justify-end gap-2">
            {manage && (
              <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" />
                {t('common.edit')}
              </button>
            )}
            <button type="button" className="btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal open onClose={onClose} title={event ? t('calendar.editEvent') : t('calendar.newEvent')} size="max-w-lg">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          setBusy(true);
          onSave({ title: title.trim(), description, year: Number.parseInt(date.year, 10) || 1, month: date.month, day: Math.max(1, Number.parseInt(date.day, 10) || 1), yearly, public: pub, kind });
        }}
      >
        <input className="input" value={title} maxLength={120} required autoFocus onChange={(e) => setTitle(e.target.value)} placeholder={t('calendar.titlePlaceholder')} aria-label={t('calendar.eventTitle')} />
        <DateFields config={config} value={date} onChange={(v) => setDate({ year: v.year, month: v.month, day: v.day })} />
        <div className="flex flex-wrap gap-2">
          {(['holiday', 'quest', 'deadline', 'other'] as const).map((k) => (
            <label key={k} className="chip-check">
              <input type="radio" name="cal-kind" checked={kind === k} onChange={() => setKind(k)} />
              {t(`calendar.kinds.${k}`)}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} />
            <Repeat className="h-4 w-4" />
            {t('calendar.yearly')}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
            <Eye className="h-4 w-4" />
            {t('calendar.public')}
          </label>
        </div>
        <textarea className="input min-h-[5rem]" value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} placeholder={t('calendar.descriptionPlaceholder')} aria-label={t('calendar.description')} />
        <div className="flex justify-between gap-2">
          {onDelete ? (
            <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !title.trim()}>
              {busy && <Spinner className="h-4 w-4" />}
              {t('common.save')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
