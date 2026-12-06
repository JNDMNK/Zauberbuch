import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, BookmarkCheck, Maximize2, Minus, Plus } from 'lucide-react';
import type { HandoutDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Markdown } from '../Markdown';

const STEPS = [1, 1.5, 2, 3, 4];

/** Handout groß anzeigen: Bild mit Zoom (Knöpfe, Doppeltipp, zwei Finger), wischen zum Verschieben; Text; Merken */
export function HandoutViewer({ handout, onClose, onChange }: { handout: HandoutDto; onClose: () => void; onChange?: (h: HandoutDto) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [zoom, setZoom] = useState(1);
  const [pinned, setPinned] = useState(!!handout.pinned);
  const box = useRef<HTMLDivElement>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  // zwei Finger: Abstand → Zoom (1×–4×)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch.current = { d: dist(e), z: zoomRef.current };
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch.current) return;
      e.preventDefault();
      setZoom(Math.max(1, Math.min(4, pinch.current.z * (dist(e) / pinch.current.d))));
    };
    const end = () => (pinch.current = null);
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    return () => (el.removeEventListener('touchstart', start), el.removeEventListener('touchmove', move), el.removeEventListener('touchend', end));
  }, []);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const step = (dir: 1 | -1) => setZoom((z) => (dir > 0 ? (STEPS.find((s) => s > z + 0.01) ?? 4) : ([...STEPS].reverse().find((s) => s < z - 0.01) ?? 1)));
  const togglePin = async () => {
    try {
      const r = await api.pinHandout(handout.id, !pinned);
      setPinned(!!r.handout.pinned);
      onChange?.(r.handout);
      toast.success(t(r.handout.pinned ? 'handouts.pinned' : 'handouts.unpinned'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  return (
    <Modal open onClose={onClose} title={handout.title} size="max-w-6xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-xs text-parchment-700 dark:text-parchment-400">
            {t('handouts.shownBy', { name: handout.createdBy ?? '—', date: new Date(handout.shownAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) })}
            {handout.recipients.length > 0 && ` · ${t('handouts.onlyFor', { names: handout.recipients.join(', ') })}`}
          </p>
          <button type="button" className={`btn-secondary !py-1 ${pinned ? '!border-amber-500 !text-amber-800 dark:!text-amber-300' : ''}`} onClick={() => void togglePin()} aria-pressed={pinned}>
            {pinned ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            {t(pinned ? 'handouts.isPinned' : 'handouts.pin')}
          </button>
        </div>
        {handout.imageUrl && (
          <div className="relative">
            <div ref={box} className="max-h-[75vh] overflow-auto rounded-lg bg-black/5 dark:bg-black/30" style={{ touchAction: zoom > 1 ? 'pan-x pan-y' : 'pan-y' }} data-testid="handout-image">
              <img
                src={handout.imageUrl}
                alt={handout.title}
                className={zoom > 1 ? 'max-w-none' : 'mx-auto max-h-[75vh] w-auto max-w-full object-contain'}
                style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined}
                onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
                draggable={false}
              />
            </div>
            <div className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/60 p-1 text-white">
              <button type="button" className="rounded-full p-1 hover:bg-white/20" onClick={() => step(-1)} disabled={zoom <= 1} aria-label={t('handouts.zoomOut')}>
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-10 text-center text-xs tabular-nums" data-testid="handout-zoom">{Math.round(zoom * 100)} %</span>
              <button type="button" className="rounded-full p-1 hover:bg-white/20" onClick={() => step(1)} disabled={zoom >= 4} aria-label={t('handouts.zoomIn')}>
                <Plus className="h-4 w-4" />
              </button>
              {zoom > 1 && (
                <button type="button" className="rounded-full p-1 hover:bg-white/20" onClick={() => setZoom(1)} aria-label={t('handouts.fit')}>
                  <Maximize2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
        {handout.body.trim() && <Markdown className="handout-text text-lg">{handout.body}</Markdown>}
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('handouts.zoomHint')}</p>
        <div className="flex justify-end">
          <button type="button" className="btn-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
