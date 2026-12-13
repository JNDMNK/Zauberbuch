import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Dices, Eye, EyeOff, Send, Users, X } from 'lucide-react';
import { ABILITIES, SKILL_KEYS, formatModifier, type RollCandidateDto, type RollRequestDto, type RollRequestKind } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useLiveEvent, useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** „Würfeln“ oder selbst gewürfelten Wert eintragen – für alle Wurf-Aufforderungen */
export function RollOrEnter({ onRoll, busy, size = 'sm' }: { onRoll: (total?: number) => void; busy: boolean; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const n = value.trim() === '' || value === '-' ? null : Number(value);
  const small = size === 'sm';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" className={`btn-primary ${small ? '!px-2 !py-0.5 text-xs' : '!py-1'}`} disabled={busy} onClick={() => onRoll()}>
        <Dices className={small ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        {t('saves.roll')}
      </button>
      <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('rolls.or')}</span>
      <input
        className={`input text-center ${small ? '!w-14 !px-1 !py-0.5 text-xs' : '!w-16 !py-1'}`}
        inputMode="numeric"
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[^\d-]/g, '').slice(0, 3))}
        onKeyDown={(e) => e.key === 'Enter' && n !== null && Number.isFinite(n) && onRoll(n)}
        placeholder={t('rolls.own')}
        aria-label={t('rolls.ownLabel')}
        title={t('rolls.ownLabel')}
      />
      <button type="button" className={`btn-secondary ${small ? '!px-1.5 !py-0.5' : '!px-2 !py-1'}`} disabled={busy || n === null || !Number.isFinite(n)} onClick={() => n !== null && onRoll(n)} aria-label={t('rolls.enter')} title={t('rolls.enter')}>
        <Check className={small ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
    </span>
  );
}

const whatOf = (t: (k: string) => string, r: Pick<RollRequestDto, 'kind' | 'skill' | 'ability'>) =>
  r.kind === 'check' ? (r.skill ? t(`sheet.skill.${r.skill}`) : `${t(`sheet.ability.${r.ability}`)}`) : `${t('rolls.saveOf')} ${t(`sheet.ability.${r.ability}`)}`;

