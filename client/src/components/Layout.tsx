import { Suspense, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { PageSpinner } from './ui';
import { preloadPages } from '../lib/lazyPage';
import { useTranslation } from 'react-i18next';
import { Header } from './Header';
import { HandoutPresenter } from './handouts/HandoutPresenter';
import { MapPresenter } from './maps/MapPresenter';
import { ContainerPresenter } from './maps/Containers';
import { LetterPresenter } from './letters/LetterView';
import { LevelUpPresenter } from './sheet/PartyLevelUp';
import { QuestPresenter } from './quests/QuestPresenter';
import { SaveRequestPresenter } from './combat/SaveRequest';
import { RollRequestPresenter } from './rolls/RollRequest';
import { InitiativePresenter } from './combat/InitiativeRequest';
import { OfflineSync } from './OfflineSync';
import { NpcLinkPresenter } from './npcs/NpcLinkPresenter';
import { useAuth } from '../context/AuthContext';
import { SetupBanner } from './SetupBanner';
import { TurnAlert } from './combat/TurnAlert';

export function Layout() {
  const { t } = useTranslation();
  const { config, user } = useAuth();
  // nach dem Anmelden häufige Seiten im Hintergrund vorladen
  useEffect(() => {
    if (user) preloadPages();
  }, [user]);
  return (
    <div className={`flex min-h-screen flex-col ${user ? 'pb-[calc(3.75rem+var(--sab)+var(--turn-bar))] md:pb-[var(--sab)] print:pb-0' : 'pb-[var(--sab)]'}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-[calc(0.5rem+var(--sat))] focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t('common.skipToContent')}
      </a>
      <Header />
      {user?.role === 'admin' && <SetupBanner />}
      <OfflineSync />
      <HandoutPresenter />
      <MapPresenter />
      <ContainerPresenter />
      <LetterPresenter />
      <QuestPresenter />
      <SaveRequestPresenter />
      <RollRequestPresenter />
      <InitiativePresenter />
      <TurnAlert />
      <NpcLinkPresenter />
      <LevelUpPresenter />
      <main id="main" className="mx-auto w-full max-w-[2200px] flex-1 py-6 pl-[calc(1rem+var(--sal))] pr-[calc(1rem+var(--sar))]">
        <Suspense fallback={<PageSpinner />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="border-t border-parchment-400/50 py-4 text-center text-xs text-parchment-700 dark:border-night-700 dark:text-parchment-500">
        {t('app.title')} {config?.version ? `v${config.version}` : ''} · {t('app.subtitle')}
      </footer>
    </div>
  );
}

/** Hinweis bei fehlender Verbindung – zwischengespeicherte Inhalte bleiben lesbar */
