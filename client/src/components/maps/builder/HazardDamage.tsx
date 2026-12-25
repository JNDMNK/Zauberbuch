import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HAZARDS, normalizeHazardDice, type HazardKind, type Locale } from '@zauberbuch/shared';
import { formatDice } from '../../../lib/damage';

/** Schaden von Lava bzw. Säure auf dieser Karte; leer = Vorgabe, 0 = aus */
export function HazardDamage({ kind, value, onSet }: { kind: HazardKind; value: string; onSet: (dice: string) => void }) {
  const { t, i18n } = useTranslation();
  const show = (d: string) => formatDice(d, i18n.language as Locale, t);
  const [text, setText] = useState(show(value));
  const dice = text.trim() ? normalizeHazardDice(text) : HAZARDS[kind].dice;
  const done = () => {
    if (!dice) return;
    setText(show(dice));
    if (dice !== value) onSet(dice);
  };
  return (
    <label className="flex shrink-0 flex-wrap items-center gap-2 pb-1 text-sm">
      {t(`maps.builder.hazardDamage.${kind}`)}
      <input
        className="input h-11 !w-28"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        aria-invalid={!dice}
        aria-describedby="hazard-hint"
      />
      <span id="hazard-hint" className={`text-xs ${dice ? '' : 'text-red-800 dark:text-red-300'}`}>
        {t(dice ? 'maps.builder.hazardDamage.off' : 'maps.builder.hazardDamage.invalid')}
      </span>
    </label>
  );
}
