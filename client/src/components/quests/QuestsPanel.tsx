import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Coins, EyeOff, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { QUEST_STATUSES, dayNumber, type CalendarDto, type QuestDto, type QuestInput, type QuestStatus } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { openNpcLink, Markdown } from '../Markdown';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { Alert, PageSpinner, Spinner } from '../ui';

const STATUS_CLS: Record<QuestStatus, string> = {
  open: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  active: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  done: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  failed: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
};
type Filter = 'current' | 'finished' | 'all';

/** Infotafel → Quests: offene, aktive und abgeschlossene Aufträge mit Auftraggeber, Belohnung und Frist */
export function QuestsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [quests, setQuests] = useState<QuestDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [npcs, setNpcs] = useState<{ id: string; name: string }[]>([]);
  const [cal, setCal] = useState<CalendarDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filter, setFilter] = useState<Filter>('current');
  const [editing, setEditing] = useState<QuestDto | 'new' | null>(null);
  const [confirm, setConfirm] = useState<QuestDto | null>(null);
  const load = useCallback(() => {
    api.quests(storyId).then((r) => (setQuests(r.quests), setCanManage(r.canManage), setNpcs(r.npcs)), setError);
    api.calendar(storyId).then(setCal, () => setCal(null));
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'quests' || e.type === 'calendar') && e.storyId === storyId, load);
  const manage = canManage && !readOnly;

  const shown = useMemo(() => (quests ?? []).filter((q) => (filter === 'all' ? true : filter === 'current' ? q.status === 'open' || q.status === 'active' : q.status === 'done' || q.status === 'failed')), [quests, filter]);
  const dueText = (d: QuestDto['due']) => {
    if (!d) return null;
    const month = cal?.config.months[d.month]?.name ?? `${d.month + 1}.`;
    const text = `${d.day}. ${month} ${d.year}${cal?.config.yearSuffix ? ` ${cal.config.yearSuffix}` : ''}`;
    if (!cal) return { text, left: null };
    return { text, left: dayNumber(cal.config, { ...d, hour: 0 }) - dayNumber(cal.config, cal.now) };
  };
  const setStatus = async (q: QuestDto, status: QuestStatus) => {
    try {
      const r = await api.updateQuest(q.id, { status });
      setQuests((l) => l?.map((x) => (x.id === q.id ? r.quest : x)) ?? null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!quests) return <PageSpinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label={t('quests.filter')} className="flex overflow-hidden rounded-full border border-parchment-500/60 text-sm dark:border-night-700">
          {(['current', 'finished', 'all'] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`px-3 py-1 ${filter === f ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200 dark:hover:bg-night-700'}`}>
              {t(`quests.filters.${f}`)} ({(quests ?? []).filter((q) => (f === 'all' ? true : f === 'current' ? q.status === 'open' || q.status === 'active' : q.status === 'done' || q.status === 'failed')).length})
            </button>
          ))}
        </div>
        <p className="flex-1 text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'quests.hintDm' : 'quests.hint')}</p>
        {manage && (
          <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" />
            {t('quests.add')}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(quests.length ? 'quests.noneInFilter' : manage ? 'quests.emptyDm' : 'quests.empty')}</div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {shown.map((q) => {
            const due = dueText(q.due);
            return (
              <li key={q.id} className={`parchment space-y-2 p-4 ${q.status === 'done' || q.status === 'failed' ? 'opacity-80' : ''}`}>
                <div className="flex items-start gap-2">
                  <h3 className={`flex-1 font-display text-lg font-bold ${q.status === 'failed' ? 'line-through decoration-red-700/60' : ''}`}>{q.title}</h3>
                  {!q.public && (
                    <span className="badge bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                      <EyeOff className="mr-0.5 inline h-3 w-3" />
                      {t('quests.hidden')}
                    </span>
                  )}
                  {manage ? (
                    <select className={`badge cursor-pointer border-0 ${STATUS_CLS[q.status]}`} value={q.status} onChange={(e) => void setStatus(q, e.target.value as QuestStatus)} aria-label={`${t('quests.status')}: ${q.title}`}>
                      {QUEST_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t(`quests.statuses.${s}`)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={`badge ${STATUS_CLS[q.status]}`}>{t(`quests.statuses.${q.status}`)}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {q.giver && (
                    <span className="flex items-center gap-1">
                      <UserRound className="h-4 w-4 shrink-0" />
                      {q.giverNpcId ? (
                        <button type="button" className="npc-link" onClick={() => openNpcLink(q.giver)}>
                          {q.giver}
                        </button>
                      ) : (
                        q.giver
                      )}
                    </span>
                  )}
                  {q.reward && (
                    <span className="flex items-center gap-1">
                      <Coins className="h-4 w-4 shrink-0" />
                      {q.reward}
                    </span>
                  )}
                  {due && (
                    <span className={`flex items-center gap-1 ${due.left !== null && due.left < 0 && (q.status === 'open' || q.status === 'active') ? 'font-semibold text-red-700 dark:text-red-400' : ''}`}>
                      <CalendarClock className="h-4 w-4 shrink-0" />
                      {due.text}
                      {due.left !== null && (q.status === 'open' || q.status === 'active') && <span className="text-xs">({due.left < 0 ? t('quests.overdue', { count: -due.left }) : due.left === 0 ? t('quests.today') : t('quests.daysLeft', { count: due.left })})</span>}
                    </span>
                  )}
                </div>
                {q.description && <Markdown className="text-sm">{q.description}</Markdown>}
                {manage && (
                  <div className="flex justify-end gap-1">
                    <button type="button" className="btn-icon h-8 w-8" onClick={() => setEditing(q)} aria-label={`${t('common.edit')}: ${q.title}`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => setConfirm(q)} aria-label={`${t('common.delete')}: ${q.title}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <QuestForm
          storyId={storyId}
          quest={editing === 'new' ? null : editing}
          npcs={npcs}
          cal={cal}
          onClose={() => setEditing(null)}
          onSaved={(q) => {
            setQuests((l) => (l?.some((x) => x.id === q.id) ? l.map((x) => (x.id === q.id ? q : x)) : [q, ...(l ?? [])]));
            setEditing(null);
            toast.success(t('quests.saved'));
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={t('quests.deleteTitle')}
        message={t('quests.deleteText', { name: confirm?.title ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.deleteQuest(confirm.id);
            setQuests((l) => l?.filter((x) => x.id !== confirm.id) ?? null);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </div>
  );
}

function QuestForm({ storyId, quest, npcs, cal, onClose, onSaved }: { storyId: string; quest: QuestDto | null; npcs: { id: string; name: string }[]; cal: CalendarDto | null; onClose: () => void; onSaved: (q: QuestDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [f, setF] = useState({
    title: quest?.title ?? '',
    description: quest?.description ?? '',
    giverNpcId: quest?.giverNpcId ?? null,
    giver: quest && !quest.giverNpcId ? quest.giver : '',
    reward: quest?.reward ?? '',
    status: quest?.status ?? ('open' as QuestStatus),
    public: quest?.public ?? true,
  });
  const [hasDue, setHasDue] = useState(!!quest?.due);
  const [due, setDue] = useState(quest?.due ?? (cal ? { year: cal.now.year, month: cal.now.month, day: cal.now.day } : { year: 1, month: 0, day: 1 }));
  const [busy, setBusy] = useState(false);
  const months = cal?.config.months ?? Array.from({ length: 12 }, (_, i) => ({ name: String(i + 1), days: 31 }));
  return (
    <Modal open onClose={onClose} title={quest ? t('quests.editTitle', { name: quest.title }) : t('quests.add')} size="max-w-2xl">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const input: QuestInput = { ...f, giver: f.giverNpcId ? '' : f.giver, due: hasDue ? due : null };
            onSaved((quest ? await api.updateQuest(quest.id, input) : await api.createQuest(storyId, input)).quest);
          } catch (err) {
            toast.error(errorMessage(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="label">{t('quests.title')}</span>
          <input className="input" value={f.title} maxLength={150} required autoFocus onChange={(e) => setF({ ...f, title: e.target.value })} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">{t('quests.giver')}</span>
            <select className="input" value={f.giverNpcId ?? ''} onChange={(e) => setF({ ...f, giverNpcId: e.target.value || null })}>
              <option value="">{t('quests.giverFree')}</option>
              {npcs.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
          {!f.giverNpcId && (
            <label className="block">
              <span className="label">{t('quests.giverName')}</span>
              <input className="input" value={f.giver} maxLength={120} onChange={(e) => setF({ ...f, giver: e.target.value })} placeholder={t('quests.giverPlaceholder')} />
            </label>
          )}
          <label className="block">
            <span className="label">{t('quests.reward')}</span>
            <input className="input" value={f.reward} maxLength={300} onChange={(e) => setF({ ...f, reward: e.target.value })} placeholder={t('quests.rewardPlaceholder')} />
          </label>
          <label className="block">
            <span className="label">{t('quests.status')}</span>
            <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as QuestStatus })}>
              {QUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`quests.statuses.${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hasDue} onChange={(e) => setHasDue(e.target.checked)} />
            {t('quests.hasDue')}
          </label>
          {hasDue && (
            <div className="flex flex-wrap items-center gap-2">
              <input type="number" className="input !w-20" min={1} max={months[due.month]?.days ?? 31} value={due.day} onChange={(e) => setDue({ ...due, day: Math.max(1, Math.min(months[due.month]?.days ?? 31, Number(e.target.value) || 1)) })} aria-label={t('quests.dueDay')} />
              <select className="input !w-auto" value={due.month} onChange={(e) => setDue({ ...due, month: Number(e.target.value) })} aria-label={t('quests.dueMonth')}>
                {months.map((m, i) => (
                  <option key={i} value={i}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input type="number" className="input !w-28" value={due.year} onChange={(e) => setDue({ ...due, year: Number(e.target.value) || 0 })} aria-label={t('quests.dueYear')} />
              {cal?.config.yearSuffix && <span className="text-sm">{cal.config.yearSuffix}</span>}
              <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('quests.dueHint')}</span>
            </div>
          )}
        </fieldset>
        <label className="block">
          <span className="label">{t('quests.description')}</span>
          <textarea className="input min-h-[7rem]" value={f.description} maxLength={20000} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={t('quests.descriptionPlaceholder')} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.public} onChange={(e) => setF({ ...f, public: e.target.checked })} />
          {t('quests.public')}
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !f.title.trim()}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
