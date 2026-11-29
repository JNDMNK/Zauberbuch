import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, Download, Send, Smartphone } from 'lucide-react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { canInstall, disablePush, enablePush, iosInstallHint, isStandalone, onInstallChange, promptInstall, pushState, type PushState } from '../lib/pwa';
import { useToast } from '../context/ToastContext';
import { Spinner } from './ui';

/** Konto → App & Benachrichtigungen: installieren, Push auf diesem Gerät ein/aus, Testnachricht */
export function PushSettings() {
  const { t } = useTranslation();
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [devices, setDevices] = useState(0);
  const [busy, setBusy] = useState(false);
  const [installable, setInstallable] = useState(canInstall());
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), []);
  const refresh = () => {
    void pushState().then(setState);
    api.pushKey().then((r) => setDevices(r.devices), () => undefined);
  };
  useEffect(refresh, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof Error && err.message === 'push_unavailable' ? t('pwa.unavailable') : errorMessage(t, err));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <section className="parchment space-y-3 p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Smartphone className="h-5 w-5" />
        {t('pwa.title')}
      </h2>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('pwa.hint')}</p>

      {isStandalone() ? (
        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t('pwa.installed')}</p>
      ) : installable ? (
        <button type="button" className="btn-secondary" onClick={() => void promptInstall()}>
          <Download className="h-4 w-4" />
          {t('pwa.install')}
        </button>
      ) : iosInstallHint() ? (
        <p className="text-sm">{t('pwa.iosHint')}</p>
      ) : (
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('pwa.installMenu')}</p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-parchment-300/70 pt-3 dark:border-night-700">
        <BellRing className="h-5 w-5" />
        <span className="flex-1 font-semibold">{t('pwa.push')}</span>
        {state === null ? (
          <Spinner className="h-4 w-4" />
        ) : state === 'on' ? (
          <>
            <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => run(async () => void (await api.pushTest()).sent)}>
              <Send className="h-4 w-4" />
              {t('pwa.test')}
            </button>
            <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy} onClick={() => run(async () => void (await disablePush()))}>
              {t('pwa.disable')}
            </button>
          </>
        ) : state === 'off' ? (
          <button type="button" className="btn-primary !py-1 text-sm" disabled={busy} onClick={() => run(async () => { const s = await enablePush(); if (s === 'on') toast.success(t('pwa.enabled')); })}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('pwa.enable')}
          </button>
        ) : null}
      </div>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">
        {t(`pwa.state.${state ?? 'off'}`)}
        {devices > 0 && ` ${t('pwa.devices', { count: devices })}`}
      </p>
    </section>
  );
}
