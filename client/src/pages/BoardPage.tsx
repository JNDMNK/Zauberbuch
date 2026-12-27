import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Archive, BookOpenText, CalendarDays, Flag, ListOrdered, Coins, Contact, ListChecks, Hourglass, Map as MapIcon, Presentation, MessagesSquare, ScrollText, NotebookPen, Plus, Search, Settings2, Trash, Users, X, Crown, Route, Store } from 'lucide-react';
import { BOARD_CATEGORIES, type BoardCategory, type BoardPostDto, type GameNightDto, type StoryDto } from '@zauberbuch/shared';
import { useLiveEvent } from '../hooks/useLiveEvents';
import { useFollowStory } from '../hooks/useFollowStory';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import { refreshBoardUnread } from '../hooks/useBoardUnread';
import { Alert, PageSpinner, Spinner } from '../components/ui';
import { PostCard } from '../components/board/PostCard';
import { PostForm } from '../components/board/PostForm';
import { DmNotesPanel } from '../components/board/DmNotesPanel';
import { SessionRecapDialog } from '../components/board/SessionRecapDialog';
import { NpcsPanel } from '../components/npcs/NpcsPanel';
import { QuestsPanel } from '../components/quests/QuestsPanel';
import { MapsPanel } from '../components/maps/MapsPanel';
import { CalendarPanel } from '../components/calendar/CalendarPanel';
import { PartyPanel } from '../components/party/PartyPanel';
import { ShopsPanel } from '../components/party/ShopsPanel';
import { TravelPanel } from '../components/travel/TravelPanel';
import { CalendarFeedButton } from '../components/board/CalendarFeedButton';
import { HandoutsPanel } from '../components/handouts/HandoutsPanel';
import { PollsPanel } from '../components/board/PollsPanel';
import { FactionsPanel } from '../components/story/FactionsPanel';
import { RelationsPanel } from '../components/story/RelationsPanel';
import { ChroniclePanel } from '../components/story/ChroniclePanel';
import { SessionPlanPanel } from '../components/story/SessionPlanPanel';
import { StoryTransferButton } from '../components/story/StoryTransfer';
import { GeneratorsButton } from '../components/story/Generators';
import { recapDraft } from '../lib/recapDraft';
import { GameNightBar } from '../components/board/GameNight';
import { ClockStrip } from '../components/clocks/ClockStrip';
import { SeriesPanel } from '../components/board/SeriesPanel';

/** Sicherheitsnetz; neue Beiträge kommen normalerweise sofort per Live-Ereignis */
const REFRESH_MS = 120_000;
const LAST_STORY_KEY = 'zauberbuch.board.story';

function rememberStory(id: string) {
  try {
    localStorage.setItem(LAST_STORY_KEY, id);
  } catch {
    /* ohne Speicher geht es auch */
  }
}
function lastStory(): string | null {
  try {
    return localStorage.getItem(LAST_STORY_KEY);
  } catch {
    return null;
  }
}

