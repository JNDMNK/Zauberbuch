import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Dices, EyeOff, X } from 'lucide-react';
import type { RollResult } from '../../lib/monsterRolls';

export interface RollCard {
  id: string;
  monster: string;
  label: string;
  result: RollResult;
  attack: boolean;
  public: boolean;
  /** Ziel zum Zeitpunkt des Wurfs (für Treffer gegen RK) */
  target?: { id: string; name: string; ac: number | null } | null;
  /** Schaden wurde schon angewendet */
  applied?: string;
}

/** Ziel für Angriff/Schaden: gewählter Teilnehmer in der Kampfhilfe */
export type RollTarget = { id: string; name: string; ac: number | null } | null;

/** Ergebnisse von Monsterwürfen: gut sichtbare Karten, die bleiben, bis der DM sie schließt */
export function RollResults({ list, onClose, onCloseAll, target, onApply }: { list: RollCard[]; onClose: (id: string) => void; onCloseAll: () => void; target?: RollTarget; onApply?: (card: RollCard, target: NonNullable<RollTarget>, amount: number) => void }) {
  const { t } = useTranslation();
  if (list.length === 0) return null;
  return createPortal(
    <div className="fixed right-[calc(0.75rem+var(--sar))] top-[calc(5rem+var(--sat))] z-[60] flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 print:hidden" role="region" aria-label={t('monsterRoll.results')} aria-live="assertive">
      {list.length > 1 && (
        <button type="button" className="btn-secondary self-end !py-1 text-xs shadow" onClick={onCloseAll}>
          <X className="h-3.5 w-3.5" />
          {t('monsterRoll.closeAll')}
        </button>
      )}
      {list.map((c) => {
        const nat = c.attack ? c.result.dice.find((d) => d.sides === 20)?.value : undefined;
        const tone = nat === 20 ? 'border-emerald-600 ring-2 ring-emerald-500/60' : nat === 1 ? 'border-red-700 ring-2 ring-red-600/60' : 'border-[#922610]/70';
        return (
          <div key={c.id} className={`parchment relative border-2 p-3 shadow-xl ${tone} bg-parchment-50 dark:bg-night-800`}>
            <button type="button" className="btn-icon absolute right-1.5 top-1.5 h-7 w-7" onClick={() => onClose(c.id)} aria-label={t('common.close')} title={t('common.close')}>
              <X className="h-4 w-4" />
            </button>
            <p className="flex items-center gap-1.5 pr-8 text-sm font-semibold">
              <Dices className="h-4 w-4 shrink-0" />
              <span className="truncate">{c.monster}</span>
            </p>
            <p className="truncate pr-6 text-xs text-parchment-700 dark:text-parchment-400">{c.label}</p>
            <p className="mt-1 flex items-baseline gap-3">
              <span className="font-display text-5xl font-bold tabular-nums">{c.result.total}</span>
              <span className="text-sm text-parchment-700 dark:text-parchment-400">
                {c.result.expression}
                {c.result.dice.length ? `: ${c.result.dice.map((d) => (d.dropped !== undefined ? `${d.value} (${d.dropped})` : d.value)).join(', ')}` : ` (${t('rolls.manual')})`}
              </span>
            </p>
            {nat === 20 && <p className="font-semibold text-emerald-800 dark:text-emerald-300">{t('monsterRoll.natural20')}</p>}
            {nat === 1 && <p className="font-semibold text-red-800 dark:text-red-300">{t('monsterRoll.natural1')}</p>}
            {c.attack && c.target && c.target.ac !== null && (
              <p className={`mt-1 font-semibold ${nat === 20 || (nat !== 1 && c.result.total >= c.target.ac) ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300'}`} data-testid="hit-result">
                {nat === 20 || (nat !== 1 && c.result.total >= c.target.ac) ? t('monsterRoll.hit', { name: c.target.name, ac: c.target.ac }) : t('monsterRoll.miss', { name: c.target.name, ac: c.target.ac })}
              </p>
            )}
            {!c.attack && onApply && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {c.applied ? (
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">{c.applied}</span>
                ) : target ? (
                  <>
                    <button type="button" className="btn-primary !px-2 !py-1 text-xs" onClick={() => onApply(c, target, c.result.total)}>
                      {t('monsterRoll.apply', { amount: c.result.total, name: target.name })}
                    </button>
                    <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => onApply(c, target, Math.floor(c.result.total / 2))} title={t('monsterRoll.applyHalfHint')}>
                      {t('monsterRoll.applyHalf', { amount: Math.floor(c.result.total / 2) })}
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('monsterRoll.pickTarget')}</span>
                )}
              </div>
            )}
            {!c.public && (
              <p className="mt-1 flex items-center gap-1 text-[0.7rem] text-parchment-700 dark:text-parchment-400">
                <EyeOff className="h-3 w-3" />
                {t('monsterRoll.hiddenNote')}
              </p>
            )}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
