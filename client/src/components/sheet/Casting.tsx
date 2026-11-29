import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Brain, Sparkles, X } from 'lucide-react';
import { castSpell, concentrationDc, freeSlots, lowestFreeSlot, type SheetSpell } from '@zauberbuch/shared';
import type { SpellNameDto } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { useSheet } from './SheetContext';

/** Zauber wirken: Platz wählen (oder Ritual), verbraucht den Platz und setzt ggf. die Konzentration */
export function CastDialog({ spell, info, onClose }: { spell: SheetSpell; info: SpellNameDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, set } = useSheet();
  const free = freeSlots(sheet);
  const cantrip = spell.level === 0;
  const [concentration, setConcentration] = useState(info?.concentration ?? false);
  const [ritual, setRitual] = useState(false);
  const [slot, setSlot] = useState<number | null>(cantrip ? null : lowestFreeSlot(sheet, spell.level));
  const current = sheet.spellcasting.concentration;
  const useSlot = !cantrip && !ritual;
  const canCast = !useSlot || slot !== null;

  const cast = () => {
    const r = castSpell(sheet, { name: spell.name, slug: spell.slug, level: spell.level, slotLevel: useSlot ? slot : null, concentration });
    if ('error' in r) {
      toast.error(t(`cast.error.${r.error}`));
      return;
    }
    if (useSlot) set(['spellcasting', 'slots'], r.sheet.spellcasting.slots);
    if (concentration) set(['spellcasting', 'concentration'], r.sheet.spellcasting.concentration);
    const parts = [useSlot && slot ? t('cast.usedSlot', { level: slot }) : ritual ? t('cast.asRitual') : '', concentration ? t('cast.concentrating') : '', r.endedConcentration ? t('cast.endedOther', { name: r.endedConcentration }) : ''].filter(Boolean);
    toast.success(`${t('cast.done', { name: spell.name })}${parts.length ? ` – ${parts.join(' · ')}` : ''}`);
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={t('cast.title', { name: spell.name })} size="max-w-md">
      <div className="space-y-4">
        {!cantrip && (
          <fieldset>
            <legend className="label">{t('cast.slot')}</legend>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 10 - Math.max(1, spell.level) }, (_, i) => Math.max(1, spell.level) + i)
                .filter((l) => sheet.spellcasting.slots[l - 1].total > 0)
                .map((l) => (
                  <label key={l} className={`chip-check ${free[l - 1] === 0 ? 'opacity-50' : ''}`}>
                    <input type="radio" name="cast-slot" disabled={ritual || free[l - 1] === 0} checked={!ritual && slot === l} onChange={() => setSlot(l)} />
                    {t('cast.slotLevel', { level: l })}
                    <span className="text-xs opacity-75">({t('cast.free', { count: free[l - 1] })})</span>
                  </label>
                ))}
            </div>
            {lowestFreeSlot(sheet, spell.level) === null && !ritual && <p className="mt-2 text-sm font-semibold text-red-800 dark:text-red-300">{t('cast.noSlots')}</p>}
            {slot !== null && slot > spell.level && !ritual && <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('cast.upcast', { level: slot })}</p>}
          </fieldset>
        )}
        {info?.ritual && !cantrip && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={ritual} onChange={(e) => setRitual(e.target.checked)} />
            <span>
              {t('cast.ritual')}
              <span className="block text-xs opacity-75">{t('cast.ritualHint')}</span>
            </span>
          </label>
        )}
        <label className="chip-check chip-check-block">
          <input type="checkbox" checked={concentration} onChange={(e) => setConcentration(e.target.checked)} />
          <span>
            {t('cast.concentration')}
            <span className="block text-xs opacity-75">{info ? (info.concentration ? t('cast.concentrationKnown') : t('cast.concentrationNo')) : t('cast.concentrationUnknown')}</span>
          </span>
        </label>
        {concentration && current?.name && <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">{t('cast.replaces', { name: current.name })}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={!canCast} onClick={cast}>
            <Sparkles className="h-4 w-4" />
            {t('cast.cast')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Aktuelle Konzentration mit „Beenden“ (Zauber-Reiter und Hauptseite) */
export function ConcentrationBanner() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const c = sheet.spellcasting.concentration;
  if (!c?.name) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-600/50 bg-sky-50 px-3 py-2 text-sky-950 dark:border-sky-400/40 dark:bg-sky-950/60dark:text-sky-100">
      <Brain className="h-4 w-4 shrink-0" />
      <span className="font-semibold">{t('cast.concentratingOn', { name: c.name })}</span>
      <span className="flex-1 text-xs opacity-80">{t('cast.concentrationRule')}</span>
      {!readOnly && (
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs print:hidden" onClick={() => set(['spellcasting', 'concentration'], null)}>
          <X className="h-3.5 w-3.5" />
          {t('cast.end')}
        </button>
      )}
    </div>
  );
}

/**
 * Sinken die Lebenspunkte (inkl. temporärer) während der Konzentration, nennt die App den Rettungswurf; bei 0 LP
 * endet die Konzentration. Wartet kurz, bis die Eingabe abgeschlossen ist (z. B. „12“ statt „1“).
 */
export function ConcentrationWatch() {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, set, readOnly } = useSheet();
  const hp = sheet.combat.hpCurrent + (sheet.combat.hpTemp || 0);
  const conc = sheet.spellcasting.concentration?.name || null;
  const base = useRef({ hp, conc });
  useEffect(() => {
    if (conc !== base.current.conc) {
      base.current = { hp, conc };
      return;
    }
    const timer = window.setTimeout(() => {
      const lost = base.current.hp - hp;
      base.current = { hp, conc };
      if (readOnly || !conc || lost <= 0) return;
      if (sheet.combat.hpCurrent <= 0) {
        set(['spellcasting', 'concentration'], null);
        toast.show(t('cast.lostAtZero', { name: conc }));
      } else toast.show(t('cast.checkNeeded', { name: conc, dc: concentrationDc(lost), damage: lost }));
    }, 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hp, conc]);
  return null;
}
