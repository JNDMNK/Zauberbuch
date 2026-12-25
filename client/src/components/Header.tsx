import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookHeart, BookOpen, ChevronDown, Library, LogOut, Menu, MessagesSquare, Moon, ScrollText, Settings, Shield, Sun, Swords, Crown, UserRound, X, BookOpenText } from 'lucide-react';
import { LOCALES } from '@zauberbuch/shared';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useBoardUnread } from '../hooks/useBoardUnread';
import { useCombatActive } from '../hooks/useCombatActive';
import { useActiveStory } from '../hooks/useActiveStory';
import { StorySwitcher } from './StorySwitcher';
import { NotificationBell } from './NotificationBell';
import { QuickSearch, SearchButton } from './QuickSearch';
import { DiceRoller } from './DiceRoller';
import { ChatButton } from './chat/Chat';
import { Avatar } from './Avatar';

function LanguageSwitch() {
  const { t } = useTranslation();
  const { language, setLanguage } = useAuth();
  return (
    <div role="group" aria-label={t('nav.language')} className="flex overflow-hidden rounded-full border border-parchment-500/60 dark:border-night-700">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLanguage(l)}
          aria-pressed={language === l}
          title={t(`langName.${l}`)}
          className={`px-2.5 py-1 font-display text-xs font-bold transition ${
            language === l ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'text-parchment-800 hover:bg-parchment-200 dark:text-parchment-300 dark:hover:bg-night-700'
          }`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function ThemeToggle() {
  const { t } = useTranslation();
  const { theme, toggle } = useTheme();
  const label = theme === 'dark' ? t('nav.themeLight') : t('nav.themeDark');
  return (
    <button type="button" onClick={toggle} className="btn-icon" aria-label={label} title={label}>
      {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const { user, logout, canAccessAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={user.username} title={user.username} className="btn-ghost !px-2">
        {user.avatarUrl ? <Avatar src={user.avatarUrl} name={user.username} className="h-6 w-6" /> : <UserRound className="h-5 w-5" />}
        <span className="hidden max-w-[10rem] truncate sm:inline nav:hidden wide:inline">{user.username}</span>
        <ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="parchment absolute right-0 z-50 mt-2 w-52 overflow-hidden py-1">
          <Link role="menuitem" to="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 hover:bg-parchment-200/70 dark:hover:bg-night-700">
            <Settings className="h-4 w-4" />
            {t('nav.account')}
          </Link>
          {canAccessAdmin && (
            <Link role="menuitem" to="/admin" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 hover:bg-parchment-200/70 dark:hover:bg-night-700">
              <Shield className="h-4 w-4" />
              {t('nav.admin')}
            </Link>
          )}
          <button
            role="menuitem"
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
              toast.show(t('auth.loggedOut'));
              navigate('/');
            }}
            className="flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-parchment-200/70 dark:hover:bg-night-700"
          >
            <LogOut className="h-4 w-4" />
            {t('nav.logout')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Aufklappmenü „Zauber“ mit „Alle Zauber“ und „Mein Zauberbuch“ */
function SpellsMenu({ navCls }: { navCls: (s: { isActive: boolean }) => string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { isEditor } = useAuth();
  // „/spellbook“ = Mein Zauberbuch, „/spellbooks“ = Zauberbücher aller Benutzer (DM/Admin)
  const active = location.pathname === '/' || location.pathname.startsWith('/spellbook') || location.pathname.startsWith('/spells/');

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const item = 'flex items-center gap-2 px-4 py-2 hover:bg-parchment-200/70 dark:hover:bg-night-700';
  return (
    <div ref={ref} className="relative">
      <button type="button" className={navCls({ isActive: active })} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <BookOpen className="h-4 w-4" />
        {t('nav.spells')}
        <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="parchment absolute left-0 z-50 mt-2 w-56 overflow-hidden py-1">
          <NavLink role="menuitem" to="/" end className={({ isActive }) => `${item} ${isActive ? 'font-semibold' : ''}`}>
            <BookOpen className="h-4 w-4" />
            {t('nav.allSpells')}
          </NavLink>
          <NavLink role="menuitem" to="/spellbook" end className={({ isActive }) => `${item} ${isActive ? 'font-semibold' : ''}`}>
            <BookHeart className="h-4 w-4" />
            {t('nav.favorites')}
          </NavLink>
          {isEditor && (
            <NavLink role="menuitem" to="/spellbooks" className={({ isActive }) => `${item} border-t border-parchment-300/70 dark:border-night-700 ${isActive ? 'font-semibold' : ''}`}>
              <Library className="h-4 w-4" />
              {t('nav.spellbooks')}
            </NavLink>
          )}
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { t } = useTranslation();
  const { user, canAccessAdmin, isEditor } = useAuth();
  const { story: activeStory, stories: myStories } = useActiveStory();
  // DM-Bereich statt „Kampf“, wenn man die aktive Geschichte leitet (ohne aktive Geschichte: sobald man eine leitet)
  const isDm = activeStory ? activeStory.role === 'dm' : !!myStories?.some((s) => s.role === 'dm');
  // „Kampf“ entfällt nur, wenn man dort nichts als Spieler zu suchen hat
  const playsToo = activeStory ? activeStory.role !== 'dm' : !!myStories?.some((s) => s.role !== 'dm');
  const showCombat = !isDm || playsToo;
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const unread = useBoardUnread(Boolean(user));
  const combats = useCombatActive(Boolean(user));

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const navCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 rounded-lg px-3 py-2 font-display text-sm font-semibold tracking-wide transition ${
      isActive ? 'bg-parchment-800/90 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'text-ink hover:bg-parchment-200/80 dark:text-parchment-100 dark:hover:bg-night-700'
    }`;

  const unreadBadge = unread > 0 && (
    <span className="rounded-full bg-red-700 px-1.5 text-xs font-bold leading-5 text-white" aria-label={t('board.unreadCount', { count: unread })}>
      {unread > 99 ? '99+' : unread}
    </span>
  );
  const combatDot = combats > 0 && (
    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-label={t('combat.running', { count: combats })} title={t('combat.running', { count: combats })} />
  );

  // Ohne Anmeldung gibt es keine Navigation – die Startseite ist der Login
  const sharedLinks = (
    <>
      <NavLink to="/characters" state={{ fromNav: true }} className={navCls}>
        <ScrollText className="h-4 w-4" />
        {t('nav.characters')}
      </NavLink>
      <NavLink to="/board" state={{ fromNav: true }} className={navCls}>
        <MessagesSquare className="h-4 w-4" />
        {t('nav.board')}
        {unreadBadge}
      </NavLink>
      {isDm && (
        <NavLink to="/dm" className={navCls}>
          <Crown className="h-4 w-4" />
          {t('nav.dm')}
          {!showCombat && combatDot}
        </NavLink>
      )}
      {showCombat && (
        <NavLink to="/combat" state={{ fromNav: true }} className={navCls}>
          <Swords className="h-4 w-4" />
          {t('nav.combat')}
          {combatDot}
        </NavLink>
      )}
      <NavLink to="/wiki" className={navCls}>
        <BookOpenText className="h-4 w-4" />
        {t('nav.wiki')}
      </NavLink>
    </>
  );
  // Desktop: „Zauber“ als Aufklappmenü, Verwaltung im Benutzermenü
  const desktopLinks = !user ? null : (
    <>
      <SpellsMenu navCls={navCls} />
      {sharedLinks}
    </>
  );
  // Handy: alles als flache Liste
  const mobileLinks = !user ? null : (
    <>
      <NavLink to="/" end className={navCls}>
        <BookOpen className="h-4 w-4" />
        {t('nav.allSpells')}
      </NavLink>
      <NavLink to="/spellbook" end className={navCls}>
        <BookHeart className="h-4 w-4" />
        {t('nav.favorites')}
      </NavLink>
      {isEditor && (
        <NavLink to="/spellbooks" className={navCls}>
          <Library className="h-4 w-4" />
          {t('nav.spellbooks')}
        </NavLink>
      )}
      {sharedLinks}
      {canAccessAdmin && (
        <NavLink to="/admin" className={navCls}>
          <Shield className="h-4 w-4" />
          {t('nav.admin')}
        </NavLink>
      )}
    </>
  );

  // Handy: feste Leiste unten mit den häufigsten Zielen, der Rest unter „Menü“
  const barCls = (active: boolean) =>
    `relative flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1.5 font-display text-[0.7rem] font-semibold ${active ? 'text-ink dark:text-parchment-50' : 'text-parchment-700 dark:text-parchment-400'}`;
  const at = (...paths: string[]) => paths.some((p) => (p === '/' ? location.pathname === '/' : location.pathname.startsWith(p)));
  const barItem = (to: string, active: boolean, I: typeof Swords, label: string, mark?: ReactNode) => (
    <Link to={to} state={{ fromNav: true }} className={barCls(active)} aria-current={active ? 'page' : undefined}>
      <span className={`relative rounded-full px-3 py-0.5 ${active ? 'bg-parchment-300/80 dark:bg-night-700' : ''}`}>
        <I className="h-5 w-5" />
        {mark && <span className="absolute -right-1 -top-1 flex">{mark}</span>}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </Link>
  );
  const bottomBar = user && (
    <nav aria-label={t('nav.quick')} data-testid="bottom-bar" data-screen-edge="bottom" className="fixed inset-x-0 bottom-0 z-[38] flex border-t border-parchment-400/60 bg-parchment-100/95 pb-[var(--sab)] pl-[var(--sal)] pr-[var(--sar)] backdrop-blur md:hidden print:hidden dark:border-night-700 dark:bg-night-900/95">
      {barItem('/characters', at('/characters'), ScrollText, t('nav.short.characters'))}
      {isDm ? barItem('/dm', at('/dm', '/combat'), Crown, t('nav.dm'), combatDot) : barItem('/combat', at('/combat'), Swords, t('nav.combat'), combatDot)}
      {barItem('/board', at('/board'), MessagesSquare, t('nav.board'), unreadBadge)}
      {barItem('/', at('/', '/spell'), BookOpen, t('nav.spells'))}
      <button type="button" className={barCls(mobileOpen)} onClick={() => setMobileOpen((o) => !o)} aria-expanded={mobileOpen}>
        <span className="px-3 py-0.5">{mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</span>
        {t('nav.menu')}
      </button>
    </nav>
  );

  return (
    <>
    <header data-screen-edge="top" className="sticky top-0 z-40 pl-[var(--sal)] pr-[var(--sar)] pt-[var(--sat)] border-b border-parchment-400/60 bg-parchment-100/85 backdrop-blur dark:border-night-700 dark:bg-night-900/85">
      <div className="mx-auto flex max-w-[2200px] items-center gap-3 px-4 py-2.5">
        <Link to="/start" className="flex items-center gap-2" aria-label={t('app.title')}>
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className="hidden flex-col leading-none lg:flex nav:hidden wide:flex">
            <span className="font-display text-xl font-bold tracking-wider">{t('app.title')}</span>
            <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('app.subtitle')}</span>
          </span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 nav:flex">{desktopLinks}</nav>
        <div className="ml-auto flex items-center gap-1.5">
          {user && <QuickSearch />}
          {user && <SearchButton />}
          {user && <StorySwitcher />}
          {/* Auf schmalen Handys: Sprache und Design im Menü */}
          <span className={user ? 'hidden sm:contents' : 'contents'}>
            <LanguageSwitch />
          </span>
          {user && <DiceRoller />}
          {user && <ChatButton />}
          <span className={user ? 'hidden sm:contents' : 'contents'}>
            <ThemeToggle />
          </span>
          {user && <NotificationBell />}
          <UserMenu />
          {user && (
            <button type="button" className="btn-icon relative hidden md:inline-flex nav:hidden" onClick={() => setMobileOpen((o) => !o)} aria-expanded={mobileOpen} aria-label={t('nav.menu')}>
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              {!mobileOpen && (unread > 0 || combats > 0) && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-700" aria-hidden />}
            </button>
          )}
        </div>
      </div>
      {mobileOpen && user && <nav className="flex flex-col gap-1 border-t border-parchment-400/60 px-4 py-3 nav:hidden dark:border-night-700">
          {mobileLinks}
          <div className="mt-1 flex items-center gap-2 border-t border-parchment-400/60 pt-2 sm:hidden dark:border-night-700">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
        </nav>}
    </header>
    {bottomBar}
    </>
  );
}
