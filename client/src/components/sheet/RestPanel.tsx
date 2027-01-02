import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble, Coffee, Plus, Sparkles, Trash2 } from 'lucide-react';
import { abilityModifier, formatModifier, hitDicePools, localized, longRest, rechargeable, rolledRecharges, shortRest, suggestResources, type RestResult, type SheetResource } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { formatDice } from '../../lib/damage';
import { asLocale } from '../../lib/spellText';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { useSheet } from './SheetContext';
import { Box } from './fields';
import { Pips } from './Pips';
import { OwnField, ownOk, parseOwn, RollOrEnter } from '../rolls/OwnRoll';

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
    set(['itemCharges'], r.sheet.itemCharges);
    set(['spellcasting', 'slots'], r.sheet.spellcasting.slots);
    set(['spellcasting', 'concentration'], r.sheet.spellcasting.concentration);
    const parts = [
      r.hpGained > 0 ? t('rest.summary.hp', { n: r.hpGained }) : '',
      r.hitDiceSpent ? t('rest.summary.hdSpent', { count: r.hitDiceSpent }) : '',
      r.hitDiceRegained ? t('rest.summary.hdRegained', { count: r.hitDiceRegained }) : '',
      r.slotsRestored ? t('rest.summary.slots') : '',
      r.resourcesReset.length ? t('rest.summary.resources', { list: r.resourcesReset.join(', ') }) : '',
      r.recharged.length ? t('rest.summary.charges', { list: r.recharged.map((x) => `${x.name} +${x.gained}`).join(', ') }) : '',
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

/** Magische Gegenstände des Bogens mit Ladungen, Namen in der Sprache der Oberfläche */
function useChargedItems() {
  const { items } = useSheet();
  const { i18n } = useTranslation();
  return (items.data?.items ?? []).map((i) => ({ ...i, name: localized(i.name, i.nameEn, i18n.language) }));
}

/** „Ladungen zurück: Stab des Feuers (1W6 + 1)“ für die Dialoge; null = keine */
function useChargesLine(kind: 'short' | 'long') {
  const { sheet } = useSheet();
  const { t, i18n } = useTranslation();
  const list = rechargeable(sheet, useChargedItems(), kind);
  return list.length ? t('rest.willRecharge', { list: list.map((i) => (i.chargesRegain ? `${i.name} (${formatDice(i.chargesRegain, asLocale(i18n.language), t)})` : i.name)).join(', ') }) : null;
}

/** Selbst gewürfelte Ladungen eintragen; leere Felder würfelt die App */
function useOwnCharges(kind: 'short' | 'long') {
  const { sheet } = useSheet();
  const { t, i18n } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  const list = rolledRecharges(sheet, useChargedItems(), kind);
  return {
    ok: list.every((i) => ownOk(values[i.id] ?? '', 0)),
    own: Object.fromEntries(list.flatMap((i) => (parseOwn(values[i.id] ?? '', 0) === null ? [] : [[i.id, parseOwn(values[i.id], 0)!]]))),
    fields: list.map((i) => (
      <OwnField key={i.id} min={0} label={t('rolls.ownCharges', { name: i.name, dice: formatDice(i.chargesRegain, asLocale(i18n.language), t) })} value={values[i.id] ?? ''} onChange={(v) => setValues((s) => ({ ...s, [i.id]: v }))} />
    )),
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
  const charged = useChargedItems();
  const charges = useChargesLine('short');
  const ownCharges = useOwnCharges('short');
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
              <RollOrEnter
                key={p.die}
                size="md"
                busy={leftOf(p.die) <= 0}
                rollLabel={`${t('rest.spendDie', { die: p.die })}${mixed ? ` (${leftOf(p.die)})` : ''}`}
                label={t('rolls.ownDie', { die: p.die })}
                min={1}
                max={p.die}
                onRoll={(own) => setRolls((l) => [...l, { die: p.die, value: own ?? rollDie(p.die) }])}
              />
            ))}
            {rolls.length > 0 && (
              <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => setRolls([])}>
                {t('rest.undoRolls')}
              </button>
            )}
          </div>
          {left > 0 && <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('rest.ownHint')}</p>}
        </div>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{resets.length ? t('rest.willReset', { list: resets.join(', ') }) : t('rest.nothingResets')}</p>
        {charges && <p className="text-sm text-parchment-700 dark:text-parchment-400">{charges}</p>}
        {ownCharges.fields}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!ownCharges.ok}
            onClick={() => {
              apply(shortRest(sheet, rolls, { items: charged, die: rollDie, own: ownCharges.own }), 'short');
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
  const charged = useChargedItems();
  const charges = useChargesLine('long');
  const ownCharges = useOwnCharges('long');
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
          {charges && <li>{charges}</li>}
        </ul>
        {ownCharges.fields}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!ownCharges.ok}
            onClick={() => {
              apply(longRest(sheet, { items: charged, die: rollDie, own: ownCharges.own }), 'long');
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
                <Pips name={r.name} max={r.max} left={left} disabled={readOnly} onChange={(n) => update(i, { used: r.max - n })} />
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
