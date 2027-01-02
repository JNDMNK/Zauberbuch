import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Dices } from 'lucide-react';

/** Eingabe eines selbst gewürfelten Werts; null = leer oder außerhalb des Bereichs */
export function parseOwn(value: string, min = -20, max = 999): number | null {
  const n = /^-?\d+$/.test(value.trim()) ? Number(value) : null;
  return n !== null && n >= min && n <= max ? n : null;
}
const clean = (v: string) => v.replace(/[^\d-]/g, '').slice(0, 3);

/** Selbst gewürfelten Wert eintragen und gleich abschicken */
export function EnterOwn({ onEnter, busy = false, size = 'sm', label, min = -20, max = 99 }: { onEnter: (total: number) => void; busy?: boolean; size?: 'sm' | 'md'; label?: string; min?: number; max?: number }) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const n = parseOwn(value, min, max);
  const small = size === 'sm';
  const title = label ?? t('rolls.ownLabel');
  const enter = () => {
    if (n === null || busy) return;
    onEnter(n);
    setValue('');
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        className={`input text-center ${small ? '!w-14 !px-1 !py-0.5 text-xs' : '!w-16 !py-1'}`}
        inputMode={min < 0 ? 'text' : 'numeric'}
        value={value}
        onChange={(e) => setValue(clean(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          // nicht zugleich das Formular oder den Würfelbecher dahinter auslösen
          e.preventDefault();
          e.stopPropagation();
          enter();
        }}
        placeholder={min === 1 ? `1–${max}` : t('rolls.own')}
        aria-label={title}
        aria-invalid={value !== '' && value !== '-' && n === null}
        title={title}
      />
      <button type="button" className={`btn-secondary ${small ? '!px-1.5 !py-0.5' : '!px-2 !py-1'}`} disabled={busy || n === null} onClick={enter} aria-label={`${t('rolls.enter')}${label ? `: ${label}` : ''}`} title={t('rolls.enter')}>
        <Check className={small ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
    </span>
  );
}

/** „Würfeln“ oder selbst gewürfelten Wert eintragen – für alle Wurf-Aufforderungen */
export function RollOrEnter({ onRoll, busy, size = 'sm', rollLabel, ...own }: { onRoll: (total?: number) => void; busy: boolean; size?: 'sm' | 'md'; rollLabel?: string; label?: string; min?: number; max?: number }) {
  const { t } = useTranslation();
  const small = size === 'sm';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" className={`btn-primary ${small ? '!px-2 !py-0.5 text-xs' : '!py-1'}`} disabled={busy} onClick={() => onRoll()}>
        <Dices className={small ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        {rollLabel ?? t('saves.roll')}
      </button>
      <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('rolls.or')}</span>
      <EnterOwn onEnter={onRoll} busy={busy} size={size} {...own} />
    </span>
  );
}

/** Freiwilliges Feld in einem Dialog: bleibt es leer, würfelt die App */
export function OwnField({ label, value, onChange, min = -20, max = 999 }: { label: string; value: string; onChange: (v: string) => void; min?: number; max?: number }) {
  const { t } = useTranslation();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="min-w-0 flex-1">{label}</span>
      <input
        className={`input !w-20 shrink-0 !py-1 text-center ${value !== '' && parseOwn(value, min, max) === null ? 'input-error' : ''}`}
        inputMode={min < 0 ? 'text' : 'numeric'}
        value={value}
        onChange={(e) => onChange(clean(e.target.value))}
        placeholder={min === 1 ? `1–${max}` : t('rolls.own')}
      />
    </label>
  );
}
/** leer oder gültig */
export const ownOk = (value: string, min?: number, max?: number) => value === '' || parseOwn(value, min, max) !== null;

const PREF = 'zb-monster-rolls-own';
/** DM würfelt für Monster mit echten Würfeln (Einstellung dieses Geräts) */
export const ownMonsterRolls = () => {
  try {
    return localStorage.getItem(PREF) === '1';
  } catch {
    return false;
  }
};
export const setOwnMonsterRolls = (on: boolean) => {
  try {
    localStorage.setItem(PREF, on ? '1' : '0');
  } catch {
    /* egal */
  }
};
