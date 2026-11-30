import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudOff, WifiOff } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { pendingSheetIds, syncPendingSheets } from '../lib/offlineSheets';

/**
 * Hinweisleiste ohne Netz und Hochladen offline geänderter Bögen, sobald wieder Verbindung besteht
 * (auch wenn der Bogen gerade nicht offen ist).
 */
export function OfflineSync() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [online, setOnline] = useState(() => navigator.onLine);
  const [pending, setPending] = useState(() => pendingSheetIds().length);

  useEffect(() => {
    const sync = async () => {
      if (!navigator.onLine || !pendingSheetIds().length) return;
      const r = await syncPendingSheets();
      if (r.synced.length) toast.success(t('offline.synced', { count: r.synced.length, names: r.synced.join(', ') }));
      if (r.failed.length) toast.error(t('offline.syncFailed', { names: r.failed.join(', ') }));
    };
    const on = () => (setOnline(true), void sync());
    const off = () => setOnline(false);
    const changed = () => setPending(pendingSheetIds().length);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('zb-offline-sheets', changed);
    if (user) void sync();
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('zb-offline-sheets', changed);
    };
  }, [user, t, toast]);

  if (online && !pending) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-900 print:hidden dark:bg-amber-950 dark:text-amber-200">
      {online ? <CloudOff className="h-4 w-4 shrink-0" /> : <WifiOff className="h-4 w-4 shrink-0" />}
      {online ? t('offline.pendingBar', { count: pending }) : pending ? t('offline.barPending', { count: pending }) : t('offline.bar')}
    </div>
  );
}
