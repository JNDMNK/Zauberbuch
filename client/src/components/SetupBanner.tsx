import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Wand2 } from 'lucide-react';
import { api } from '../lib/api';

/** Hinweis für Admins, solange die Einrichtung nicht abgeschlossen ist */
export function SetupBanner() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  useEffect(() => {
    api.setupStatus().then((s) => setShow(!s.done), () => setShow(false));
  }, []);
  if (!show) return null;
  return (
    <div className="mx-auto mt-3 flex w-full max-w-[2200px] flex-wrap items-center gap-2 pl-[calc(1rem+var(--sal))] pr-[calc(1rem+var(--sar))]" data-testid="setup-banner">
      <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
        <Wand2 className="h-4 w-4" />
        <span className="min-w-0 flex-[1_1_14rem]">{t('setup.banner')}</span>
        <Link to="/setup" className="btn-primary !py-1" onClick={() => setShow(false)}>
          {t('setup.open')}
        </Link>
        <button type="button" className="btn-ghost !py-1" onClick={() => void api.setSetupDone(true).then(() => setShow(false))}>
          {t('setup.dismiss')}
        </button>
      </div>
    </div>
  );
}
