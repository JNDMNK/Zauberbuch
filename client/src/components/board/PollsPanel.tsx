import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, CalendarCheck, CalendarDays, Check, CircleHelp, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { PollAnswer, PollDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, PageSpinner, Spinner } from '../ui';

const ANSWER_STYLE: Record<PollAnswer, { on: string; icon: typeof Check }> = {
  yes: { on: 'border-emerald-700 bg-emerald-600 text-white dark:border-emerald-500', icon: Check },
  maybe: { on: 'border-amber-600 bg-amber-500 text-white dark:border-amber-400', icon: CircleHelp },
  no: { on: 'border-red-800 bg-red-700 text-white dark:border-red-500', icon: X },
};

/** datetime-local-Wert (lokale Zeit) aus einem Datum */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/**
 * Infotafel → Termine: Terminabstimmungen der Geschichte. DMs schlagen Termine vor und legen fest; alle Mitglieder
 * stimmen mit ja / vielleicht / nein ab. Aktualisiert sich live.
 */
export function PollsPanel({ storyId, readOnly, compact = false }: { storyId: string; readOnly: boolean; compact?: boolean }) {
  const { t } = useTranslation();
  const [polls, setPolls] = useState<PollDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => {
    api.polls(storyId).then((r) => (setPolls(r.polls), setCanManage(r.canManage)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'polls' && e.storyId === storyId, load);
  const replace = (p: PollDto) => setPolls((l) => l?.map((x) => (x.id === p.id ? p : x)) ?? null);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!polls) return <PageSpinner />;
  const now = Date.now();
  const decidedTime = (p: PollDto) => new Date(p.options.find((o) => o.id === p.decidedOptionId)?.startsAt ?? 0).getTime();
  const upcoming = polls.filter((p) => p.status === 'decided' && decidedTime(p) >= now).sort((a, b) => decidedTime(a) - decidedTime(b));
  const open = polls.filter((p) => p.status === 'open');
  const past = polls.filter((p) => p.status === 'cancelled' || (p.status === 'decided' && decidedTime(p) < now));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t('polls.hint')}</p>
        {canManage && !readOnly && !creating && (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            {t('polls.new')}
          </button>
        )}
      </div>
      {creating && <PollForm storyId={storyId} onDone={(p) => (setCreating(false), p && setPolls((l) => [p, ...(l ?? [])]))} />}
      {polls.length === 0 && !creating && <div className={`parchment text-center italic ${compact ? 'px-4 py-3 text-sm' : 'px-6 py-10'}`}>{t(canManage ? 'polls.emptyDm' : 'polls.empty')}</div>}
      {upcoming.map((p) => (
        <PollCard key={p.id} poll={p} canManage={canManage && !readOnly} readOnly={readOnly} onChange={replace} onRemoved={load} />
      ))}
      {open.map((p) => (
        <PollCard key={p.id} poll={p} canManage={canManage && !readOnly} readOnly={readOnly} onChange={replace} onRemoved={load} />
      ))}
      {past.length > 0 && (
        <details className="parchment p-4">
          <summary className="cursor-pointer font-display font-bold">{t('polls.past', { count: past.length })}</summary>
          <div className="mt-3 space-y-3">
            {past.map((p) => (
              <PollCard key={p.id} poll={p} canManage={canManage && !readOnly} readOnly onChange={replace} onRemoved={load} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function PollForm({ storyId, onDone }: { storyId: string; onDone: (p: PollDto | null) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  // Vorschlag: nächster Freitag 19 Uhr
  const firstGuess = () => {
    const d = new Date();
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
    d.setHours(19, 0, 0, 0);
    return d;
  };
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [times, setTimes] = useState<string[]>([toLocalInput(firstGuess())]);
  const [busy, setBusy] = useState(false);
  const addWeek = () => {
    const last = times.filter(Boolean).at(-1);
    const d = last ? new Date(last) : firstGuess();
    d.setDate(d.getDate() + 7);
    setTimes((l) => [...l, toLocalInput(d)].slice(0, 20));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const options = times.filter(Boolean).map((v) => new Date(v).toISOString());
    if (!title.trim() || options.length === 0) return;
    setBusy(true);
    try {
      const r = await api.createPoll(storyId, { title: title.trim(), note: note.trim(), options });
      toast.success(t('polls.created'));
      onDone(r.poll);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="parchment space-y-3 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="poll-title" className="label">
            {t('polls.title')}
          </label>
          <input id="poll-title" className="input" value={title} maxLength={120} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder={t('polls.titlePlaceholder')} />
        </div>
        <div>
          <label htmlFor="poll-note" className="label">
            {t('polls.note')}
          </label>
          <input id="poll-note" className="input" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={t('polls.notePlaceholder')} />
        </div>
      </div>
      <fieldset>
        <legend className="label">{t('polls.options')}</legend>
        <ul className="space-y-1.5">
          {times.map((v, i) => (
            <li key={i} className="flex items-center gap-2">
              <input type="datetime-local" className="input !w-auto" value={v} onChange={(e) => setTimes((l) => l.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`${t('polls.option')} ${i + 1}`} />
              {times.length > 1 && (
                <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => setTimes((l) => l.filter((_, j) => j !== i))} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-sm" onClick={() => setTimes((l) => [...l, ''].slice(0, 20))}>
            <Plus className="h-4 w-4" />
            {t('polls.addOption')}
          </button>
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-sm" onClick={addWeek}>
            <CalendarDays className="h-4 w-4" />
            {t('polls.addWeek')}
          </button>
        </div>
      </fieldset>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => onDone(null)}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || !title.trim() || !times.some(Boolean)}>
          {busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {t('polls.create')}
        </button>
      </div>
    </form>
  );
}

function PollCard({ poll, canManage, readOnly, onChange, onRemoved }: { poll: PollDto; canManage: boolean; readOnly: boolean; onChange: (p: PollDto) => void; onRemoved: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const fmt = (iso: string) => new Date(iso).toLocaleString(i18n.language, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const count = (o: PollDto['options'][number], a: PollAnswer) => o.votes.filter((v) => v.answer === a).length;
  const score = (o: PollDto['options'][number]) => count(o, 'yes') * 2 + count(o, 'maybe');
  const best = Math.max(0, ...poll.options.map(score));
  const decided = poll.options.find((o) => o.id === poll.decidedOptionId);
  const vote = (optionId: string, answer: PollAnswer) => {
    const mine = poll.options.find((o) => o.id === optionId)?.votes.find((v) => v.userId === user?.id)?.answer;
    void run(async () => onChange((await api.votePoll(poll.id, { [optionId]: mine === answer ? null : answer })).poll));
  };
  const days = decided ? Math.ceil((new Date(decided.startsAt).getTime() - Date.now()) / 86400_000) : 0;

  return (
    <article className={`parchment space-y-3 p-4 ${poll.status === 'cancelled' ? 'opacity-70' : ''}`}>
      <header className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-bold">{poll.title}</h3>
          {poll.note && <p className="text-sm">{poll.note}</p>}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('polls.by', { name: poll.createdBy ?? '–' })}</p>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${poll.status === 'decided' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : poll.status === 'cancelled' ? 'bg-parchment-200 dark:bg-night-700' : 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200'}`}
        >
          {t(`polls.status.${poll.status}`)}
        </span>
      </header>

      {decided && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <CalendarCheck className="h-5 w-5" />
          <span className="font-display text-lg font-bold">{fmt(decided.startsAt)}</span>
          {days >= 0 && <span className="text-sm">{days === 0 ? t('polls.today') : t('polls.inDays', { count: days })}</span>}
          <span className="text-sm">· {t('polls.attending', { list: decided.votes.filter((v) => v.answer === 'yes').map((v) => v.username).join(', ') || '–' })}</span>
        </p>
      )}

      <ul className="divide-y divide-parchment-300/70 rounded-lg border border-parchment-300 dark:divide-night-700 dark:border-night-700">
        {poll.options.map((o) => {
          const mine = o.votes.find((v) => v.userId === user?.id)?.answer;
          const top = best > 0 && score(o) === best && poll.status === 'open';
          return (
            <li key={o.id} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${o.id === poll.decidedOptionId ? 'bg-emerald-50 dark:bg-emerald-950/40' : top ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}`}>
              <span className="min-w-[13rem] flex-1 font-semibold">
                {fmt(o.startsAt)}
                {top && <span className="ml-2 rounded-full bg-amber-200 px-1.5 text-[0.65rem] font-bold uppercase text-amber-900 dark:bg-amber-900 dark:text-amber-100">{t('polls.best')}</span>}
              </span>
              <span className="flex gap-2 text-sm tabular-nums" title={o.votes.map((v) => `${v.username}: ${t(`polls.answer.${v.answer}`)}`).join(', ')}>
                <span className="text-emerald-700 dark:text-emerald-400">✓ {count(o, 'yes')}</span>
                <span className="text-amber-700 dark:text-amber-400">? {count(o, 'maybe')}</span>
                <span className="text-red-700 dark:text-red-400">✗ {count(o, 'no')}</span>
              </span>
              {poll.status === 'open' && !readOnly && (
                <span className="flex gap-1" role="group" aria-label={`${t('polls.myVote')}: ${fmt(o.startsAt)}`}>
                  {(['yes', 'maybe', 'no'] as const).map((a) => {
                    const Icon = ANSWER_STYLE[a].icon;
                    return (
                      <button key={a} type="button" disabled={busy} aria-pressed={mine === a} onClick={() => vote(o.id, a)} title={t(`polls.answer.${a}`)} aria-label={t(`polls.answer.${a}`)} className={`grid h-8 w-8 place-items-center rounded-full border-2 transition ${mine === a ? ANSWER_STYLE[a].on : 'border-parchment-400 hover:border-parchment-700 dark:border-night-700'}`}>
                        <Icon className="h-4 w-4" />
                      </button>
                    );
                  })}
                </span>
              )}
              {canManage && poll.status === 'open' && (
                <button type="button" className="btn-secondary !py-0.5 text-sm" disabled={busy} onClick={() => run(async () => (onChange((await api.decidePoll(poll.id, o.id)).poll), toast.success(t('polls.decided'))))}>
                  <CalendarCheck className="h-4 w-4" />
                  {t('polls.decide')}
                </button>
              )}
              {o.votes.length > 0 && (
                <p className="w-full text-xs text-parchment-700 dark:text-parchment-400">
                  {(['yes', 'maybe', 'no'] as const)
                    .map((a) => [a, o.votes.filter((v) => v.answer === a).map((v) => v.username)] as const)
                    .filter(([, names]) => names.length)
                    .map(([a, names]) => `${t(`polls.answer.${a}`)}: ${names.join(', ')}`)
                    .join(' · ')}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {canManage && (
        <div className="flex flex-wrap gap-2">
          {poll.status !== 'open' && (
            <button type="button" className="btn-ghost !py-0.5 text-sm" disabled={busy} onClick={() => run(async () => onChange((await api.pollStatus(poll.id, 'open')).poll))}>
              <RotateCcw className="h-4 w-4" />
              {t('polls.reopen')}
            </button>
          )}
          {poll.status !== 'cancelled' && (
            <button type="button" className="btn-ghost !py-0.5 text-sm" disabled={busy} onClick={() => run(async () => onChange((await api.pollStatus(poll.id, 'cancelled')).poll))}>
              <Ban className="h-4 w-4" />
              {t('polls.cancel')}
            </button>
          )}
          <button type="button" className="btn-ghost !py-0.5 text-sm text-red-700 dark:text-red-400" onClick={() => setConfirm('delete')}>
            <Trash2 className="h-4 w-4" />
            {t('common.delete')}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirm === 'delete'}
        title={t('polls.deleteTitle')}
        message={t('polls.deleteText', { name: poll.title })}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(async () => (await api.deletePoll(poll.id), setConfirm(null), onRemoved()))}
      />
    </article>
  );
}
