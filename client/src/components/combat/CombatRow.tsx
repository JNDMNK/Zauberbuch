import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Handshake, PawPrint, ScrollText, Shield, Skull, UserRound, VenetianMask } from 'lucide-react';
import type { CombatantDto } from '@zauberbuch/shared';
import { Face } from '../Face';
import { BAR_CLS, InitiativeBadge } from './CombatantCard';

/** so viele Zustände stehen mit Namen in der Zeile, weitere als Zahl */
const MAX_CONDITIONS = 2;

/** Schmale Zeile für alle, die gerade nicht am Zug sind (nur DM); Antippen klappt die ganze Karte auf */
export function CombatRow({ c, targeted, onOpen, onInitiative }: { c: CombatantDto; targeted: boolean; onOpen: () => void; /** Initiative in der Zeile eintragen (vor dem Start oder wenn sie noch fehlt) */ onInitiative?: (v: number | null) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (targeted) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [targeted]);
  const character = c.kind === 'character';
  const ally = c.kind === 'ally';
  const down = c.status === 'down';
  const defeated = down && c.kind === 'monster';
  const Icon = c.companion ? PawPrint : ally ? Handshake : character ? UserRound : Skull;
  const more = c.conditions.length - MAX_CONDITIONS;
  return (
    <article
      ref={ref}
      aria-label={c.name}
      className={`parchment flex items-center scroll-mb-32 scroll-mt-32 !rounded-lg border-l-4 md:scroll-mb-4 ${ally ? '!border-l-sky-600 dark:!border-l-sky-400' : character ? '!border-l-emerald-600 dark:!border-l-emerald-500' : '!border-l-red-800 dark:!border-l-red-500'} ${targeted ? 'outline-dashed outline-[3px] outline-offset-2 outline-amber-500' : ''} ${defeated ? 'opacity-60' : ''}`}
    >
      {onInitiative && (
        <span className="shrink-0 pl-2">
          <InitiativeBadge small manage value={c.initiative} onChange={onInitiative} />
        </span>
      )}
      <button type="button" className="flex min-h-[2.75rem] min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 text-left text-sm" onClick={onOpen} aria-expanded={false} title={t('combat.row.open')}>
        {!onInitiative && (
          <span className="w-6 shrink-0 text-center font-display font-bold tabular-nums" title={t('combat.initiative')}>
            {c.initiative ?? '–'}
          </span>
        )}
        <Icon className={`h-4 w-4 shrink-0 ${ally ? 'text-sky-800 dark:text-sky-300' : character ? 'text-emerald-800 dark:text-emerald-400' : 'text-red-800 dark:text-red-400'}`} aria-label={t(ally ? 'combat.ally' : character ? 'combat.player' : 'combat.monster')} />
        {c.portraitUrl && <Face src={c.portraitUrl} className="h-7 w-7" />}
        <span className="flex min-w-0 flex-1 items-center gap-1.5 font-display font-bold">
          <span className={`truncate ${defeated ? 'line-through' : ''}`}>{c.name}</span>
          {c.hidden && <VenetianMask className="h-4 w-4 shrink-0 text-violet-800 dark:text-violet-300" aria-label={t('combat.hidden.badge')} />}
          {c.plan && <ScrollText className="h-4 w-4 shrink-0 text-sky-800 dark:text-sky-300" aria-label={t('combat.row.planned')} />}
        </span>
        {c.hpCurrent !== null && c.hpMax !== null && (
          <>
            <span className="h-2 w-9 shrink-0 overflow-hidden rounded-full bg-parchment-200 sm:w-16 dark:bg-night-700" role="meter" aria-valuemin={0} aria-valuemax={c.hpMax} aria-valuenow={c.hpCurrent} aria-label={t('combat.hp')}>
              <span className={`block h-full rounded-full ${BAR_CLS[c.status]}`} style={{ width: `${c.hpMax > 0 ? Math.max(0, Math.min(100, (c.hpCurrent / c.hpMax) * 100)) : 0}%` }} />
            </span>
            <span className={`min-w-[3rem] shrink-0 text-right tabular-nums ${down ? 'font-semibold text-red-800 dark:text-red-300' : ''}`}>
              {c.hpCurrent}/{c.hpMax}
              {c.hpTemp ? <span className="text-sky-700 dark:text-sky-300"> +{c.hpTemp}</span> : null}
            </span>
          </>
        )}
        <span className="inline-flex w-9 shrink-0 items-center justify-end gap-0.5 tabular-nums text-parchment-700 dark:text-parchment-400" title={t('combat.ac')}>
          <Shield className="h-3.5 w-3.5" aria-label={t('combat.acShort')} />
          {/\d+/.exec(c.ac ?? '')?.[0] ?? '?'}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
        {(c.conditions.length > 0 || (down && !defeated)) && (
          <span className={`flex w-full flex-wrap gap-1 ${onInitiative ? 'pl-[1.6rem]' : 'pl-[3.1rem]'}`}>
            {down && !defeated && <span className="badge bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200">{t('combat.status.unconscious')}</span>}
            {c.conditions.slice(0, MAX_CONDITIONS).map((x) => (
              <span key={x} className={`badge ${x === 'concentrating' ? 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' : 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200'}`}>
                {t(`combat.conditions.${x}`)}
              </span>
            ))}
            {more > 0 && <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">+{more}</span>}
          </span>
        )}
      </button>
    </article>
  );
}