/** Ergebnisse eines Gruppenwurfs; eigene Charaktere würfeln oder tragen ein */
export function RollRequestPanel({ req, manage, onChange, onlyOwn = false }: { req: RollRequestDto; manage: boolean; onChange: (r: RollRequestDto) => void; onlyOwn?: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (p: Promise<{ request: RollRequestDto }>) => {
    setBusy(true);
    try {
      onChange((await p).request);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const entries = onlyOwn ? req.entries.filter((e) => e.canRoll || e.total !== null) : req.entries;
  const pending = req.entries.filter((e) => e.total === null).length;
  return (
    <section className="parchment space-y-2 border-l-4 border-violet-600 px-4 py-3" aria-label={t('rolls.title')} data-testid="roll-request">
      <h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold">
        <Users className="h-5 w-5 text-violet-700 dark:text-violet-400" />
        {whatOf(t, req)}
        {req.dc !== null && <span className="font-normal">· {t('saves.dc')} {req.dc}</span>}
        {req.hidden && (
          <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">
            <EyeOff className="h-3 w-3" />
            {t('rolls.hidden')}
          </span>
        )}
        {req.label && <span className="font-normal text-parchment-700 dark:text-parchment-400">– {req.label}</span>}
        {!req.open && <span className="text-sm font-normal italic text-parchment-700 dark:text-parchment-400">({t('rolls.closed')})</span>}
      </h3>
      <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
        {entries.map((e) => (
          <li key={e.characterId} className="flex flex-wrap items-center gap-2 rounded-md bg-parchment-100/80 px-2 py-1 dark:bg-night-900/60">
            <span className="flex-1 truncate text-sky-800 dark:text-sky-300">{e.name}</span>
            {e.total === null ? (
              e.canRoll ? (
                <RollOrEnter busy={busy} onRoll={(total) => void run(api.rollRequestRoll(req.id, e.characterId, total))} />
              ) : (
                <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t(req.open ? 'saves.waiting' : 'rolls.noRoll')}</span>
              )
            ) : (
              <span className={`flex items-center gap-1 text-xs font-semibold ${e.success === true ? 'text-emerald-800 dark:text-emerald-300' : e.success === false ? 'text-red-800 dark:text-red-300' : ''}`} data-testid="roll-result">
                {e.success === true ? <Check className="h-3.5 w-3.5" /> : e.success === false ? <X className="h-3.5 w-3.5" /> : null}
                <span className="text-base tabular-nums">{e.total}</span>
                {e.manual ? <span className="font-normal opacity-70">({t('rolls.manual')})</span> : e.roll !== null && e.bonus !== null && <span className="font-normal opacity-70">({e.roll}{formatModifier(e.bonus) === '0' ? '' : formatModifier(e.bonus)})</span>}
                {e.success !== null && t(e.success ? 'saves.success' : 'saves.fail')}
              </span>
            )}
          </li>
        ))}
      </ul>
      {manage && req.open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-parchment-400/50 pt-2 text-sm dark:border-night-700">
          {pending > 0 && <span className="text-xs text-amber-800 dark:text-amber-300">{t('saves.pending', { count: pending })}</span>}
          <button type="button" className="btn-secondary ml-auto !py-1" disabled={busy} onClick={() => void run(api.closeRollRequest(req.id))}>
            {t('rolls.close')}
          </button>
        </div>
      )}
    </section>
  );
}

/** DM: Gruppenwurf anfordern (Knopf + Dialog); zeigt danach die Ergebnisse live */
export function GroupRollButton({ storyId, preselect, className = 'btn-secondary !py-1', labelClass = 'hidden sm:inline' }: { storyId: string; preselect?: string[]; className?: string; labelClass?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title={t('rolls.buttonHint')}>
        <Users className="h-4 w-4" />
        <span className={labelClass}>{t('rolls.button')}</span>
      </button>
      {open && <GroupRollDialog storyId={storyId} preselect={preselect} onClose={() => setOpen(false)} />}
    </>
  );
}

export function GroupRollDialog({ storyId, preselect, onClose }: { storyId: string; preselect?: string[]; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [data, setData] = useState<{ request: RollRequestDto | null; candidates: RollCandidateDto[] } | null>(null);
  const [kind, setKind] = useState<RollRequestKind>('check');
  const [skill, setSkill] = useState<string>('perception');
  const [ability, setAbility] = useState<(typeof ABILITIES)[number]>('dex');
  const [useDc, setUseDc] = useState(false);
  const [dc, setDc] = useState(12);
  const [label, setLabel] = useState('');
  const [hidden, setHidden] = useState(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => {
    api.rollRequest(storyId).then((r) => {
      setData(r);
      setPicked((p) => p ?? new Set(preselect?.length ? preselect.filter((id) => r.candidates.some((c) => c.id === id)) : r.candidates.map((c) => c.id)));
    }, (err) => toast.error(errorMessage(t, err)));
  }, [storyId, preselect, t, toast]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'roll_request' && e.storyId === storyId, load);
  const current = data?.request?.open && !creating ? data.request : null;
  const bonusOf = (c: RollCandidateDto) => (kind === 'check' ? c.skills[skill] : c.saves[ability]) ?? 0;
  return (
    <Modal open onClose={onClose} title={t('rolls.title')} size="max-w-2xl">
      {!data ? (
        <Spinner className="mx-auto h-6 w-6" />
      ) : current ? (
        <div className="space-y-3">
          <RollRequestPanel req={current} manage onChange={(r) => setData((d) => (d ? { ...d, request: r } : d))} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setCreating(true)}>
              {t('rolls.new')}
            </button>
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!picked?.size) return;
            setBusy(true);
            try {
              const r = await api.createRollRequest(storyId, { kind, skill: kind === 'check' ? skill : null, ability: kind === 'save' ? ability : null, dc: useDc ? dc : null, label: label.trim(), hidden, characterIds: [...picked] });
              setData((d) => (d ? { ...d, request: r.request } : d));
              setCreating(false);
            } catch (err) {
              toast.error(errorMessage(t, err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('rolls.kind')}>
            {(['check', 'save'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-full border px-3 py-1 text-sm ${kind === k ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`}>
                {t(`rolls.kinds.${k}`)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {kind === 'check' ? (
              <label className="block">
                <span className="label">{t('rolls.skill')}</span>
                <select className="input" value={skill} onChange={(e) => setSkill(e.target.value)}>
                  {[...SKILL_KEYS].sort((a, b) => t(`sheet.skill.${a}`).localeCompare(t(`sheet.skill.${b}`))).map((k) => (
                    <option key={k} value={k}>
                      {t(`sheet.skill.${k}`)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block">
                <span className="label">{t('saves.ability')}</span>
                <select className="input" value={ability} onChange={(e) => setAbility(e.target.value as (typeof ABILITIES)[number])}>
                  {ABILITIES.map((a) => (
                    <option key={a} value={a}>
                      {t(`sheet.ability.${a}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="block">
              <label className="label flex items-center gap-1.5">
                <input type="checkbox" checked={useDc} onChange={(e) => setUseDc(e.target.checked)} />
                {t('saves.dc')}
              </label>
              <input className="input text-center" type="number" min={1} max={40} value={dc} disabled={!useDc} onChange={(e) => setDc(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} aria-label={t('saves.dc')} />
            </div>
            <label className="block">
              <span className="label">{t('saves.label')}</span>
              <input className="input" value={label} maxLength={80} placeholder={t('rolls.labelPlaceholder')} onChange={(e) => setLabel(e.target.value)} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            {t('rolls.hiddenLabel')}
          </label>
          <fieldset>
            <legend className="label">{t('saves.who')}</legend>
            {data.candidates.length === 0 ? (
              <p className="text-sm italic">{t('rolls.noCharacters')}</p>
            ) : (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {data.candidates.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 rounded-md px-1 py-0.5 text-sm hover:bg-parchment-200/60 dark:hover:bg-night-700/60">
                    <input type="checkbox" checked={picked?.has(c.id) ?? false} onChange={(e) => setPicked((s) => new Set(e.target.checked ? [...(s ?? []), c.id] : [...(s ?? [])].filter((x) => x !== c.id)))} />
                    <span className="flex-1 text-sky-800 dark:text-sky-300">{c.name}</span>
                    <span className="tabular-nums text-xs text-parchment-700 dark:text-parchment-400" title={t('rolls.bonusHint')}>
                      {formatModifier(bonusOf(c))}
                    </span>
                    {kind === 'check' && (
                      <span className="rounded bg-parchment-200 px-1 text-xs tabular-nums dark:bg-night-700" title={t('rolls.passiveHint')}>
                        {t('rolls.passive')} {10 + bonusOf(c)}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => (data.request?.open && creating ? setCreating(false) : onClose())}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !picked?.size}>
              {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {t('rolls.send')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Spieler: Aufforderung öffnet sich auf jeder Seite, solange eigene Würfe fehlen */
export function RollRequestPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [req, setReq] = useState<RollRequestDto | null>(null);
  useLiveEventRaw((e) => {
    if (e.type !== 'roll_request' || !user) return;
    api.rollRequestById(e.requestId).then(
      (r) => {
        if (r.canManage) return; // DM sieht die Ergebnisse im eigenen Dialog
        const q = r.request;
        if (q?.open && q.entries.some((x) => x.canRoll)) setReq(q);
        else setReq((cur) => (cur && q && cur.id === q.id ? q : cur));
      },
      () => undefined,
    );
  });
  if (!req) return null;
  const close = () => setReq(null);
  return (
    <Modal open onClose={close} title={t('rolls.title')} size="max-w-lg">
      <div className="space-y-3">
        <RollRequestPanel req={req} manage={false} onlyOwn onChange={(r) => (setReq(r), !r.entries.some((x) => x.canRoll) && window.setTimeout(close, 1800))} />
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
