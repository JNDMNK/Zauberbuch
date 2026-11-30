import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogOut, Monitor, MonitorSmartphone, Smartphone } from 'lucide-react';
import type { AuthSessionDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from './ConfirmDialog';
import { Spinner } from './ui';

/** Konto → Angemeldete Geräte: wo bin ich angemeldet; einzelne Geräte oder überall sonst abmelden */
export function SessionSettings() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<AuthSessionDto[] | null>(null);
  const [confirm, setConfirm] = useState<AuthSessionDto | 'others' | null>(null);
  const load = useCallback(() => {
    api.authSessions().then((r) => setList(r.sessions), () => setList([]));
  }, []);
  useEffect(load, [load]);

  const ago = (iso: string) => {
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 6) return t('sessions.justNow');
    const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    if (min < 60) return rtf.format(-min, 'minute');
    if (min < 48 * 60) return rtf.format(-Math.round(min / 60), 'hour');
    return rtf.format(-Math.round(min / 1440), 'day');
  };
  const others = list?.filter((s) => !s.current).length ?? 0;
  return (
    <section className="parchment space-y-3 p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <MonitorSmartphone className="h-5 w-5" />
        {t('sessions.title')}
      </h2>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('sessions.hint')}</p>
      {list === null ? (
        <Spinner />
      ) : (
        <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
          {list.map((s) => {
            const Icon = s.mobile ? Smartphone : Monitor;
            return (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <Icon className="h-6 w-6 shrink-0 text-parchment-700 dark:text-parchment-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {[s.browser, s.os].filter(Boolean).join(t('sessions.on')) || t('sessions.unknown')}
                    {s.current && <span className="badge ml-2 bg-emerald-100 align-middle text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{t('sessions.current')}</span>}
                  </p>
                  <p className="text-xs text-parchment-700 dark:text-parchment-400">
                    {t('sessions.lastSeen', { when: s.current ? t('sessions.now') : ago(s.lastSeenAt) })} · {t('sessions.since', { date: new Date(s.createdAt).toLocaleDateString(i18n.language, { dateStyle: 'medium' }) })}
                    {s.ip && ` · ${s.ip}`}
                  </p>
                </div>
                <button type="button" className="btn-ghost !px-2 text-red-700 dark:text-red-400" onClick={() => setConfirm(s)} aria-label={`${t('sessions.signOut')}: ${[s.browser, s.os].filter(Boolean).join(' ')}`}>
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('sessions.signOut')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {others > 0 && (
        <button type="button" className="btn-secondary" onClick={() => setConfirm('others')}>
          <LogOut className="h-4 w-4" />
          {t('sessions.signOutOthers', { count: others })}
        </button>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'others' ? t('sessions.othersTitle') : confirm?.current ? t('sessions.selfTitle') : t('sessions.oneTitle')}
        message={confirm === 'others' ? t('sessions.othersText', { count: others }) : confirm?.current ? t('sessions.selfText') : t('sessions.oneText')}
        confirmLabel={t('sessions.signOut')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          if (!c) return;
          try {
            if (c === 'others') {
              const r = await api.revokeOtherSessions();
              toast.success(t('sessions.othersDone', { count: r.ended }));
            } else {
              await api.revokeSession(c.id);
              if (c.current) return void window.location.assign('/login');
              toast.success(t('sessions.oneDone'));
            }
            load();
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
        }}
      />
    </section>
  );
}
