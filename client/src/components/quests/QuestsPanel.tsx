import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Check, Coins, DoorClosed, DoorOpen, EyeOff, FilePen, Lock, Megaphone, Pencil, Pin, Plus, Send, Trash2, Trophy, Undo2, UserRound, Users, X } from 'lucide-react';
import { QUEST_STATUSES, dayNumber, type CalendarDto, type FactionDto, type QuestBoardDto, type QuestDto, type QuestInput, type QuestStatus } from '@zauberbuch/shared';
import { CorkBoard, OfferDialog, QuestNote, RespondButtons, noteTilt } from './QuestBits';
import { ShowOnDisplayButton } from '../display/DisplayControls';
import { LootDialog } from '../party/LootDialog';
import { useLinkedEntry } from '../../hooks/useLinkedEntry';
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
export function QuestsPanel({ storyId, readOnly, milestone = false }: { storyId: string; readOnly: boolean; milestone?: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [quests, setQuests] = useState<QuestDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [npcs, setNpcs] = useState<{ id: string; name: string }[]>([]);
  const [boards, setBoards] = useState<QuestBoardDto[]>([]);
  const [characters, setCharacters] = useState<{ id: string; name: string }[]>([]);
  const [factions, setFactions] = useState<FactionDto[]>([]);
  const [offering, setOffering] = useState<QuestDto | null>(null);
  const [boardEdit, setBoardEdit] = useState<QuestBoardDto | 'new' | null>(null);
  const [newOnBoard, setNewOnBoard] = useState<string | null>(null);
  const [cal, setCal] = useState<CalendarDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filter, setFilter] = useState<Filter>('current');
  const [editing, setEditing] = useState<QuestDto | 'new' | null>(null);
  const [confirm, setConfirm] = useState<QuestDto | null>(null);
  const load = useCallback(() => {
    api.quests(storyId).then((r) => (setQuests(r.quests), setCanManage(r.canManage), setNpcs(r.npcs), setBoards(r.boards), setCharacters(r.characters)), setError);
    api.calendar(storyId).then(setCal, () => setCal(null));
    api.factions(storyId).then((r) => setFactions(r.factions), () => setFactions([]));
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'quests' || e.type === 'calendar' || e.type === 'factions') && e.storyId === storyId, load);
  // Verweis aus Suche oder Benachrichtigung: Quest zeigen und kurz hervorheben
  const [marked, setMarked] = useState<string | null>(null);
  useLinkedEntry('quest', quests, (q) => {
    if (q.status === 'done' || q.status === 'failed') setFilter('all');
    setMarked(q.id);
    window.setTimeout(() => document.getElementById(`quest-${q.id}`)?.scrollIntoView({ block: 'center' }), 150);
    window.setTimeout(() => setMarked(null), 4000);
  });
  const manage = canManage && !readOnly;

  const replace = (q: QuestDto) => setQuests((l) => l?.map((x) => (x.id === q.id ? q : x)) ?? null);
  /** offenes Angebot an mich (Spieler), noch ohne Antwort */
  const pending = (q: QuestDto) => !canManage && !!q.offer?.open && !q.myResponse;
  const directOffers = (quests ?? []).filter((q) => pending(q) && q.offer?.kind === 'direct');
  const listed = (quests ?? []).filter((q) => !pending(q));
  const run = async (p: Promise<{ quest: QuestDto }>, msg?: string) => {
    try {
      replace((await p).quest);
      if (msg) toast.success(msg);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const saveBoard = async (b: QuestBoardDto, input: { open?: boolean }) => {
    try {
      const r = await api.updateQuestBoard(b.id, input);
      setBoards((l) => l.map((x) => (x.id === b.id ? r.board : x)));
      if (input.open !== undefined) toast.success(t(input.open ? 'quests.board.opened' : 'quests.board.closed', { name: b.name }));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const shown = useMemo(() => listed.filter((q) => (filter === 'all' ? true : filter === 'current' ? q.status === 'open' || q.status === 'active' : q.status === 'done' || q.status === 'failed')), [listed, filter]);
  const dueText = (d: QuestDto['due']) => {
    if (!d) return null;
    const month = cal?.config.months[d.month]?.name ?? `${d.month + 1}.`;
    const text = `${d.day}. ${month} ${d.year}${cal?.config.yearSuffix ? ` ${cal.config.yearSuffix}` : ''}`;
    if (!cal) return { text, left: null };
    return { text, left: dayNumber(cal.config, { ...d, hour: 0 }) - dayNumber(cal.config, cal.now) };
  };
  const [rewarding, setRewarding] = useState<QuestDto | null>(null);
  const setStatus = async (q: QuestDto, status: QuestStatus) => {
    // „Erledigt“: erst Belohnung (Beute, EP) – der Dialog schließt die Quest dann ab
    if (status === 'done' && q.status !== 'done') return setRewarding(q);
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
              {t(`quests.filters.${f}`)} ({listed.filter((q) => (f === 'all' ? true : f === 'current' ? q.status === 'open' || q.status === 'active' : q.status === 'done' || q.status === 'failed')).length})
            </button>
          ))}
        </div>
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'quests.hintDm' : 'quests.hint')}</p>
        {manage && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setBoardEdit('new')}>
              <Pin className="h-4 w-4" />
              {t('quests.board.add')}
            </button>
            <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" />
              {t('quests.add')}
            </button>
          </>
        )}
      </div>

      {directOffers.length > 0 && (
        <section className="space-y-3" aria-label={t('quests.offer.newOffers')}>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold">
            <Megaphone className="h-5 w-5" />
            {t('quests.offer.newOffers')}
          </h3>
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {directOffers.map((q) => (
              <li key={q.id} id={`quest-${q.id}`} className="parchment space-y-2 border-l-4 border-amber-500 p-4">
                <div className="flex items-start gap-2">
                  <h4 className="flex-1 font-display text-lg font-bold">{q.title}</h4>
                  {q.secretFor && (
                    <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">
                      <Lock className="mr-0.5 inline h-3 w-3" />
                      {t('quests.secretFor', { name: q.secretFor })}
                    </span>
                  )}
                </div>
                <p className="text-sm">{t('quests.offer.from', { giver: q.giver || t('quests.offer.someone') })}</p>
                <QuestFacts q={q} dueText={dueText} />
                {q.description && <Markdown className="text-sm">{q.description}</Markdown>}
                {q.offer?.until && <p className="text-xs text-amber-800 dark:text-amber-300">{t('quests.offer.until', { date: dueText(q.offer.until)?.text })}</p>}
                <RespondButtons quest={q} onDone={replace} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {boards.map((b) => {
        const notes = (quests ?? []).filter((q) => q.boardId === b.id && (canManage ? q.status === 'open' || q.status === 'active' || q.draft : pending(q) || q.myResponse === 'accepted'));
        if (!canManage && !b.open) return null;
        return (
          <div key={b.id} className={canManage && !b.open ? 'opacity-70' : ''} id={`board-${b.id}`}>
            <CorkBoard
              board={b}
              header={
                manage ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`badge ${b.open ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200'}`}>{t(b.open ? 'quests.board.isOpen' : 'quests.board.isClosed')}</span>
                    <button type="button" className={b.open ? 'btn-secondary !py-1 text-sm' : 'btn-primary !py-1 text-sm'} onClick={() => void saveBoard(b, { open: !b.open })} title={t(b.open ? 'quests.board.closeHint' : 'quests.board.openHint')}>
                      {b.open ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />}
                      {t(b.open ? 'quests.board.close' : 'quests.board.open')}
                    </button>
                    <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => (setNewOnBoard(b.id), setEditing('new'))}>
                      <Plus className="h-4 w-4" />
                      {t('quests.board.pin')}
                    </button>
                    <ShowOnDisplayButton storyId={storyId} state={{ kind: 'board', id: b.id }} className="btn-secondary !py-1 text-sm" />
                    <button type="button" className="btn-icon h-8 w-8 bg-parchment-50/80" onClick={() => setBoardEdit(b)} aria-label={`${t('common.edit')}: ${b.name}`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                ) : null
              }
            >
              {notes.length === 0 ? (
                <li className="col-span-full rounded bg-[#f6ecd2]/80 p-4 text-center text-sm italic text-ink">{t(canManage ? 'quests.board.emptyDm' : 'quests.board.empty')}</li>
              ) : (
                notes.map((q) => (
                  <QuestNote key={q.id} quest={q} rotate={noteTilt(q.id)}>
                    {canManage ? (
                      <div className="space-y-1 text-xs">
                        {q.draft && <span className="badge bg-neutral-200 text-neutral-800">{t('quests.draft')}</span>}
                        <ResponseList q={q} />
                        <div className="flex justify-end">
                          <button type="button" className="btn-icon h-7 w-7" onClick={() => setEditing(q)} aria-label={`${t('common.edit')}: ${q.title}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : q.myResponse === 'accepted' ? (
                      <span className="badge bg-emerald-100 text-emerald-900">
                        <Check className="mr-0.5 inline h-3 w-3" />
                        {t('quests.offer.youAccepted')}
                      </span>
                    ) : (
                      <RespondButtons quest={q} onDone={replace} ignoreLabel />
                    )}
                  </QuestNote>
                ))
              )}
            </CorkBoard>
          </div>
        );
      })}
      {shown.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(quests.length ? 'quests.noneInFilter' : manage ? 'quests.emptyDm' : 'quests.empty')}</div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((q) => {
            const due = dueText(q.due);
            return (
              <li key={q.id} id={`quest-${q.id}`} className={`parchment space-y-2 p-4 ${marked === q.id ? 'ring-2 ring-sky-600' : ''} ${q.status === 'done' || q.status === 'failed' ? 'opacity-80' : ''}`}>
                <div className="flex items-start gap-2">
                  <h3 className={`flex-1 font-display text-lg font-bold ${q.status === 'failed' ? 'line-through decoration-red-700/60' : ''}`}>{q.title}</h3>
                  {q.draft && (
                    <span className="badge bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                      <FilePen className="mr-0.5 inline h-3 w-3" />
                      {t('quests.draft')}
                    </span>
                  )}
                  {q.secretFor && (
                    <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">
                      <Lock className="mr-0.5 inline h-3 w-3" />
                      {t('quests.secretFor', { name: q.secretFor })}
                    </span>
                  )}
                  {!q.public && !q.draft && !q.secretFor && (
                    <span className="badge bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                      <EyeOff className="mr-0.5 inline h-3 w-3" />
                      {t('quests.hidden')}
                    </span>
                  )}
                  {manage && q.offer?.kind === 'direct' && (
                    <span className={`badge ${q.offer.open ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200'}`}>
                      <Megaphone className="mr-0.5 inline h-3 w-3" />
                      {t(q.offer.open ? 'quests.offer.running' : 'quests.offer.expired')}
                    </span>
                  )}
                  {!manage && q.myResponse === 'accepted' && (
                    <span className="badge bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                      <Check className="mr-0.5 inline h-3 w-3" />
                      {t('quests.offer.youAccepted')}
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
                {q.objectives.length > 0 && (
                  <ul className="space-y-0.5 text-sm" aria-label={t('quests.objectives')}>
                    {q.objectives.map((o) => (
                      <li key={o.id}>
                        <label className={`flex items-center gap-2 ${o.done ? 'text-parchment-700 line-through dark:text-parchment-400' : ''}`}>
                          <input
                            type="checkbox"
                            checked={o.done}
                            disabled={!manage}
                            onChange={(e) => void run(api.updateQuest(q.id, { objectives: q.objectives.map((x) => (x.id === o.id ? { ...x, done: e.target.checked } : x)) }))}
                          />
                          {o.text}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {manage && (q.nextQuestId || q.reputation.length > 0) && (
                  <p className="text-xs text-parchment-700 dark:text-parchment-400">
                    {q.nextQuestId && t('quests.chain.next', { name: quests.find((x) => x.id === q.nextQuestId)?.title ?? '?' })}
                    {q.nextQuestId && q.reputation.length > 0 && ' · '}
                    {q.reputation.length > 0 && t('quests.chain.reputation', { list: q.reputation.map((r) => `${factions.find((f) => f.id === r.factionId)?.name ?? '?'} ${r.delta > 0 ? '+' : ''}${r.delta}`).join(', ') })}
                  </p>
                )}
                {q.status === 'done' && q.doneOn && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('quests.chain.doneOn', { date: dueText(q.doneOn)?.text })}</p>}
                {q.participants.length > 0 && !manage && (
                  <p className="flex items-center gap-1 text-sm text-emerald-800 dark:text-emerald-300">
                    <Users className="h-4 w-4" />
                    {t('quests.participants', { names: q.participants.join(', ') })}
                  </p>
                )}
                {manage && <ResponseList q={q} />}
                {manage && q.offer?.kind === 'direct' && q.offer.until && <p className="text-xs text-amber-800 dark:text-amber-300">{t('quests.offer.until', { date: dueText(q.offer.until)?.text })}</p>}
                {manage && (
                  <div className="flex flex-wrap justify-end gap-1">
                    {(q.status === 'open' || q.status === 'active') && !q.draft && (
                      <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setRewarding(q)} title={t('quests.complete.hint')}>
                        <Trophy className="h-4 w-4" />
                        {t('quests.complete.button')}
                      </button>
                    )}
                    {(q.status === 'open' || q.status === 'active') && !q.boardId && (
                      <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setOffering(q)} title={t('quests.offer.sendHint')}>
                        <Send className="h-4 w-4" />
                        {t(q.offer?.kind === 'direct' ? 'quests.offer.again' : 'quests.offer.button')}
                      </button>
                    )}
                    {q.offer?.kind === 'direct' && q.offer.open && (
                      <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => void run(api.withdrawQuest(q.id), t('quests.offer.withdrawn'))}>
                        <Undo2 className="h-4 w-4" />
                        {t('quests.offer.withdraw')}
                      </button>
                    )}
                    {q.secretFor && (
                      <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => void run(api.revealQuest(q.id), t('quests.offer.revealed'))}>
                        <EyeOff className="h-4 w-4" />
                        {t('quests.offer.reveal')}
                      </button>
                    )}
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
      {rewarding && <RewardDialog milestone={milestone} storyId={storyId} quest={rewarding} characters={characters} onClose={() => setRewarding(null)} onDone={(q) => (replace(q), setRewarding(null), toast.success(t('quests.complete.done', { name: q.title })))} />}
      {offering && <OfferDialog quest={offering} characters={characters} cal={cal} onClose={() => setOffering(null)} onDone={(q) => (replace(q), setOffering(null))} />}
      {boardEdit && (
        <BoardForm
          storyId={storyId}
          board={boardEdit === 'new' ? null : boardEdit}
          onClose={() => setBoardEdit(null)}
          onSaved={(b) => (setBoards((l) => (l.some((x) => x.id === b.id) ? l.map((x) => (x.id === b.id ? b : x)) : [...l, b])), setBoardEdit(null))}
          onDeleted={(id) => (setBoards((l) => l.filter((x) => x.id !== id)), setBoardEdit(null), load())}
        />
      )}
      {editing && (
        <QuestForm
          storyId={storyId}
          quest={editing === 'new' ? null : editing}
          npcs={npcs}
          boards={boards}
          quests={quests}
          factions={factions}
          defaultBoardId={editing === 'new' ? newOnBoard : null}
          cal={cal}
          onClose={() => (setEditing(null), setNewOnBoard(null))}
          onSaved={(q) => {
            setQuests((l) => (l?.some((x) => x.id === q.id) ? l.map((x) => (x.id === q.id ? q : x)) : [q, ...(l ?? [])]));
            setEditing(null);
            setNewOnBoard(null);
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

function QuestForm({ storyId, quest, npcs, boards, quests, factions, defaultBoardId, cal, onClose, onSaved }: { storyId: string; quest: QuestDto | null; npcs: { id: string; name: string }[]; boards: QuestBoardDto[]; quests: QuestDto[]; factions: FactionDto[]; defaultBoardId: string | null; cal: CalendarDto | null; onClose: () => void; onSaved: (q: QuestDto) => void }) {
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
    // neue Quests ohne Brett starten als Entwurf (erst „Anbieten“ macht sie sichtbar)
    draft: quest?.draft ?? !defaultBoardId,
    boardId: quest ? quest.boardId : defaultBoardId,
    objectives: quest?.objectives ?? [],
    nextQuestId: quest?.nextQuestId ?? null,
    reputation: quest?.reputation ?? [],
  });
  const [newObjective, setNewObjective] = useState('');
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        <fieldset className="space-y-1">
          <legend className="label">{t('quests.objectives')}</legend>
          {f.objectives.map((o) => (
            <div key={o.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={o.done} onChange={(e) => setF({ ...f, objectives: f.objectives.map((x) => (x.id === o.id ? { ...x, done: e.target.checked } : x)) })} aria-label={o.text} />
              <span className="flex-1">{o.text}</span>
              <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" onClick={() => setF({ ...f, objectives: f.objectives.filter((x) => x.id !== o.id) })} aria-label={`${t('common.delete')}: ${o.text}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              className="input !py-1 text-sm"
              value={newObjective}
              maxLength={200}
              placeholder={t('quests.objectivePlaceholder')}
              onChange={(e) => setNewObjective(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newObjective.trim()) {
                  e.preventDefault();
                  setF({ ...f, objectives: [...f.objectives, { id: `o${Date.now().toString(36)}`, text: newObjective.trim(), done: false }] });
                  setNewObjective('');
                }
              }}
              aria-label={t('quests.objectiveAdd')}
            />
            <button type="button" className="btn-secondary !py-1 text-sm" disabled={!newObjective.trim()} onClick={() => (setF({ ...f, objectives: [...f.objectives, { id: `o${Date.now().toString(36)}`, text: newObjective.trim(), done: false }] }), setNewObjective(''))}>
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">{t('quests.chain.nextLabel')}</span>
            <select className="input" value={f.nextQuestId ?? ''} onChange={(e) => setF({ ...f, nextQuestId: e.target.value || null })}>
              <option value="">{t('quests.chain.none')}</option>
              {quests.filter((x) => x.id !== quest?.id).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-parchment-700 dark:text-parchment-400">{t('quests.chain.nextHint')}</span>
          </label>
          <div>
            <span className="label">{t('quests.chain.repLabel')}</span>
            {factions.length === 0 ? (
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('quests.chain.noFactions')}</p>
            ) : (
              <div className="space-y-1">
                {factions.map((fa) => {
                  const cur = f.reputation.find((r) => r.factionId === fa.id)?.delta ?? 0;
                  return (
                    <label key={fa.id} className="flex items-center justify-between gap-2 text-sm">
                      {fa.name}
                      <select className="input !w-20 !py-0.5" value={cur} onChange={(e) => {
                        const d = Number(e.target.value);
                        setF({ ...f, reputation: [...f.reputation.filter((r) => r.factionId !== fa.id), ...(d ? [{ factionId: fa.id, delta: d }] : [])] });
                      }}>
                        {[-3, -2, -1, 0, 1, 2, 3].map((n) => (
                          <option key={n} value={n}>
                            {n > 0 ? `+${n}` : n}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <label className="block">
          <span className="label">{t('quests.board.select')}</span>
          <select className="input" value={f.boardId ?? ''} disabled={!boards.length} onChange={(e) => setF({ ...f, boardId: e.target.value || null, draft: e.target.value ? false : f.draft })}>
            <option value="">{t('quests.board.none')}</option>
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-parchment-700 dark:text-parchment-400">{boards.length ? t(f.boardId ? 'quests.board.selectHint' : 'quests.board.noneHint') : t('quests.board.noBoards')}</span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.draft} onChange={(e) => setF({ ...f, draft: e.target.checked })} />
          {t('quests.draftLabel')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.public} onChange={(e) => setF({ ...f, public: e.target.checked })} />
          {t('quests.public')}
        </label>
        <p className="-mt-2 pl-6 text-xs text-parchment-700 dark:text-parchment-400">{t('quests.publicHint')}</p>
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

/** Belohnung und Frist */
function QuestFacts({ q, dueText }: { q: QuestDto; dueText: (d: QuestDto['due']) => { text: string; left: number | null } | null }) {
  const due = dueText(q.due);
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {q.reward && (
        <span className="flex items-center gap-1">
          <Coins className="h-4 w-4 shrink-0" />
          {q.reward}
        </span>
      )}
      {due && (
        <span className="flex items-center gap-1">
          <CalendarClock className="h-4 w-4 shrink-0" />
          {due.text}
        </span>
      )}
    </div>
  );
}

/** DM: wer angenommen bzw. abgelehnt hat (mit Begründung) */
function ResponseList({ q }: { q: QuestDto }) {
  const { t } = useTranslation();
  if (!q.responses.length) return q.offer?.open ? <p className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('quests.offer.noAnswers')}</p> : null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label={t('quests.offer.answers')}>
      {q.responses.map((r) => (
        <li key={r.name} className={`flex items-center gap-0.5 ${r.accepted ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300'}`} title={r.reason || undefined}>
          {r.accepted ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
          {r.name}
          {!r.accepted && r.reason && <span className="italic opacity-80">: „{r.reason}“</span>}
        </li>
      ))}
    </ul>
  );
}

function BoardForm({ storyId, board, onClose, onSaved, onDeleted }: { storyId: string; board: QuestBoardDto | null; onClose: () => void; onSaved: (b: QuestBoardDto) => void; onDeleted: (id: string) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState(board?.name ?? '');
  const [description, setDescription] = useState(board?.description ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={board ? t('quests.board.edit', { name: board.name }) : t('quests.board.add')} size="max-w-lg">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            onSaved((board ? await api.updateQuestBoard(board.id, { name, description }) : await api.createQuestBoard(storyId, { name, description })).board);
          } catch (err) {
            toast.error(errorMessage(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="label">{t('quests.board.name')}</span>
          <input className="input" value={name} maxLength={80} required autoFocus onChange={(e) => setName(e.target.value)} placeholder={t('quests.board.namePlaceholder')} />
        </label>
        <label className="block">
          <span className="label">{t('quests.board.description')}</span>
          <textarea className="input min-h-[4rem]" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder={t('quests.board.descriptionPlaceholder')} />
        </label>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('quests.board.hint')}</p>
        <div className="flex justify-end gap-2">
          {board && (
            <button
              type="button"
              className="btn-ghost mr-auto text-red-700 dark:text-red-400"
              onClick={async () => {
                if (!window.confirm(t('quests.board.deleteConfirm', { name: board.name }))) return;
                try {
                  await api.deleteQuestBoard(board.id);
                  onDeleted(board.id);
                } catch (err) {
                  toast.error(errorMessage(t, err));
                }
              }}
            >
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Abschließen mit Belohnung: Beute (wie nach Kämpfen, aufgeteilt unter den Teilnehmern) und EP je Teilnehmer */
function RewardDialog({ storyId, quest, characters, milestone, onClose, onDone }: { storyId: string; milestone: boolean; quest: QuestDto; characters: { id: string; name: string }[]; onClose: () => void; onDone: (q: QuestDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const participants = characters.filter((c) => quest.participantCharacterIds.includes(c.id));
  const [xpEach, setXpEach] = useState(0);
  const [xp, setXp] = useState<Record<string, number>>({});
  const xpOf = (id: string) => xp[id] ?? xpEach;
  return (
    <LootDialog
      storyId={storyId}
      title={t('quests.complete.title', { name: quest.title })}
      chars={characters}
      splitAmong={quest.participantCharacterIds}
      allowEmpty
      submitLabel={t('quests.complete.submit')}
      intro={
        <div className="space-y-1 text-sm">
          {quest.reward && <p>{t('quests.offer.rewardLine', { reward: quest.reward })}</p>}
          <p className="text-parchment-700 dark:text-parchment-400">{participants.length ? t('quests.participants', { names: participants.map((c) => c.name).join(', ') }) : t('quests.complete.noParticipants')}</p>
        </div>
      }
      onClose={onClose}
      onSubmit={async (loot) => {
        try {
          onDone((await api.questReward(quest.id, { loot, xp: participants.map((c) => ({ characterId: c.id, xp: xpOf(c.id) })).filter((a) => a.xp > 0) })).quest);
        } catch (err) {
          toast.error(errorMessage(t, err));
        }
      }}
    >
      {participants.length > 0 && !milestone && (
        <fieldset className="space-y-2">
          <legend className="label flex items-center gap-2">
            {t('quests.complete.xp')}
            <input type="number" min={0} max={1000000} className="input !w-28 !py-1" value={xpEach || ''} placeholder="0" onChange={(e) => (setXpEach(Math.max(0, Math.floor(Number(e.target.value) || 0))), setXp({}))} aria-label={t('quests.complete.xpEach')} />
            <span className="text-xs font-normal normal-case">{t('quests.complete.xpEach')}</span>
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {participants.map((c) => (
              <label key={c.id} className="flex items-center justify-between gap-2 text-sm">
                {c.name}
                <input type="number" min={0} max={1000000} className="input !w-28 !py-1 text-right" value={xpOf(c.id) || ''} placeholder="0" onChange={(e) => setXp({ ...xp, [c.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} aria-label={t('quests.complete.xpFor', { name: c.name })} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </LootDialog>
  );
}
