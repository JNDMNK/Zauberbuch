import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ListOrdered, Play, Plus, Trash2 } from 'lucide-react';
import { PLAN_STEP_KINDS, type PlanStep, type PlanStepKind, type SessionPlanDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Alert, PageSpinner } from '../ui';
import { useStoredFlag } from '../../hooks/useStoredFlag';

type Ref = { id: string; name: string };

/**
 * Infotafel → Ablauf (nur DM): Sitzungsplan mit Schritten (Notiz, Karte, Kampf, Handout, schwarzes Brett). Am Spielabend
 * schaltet der DM Schritt für Schritt durch; „Zeigen“ öffnet Karte/Handout bei den Spielern, öffnet das Brett bzw. den
 * Kampf – auf Wunsch zusätzlich auf der Tisch-Anzeige.
 */
export function SessionPlanPanel({ storyId, embedded = false, startOpen = false }: { storyId: string; embedded?: boolean; startOpen?: boolean }) {
  // eingebettet über dem Kampagnenbuch: zugeklappt nur der aktuelle Schritt
  const [storedOpen, setOpen] = useStoredFlag('plan-open', false);
  const open = !embedded || storedOpen;
  useEffect(() => {
    if (startOpen) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startOpen]);
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<SessionPlanDto[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [refs, setRefs] = useState<Record<Exclude<PlanStepKind, 'note'>, Ref[]>>({ map: [], combat: [], handout: [], board: [] });
  const [toTv, setToTv] = useState(true);
  const load = useCallback(() => {
    api.plans(storyId).then((r) => (setPlans(r.plans), setOpenId((id) => id ?? r.plans[0]?.id ?? null)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'plans' && e.storyId === storyId, load);
  useEffect(() => {
    void Promise.all([
      api.maps(storyId).then((r) => r.maps.map((m) => ({ id: m.id, name: m.name })), () => []),
      api.encounters().then((r) => r.encounters.filter((e) => e.storyId === storyId).map((e) => ({ id: e.id, name: e.name })), () => []),
      api.handouts(storyId).then((r) => r.handouts.map((h) => ({ id: h.id, name: h.title })), () => []),
      api.quests(storyId).then((r) => r.boards.map((b) => ({ id: b.id, name: b.name })), () => []),
    ]).then(([map, combat, handout, board]) => setRefs({ map, combat, handout, board }));
  }, [storyId]);
  const plan = plans?.find((p) => p.id === openId) ?? null;
  const save = async (input: Partial<{ title: string; steps: PlanStep[]; current: number }>) => {
    if (!plan) return;
    setPlans((l) => l?.map((p) => (p.id === plan.id ? { ...p, ...input } : p)) ?? null);
    try {
      const r = await api.updatePlan(plan.id, input);
      setPlans((l) => l?.map((p) => (p.id === plan.id ? r.plan : p)) ?? null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const show = async (s: PlanStep) => {
    try {
      if (s.kind === 'map' && s.refId) await api.presentMap(s.refId);
      if (s.kind === 'handout' && s.refId) await api.showHandout(s.refId);
      if (s.kind === 'board' && s.refId) await api.updateQuestBoard(s.refId, { open: true });
      if (toTv && s.refId && s.kind !== 'note') await api.setDisplay(storyId, { kind: s.kind, id: s.refId });
      if (s.kind === 'combat' && s.refId) navigate(`/combat/${s.refId}`);
      else toast.success(t('plan.shown'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const refName = (s: PlanStep) => (s.kind === 'note' || !s.refId ? '' : (refs[s.kind].find((r) => r.id === s.refId)?.name ?? '?'));

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!plans) return embedded ? null : <PageSpinner />;
  const cur = plan?.steps[plan.current];
  const nowBox = plan && cur && (
        <section className="parchment space-y-2 border-l-4 border-amber-500 p-4" aria-label={t('plan.now')} data-testid="plan-now">
          <p className="sheet-label">
            {t('plan.now')} · {plan.current + 1}/{plan.steps.length} · {t(`plan.kinds.${cur.kind}`)}
            {refName(cur) && `: ${refName(cur)}`}
          </p>
          {cur.text && <p className="whitespace-pre-wrap font-display text-xl">{cur.text}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary !py-1" disabled={plan.current <= 0} onClick={() => void save({ current: plan.current - 1 })}>
              <ChevronLeft className="h-4 w-4" />
              {t('plan.prev')}
            </button>
            {cur.kind !== 'note' && cur.refId && (
              <button type="button" className="btn-primary !py-1" onClick={() => void show(cur)}>
                <Play className="h-4 w-4" />
                {t(`plan.show.${cur.kind}`)}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary !py-1"
              disabled={plan.current >= plan.steps.length - 1}
              onClick={() => void save({ current: plan.current + 1, steps: plan.steps.map((s, i) => (i === plan.current ? { ...s, done: true } : s)) })}
            >
              {t('plan.next')}
              <ChevronRight className="h-4 w-4" />
            </button>
            <label className="ml-auto flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={toTv} onChange={(e) => setToTv(e.target.checked)} />
              {t('plan.toTv')}
            </label>
          </div>
        </section>
  );
  if (embedded && !open)
    return (
      <div className="space-y-2" data-testid="plan-box">
        <button type="button" className="flex w-full items-center gap-2 text-left font-display text-lg font-bold" onClick={() => setOpen(true)} aria-expanded={false}>
          <ChevronRight className="h-4 w-4" />
          <ListOrdered className="h-5 w-5" />
          {t('plan.tab')}
          <span className="font-sans text-sm font-normal text-parchment-700 dark:text-parchment-400">{plan ? `· ${plan.title}` : `· ${t('plan.none')}`}</span>
        </button>
        {nowBox}
      </div>
    );
  return (
    <div className="space-y-4" data-testid={embedded ? 'plan-box' : undefined}>
      {embedded && (
        <button type="button" className="flex w-full items-center gap-2 text-left font-display text-lg font-bold" onClick={() => setOpen(false)} aria-expanded>
          <ChevronDown className="h-4 w-4" />
          <ListOrdered className="h-5 w-5" />
          {t('plan.tab')}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!embedded && <ListOrdered className="h-5 w-5" />}
        <select className="input !w-auto" value={openId ?? ''} onChange={(e) => setOpenId(e.target.value || null)} aria-label={t('plan.select')}>
          {plans.length === 0 && <option value="">{t('plan.none')}</option>}
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => {
            const title = window.prompt(t('plan.newPrompt'), t('plan.newDefault', { n: plans.length + 1 }))?.trim();
            if (!title) return;
            const r = await api.createPlan(storyId, { title });
            setPlans((l) => [r.plan, ...(l ?? [])]);
            setOpenId(r.plan.id);
          }}
        >
          <Plus className="h-4 w-4" />
          {t('plan.add')}
        </button>
        {plan && (
          <button
            type="button"
            className="btn-icon text-red-700 dark:text-red-400"
            onClick={async () => {
              if (!window.confirm(t('plan.deleteConfirm', { name: plan.title }))) return;
              await api.deletePlan(plan.id);
              setPlans((l) => l?.filter((p) => p.id !== plan.id) ?? null);
              setOpenId(null);
            }}
            aria-label={t('common.delete')}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        <p className="ml-auto text-sm text-parchment-700 dark:text-parchment-400">{t('plan.hint')}</p>
      </div>

      {nowBox}

      {plan && (
        <ol className="space-y-2">
          {plan.steps.map((s, i) => (
            <li key={s.id} className={`parchment flex flex-wrap items-start gap-2 p-3 ${i === plan.current ? 'ring-2 ring-amber-500' : ''} ${s.done ? 'opacity-60' : ''}`}>
              <button type="button" className="btn-icon h-8 w-8" onClick={() => void save({ current: i })} aria-label={t('plan.goto', { n: i + 1 })} title={t('plan.goto', { n: i + 1 })}>
                {s.done ? <Check className="h-4 w-4 text-emerald-700" /> : <span className="text-sm font-bold">{i + 1}</span>}
              </button>
              <select className="input !w-auto !py-1" value={s.kind} onChange={(e) => void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, kind: e.target.value as PlanStepKind, refId: null } : x)) })} aria-label={t('plan.kind')}>
                {PLAN_STEP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`plan.kinds.${k}`)}
                  </option>
                ))}
              </select>
              {s.kind !== 'note' && (
                <select className="input !w-auto !py-1" value={s.refId ?? ''} onChange={(e) => void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, refId: e.target.value || null } : x)) })} aria-label={t('plan.ref')}>
                  <option value="">{t('plan.pick')}</option>
                  {refs[s.kind].map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                className="input min-h-[2.5rem] min-w-[12rem] flex-1 !py-1 text-sm"
                rows={1}
                defaultValue={s.text}
                maxLength={500}
                placeholder={t('plan.textPlaceholder')}
                onBlur={(e) => e.target.value !== s.text && void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)) })}
                aria-label={t('plan.text')}
              />
              <div className="flex gap-1">
                <button type="button" className="btn-icon h-8 w-8" disabled={i === 0} onClick={() => { const st = [...plan.steps]; [st[i - 1], st[i]] = [st[i], st[i - 1]]; void save({ steps: st }); }} aria-label={t('plan.up')}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className="btn-icon h-8 w-8" disabled={i === plan.steps.length - 1} onClick={() => { const st = [...plan.steps]; [st[i + 1], st[i]] = [st[i], st[i + 1]]; void save({ steps: st }); }} aria-label={t('plan.down')}>
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => void save({ steps: plan.steps.filter((x) => x.id !== s.id), current: Math.min(plan.current, Math.max(0, plan.steps.length - 2)) })} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {plan && (
        <button type="button" className="btn-secondary" onClick={() => void save({ steps: [...plan.steps, { id: `s${Date.now().toString(36)}`, kind: 'note', refId: null, text: '', done: false }] })}>
          <Plus className="h-4 w-4" />
          {t('plan.addStep')}
        </button>
      )}
      {!plan && <div className="parchment px-6 py-10 text-center italic">{t('plan.empty')}</div>}
    </div>
  );
}
