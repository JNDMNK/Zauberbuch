import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Swords, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw, type LiveEvent } from '../../hooks/useLiveEvents';

type TurnEvent = Extract<LiveEvent, { type: 'turn' }>;

const vibrate = (pattern: number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* nicht unterstützt */
  }
};

/**
 * Initiative-Ansage für Spieler: Ist der eigene Charakter am Zug, erscheint ein großer Hinweis und das Handy vibriert;
 * ist er als Nächstes dran, ein kleiner Hinweis zum Vorbereiten.
 */
export function TurnAlert() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [alert, setAlert] = useState<{ kind: 'now' | 'next'; e: TurnEvent } | null>(null);
  useLiveEventRaw((e) => {
      if (e.type !== 'turn' || !user) return;
      const ev = e;
      if (ev.userId === user.id) {
        setAlert({ kind: 'now', e: ev });
        vibrate([200, 100, 200]);
      } else if (ev.nextUserId === user.id) {
        setAlert({ kind: 'next', e: ev });
        vibrate([80]);
      } else setAlert((a) => (a && a.e.encounterId === ev.encounterId ? null : a));
  });
  useEffect(() => {
    if (!alert) return;
    const id = window.setTimeout(() => setAlert(null), alert.kind === 'now' ? 20_000 : 8_000);
    return () => window.clearTimeout(id);
  }, [alert]);
  if (!alert) return null;
  const now = alert.kind === 'now';
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex justify-center px-4" role="status" aria-live="assertive">
      <div
        className={`pointer-events-auto flex max-w-lg items-center gap-3 rounded-2xl border-2 px-4 py-3 shadow-2xl ${now ? 'border-red-700 bg-red-800 text-white ring-4 ring-red-400/50' : 'border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-50'}`}
        data-testid={now ? 'turn-alert-now' : 'turn-alert-next'}
      >
        <Swords className={now ? 'h-8 w-8' : 'h-5 w-5'} />
        <div className="min-w-0 flex-1">
          <p className={`font-display font-bold ${now ? 'text-2xl' : 'text-base'}`}>{now ? t('turnAlert.now', { name: alert.e.name }) : t('turnAlert.next', { name: alert.e.nextName ?? '' })}</p>
          <p className="text-sm opacity-90">
            {now && alert.e.nextName ? t('turnAlert.after', { name: alert.e.nextName }) : t('turnAlert.current', { name: alert.e.name, round: alert.e.round })}
          </p>
        </div>
        <Link to={`/combat/${alert.e.encounterId}`} className={`rounded-lg px-2 py-1 text-sm font-semibold underline ${now ? 'text-white' : ''}`} onClick={() => setAlert(null)}>
          {t('turnAlert.open')}
        </Link>
        <button type="button" className="rounded-full p-1 hover:bg-black/10" onClick={() => setAlert(null)} aria-label={t('common.close')}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
