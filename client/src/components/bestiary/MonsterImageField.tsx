import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ImagePlus, Trash2 } from 'lucide-react';
import { resizeImage } from '../sheet/ImageField';

/** Bild eines Monsters wählen; src = Data-URL oder Adresse des gespeicherten Bilds */
export function MonsterImageField({ src, onChange }: { src: string | null; onChange: (image: string | null) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setError(false);
      onChange(await resizeImage(file, 900));
    } catch {
      setError(true);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-4">
      {src ? (
        <img src={src} alt={t('bestiary.image')} className="h-24 w-24 rounded-full border-2 border-red-700 bg-red-800 object-cover" data-testid="monster-image" />
      ) : (
        <span className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-parchment-400 text-parchment-700 dark:border-night-700 dark:text-parchment-400" aria-hidden="true">
          <ImagePlus className="h-8 w-8" />
        </span>
      )}
      <div className="min-w-[12rem] flex-1 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => input.current?.click()}>
            <ImagePlus className="h-4 w-4" />
            {t(src ? 'bestiary.imageChange' : 'bestiary.imageChoose')}
          </button>
          {src && (
            <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={() => onChange(null)}>
              <Trash2 className="h-4 w-4" />
              {t('bestiary.imageRemove')}
            </button>
          )}
        </div>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('bestiary.imageHint')}</p>
        {error && <p className="text-sm text-red-700 dark:text-red-400">{t('sheet.imageError')}</p>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => void onFile(e)} tabIndex={-1} aria-label={t('bestiary.imageChoose')} />
    </div>
  );
}
