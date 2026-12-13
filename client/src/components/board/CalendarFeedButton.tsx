import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/**
 * Kalender-Abo (iCal) der Spielabende: geheimer Link je Benutzer und Geschichte für Google-, Apple- oder
 * Outlook-Kalender. Feste Spielabende, abgesagte Termine und festgelegte Terminabstimmungen erscheinen automatisch.
 */
export function CalendarFeedButton({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const url = path ? `${window.location.origin}${path}` : '';
  const run = async (fn: () => Promise<{ path: string | null }>, done?: string) => {
    setBusy(true);
    try {
      setPath((await fn()).path);
      if (done) toast.success(done);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const show = () => {
    setOpen(true);
    void run(() => api.calendarFeed(storyId));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('calendarFeed.copied'));
    } catch {
      toast.error(t('calendarFeed.copyFailed'));
    }
  };
  return (
    <>
      <button type="button" className="btn-ghost shrink-0 !py-1 text-sm" onClick={show} aria-label={t('calendarFeed.button')} title={t('calendarFeed.button')}>
        <CalendarPlus className="h-4 w-4" />
        <span className="hidden sm:inline">{t('calendarFeed.button')}</span>
      </button>
      {createPortal(
      <Modal open={open} title={t('calendarFeed.title')} onClose={() => setOpen(false)} size="max-w-lg">
        <div className="space-y-3 text-sm">
          <p>{t('calendarFeed.intro')}</p>
          {path === undefined ? (
            <Spinner />
          ) : path ? (
            <>
              <div className="flex gap-2">
                <input className="input flex-1 font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t('calendarFeed.link')} data-testid="calendar-feed-url" />
                <button type="button" className="btn-secondary" onClick={() => void copy()}>
                  <Copy className="h-4 w-4" />
                  {t('calendarFeed.copy')}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <a className="btn-primary" href={url.replace(/^https?:/, 'webcal:')}>
                  <CalendarPlus className="h-4 w-4" />
                  {t('calendarFeed.openApp')}
                </a>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run(() => api.createCalendarFeed(storyId), t('calendarFeed.renewed'))}>
                  <RefreshCw className="h-4 w-4" />
                  {t('calendarFeed.renew')}
                </button>
                <button type="button" className="btn-ghost text-red-700 dark:text-red-400" disabled={busy} onClick={() => void run(() => api.deleteCalendarFeed(storyId), t('calendarFeed.deleted'))}>
                  <Trash2 className="h-4 w-4" />
                  {t('calendarFeed.delete')}
                </button>
              </div>
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('calendarFeed.secret')}</p>
            </>
          ) : (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(() => api.createCalendarFeed(storyId))}>
              <CalendarPlus className="h-4 w-4" />
              {t('calendarFeed.create')}
            </button>
          )}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('calendarFeed.howto')}</p>
        </div>
      </Modal>,
        document.body,
      )}
    </>
  );
}
