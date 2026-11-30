import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Header } from './Header';
import { HandoutPresenter } from './handouts/HandoutPresenter';
import { MapPresenter } from './maps/MapPresenter';
import { useAuth } from '../context/AuthContext';

export function Layout() {
  const { t } = useTranslation();
  const { config } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t('common.skipToContent')}
      </a>
      <Header />
      <OfflineBanner />
      <HandoutPresenter />
      <MapPresenter />
      <main id="main" className="mx-auto w-full max-w-[2200px] flex-1 px-4 py-6">
        <Outlet />
      </main>
      <footer className="border-t border-parchment-400/50 py-4 text-center text-xs text-parchment-700 dark:border-night-700 dark:text-parchment-500">
        {t('app.title')} {config?.version ? `v${config.version}` : ''} · {t('app.subtitle')}
      </footer>
    </div>
  );
}

/** Hinweis bei fehlender Verbindung – zwischengespeicherte Inhalte bleiben lesbar */
function OfflineBanner() {
  const { t } = useTranslation();
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-amber-200 px-4 py-1.5 text-sm font-semibold text-amber-950 print:hidden dark:bg-amber-900 dark:text-amber-100">
      <WifiOff className="h-4 w-4" />
      {t('pwa.offline')}
    </div>
  );
}
