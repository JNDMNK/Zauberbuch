import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, ShieldAlert, X } from 'lucide-react';
import { SAVE_ABILITIES, type EncounterDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { ownMonsterRolls, RollOrEnter, setOwnMonsterRolls } from '../rolls/OwnRoll';

/** DM: Rettungswurf anfordern – Attribut, SG, Anlass, betroffene Teilnehmer (vorausgewählt: in geteilten Schablonen) */
export function SaveRequestDialog({ enc, preselect, onClose, onDone }: { enc: EncounterDto; preselect: string[]; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [ability, setAbility] = useState<(typeof SAVE_ABILITIES)[number]>('dex');
  const [dc, setDc] = useState(15);
  const [label, setLabel] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set(preselect));
  const [damage, setDamage] = useState('');
  const [half, setHalf] = useState(true);
  const [autoApply, setAutoApply] = useState(false);
  const [ownMonsters, setOwnMonsters] = useState(ownMonsterRolls);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={t('saves.request')} size="max-w-lg">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            onDone((await api.saveRequest(enc.id, { ability, dc, label: label.trim(), combatantIds: [...picked], damage: damage.trim(), halfOnSuccess: half, autoApply: autoApply && !!damage.trim(), rollMonsters: !ownMonsters })).encounter);
          } catch (err) {
            toast.error(errorMessage(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="label">{t('saves.ability')}</span>
            <select className="input" value={ability} onChange={(e) => setAbility(e.target.value as typeof ability)}>
              {SAVE_ABILITIES.map((a) => (
                <option key={a} value={a}>
                  {t(`sheet.ability.${a}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">{t('saves.dc')}</span>
            <input className="input text-center" type="number" min={1} max={40} value={dc} onChange={(e) => setDc(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} />
          </label>
          <label className="block">
            <span className="label">{t('saves.label')}</span>
            <input className="input" value={label} maxLength={80} placeholder={t('saves.labelPlaceholder')} onChange={(e) => setLabel(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3 rounded-md bg-parchment-100/70 p-2 text-sm dark:bg-night-900/50">
          <label className="block">
            <span className="label">{t('saves.damageDice')}</span>
            <input className="input !w-32" value={damage} maxLength={30} placeholder={t('saves.damageDicePlaceholder')} onChange={(e) => setDamage(e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 pb-2">
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} />
            {t('saves.half')}
          </label>
          <label className="flex items-center gap-1.5 pb-2">
            <input type="checkbox" checked={autoApply} disabled={!damage.trim()} onChange={(e) => setAutoApply(e.target.checked)} />
            {t('saves.autoApply')}
          </label>
        </div>
        <fieldset>
          <legend className="label">{t('saves.who')}</legend>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {enc.combatants.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => setPicked((s) => (e.target.checked ? new Set([...s, c.id]) : new Set([...s].filter((x) => x !== c.id))))} />
                <span className={c.kind === 'character' ? 'text-sky-800 dark:text-sky-300' : ''}>{c.name}</span>
              </label>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ownMonsters} onChange={(e) => (setOwnMonsters(e.target.checked), setOwnMonsterRolls(e.target.checked))} />
            {t('saves.ownMonsters')}
          </label>
          <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">
            {preselect.length > 0 && `${t('saves.preselectHint')} `}
            {t(ownMonsters ? 'saves.hintOwn' : 'saves.hint')}
          </p>
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || picked.size === 0}>
            {busy ? <Spinner className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
            {t('saves.send')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Laufender Rettungswurf: Ergebnisse, „Würfeln“ für eigene Charaktere, DM wendet den Schaden an */
export function SaveRequestPanel({ enc, manage, onEnc, onlyOwn = false }: { enc: EncounterDto; manage: boolean; onEnc: (e: EncounterDto) => void; onlyOwn?: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [damage, setDamage] = useState(enc.saveRequest?.damage ? String(enc.saveRequest.damage.total) : '');
  const [half, setHalf] = useState(enc.saveRequest?.halfOnSuccess ?? true);
  const [busy, setBusy] = useState(false);
  const sr = enc.saveRequest;
  if (!sr) return null;
  const run = async (p: Promise<{ encounter: EncounterDto }>) => {
    setBusy(true);
    try {
      onEnc((await p).encounter);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const entries = onlyOwn ? sr.entries.filter((x) => x.canRoll || x.roll !== null) : sr.entries;
  const pending = sr.entries.filter((x) => x.success === null).length;
  return (
    <section className="parchment space-y-2 border-l-4 border-sky-600 px-4 py-3" aria-label={t('saves.title')} data-testid="save-panel">
      <h3 className="flex items-center gap-2 font-display text-lg font-bold">
        <ShieldAlert className="h-5 w-5 text-sky-700 dark:text-sky-400" />
        {t('saves.heading', { ability: t(`sheet.ability.${sr.ability}`), dc: sr.dc })}
        {sr.label && <span className="font-normal text-parchment-700 dark:text-parchment-400">– {sr.label}</span>}
      </h3>
      {sr.damage && (
        <p className="text-sm" data-testid="save-damage">
          {t('saves.damageRolled', { expr: sr.damage.expr, total: sr.damage.total })}
          {sr.damage.rolls.length > 0 && <span className="text-xs text-parchment-700 dark:text-parchment-400"> [{sr.damage.rolls.join(', ')}]</span>}
          {sr.halfOnSuccess ? ` · ${t('saves.halfShort', { n: Math.floor(sr.damage.total / 2) })}` : ''}
          {sr.autoApply && <span className="ml-1 badge bg-sky-100 text-sky-900">{t('saves.autoBadge')}</span>}
        </p>
      )}
      <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2 xl:grid-cols-3">
        {entries.map((x) => (
          <li key={x.combatantId} className="flex flex-wrap items-center gap-2 rounded-md bg-parchment-100/80 px-2 py-1 dark:bg-night-900/60">
            <span className={`flex-1 truncate ${x.kind === 'character' ? 'text-sky-800 dark:text-sky-300' : ''}`}>{x.name}</span>
            {x.success === null ? (
              x.canRoll ? (
                <RollOrEnter busy={busy} onRoll={(total) => void run(api.rollSave(enc.id, x.combatantId, total))} />
              ) : (
                <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('saves.waiting')}</span>
              )
            ) : (
              <span className={`flex items-center gap-1 text-xs font-semibold ${x.success ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300'}`} data-testid="save-result">
                {x.success ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                {x.total !== null && <span className="tabular-nums">{x.total}</span>}
                {x.roll === null && x.total !== null && <span className="font-normal opacity-70">({t('rolls.manual')})</span>}
                {x.roll !== null && x.bonus !== null && <span className="font-normal opacity-70">({x.roll}{x.bonus >= 0 ? '+' : '−'}{Math.abs(x.bonus)})</span>}
                {t(x.success ? 'saves.success' : 'saves.fail')}
              </span>
            )}
          </li>
        ))}
      </ul>
      {manage && (
        <div className="flex flex-wrap items-center gap-2 border-t border-parchment-400/50 pt-2 text-sm dark:border-night-700">
          <label className="flex items-center gap-1">
            {t('saves.damage')}
            <input className="input !w-24 !py-1 text-center" inputMode="numeric" value={damage} onChange={(e) => setDamage(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="0" aria-label={t('saves.damage')} />
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} />
            {t('saves.half')}
          </label>
          {pending > 0 && <span className="text-xs text-amber-800 dark:text-amber-300">{t('saves.pending', { count: pending })}</span>}
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn-ghost !py-1" disabled={busy} onClick={() => void run(api.cancelSave(enc.id))}>
              {t('saves.cancel')}
            </button>
            <button type="button" className="btn-primary !py-1" disabled={busy} onClick={() => void run(api.applySave(enc.id, { damage: Number(damage) || 0, halfOnSuccess: half }))}>
              {t(Number(damage) > 0 ? 'saves.apply' : 'saves.done')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Spieler: Aufforderung zum Rettungswurf öffnet sich auf jeder Seite */
export function SaveRequestPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [enc, setEnc] = useState<EncounterDto | null>(null);
  useLiveEventRaw((e) => {
    if (e.type !== 'save_request' || !user) return;
    if (window.location.pathname === `/combat/${e.encounterId}`) return; // dort steht das Feld schon
    api.encounter(e.encounterId).then((r) => r.encounter.saveRequest?.entries.some((x) => x.canRoll) && setEnc(r.encounter), () => undefined);
  });
  if (!enc?.saveRequest) return null;
  const close = () => setEnc(null);
  return (
    <Modal open onClose={close} title={t('saves.title')} size="max-w-lg">
      <div className="space-y-3">
        <SaveRequestPanel enc={enc} manage={false} onEnc={(e) => (e.saveRequest?.entries.some((x) => x.canRoll) ? setEnc(e) : (setEnc(e), window.setTimeout(close, 1500)))} onlyOwn />
        <div className="flex justify-end gap-2">
          <Link to={`/combat/${enc.id}`} className="btn-ghost" onClick={close}>
            {t('saves.toCombat')}
          </Link>
          <button type="button" className="btn-secondary" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
