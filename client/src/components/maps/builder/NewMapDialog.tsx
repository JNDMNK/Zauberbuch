import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices, Hammer, ImagePlus } from 'lucide-react';
import { FLOORS, emptyPlan, samplePlans, type Floor, type MapPlan } from '@zauberbuch/shared';
import { Modal } from '../../Modal';
import { Swatch } from './controls';
import { DungeonForm } from './DungeonForm';
import { renderPlan } from './paint';

const SIZES = [['small', 16, 12], ['medium', 24, 17], ['large', 36, 26], ['huge', 50, 36]] as const;
const GROUNDS: Floor[] = ['.', 'g', 'e', 'a', 'n', 's', 'h', 'u', 'o'];

/** „Neue Karte“: Bild hochladen, im Editor selbst bauen (leer oder von einem Beispiel aus) oder einen Dungeon auswürfeln */
export function NewMapDialog({ storyId, onClose, onUpload, onBuild }: { storyId: string; onClose: () => void; onUpload: () => void; /** base = Stand, der ohne Rückfrage wegfallen darf */ onBuild: (name: string, plan: MapPlan, base: MapPlan | null) => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<'start' | 'build' | 'dungeon'>('start');
  const [name, setName] = useState('');
  const [size, setSize] = useState(1);
  const [ground, setGround] = useState<Floor>('.');
  const samples = useMemo(() => (['tavern', 'crypt', 'pass'] as const).map((k) => [k, samplePlans[k]()] as const), []);
  const start = (plan: MapPlan, fallback: string) => onBuild(name.trim() || fallback, plan, plan);
  const card = 'flex min-h-[5.5rem] w-full items-center gap-4 rounded-xl border-2 border-parchment-400/60 p-4 text-left transition hover:border-parchment-700 hover:bg-parchment-200/60 dark:border-night-700 dark:hover:border-parchment-300 dark:hover:bg-night-700';
  if (step === 'dungeon')
    return (
      <Modal open onClose={onClose} title={t('maps.builder.dungeon.title')} size="max-w-xl">
        <DungeonForm storyId={storyId} sizes={SIZES} onBuild={(n, plan) => onBuild(n, plan, null)} />
      </Modal>
    );
  if (step === 'start')
    return (
      <Modal open onClose={onClose} title={t('maps.new')} size="max-w-xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" className={card} onClick={onUpload}>
            <ImagePlus className="h-8 w-8 shrink-0" />
            <span>
              <b className="block font-display">{t('maps.upload')}</b>
              {t('maps.builder.uploadHint')}
            </span>
          </button>
          <button type="button" className={card} onClick={() => setStep('build')}>
            <Hammer className="h-8 w-8 shrink-0" />
            <span>
              <b className="block font-display">{t('maps.builder.build')}</b>
              {t('maps.builder.buildHint')}
            </span>
          </button>
          <button type="button" className={`${card} sm:col-span-2`} onClick={() => setStep('dungeon')}>
            <Dices className="h-8 w-8 shrink-0" />
            <span>
              <b className="block font-display">{t('maps.builder.dungeon.title')}</b>
              {t('maps.builder.dungeon.hint')}
            </span>
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal open onClose={onClose} title={t('maps.builder.build')} size="max-w-xl">
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), start(emptyPlan(SIZES[size][1], SIZES[size][2], ground), t('maps.untitled')))}>
        <label className="block">
          <span className="label">{t('maps.builder.name')}</span>
          <input className="input" value={name} maxLength={100} placeholder={t('maps.builder.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        </label>
        <div role="radiogroup" aria-label={t('maps.builder.size')}>
          <span className="label">{t('maps.builder.size')}</span>
          <div className="flex flex-wrap gap-1.5">
            {SIZES.map(([k, w, h], n) => (
              <button key={k} type="button" role="radio" aria-checked={size === n} className={`${size === n ? 'chip-on' : 'chip-off'} min-h-11`} onClick={() => setSize(n)}>
                {t(`maps.builder.sizes.${k}`)}, {w} × {h}
              </button>
            ))}
          </div>
        </div>
        <div role="radiogroup" aria-label={t('maps.builder.ground')}>
          <span className="label">{t('maps.builder.ground')}</span>
          <div className="flex flex-wrap gap-1.5">
            {GROUNDS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={ground === f} className={`${ground === f ? 'chip-on' : 'chip-off'} min-h-11`} onClick={() => setGround(f)}>
                {t(`maps.builder.floors.${FLOORS[f].key}`)}
              </button>
            ))}
          </div>
        </div>
        <button type="submit" className="btn-primary min-h-11 w-full">
          {t('maps.builder.startEmpty')}
        </button>
        <div>
          <span className="label">{t('maps.builder.orSample')}</span>
          <div className="grid grid-cols-2 gap-3">
            {samples.map(([k, plan]) => (
              <button key={k} type="button" className="overflow-hidden rounded-lg border border-parchment-400/60 text-left hover:shadow-cardhover dark:border-night-700" onClick={() => start(plan, t(`maps.builder.samples.${k}`))}>
                <Swatch w={260} h={184} draw={(c) => { renderPlan(plan, c.width / plan.cols, c); c.style.width = '100%'; c.style.height = 'auto'; }} />
                <span className="block px-3 py-2 font-semibold">{t(`maps.builder.samples.${k}`)}</span>
              </button>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}
