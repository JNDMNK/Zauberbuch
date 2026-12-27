import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, BookMarked, CalendarDays, Coins, Contact, PieChart, Flag, Hourglass, LayoutDashboard, ListChecks, ListOrdered, Mail, Map as MapIcon, MoreHorizontal, NotebookPen, PanelLeftClose, PanelLeftOpen, Presentation, Route, Settings2, Store, Swords, Trash2, Tv } from 'lucide-react';
import { useFollowStory } from '../hooks/useFollowStory';
import { reloadMyStories, useActiveStory } from '../hooks/useActiveStory';
import { useCombatActive } from '../hooks/useCombatActive';
import { useStoredFlag } from '../hooks/useStoredFlag';
import { PageSpinner } from '../components/ui';
import { DropdownMenu, MENU_ITEM } from '../components/DropdownMenu';
import { GameNightBar } from '../components/board/GameNight';
import { DisplayPanelDialog } from '../components/display/DisplayControls';
import { SoundboardButton } from '../components/display/Soundboard';
import { GroupRollButton } from '../components/rolls/RollRequest';
import { GeneratorsButton } from '../components/story/Generators';
import { StoryTransferDialog } from '../components/story/StoryTransfer';
import { SessionPlanPanel } from '../components/story/SessionPlanPanel';
import { DmNotesPanel } from '../components/board/DmNotesPanel';
import { MapsPanel } from '../components/maps/MapsPanel';
import { NpcsPanel } from '../components/npcs/NpcsPanel';
import { FactionsPanel } from '../components/story/FactionsPanel';
import { RelationsPanel } from '../components/story/RelationsPanel';
import { QuestsPanel } from '../components/quests/QuestsPanel';
import { HandoutsPanel } from '../components/handouts/HandoutsPanel';
import { LettersPanel } from '../components/letters/LettersPanel';
import { TravelPanel } from '../components/travel/TravelPanel';
import { PartyPanel } from '../components/party/PartyPanel';
import { ShopsPanel } from '../components/party/ShopsPanel';
import { SeriesPanel } from '../components/board/SeriesPanel';
import { ClocksPanel } from '../components/clocks/ClocksPanel';
import { ClockStrip } from '../components/clocks/ClockStrip';
import { PollsPanel } from '../components/board/PollsPanel';
import { CalendarPanel } from '../components/calendar/CalendarPanel';
import { PartyLevelUpButton } from '../components/sheet/PartyLevelUp';
import { DmScreenPage } from './DmScreenPage';
import { CombatPage } from './CombatPage';
import { EncounterPage } from './EncounterPage';
import { BestiaryPage } from './BestiaryPage';

type Icon = typeof Swords;
const GROUPS = [
  { key: 'evening', items: [['overview', LayoutDashboard], ['plan', ListOrdered], ['combat', Swords], ['clocks', PieChart]] },
  { key: 'world', items: [['maps', MapIcon], ['npcs', Contact], ['quests', ListChecks], ['handouts', Presentation], ['letters', Mail], ['travel', Route]] },
  { key: 'party', items: [['party', Coins], ['shops', Store]] },
  { key: 'prep', items: [['notes', NotebookPen], ['monsters', BookMarked], ['dates', CalendarDays]] },
] as const satisfies readonly { key: string; items: readonly (readonly [string, Icon])[] }[];
type Section = (typeof GROUPS)[number]['items'][number][0];
const SECTIONS = GROUPS.flatMap((g) => g.items.map(([k]) => k as Section));

