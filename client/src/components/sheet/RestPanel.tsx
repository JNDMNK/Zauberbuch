import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble, Coffee, Dices, Minus, Plus, Sparkles, Trash2 } from 'lucide-react';
import { abilityModifier, formatModifier, hitDicePools, longRest, shortRest, suggestResources, type RestResult, type SheetResource } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { useSheet } from './SheetContext';
import { Box } from './fields';

/** Fairer Würfel 1..sides */
function rollDie(sides: number) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

/** Ergebnis einer Rast in den Bogen übernehmen und kurz zusammenfassen */
function useApplyRest() {
  const { set, characterId } = useSheet();
  const { t } = useTranslation();
  const toast = useToast();
  return (r: RestResult, kind: 'short' | 'long') => {
    set(['combat'], r.sheet.combat);
    set(['resources'], r.sheet.resources);
    set(['spellcasting', 'slots'], r.sheet.spellcasting.slots);
    set(['spellcasting', 'concentration'], r.sheet.spellcasting.concentration);
    const parts = [
      r.hpGained > 0 ? t('rest.summary.hp', { n: r.hpGained }) : '',
      r.hitDiceSpent ? t('rest.summary.hdSpent', { count: r.hitDiceSpent }) : '',
      r.hitDiceRegained ? t('rest.summary.hdRegained', { count: r.hitDiceRegained }) : '',
      r.slotsRestored ? t('rest.summary.slots') : '',
      r.resourcesReset.length ? t('rest.summary.resources', { list: r.resourcesReset.join(', ') }) : '',
    ].filter(Boolean);
    toast.success(`${t(kind === 'short' ? 'rest.shortDone' : 'rest.longDone')}${parts.length ? ` – ${parts.join(' · ')}` : ''}`);
    // Effekte, die nur bis zur Rast halten
    if (characterId)
      api.effectsRest(characterId, kind).then(
        ({ ended }) => ended.length && toast.show(t('effects.endedList', { list: ended.join(', ') })),
        () => toast.error(t('effects.restFailed')),
      );
  };
}

