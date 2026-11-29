import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { HandoutDto } from '@zauberbuch/shared';
import { Modal } from '../Modal';
import { Markdown } from '../Markdown';

/** Handout groß anzeigen: Bild (Klick = Originalgröße zum Verschieben) und Text */
export function HandoutViewer({ handout, onClose }: { handout: HandoutDto; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [zoom, setZoom] = useState(false);
  return (
    <Modal open onClose={onClose} title={handout.title} size="max-w-6xl">
      <div className="space-y-4">
        <p className="text-xs text-parchment-700 dark:text-parchment-400">
          {t('handouts.shownBy', { name: handout.createdBy ?? '—', date: new Date(handout.shownAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) })}
          {handout.recipients.length > 0 && ` · ${t('handouts.onlyFor', { names: handout.recipients.join(', ') })}`}
        </p>
        {handout.imageUrl && (
          <div className={`relative rounded-lg bg-black/5 dark:bg-black/30 ${zoom ? 'max-h-[80vh] overflow-auto' : 'flex justify-center'}`}>
            <button type="button" className="block w-full" onClick={() => setZoom((z) => !z)} title={t(zoom ? 'handouts.fit' : 'handouts.zoom')} aria-label={t(zoom ? 'handouts.fit' : 'handouts.zoom')}>
              <img src={handout.imageUrl} alt={handout.title} className={zoom ? 'max-w-none' : 'mx-auto max-h-[75vh] w-auto max-w-full object-contain'} />
            </button>
            <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white">{zoom ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}</span>
          </div>
        )}
        {handout.body.trim() && <Markdown className="handout-text text-lg">{handout.body}</Markdown>}
        <div className="flex justify-end">
          <button type="button" className="btn-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