export function BoardPage() {
  const { t } = useTranslation();
  const { storyId } = useParams();
  const navigate = useNavigate();
  const { isEditor, isAdmin, user } = useAuth();
  const [stories, setStories] = useState<StoryDto[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadStories = useCallback(
    () =>
      api
        .stories(showArchived)
        .then((r) => setStories(r.stories))
        .catch(setError),
    [showArchived],
  );

  useEffect(() => {
    void loadStories();
  }, [loadStories]);

  // Ohne Auswahl: Geschichten-Ansicht (aktive Geschichte), sonst zuletzt geöffnete oder erste Geschichte
  useEffect(() => {
    if (!stories || stories.length === 0) return;
    if (storyId && stories.some((s) => s.id === storyId)) return;
    const last = lastStory();
    const target = stories.find((s) => s.id === user?.activeStoryId) ?? stories.find((s) => s.id === last) ?? stories[0];
    navigate(`/board/${target.id}`, { replace: true });
  }, [stories, storyId, navigate, user?.activeStoryId]);

  const story = stories?.find((s) => s.id === storyId) ?? null;
  useFollowStory(storyId);

  useEffect(() => {
    if (story) rememberStory(story.id);
  }, [story]);

  const clearUnread = useCallback((id: string) => setStories((list) => list?.map((s) => (s.id === id ? { ...s, unread: 0 } : s)) ?? null), []);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!stories) return <PageSpinner />;

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-3xl font-bold">{t('board.heading')}</h1>
        {isAdmin && (
          <Link to="/board/trash" className="btn-ghost">
            <Trash className="h-4 w-4" />
            {t('board.trash')}
          </Link>
        )}
        {/* DM: steckt im DM-Bereich unter „Mehr“ */}
        {isEditor && !(story?.myRole === 'dm' && !story.archived) && (
          <Link to="/admin/stories" className="btn-secondary">
            <Settings2 className="h-4 w-4" />
            {t('board.manageStories')}
          </Link>
        )}
      </div>

      {stories.length === 0 ? (
        <div className="parchment p-8 text-center">
          <p className="text-lg">{isEditor ? t('board.noStoriesEditor') : t('board.noStoriesUser')}</p>
          {isEditor && (
            <Link to="/admin/stories" className="btn-primary mt-4">
              <Plus className="h-4 w-4" />
              {t('board.newStory')}
            </Link>
          )}
          {showArchived || (
            <button type="button" className="mt-4 block w-full text-sm underline" onClick={() => setShowArchived(true)}>
              {t('board.showArchived')}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label={t('board.stories')} className="flex flex-wrap gap-2">
              {stories.map((s) => (
                <Link
                  key={s.id}
                  to={`/board/${s.id}`}
                  aria-current={s.id === storyId ? 'page' : undefined}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 font-display text-sm font-semibold transition ${
                    s.id === storyId
                      ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink'
                      : 'border-parchment-500/70 hover:bg-parchment-200/80 dark:border-night-700 dark:hover:bg-night-700'
                  }`}
                >
                  {s.archived && <Archive className="h-3.5 w-3.5" aria-label={t('board.archived')} />}
                  {s.name}
                  {s.unread > 0 && s.id !== storyId && (
                    <span className="rounded-full bg-red-700 px-1.5 text-xs font-bold text-white" aria-label={t('board.unreadCount', { count: s.unread })}>
                      {s.unread}
                    </span>
                  )}
                </Link>
              ))}
            </nav>
            <label className="chip-check ml-auto">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              {t('board.showArchived')}
            </label>
          </div>
          {story && story.myRole !== 'dm' && <ClockStrip key={`clocks-${story.id}`} storyId={story.id} />}
          {story && <StoryBoard key={story.id} story={story} onRead={clearUnread} />}
        </>
      )}
    </div>
  );
}

function StoryBoard({ story, onRead }: { story: StoryDto; onRead: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [posts, setPosts] = useState<BoardPostDto[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const debouncedQ = useDebounce(q.trim(), 350);
  const [category, setCategory] = useState<BoardCategory | null>(null);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const [recapOpen, setRecapOpen] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  /** Spielabend beendet: Sitzungsbericht aus Kämpfen, Beute und Quests als Entwurf öffnen */
  const draftFromNight = async (n: GameNightDto) => {
    if (!story) return;
    setParams({}, { replace: true });
    // angefangenen Beitrag nicht überschreiben: dann erst im Dialog bestätigen
    if (writing) return setRecapOpen(true);
    try {
      const { recap } = await api.recap(story.id, { nightId: n.id });
      setDraft(recapDraft(recap, { title: n.title, startsAt: n.startedAt }, t, i18n.language));
      setWriting(true);
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const readOnly = story.archived;
  const isDm = story.myRole === 'dm';
  const [params_, setParams] = useSearchParams();
  // Suche aus der Adresse (z. B. Verweis „Erwähnt in“)
  const qParam = params_.get('q');
  useEffect(() => {
    if (qParam !== null) setQ(qParam);
  }, [qParam]);
  // Reiter: Hauptbereiche mit Unterpunkten; alte Adressen (?tab=npcs, ?tab=factions …) gelten weiter
  const SUBS = ['posts', 'chronicle', 'dates', 'calendar', 'maps', 'npcs', 'handouts', 'quests', 'party', 'shops', 'travel', 'plan', 'dm'] as const;
  type Sub = (typeof SUBS)[number];
  const rawTab = params_.get('tab') === 'factions' ? 'npcs' : params_.get('tab');
  const tab: Sub = SUBS.includes(rawTab as Sub) && (isDm || (rawTab !== 'plan' && rawTab !== 'dm')) ? (rawTab as Sub) : 'posts';
  // Spieler: leere Bereiche ausblenden (DM sieht alles, um Inhalte anzulegen)
  // DM: alles außer Beiträgen und Terminen liegt im DM-Bereich (archivierte Geschichten bleiben vollständig hier)
  const slim = isDm && !story.archived;
  const navigate = useNavigate();
  const location = useLocation();
  const ended = useRef((location.state as { endedNight?: GameNightDto } | null)?.endedNight ?? null);
  useEffect(() => {
    const night = ended.current;
    ended.current = null;
    if (night) void draftFromNight(night);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [counts, setCounts] = useState<{ handouts: number; factions: number } | null>(null);
  useEffect(() => {
    if (isDm) return setCounts(null);
    void Promise.all([api.handouts(story.id).then((r) => r.handouts.length, () => 1), api.factions(story.id).then((r) => r.factions.length, () => 1)]).then(([handouts, factions]) => setCounts({ handouts, factions }));
  }, [story.id, isDm]);
  const chronicle = tab === 'chronicle';
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const params = useCallback(
    (page: number) => {
      const p = new URLSearchParams({ page: String(page) });
      if (debouncedQ) p.set('q', debouncedQ);
      if (category) p.set('category', category);
      return p;
    },
    [debouncedQ, category],
  );

  /** Lädt die Seiten 1..n neu (für Filterwechsel und automatische Aktualisierung) */
  const reload = useCallback(
    async (n: number, signal?: AbortSignal) => {
      const results = await Promise.all(Array.from({ length: n }, (_, i) => api.boardPosts(story.id, params(i + 1), signal)));
      const seen = new Set<string>();
      const merged = results.flatMap((r) => r.posts).filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
      setPosts(merged);
      setTotal(results[0]?.total ?? 0);
      if (document.visibilityState === 'visible') {
        await api.markStoryRead(story.id).catch(() => undefined);
        onRead(story.id);
        refreshBoardUnread();
      }
    },
    [story.id, params, onRead],
  );

  // Filter geändert -> von vorn
  useEffect(() => {
    const ctrl = new AbortController();
    setPages(1);
    setPosts(null);
    reload(1, ctrl.signal).catch((err) => (err as Error).name !== 'AbortError' && setError(err));
    return () => ctrl.abort();
  }, [reload]);

  // Automatische Aktualisierung, solange der Tab sichtbar ist
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') reload(pagesRef.current).catch(() => undefined);
    };
    const id = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [reload]);

  useLiveEvent((e) => e.type === 'board' && e.storyId === story.id, () => document.visibilityState === 'visible' && reload(pagesRef.current).catch(() => undefined));

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = pages + 1;
      const res = await api.boardPosts(story.id, params(next));
      setPosts((list) => {
        const ids = new Set(list?.map((p) => p.id));
        return [...(list ?? []), ...res.posts.filter((p) => !ids.has(p.id))];
      });
      setTotal(res.total);
      setPages(next);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = Boolean(debouncedQ || category);

  if (slim && !['posts', 'chronicle', 'dates', 'calendar'].includes(tab)) {
    const rest = new URLSearchParams(params_);
    rest.delete('tab');
    return <Navigate to={`/dm/${story.id}/${tab === 'dm' ? 'notes' : tab}${rest.size ? `?${rest}` : ''}`} replace />;
  }

  return (
    <div className="space-y-4">
      <section className="parchment p-5">
        <div className="flex flex-wrap items-start gap-3">
          {/* Handy: Titel über die ganze Breite, Knöpfe darunter */}
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <h2 className="break-words font-display text-2xl font-bold">{story.name}</h2>
            {story.description && <p className="mt-1 whitespace-pre-wrap">{story.description}</p>}
          </div>
          {story.archived && <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{t('board.archived')}</span>}
          {isDm && story.archived && <StoryTransferButton storyId={story.id} readOnly />}
          {slim && (
            <Link to={`/dm/${story.id}`} className="btn-secondary !py-1">
              <Crown className="h-4 w-4" />
              {t('dmHub.title')}
            </Link>
          )}
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-parchment-700 dark:text-parchment-400">
          <Users className="h-4 w-4" />
          {story.members.length ? story.members.map((m) => (m.role === 'dm' ? `${m.username} (${t('storyRole.dmShort')})` : m.username)).join(', ') : t('board.noMembers')}
        </p>
        {isDm && !story.archived && <GameNightBar storyId={story.id} onStarted={(planId) => navigate(`/dm/${story.id}/plan${planId ? `?plan=${planId}` : ''}`)} onEnded={(n) => void draftFromNight(n)} />}
        {story.archived && (
          <div className="mt-3">
            <Alert kind="info">{t('board.archivedHint')}</Alert>
          </div>
        )}
      </section>

      {(
        <BoardTabs tab={tab} isDm={isDm} slim={slim} counts={counts} onPick={(key) => setParams(key === 'posts' ? {} : { tab: key }, { replace: true })} />
      )}

      {tab === 'dm' || tab === 'plan' ? (
        <div className="space-y-4">
          {!readOnly && (
            <div className="flex justify-end">
              <GeneratorsButton storyId={story.id} />
            </div>
          )}
          <SessionPlanPanel storyId={story.id} embedded startOpen={tab === 'plan'} planId={params_.get('plan')} />
          <DmNotesPanel storyId={story.id} readOnly={readOnly} />
        </div>
      ) : tab === 'dates' || tab === 'calendar' ? (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 border-b border-parchment-400/60 pb-1 font-display text-xl font-bold dark:border-night-700">
              <CalendarDays className="h-5 w-5" />
              <span className="flex-1">{t('board.tabs.polls')}</span>
              <CalendarFeedButton storyId={story.id} />
            </h2>
            <SeriesPanel storyId={story.id} readOnly={readOnly} />
            <PollsPanel storyId={story.id} readOnly={readOnly} compact />
          </section>
          <section className="space-y-3" id="calendar">
            <h2 className="flex items-center gap-2 border-b border-parchment-400/60 pb-1 font-display text-xl font-bold dark:border-night-700">
              <Hourglass className="h-5 w-5" />
              {t('calendar.tab')}
            </h2>
            <CalendarPanel storyId={story.id} readOnly={readOnly} />
          </section>
        </div>
      ) : tab === 'handouts' ? (
        <HandoutsPanel storyId={story.id} readOnly={readOnly} />
      ) : tab === 'party' ? (
        <PartyPanel storyId={story.id} readOnly={readOnly} />
      ) : tab === 'travel' ? (
        <TravelPanel storyId={story.id} readOnly={readOnly} />
      ) : tab === 'shops' ? (
        <ShopsPanel storyId={story.id} readOnly={readOnly} />
      ) : tab === 'maps' ? (
        <MapsPanel storyId={story.id} readOnly={readOnly} />
      ) : tab === 'npcs' ? (
        <div className="space-y-8">
          <NpcsPanel storyId={story.id} readOnly={readOnly} />
          {(isDm || (counts?.factions ?? 0) > 0) && (
            <section className="space-y-3" id="factions">
              <h2 className="flex items-center gap-2 border-b border-parchment-400/60 pb-1 font-display text-xl font-bold dark:border-night-700">
                <Flag className="h-5 w-5" />
                {t('factions.tab')}
              </h2>
              <FactionsPanel storyId={story.id} readOnly={readOnly} />
            </section>
          )}
          <RelationsPanel storyId={story.id} readOnly={readOnly} />
        </div>
      ) : tab === 'quests' ? (
        <QuestsPanel storyId={story.id} milestone={story.advancement === 'milestone'} readOnly={readOnly} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parchment-700 dark:text-parchment-400" />
              <input type="search" className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('board.searchPlaceholder')} aria-label={t('common.search')} />
            </div>
            {!readOnly && !writing && (
              <>
                <button type="button" className="btn-secondary" onClick={() => setRecapOpen(true)}>
                  <ScrollText className="h-4 w-4" />
                  {t('recap.button')}
                </button>
                <button type="button" className="btn-primary" onClick={() => (setDraft(null), setWriting(true))}>
                  <Plus className="h-4 w-4" />
                  {t('board.newPost')}
                </button>
              </>
            )}
            {recapOpen && <SessionRecapDialog storyId={story.id} onClose={() => setRecapOpen(false)} onDraft={(d) => (setDraft(d), setRecapOpen(false), setWriting(true))} />}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('board.category')}>
            <CategoryChip active={!chronicle && category === null} onClick={() => (setCategory(null), chronicle && setParams({}, { replace: true }))} label={t('common.any')} />
            {BOARD_CATEGORIES.map((c) => (
              <CategoryChip key={c} active={!chronicle && category === c} onClick={() => (setCategory(category === c && !chronicle ? null : c), chronicle && setParams({}, { replace: true }))} label={t(`board.categories.${c}`)} />
            ))}
            {/* Chronik: Zeitleiste statt Beitragsliste */}
            <CategoryChip active={chronicle} onClick={() => setParams(chronicle ? {} : { tab: 'chronicle' }, { replace: true })} label={t('chronicle.tab')} />
          </div>

          {chronicle ? (
            <ChroniclePanel storyId={story.id} />
          ) : (
          <>

          {writing && (
            <section ref={formRef} className="parchment scroll-mt-[calc(5rem+var(--sat))] p-5">
              <h3 className="mb-3 font-display text-lg font-bold">{t('board.newPost')}</h3>
              <PostForm
                key={draft ? draft.body : 'new'}
                initial={draft ? { ...draft, category: 'sessions' } : undefined}
                submitLabel={t('board.publish')}
                onCancel={() => setWriting(false)}
                onSubmit={async (input) => {
                  try {
                    await api.createPost(story.id, input);
                    setWriting(false);
                    toast.success(t('board.postCreated'));
                    await reload(pagesRef.current);
                  } catch (err) {
                    toast.error(errorMessage(t, err));
                  }
                }}
              />
            </section>
          )}

          {error ? (
            <Alert>{errorMessage(t, error)}</Alert>
          ) : !posts ? (
            <PageSpinner />
          ) : posts.length === 0 ? (
            <p className="parchment p-8 text-center text-parchment-700 dark:text-parchment-400">{filtered ? t('board.noResults') : t('board.empty')}</p>
          ) : (
            <>
              {filtered && (
                <p className="flex items-center gap-2 text-sm">
                  {t('board.resultCount', { count: total })}
                  <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => (setQ(''), setCategory(null))}>
                    <X className="h-3.5 w-3.5" />
                    {t('board.resetFilter')}
                  </button>
                </p>
              )}
              <div className="space-y-4">
                {posts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    readOnly={readOnly}
                    canPin={story.myRole === 'dm'}
                    onChange={(np) => setPosts((list) => list?.map((x) => (x.id === np.id ? np : x)) ?? null)}
                    onRemove={(id) => {
                      setPosts((list) => list?.filter((x) => x.id !== id) ?? null);
                      setTotal((n) => n - 1);
                    }}
                  />
                ))}
              </div>
              {posts.length < total && (
                <div className="flex justify-center">
                  <button type="button" className="btn-secondary" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore && <Spinner className="h-4 w-4" />}
                    {t('board.loadMore', { count: total - posts.length })}
                  </button>
                </div>
              )}
            </>
          )}
          </>
          )}
        </>
      )}
    </div>
  );
}

function CategoryChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-sm transition ${
        active
          ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink'
          : 'border-parchment-400/70 hover:bg-parchment-200/80 dark:border-night-700 dark:hover:bg-night-700'
      }`}
    >
      {label}
    </button>
  );
}

type TabKey = 'posts' | 'chronicle' | 'dates' | 'calendar' | 'maps' | 'npcs' | 'handouts' | 'quests' | 'party' | 'shops' | 'travel' | 'plan' | 'dm';
type TabIcon = typeof MessagesSquare;

/** Hauptreiter der Infotafel mit Unterpunkten (zweite Zeile nur, wenn es mehr als einen gibt) */
function BoardTabs({ tab, isDm, slim, counts, onPick }: { tab: TabKey; isDm: boolean; slim: boolean; counts: { handouts: number; factions: number } | null; onPick: (k: TabKey) => void }) {
  const { t } = useTranslation();
  const groups: { key: 'posts' | 'dates' | 'world' | 'quests' | 'party' | 'dm'; icon: TabIcon; label: string; subs: [TabKey, TabIcon, string][]; flat?: boolean }[] = [
    // Beiträge (mit Chronik als Filter) und Termine (Abstimmung + Kalender auf einer Seite) ohne Unterzeile
    { key: 'posts', icon: MessagesSquare, label: t('dmNotes.tabPosts'), subs: [['posts', MessagesSquare, t('dmNotes.tabPosts')], ['chronicle', BookOpenText, t('chronicle.tab')]], flat: true },
    { key: 'dates', icon: CalendarDays, label: t('board.tabs.dates'), subs: [['dates', CalendarDays, t('polls.tab')], ['calendar', Hourglass, t('calendar.tab')]], flat: true },
    {
      key: 'world',
      icon: MapIcon,
      label: t('board.tabs.world'),
      subs: [['maps', MapIcon, t('maps.tab')], ['travel', Route, t('travel.tab')], ['npcs', Contact, isDm || (counts?.factions ?? 0) > 0 ? t('board.tabs.npcsFactions') : t('npcs.tab')], ...(isDm || (counts?.handouts ?? 1) > 0 ? ([['handouts', Presentation, t('handouts.tab')]] as [TabKey, TabIcon, string][]) : [])],
    },
    { key: 'quests', icon: ListChecks, label: t('quests.tab'), subs: [['quests', ListChecks, t('quests.tab')]] },
    { key: 'party', icon: Coins, label: t('board.tabs.party'), subs: [['party', Coins, t('party.tab')], ['shops', Store, t('shops.tab')]] },
    // DM: Kampagnenbuch mit dem Ablauf als einklappbarem Kasten oben
    ...(isDm ? [{ key: 'dm' as const, icon: NotebookPen, label: t('board.tabs.dm'), subs: [['dm', NotebookPen, t('dmNotes.tab')], ['plan', ListOrdered, t('plan.tab')]] as [TabKey, TabIcon, string][], flat: true }] : []),
  ];
  const shown = slim ? groups.filter((g) => g.key === 'posts' || g.key === 'dates') : groups;
  const active = groups.find((g) => g.subs.some(([k]) => k === tab)) ?? groups[0];
  return (
    <div className="space-y-2">
      <nav className="flex gap-1 overflow-x-auto border-b border-parchment-400/60 dark:border-night-700" aria-label={t('board.heading')}>
        {shown.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => onPick(g.subs[0][0])}
            aria-pressed={g === active}
            aria-label={g.label}
            title={g.label}
            className={`flex flex-1 flex-col items-center gap-0.5 whitespace-nowrap border-b-2 px-1 py-2 font-display text-[0.7rem] font-semibold sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${
              g === active ? 'border-parchment-800 text-ink dark:border-parchment-300 dark:text-parchment-50' : 'border-transparent text-parchment-700 hover:text-ink dark:text-parchment-400 dark:hover:text-parchment-100'
            }`}
          >
            <g.icon className="h-4 w-4" />
            <span className="sm:hidden">{t(`board.tabsShort.${g.key}`)}</span>
            <span className="hidden sm:inline">{g.label}</span>
          </button>
        ))}
      </nav>
      {active.subs.length > 1 && !active.flat && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={active.label}>
          {active.subs.map(([k, Icon, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => onPick(k)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${tab === k ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700'}`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