/** Knöpfe „Kurze Rast“ und „Lange Rast“ unter Trefferwürfeln und Todesrettungswürfen */
export function RestButtons() {
  const { t } = useTranslation();
  const { readOnly } = useSheet();
  const [dialog, setDialog] = useState<'short' | 'long' | null>(null);
  if (readOnly) return null;
  return (
    <div className="grid grid-cols-2 gap-3 print:hidden">
      <button type="button" className="btn-secondary !py-1.5" onClick={() => setDialog('short')}>
        <Coffee className="h-4 w-4" />
        {t('rest.short')}
      </button>
      <button type="button" className="btn-secondary !py-1.5" onClick={() => setDialog('long')}>
        <BedDouble className="h-4 w-4" />
        {t('rest.long')}
      </button>
      {dialog === 'short' && <ShortRestDialog onClose={() => setDialog(null)} />}
      {dialog === 'long' && <LongRestDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function ShortRestDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const apply = useApplyRest();
  const pools = hitDicePools(sheet);
  const con = abilityModifier(sheet.abilities.con);
  const [rolls, setRolls] = useState<{ die: number; value: number }[]>([]);
  const heal = rolls.reduce((n, r) => n + Math.max(0, r.value + con), 0);
  const leftOf = (die: number) => (pools.find((p) => p.die === die)?.current ?? 0) - rolls.filter((r) => r.die === die).length;
  const total = pools.reduce((n, p) => n + p.total, 0);
  const left = pools.reduce((n, p) => n + leftOf(p.die), 0);
  const mixed = pools.length > 1;
  const resets = sheet.resources.filter((r) => r.reset === 'short' && r.used > 0).map((r) => r.name);
  return (
    <Modal open onClose={onClose} title={t('rest.short')} size="max-w-md">
      <div className="space-y-4">
        <p className="text-sm">{t('rest.shortHint')}</p>
        <div className="rounded-lg bg-parchment-200/60 p-3 dark:bg-night-900/50">
          {mixed ? (
            <>
              <p className="font-semibold">{t('rest.hitDiceLeftMixed', { current: left, total, list: pools.map((p) => `${leftOf(p.die)}/${p.total} W${p.die}`).join(' · ') })}</p>
              <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('rest.perDieMixed', { mod: formatModifier(con) })}</p>
            </>
          ) : (
            <>
              <p className="font-semibold">{t('rest.hitDiceLeft', { current: left, total, die: pools[0]?.die ?? 8 })}</p>
              <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('rest.perDie', { die: pools[0]?.die ?? 8, mod: formatModifier(con) })}</p>
            </>
          )}
          {rolls.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm" aria-live="polite">
              {rolls.map((r, i) => (
                <span key={i} className="rounded-md border border-parchment-400 px-2 tabular-nums dark:border-night-700" title={`W${r.die}`}>
                  {r.value}
                  {mixed && <sub className="ml-0.5 text-[10px] opacity-70">W{r.die}</sub>}
                </span>
              ))}
              <span className="font-semibold">= +{heal} {t('rest.hp')}</span>
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {pools.map((p) => (
              <button key={p.die} type="button" className="btn-primary !py-1 text-sm" disabled={leftOf(p.die) <= 0} onClick={() => setRolls((l) => [...l, { die: p.die, value: rollDie(p.die) }])}>
                <Dices className="h-4 w-4" />
                {t('rest.spendDie', { die: p.die })}
                {mixed && <span className="text-xs opacity-80">({leftOf(p.die)})</span>}
              </button>
            ))}
            {rolls.length > 0 && (
              <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => setRolls([])}>
                {t('rest.undoRolls')}
              </button>
            )}
          </div>
        </div>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{resets.length ? t('rest.willReset', { list: resets.join(', ') }) : t('rest.nothingResets')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              apply(shortRest(sheet, rolls), 'short');
              onClose();
            }}
          >
            <Coffee className="h-4 w-4" />
            {t('rest.finish')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function LongRestDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const apply = useApplyRest();
  const preview = longRest(sheet);
  return (
    <Modal open onClose={onClose} title={t('rest.long')} size="max-w-md">
      <div className="space-y-4">
        <p className="text-sm">{t('rest.longHint')}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{t('rest.longHp', { hp: preview.sheet.combat.hpCurrent })}</li>
          <li>{t('rest.longHd', { count: preview.hitDiceRegained })}</li>
          <li>{t('rest.longSlots')}</li>
          {preview.resourcesReset.length > 0 && <li>{t('rest.willReset', { list: preview.resourcesReset.join(', ') })}</li>}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              apply(preview, 'long');
              onClose();
            }}
          >
            <BedDouble className="h-4 w-4" />
            {t('rest.finish')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Ressourcen (Ki, Kampfrausch, eigene …): verbrauchen per Klick, Zurücksetzen bei Rast */
export function ResourcesBox() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const list = sheet.resources;
  const update = (i: number, patch: Partial<SheetResource>) => set(['resources'], list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const suggestions = suggestResources(sheet).filter((s) => !list.some((r) => r.name.toLocaleLowerCase('de') === t(`rest.res.${s.key}`).toLocaleLowerCase('de')));
  if (readOnly && list.length === 0) return null;
  return (
    <Box label={t('rest.resources')}>
      <ul className="space-y-2">
        {list.map((r, i) => {
          const left = Math.max(0, r.max - r.used);
          return (
            <li key={r.rid ?? i} className="space-y-1">
              <div className="flex items-center gap-1">
                <input className="sheet-input min-w-0 flex-1 !py-0.5 text-sm font-semibold" value={r.name} maxLength={60} disabled={readOnly} onChange={(e) => update(i, { name: e.target.value })} aria-label={t('rest.resourceName')} placeholder={t('rest.resourceName')} />
                <select className="sheet-input !w-auto !py-0.5 text-xs" value={r.reset} disabled={readOnly} onChange={(e) => update(i, { reset: e.target.value as SheetResource['reset'] })} aria-label={t('rest.resetLabel')}>
                  <option value="short">{t('rest.resetShort')}</option>
                  <option value="long">{t('rest.resetLong')}</option>
                  <option value="none">{t('rest.resetNone')}</option>
                </select>
                {!readOnly && (
                  <button type="button" className="btn-icon h-7 w-7 shrink-0 text-red-700 print:hidden dark:text-red-400" onClick={() => set(['resources'], list.filter((_, j) => j !== i))} aria-label={`${t('sheet.remove')}: ${r.name}`} title={t('sheet.remove')}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {r.max <= 12 ? (
                  <div className="flex flex-wrap gap-1" role="group" aria-label={`${r.name}: ${left}/${r.max}`}>
                    {Array.from({ length: r.max }, (_, k) => {
                      const available = k < left;
                      return (
                        <button
                          key={k}
                          type="button"
                          disabled={readOnly}
                          onClick={() => update(i, { used: available ? r.max - k : r.max - k - 1 })}
                          className={`h-5 w-5 rounded-full border-2 transition ${available ? 'border-parchment-800 bg-parchment-700 dark:border-parchment-300 dark:bg-parchment-400' : 'border-parchment-500 bg-transparent'}`}
                          aria-label={t(available ? 'rest.useOne' : 'rest.regainOne')}
                          title={t(available ? 'rest.useOne' : 'rest.regainOne')}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <button type="button" className="btn-icon h-7 w-7" disabled={readOnly || left <= 0} onClick={() => update(i, { used: r.used + 1 })} aria-label={t('rest.useOne')}>
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[4rem] text-center font-display text-lg font-bold tabular-nums">
                      {left}/{r.max}
                    </span>
                    <button type="button" className="btn-icon h-7 w-7" disabled={readOnly || r.used <= 0} onClick={() => update(i, { used: r.used - 1 })} aria-label={t('rest.regainOne')}>
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <label className="ml-auto flex items-center gap-1 text-xs text-parchment-700 dark:text-parchment-400">
                  {t('rest.max')}
                  <input type="number" min={0} max={999} className="sheet-input !w-14 !py-0 text-center text-xs" value={r.max} disabled={readOnly} onChange={(e) => update(i, { max: Math.max(0, Math.min(999, Number(e.target.value) || 0)), used: Math.min(r.used, Math.max(0, Number(e.target.value) || 0)) })} />
                </label>
              </div>
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div className="mt-2 flex flex-wrap gap-1.5 print:hidden">
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" disabled={list.length >= 30} onClick={() => set(['resources'], [...list, { name: '', max: 1, used: 0, reset: 'long' }])}>
            <Plus className="h-3.5 w-3.5" />
            {t('rest.addResource')}
          </button>
          {suggestions.length > 0 && (
            <button
              type="button"
              className="btn-ghost !px-2 !py-0.5 text-xs"
              title={suggestions.map((s) => `${t(`rest.res.${s.key}`)} (${s.max})`).join(', ')}
              onClick={() => set(['resources'], [...list, ...suggestions.map((s) => ({ name: t(`rest.res.${s.key}`), max: Math.min(999, s.max), used: 0, reset: s.reset }))].slice(0, 30))}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t('rest.suggest', { list: suggestions.map((s) => t(`rest.res.${s.key}`)).join(', ') })}
            </button>
          )}
        </div>
      )}
    </Box>
  );
}
