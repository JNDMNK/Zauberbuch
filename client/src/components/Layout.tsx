import { Suspense, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { PageSpinner } from './ui';
import { preloadPages } from '../lib/lazyPage';
import { useTranslation } from 'react-i18next';
import { Header } from './Header';
import { HandoutPresenter } from './handouts/HandoutPresenter';
import { MapPresenter } from './maps/MapPresenter';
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
    <div className={`flex min-h-screen flex-col ${user ? 'pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0 print:pb-0' : ''}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t('common.skipToContent')}
      </a>
      <Header />
      {user?.role === 'admin' && <SetupBanner />}
      <OfflineSync />
      <HandoutPresenter />
      <MapPresenter />
      <QuestPresenter />
      <SaveRequestPresenter />
      <RollRequestPresenter />
      <InitiativePresenter />
      <TurnAlert />
      <NpcLinkPresenter />
      <LevelUpPresenter />
      <main id="main" className="mx-auto w-full max-w-[2200px] flex-1 px-4 py-6">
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
