import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, RefreshCw, Tv, Unlink } from 'lucide-react';
import qrcode from 'qrcode-generator';
import type { DisplaySettingsDto, DisplayState } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';

/** Inhalt auf die Tisch-Anzeige (TV) schicken */
export function ShowOnDisplayButton({ storyId, state, className = 'btn-secondary !py-1' }: { storyId: string; state: DisplayState; className?: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <button
      type="button"
      className={className}
      title={t('display.showHint')}
      onClick={() =>
        void api.setDisplay(storyId, state).then(
          (r) => toast.success(r.path ? t('display.shown') : t('display.shownNoLink')),
          (err) => toast.error(errorMessage(t, err)),
        )
      }
    >
      <Tv className="h-4 w-4" />
      {t('display.show')}
    </button>
  );
}

function QrCode({ text }: { text: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="h-40 w-40 rounded bg-white" role="img" aria-label="QR">
      <path d={d} fill="#000" />
    </svg>
  );
}

/** Tisch-Anzeige verwalten: Link erzeugen/erneuern/widerrufen, QR-Code, im neuen Fenster öffnen, Wartebild */
export function DisplayPanelButton({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary !py-1" onClick={() => setOpen(true)} title={t('display.panelHint')}>
        <Tv className="h-4 w-4" />
        {t('display.panel')}
      </button>
      <DisplayPanelDialog storyId={storyId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Dialog der Tisch-Anzeige (auch aus Menüs heraus zu öffnen) */
export function DisplayPanelDialog({ storyId, open, onClose }: { storyId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [s, setS] = useState<DisplaySettingsDto | null>(null);
  const load = useCallback(() => {
    if (open) api.displaySettings(storyId).then(setS, (err) => toast.error(errorMessage(t, err)));
  }, [open, storyId, t, toast]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'display' && e.storyId === storyId, load);
  const run = (p: Promise<DisplaySettingsDto>) => void p.then(setS, (err) => toast.error(errorMessage(t, err)));
  const url = s?.path ? `${window.location.origin}${s.path}` : null;
  return (
    <>
      <Modal open={open} title={t('display.panel')} onClose={onClose}>
        <div className="space-y-4 text-sm">
          <p className="text-parchment-700 dark:text-parchment-400">{t('display.intro')}</p>
          {s && !url && (
            <button type="button" className="btn-primary" onClick={() => run(api.createDisplayLink(storyId))}>
              <Tv className="h-4 w-4" />
              {t('display.create')}
            </button>
          )}
          {s && url && (
            <div className="flex flex-wrap items-start gap-4">
              <QrCode text={url} />
              <div className="min-w-0 flex-1 space-y-2">
                <label className="block">
                  <span className="label">{t('display.link')}</span>
                  <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={t('display.link')} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary !py-1" onClick={() => void navigator.clipboard?.writeText(url).then(() => toast.success(t('display.copied')))}>
                    <Copy className="h-4 w-4" />
                    {t('display.copy')}
                  </button>
                  <button type="button" className="btn-secondary !py-1" onClick={() => window.open(url, 'zauberbuch-tisch', 'popup,width=1280,height=720')}>
                    <ExternalLink className="h-4 w-4" />
                    {t('display.openWindow')}
                  </button>
                  <button type="button" className="btn-ghost !py-1" onClick={() => window.confirm(t('display.renewConfirm')) && run(api.createDisplayLink(storyId))}>
                    <RefreshCw className="h-4 w-4" />
                    {t('display.renew')}
                  </button>
                  <button type="button" className="btn-ghost !py-1 text-red-700 dark:text-red-400" onClick={() => window.confirm(t('display.revokeConfirm')) && run(api.revokeDisplayLink(storyId))}>
                    <Unlink className="h-4 w-4" />
                    {t('display.revoke')}
                  </button>
                </div>
                <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('display.linkHint')}</p>
              </div>
            </div>
          )}
          {s && (
            <div className="flex flex-wrap items-center gap-2 border-t border-parchment-400/50 pt-3 dark:border-night-700">
              <span>
                {t('display.current')}: <strong>{t(`display.kinds.${s.state.kind}`)}</strong>
              </span>
              {s.state.kind !== 'idle' && (
                <button type="button" className="btn-ghost !py-1" onClick={() => run(api.setDisplay(storyId, { kind: 'idle' }))}>
                  {t('display.showIdle')}
                </button>
              )}
              <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('display.howTo')}</span>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
