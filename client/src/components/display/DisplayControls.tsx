import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Dices, ExternalLink, ImageIcon, RefreshCw, Tv, Unlink, X, BarChart3 } from 'lucide-react';
import qrcode from 'qrcode-generator';
import type { DisplaySettingsDto, DisplayState } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { resizeImage } from '../sheet/ImageField';
import { AmbienceEditor } from './Ambience';

/** Inhalt auf die Tisch-Anzeige (TV) schicken */
export function ShowOnDisplayButton({ storyId, state, dark = false, className = 'btn-secondary !py-1', labelClass }: { storyId: string; state: DisplayState; /** Karte liegt noch ganz im Nebel */ dark?: boolean; className?: string; /** z. B. am Handy nur das Symbol */ labelClass?: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  return (
    <button
      type="button"
      className={className}
      title={t('display.showHint')}
      aria-label={t('display.show')}
      onClick={() =>
        void api.setDisplay(storyId, state).then(
          (r) => (r.path && dark ? toast.show(t('display.shownDark')) : toast.success(r.path ? t('display.shown') : t('display.shownNoLink'))),
          (err) => toast.error(errorMessage(t, err)),
        )
      }
    >
      <Tv className="h-4 w-4" />
      <span className={labelClass}>{t('display.show')}</span>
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
              {s.state.kind !== 'stats' && (
                <button type="button" className="btn-ghost !py-1" onClick={() => run(api.setDisplay(storyId, { kind: 'stats' }))}>
                  <BarChart3 className="h-4 w-4" />
                  {t('display.showStats')}
                </button>
              )}
              <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('display.howTo')}</span>
            </div>
          )}
          {s && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.rolls} onChange={(e) => run(api.setDisplayRolls(storyId, e.target.checked))} />
              <Dices className="h-4 w-4" />
              {t('display.rolls')}
              <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('display.rollsHint')}</span>
            </label>
          )}
          {s && <SceneEditor storyId={storyId} current={s.state.kind === 'scene' ? s.state : null} onShown={setS} />}
          {s && <AmbienceEditor storyId={storyId} ambience={s.ambience} onChange={setS} />}
        </div>
      </Modal>
    </>
  );
}

/** Stimmungsbild für die Anzeige: Bild, Titel, Untertitel (z. B. „Die Taverne zum Grünen Drachen“ oder „Pause – 10 Minuten“) */
function SceneEditor({ storyId, current, onShown }: { storyId: string; current: Extract<DisplayState, { kind: 'scene' }> | null; onShown: (s: DisplaySettingsDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [imageUrl, setImageUrl] = useState<string | null>(current?.imageUrl ?? null);
  const [title, setTitle] = useState(current?.title ?? '');
  const [subtitle, setSubtitle] = useState(current?.subtitle ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <section className="space-y-2 border-t border-parchment-400/50 pt-3 dark:border-night-700">
      <h3 className="sheet-label flex items-center gap-1.5">
        <ImageIcon className="h-4 w-4" />
        {t('display.scene.title')}
      </h3>
      <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('display.scene.hint')}</p>
      <div className="flex flex-wrap items-start gap-3">
        <div className="relative h-24 w-40 shrink-0 overflow-hidden rounded border border-parchment-400/60 bg-parchment-100 dark:border-night-700 dark:bg-night-900">
          {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="m-auto mt-8 h-8 w-8 opacity-30" />}
          {imageUrl && (
            <button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white" onClick={() => setImageUrl(null)} aria-label={t('display.scene.removeImage')}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="min-w-[12rem] flex-1 space-y-2">
          <label className="btn-secondary !py-1 cursor-pointer">
            <ImageIcon className="h-4 w-4" />
            {t('display.scene.pickImage')}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setBusy(true);
                try {
                  setImageUrl((await api.uploadDmNoteImage(storyId, await resizeImage(file, 2400))).url);
                } catch (err) {
                  toast.error(errorMessage(t, err));
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={t('display.scene.titlePlaceholder')} aria-label={t('display.scene.titleLabel')} />
          <input className="input" value={subtitle} maxLength={300} onChange={(e) => setSubtitle(e.target.value)} placeholder={t('display.scene.subtitlePlaceholder')} aria-label={t('display.scene.subtitleLabel')} />
        </div>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary !py-1"
          disabled={busy || (!imageUrl && !title.trim())}
          onClick={() => void api.setDisplay(storyId, { kind: 'scene', imageUrl, title: title.trim(), subtitle: subtitle.trim() }).then((r) => (onShown(r), toast.success(t('display.shown'))), (err) => toast.error(errorMessage(t, err)))}
        >
          <Tv className="h-4 w-4" />
          {t('display.scene.show')}
        </button>
      </div>
    </section>
  );
}