/** DM-Bereich: alles für den Dungeon Master einer Geschichte an einem Ort, links die Bereiche */
export function DmHubPage() {
  const { t } = useTranslation();
  const { storyId, section: raw, id: encounterId } = useParams();
  const { story: active, stories } = useActiveStory();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  useFollowStory(storyId);
  const fights = useCombatActive(true);
  const [slim, setSlim] = useStoredFlag('zauberbuch.dm.slim', false);
  const [picker, setPicker] = useState(false);
  const [display, setDisplay] = useState(false);
  const [transfer, setTransfer] = useState(false);
  useEffect(() => setPicker(false), [raw, encounterId]);
  // frisch angelegte Geschichte: Liste einmal neu laden, bevor auf eine andere ausgewichen wird
  const missing = !!storyId && !!stories && !stories.some((s) => s.id === storyId);
  const [reloaded, setReloaded] = useState(false);
  useEffect(() => {
    if (!missing || reloaded) return;
    void reloadMyStories().then(() => setReloaded(true));
  }, [missing, reloaded]);

  if (!stories || (missing && !reloaded)) return <PageSpinner />;
  const mine = stories.filter((s) => s.role === 'dm');
  if (mine.length === 0) return <p className="card p-6">{t('dmScreen.noStory')}</p>;
  const story = mine.find((s) => s.id === storyId);
  // Mitspieler (oder archivierte Geschichte): dieselbe Geschichte auf der Infotafel
  if (storyId && !story) return <Navigate to={`/board/${storyId}`} replace />;
  if (!story) return <Navigate to={`/dm/${(active?.role === 'dm' ? active : mine[0]).id}`} replace />;
  const section: Section = encounterId ? 'combat' : SECTIONS.includes(raw as Section) ? (raw as Section) : 'overview';
  const to = (k: Section) => `/dm/${story.id}${k === 'overview' ? '' : `/${k}`}`;
  const sid = story.id;

  const link = (k: Section, I: Icon, compact: boolean) => (
    <NavLink
      key={k}
      to={to(k)}
      state={k === 'combat' ? { fromNav: true } : undefined}
      end={k === 'overview'}
      title={t(`dmHub.sections.${k}`)}
      aria-current={section === k ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${section === k ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'} ${compact ? 'justify-center !px-2' : ''}`}
    >
      <I className="h-4 w-4 shrink-0" />
      <span className={compact ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{t(`dmHub.sections.${k}`)}</span>
      {k === 'combat' && fights > 0 && !compact && <span className="h-2 w-2 rounded-full bg-red-600" title={t('combat.running', { count: fights })} />}
    </NavLink>
  );
  const nav = (compact: boolean) =>
    GROUPS.map((g) => (
      <div key={g.key} className="space-y-0.5">
        {compact ? <hr className="my-2 border-parchment-400/50 dark:border-night-700" /> : <p className="label px-3 !mb-0.5">{t(`dmHub.groups.${g.key}`)}</p>}
        {g.items.map(([k, I]) => link(k, I, compact))}
      </div>
    ));

  const [CurrentIcon] = GROUPS.flatMap((g) => g.items.filter(([k]) => k === section).map(([, I]) => I as Icon));
  return (
    <div className="space-y-4" data-testid="dm-hub">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 truncate font-display text-xl font-bold sm:text-2xl">
          {mine.length > 1 ? (
            <select className="input !w-auto max-w-full !py-1 font-display font-bold" value={sid} onChange={(e) => navigate(`/dm/${e.target.value}${raw ? `/${raw}` : ''}`)} aria-label={t('dmScreen.story')}>
              {mine.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : (
            story.name
          )}
        </h1>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <GameNightBar
            storyId={sid}
            className=""
            onStarted={(planId) => navigate(`/dm/${sid}/plan${planId ? `?plan=${planId}` : ''}`)}
            onEnded={(night) => navigate(`/board/${sid}`, { state: { endedNight: night } })}
          />
          {story.advancement === 'milestone' && <PartyLevelUpButton storyId={sid} />}
          <GroupRollButton storyId={sid} />
          <SoundboardButton storyId={sid} />
          <DropdownMenu label={t('dmHub.more')} icon={<MoreHorizontal className="h-4 w-4" />} buttonClass="btn-secondary !py-1" labelClass="hidden sm:inline">
            {(close) => (
              <>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDisplay(true))}>
                  <Tv className="h-4 w-4" />
                  {t('display.panel')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setTransfer(true))}>
                  <ArrowLeftRight className="h-4 w-4" />
                  {t('transfer.button')}
                </button>
                <Link role="menuitem" to="/admin/stories" className={MENU_ITEM} onClick={close}>
                  <Settings2 className="h-4 w-4" />
                  {t('board.manageStories')}
                </Link>
                <Link role="menuitem" to="/trash" className={MENU_ITEM} onClick={close}>
                  <Trash2 className="h-4 w-4" />
                  {t('trash.title')}
                </Link>
              </>
            )}
          </DropdownMenu>
          <StoryTransferDialog storyId={sid} readOnly={false} open={transfer} onClose={() => setTransfer(false)} />
          <DisplayPanelDialog storyId={sid} open={display} onClose={() => setDisplay(false)} />
        </div>
      </div>

      {/* Handy: ein Knopf öffnet alle Bereiche als Kacheln */}
      <div className="lg:hidden">
        <button type="button" className="btn-secondary w-full justify-between" onClick={() => setPicker((o) => !o)} aria-expanded={picker}>
          <span className="flex items-center gap-2">
            <CurrentIcon className="h-4 w-4" />
            {t(`dmHub.sections.${section}`)}
          </span>
          <span className="text-xs opacity-70">{t('dmHub.allSections')}</span>
        </button>
        {picker && <nav aria-label={t('dmHub.title')} className="parchment mt-2 grid grid-cols-2 gap-3 p-3">{nav(false)}</nav>}
      </div>

      <div className="flex items-start gap-5">
        <aside className={`sticky top-[calc(5rem+var(--sat))] hidden max-h-[calc(100vh-6rem-var(--sat)-var(--sab))] shrink-0 space-y-3 overflow-y-auto lg:block ${slim ? 'w-12' : 'w-52'}`}>
          <nav aria-label={t('dmHub.title')} className="space-y-3">{nav(slim)}</nav>
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setSlim(!slim)} title={t(slim ? 'dmHub.expand' : 'dmHub.collapse')} aria-label={t(slim ? 'dmHub.expand' : 'dmHub.collapse')}>
            {slim ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </aside>
        <div className="min-w-0 flex-1" key={`${sid}:${section}`}>
          {(section === 'overview' || section === 'plan' || section === 'combat' || section === 'maps') && <ClockStrip storyId={sid} className="mb-4" />}
          {section === 'overview' && <DmScreenPage />}
          {section === 'plan' && <SessionPlanPanel storyId={sid} planId={params.get('plan')} />}
          {section === 'combat' && (encounterId ? <EncounterPage /> : <CombatPage embeddedStoryId={sid} />)}
          {section === 'clocks' && <ClocksPanel storyId={sid} />}
          {section === 'monsters' && <BestiaryPage embeddedStoryId={sid} />}
          {section === 'maps' && <MapsPanel storyId={sid} readOnly={false} />}
          {section === 'npcs' && (
            <div className="space-y-8">
              <NpcsPanel storyId={sid} readOnly={false} />
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                  <Flag className="h-5 w-5" />
                  {t('factions.tab')}
                </h2>
                <FactionsPanel storyId={sid} readOnly={false} />
              </section>
              <RelationsPanel storyId={sid} readOnly={false} />
            </div>
          )}
          {section === 'quests' && <QuestsPanel storyId={sid} milestone={story.advancement === 'milestone'} readOnly={false} />}
          {section === 'handouts' && <HandoutsPanel storyId={sid} readOnly={false} />}
          {section === 'letters' && <LettersPanel storyId={sid} />}
          {section === 'travel' && <TravelPanel storyId={sid} readOnly={false} />}
          {section === 'party' && <PartyPanel storyId={sid} readOnly={false} />}
          {section === 'shops' && <ShopsPanel storyId={sid} readOnly={false} />}
          {section === 'notes' && (
            <div className="space-y-4">
              <div className="flex justify-end gap-2">
                <GeneratorsButton storyId={sid} />
              </div>
              <DmNotesPanel storyId={sid} readOnly={false} />
            </div>
          )}
          {section === 'dates' && (
            <div className="space-y-6">
              <SeriesPanel storyId={sid} readOnly={false} />
              <PollsPanel storyId={sid} readOnly={false} compact />
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <Hourglass className="h-5 w-5" />
                {t('calendar.tab')}
              </h2>
              <CalendarPanel storyId={sid} readOnly={false} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
