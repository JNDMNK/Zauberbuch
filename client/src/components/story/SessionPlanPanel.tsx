import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ImageIcon, ListOrdered, Play, Plus, Trash2 } from 'lucide-react';
import { PLAN_STEP_KINDS, type PlanStep, type PlanStepKind, type SessionPlanDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Alert, PageSpinner } from '../ui';
import { resizeImage } from '../sheet/ImageField';
import { PrepCheck } from './PrepCheck';
import { useStoredFlag } from '../../hooks/useStoredFlag';

type Ref = { id: string; name: string };

/**
 * Infotafel → Ablauf (nur DM): Sitzungsplan mit Schritten (Notiz, Karte, Kampf, Handout, schwarzes Brett). Am Spielabend
 * schaltet der DM Schritt für Schritt durch; „Zeigen“ öffnet Karte/Handout bei den Spielern, öffnet das Brett bzw. den
 * Kampf – auf Wunsch zusätzlich auf der Tisch-Anzeige.
 */
export function SessionPlanPanel({ storyId, embedded = false, startOpen = false, planId = null }: { storyId: string; embedded?: boolean; startOpen?: boolean; planId?: string | null }) {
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
  // gezielt geöffneter Ablauf (Spielabend starten)
  useEffect(() => {
    if (planId) setOpenId(planId);
  }, [planId]);
  const [error, setError] = useState<unknown>(null);
  const [refs, setRefs] = useState<Record<Exclude<PlanStepKind, 'note' | 'scene'>, Ref[]>>({ map: [], combat: [], handout: [], board: [] });
  const [sounds, setSounds] = useState<Ref[]>([]);
  const [toTv, setToTv] = useState(true);
  // Szenen beim Weiterschalten automatisch starten (Musik, Wetter, Anzeige)
  const [autoScene, setAutoScene] = useStoredFlag('plan-auto-scene', true);
  const [templates, setTemplates] = useState<Ref[]>([]);
  const [busy, setBusy] = useState(false);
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
    api.encounterTemplates().then((r) => setTemplates(r.templates.map((x) => ({ id: x.id, name: x.name }))), () => undefined);
    api.sounds(storyId).then((r) => setSounds(r.sounds.filter((x) => x.kind === 'music').map((x) => ({ id: x.id, name: x.name }))), () => undefined);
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
      if (s.kind === 'scene' && s.scene) {
        // Szene: Anzeige, Musik und Wetter auf einen Klick
        const sc = s.scene;
        if (sc.mapId) {
          await api.presentMap(sc.mapId);
          if (toTv) await api.setDisplay(storyId, { kind: 'map', id: sc.mapId });
        } else if (toTv && (sc.imageUrl || sc.title)) await api.setDisplay(storyId, { kind: 'scene', imageUrl: sc.imageUrl, title: sc.title, subtitle: '' });
        const amb: Parameters<typeof api.setAmbience>[1] = {};
        if (sc.soundId === 'stop') amb.playing = false;
        else if (sc.soundId) Object.assign(amb, { soundId: sc.soundId, playing: true });
        if (sc.weather !== 'keep') amb.weather = sc.weather;
        if (Object.keys(amb).length) await api.setAmbience(storyId, amb);
        return void toast.success(t('plan.sceneStarted'));
      }
      if (s.kind === 'combat' && plan) {
        // Kampf: Vorlage und Karte laden, Initiative anfordern, auf den TV und zur Kampfhilfe
        const r = await api.startPlanCombat(plan.id, s.id);
        setPlans((l) => l?.map((p) => (p.id === plan.id ? r.plan : p)) ?? null);
        if (toTv) await api.setDisplay(storyId, { kind: 'combat', id: r.encounterId });
        toast.success(r.requested ? t('plan.combat.startedInitiative', { count: r.requested }) : t('plan.combat.started'));
        return navigate(`/combat/${r.encounterId}`);
      }
      if (s.kind === 'map' && s.refId) await api.presentMap(s.refId);
      if (s.kind === 'handout' && s.refId) await api.showHandout(s.refId);
      if (s.kind === 'board' && s.refId) await api.updateQuestBoard(s.refId, { open: true });
      if (toTv && s.refId && s.kind !== 'note' && s.kind !== 'scene' && s.kind !== 'combat') await api.setDisplay(storyId, { kind: s.kind, id: s.refId });
      toast.success(t('plan.shown'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  /**
   * Schritt wechseln; Szenen starten dabei automatisch (falls eingeschaltet). Kämpfe nur mit „Weiter“ – ein Klick auf
   * die Nummer soll nicht versehentlich bei allen die Initiative anfordern.
   */
  const move = async (input: { current: number; steps?: PlanStep[] }, next = false) => {
    if (!plan || busy || input.current === plan.current) return;
    const step = plan.steps[input.current];
    setBusy(true);
    try {
      await save(input);
      if (autoScene && step && canShow(step) && (step.kind === 'scene' || (step.kind === 'combat' && next && !step.done))) await show(step);
    } finally {
      setBusy(false);
    }
  };
  const refName = (s: PlanStep) => (s.kind === 'scene' ? (s.scene?.title || refs.map.find((r) => r.id === s.scene?.mapId)?.name || '') : s.kind === 'combat' && s.combat?.templateId ? (templates.find((r) => r.id === s.combat?.templateId)?.name ?? t('plan.combat.foreign')) : s.kind === 'note' || !s.refId ? '' : (refs[s.kind].find((r) => r.id === s.refId)?.name ?? '?'));
  const canShow = (s: PlanStep) => (s.kind === 'scene' ? !!s.scene && (!!s.scene.mapId || !!s.scene.imageUrl || !!s.scene.title || !!s.scene.soundId || s.scene.weather !== 'keep') : s.kind !== 'note' && (!!s.refId || (s.kind === 'combat' && !!s.combat?.templateId)));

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
            <button type="button" className="btn-secondary !py-1" disabled={plan.current <= 0} onClick={() => void move({ current: plan.current - 1 })}>
              <ChevronLeft className="h-4 w-4" />
              {t('plan.prev')}
            </button>
            {canShow(cur) && (
              <button type="button" className="btn-primary !py-1" disabled={busy} onClick={() => (setBusy(true), void show(cur).finally(() => setBusy(false)))}>
                <Play className="h-4 w-4" />
                {cur.kind === 'combat' && cur.combat?.templateId && !refs.combat.some((r) => r.id === cur.refId) ? t('plan.combat.start') : t(`plan.show.${cur.kind}`)}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary !py-1"
              disabled={busy || plan.current >= plan.steps.length - 1}
              onClick={() => void move({ current: plan.current + 1, steps: plan.steps.map((s, i) => (i === plan.current ? { ...s, done: true } : s)) }, true)}
            >
              {t('plan.next')}
              <ChevronRight className="h-4 w-4" />
            </button>
            <label className="ml-auto flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={toTv} onChange={(e) => setToTv(e.target.checked)} />
              {t('plan.toTv')}
            </label>
            <label className="flex items-center gap-1.5 text-sm" title={t('plan.autoSceneHint')}>
              <input type="checkbox" checked={autoScene} onChange={(e) => setAutoScene(e.target.checked)} data-testid="plan-auto-scene" />
              {t('plan.autoScene')}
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
        <PrepCheck storyId={storyId} planId={plan?.id ?? null} />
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

      <PrepCheck storyId={storyId} planId={plan?.id ?? null} />
      {nowBox}

      {plan && (
        <ol className="space-y-2">
          {plan.steps.map((s, i) => (
            <li key={s.id} className={`parchment flex flex-wrap items-start gap-2 p-3 ${i === plan.current ? 'ring-2 ring-amber-500' : ''} ${s.done ? 'opacity-60' : ''}`}>
              <button type="button" className="btn-icon h-8 w-8" onClick={() => void move({ current: i })} aria-label={t('plan.goto', { n: i + 1 })} title={t('plan.goto', { n: i + 1 })}>
                {s.done ? <Check className="h-4 w-4 text-emerald-700" /> : <span className="text-sm font-bold">{i + 1}</span>}
              </button>
              <select className="input !w-auto !py-1" value={s.kind} onChange={(e) => void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, kind: e.target.value as PlanStepKind, refId: null, combat: null } : x)) })} aria-label={t('plan.kind')}>
                {PLAN_STEP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`plan.kinds.${k}`)}
                  </option>
                ))}
              </select>
              {s.kind === 'scene' && <SceneStepEditor storyId={storyId} step={s} maps={refs.map} sounds={sounds} onChange={(scene) => void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, scene } : x)) })} />}
              {s.kind === 'combat' && <CombatStepEditor step={s} fights={refs.combat} templates={templates} maps={refs.map} onChange={(p) => void save({ steps: plan.steps.map((x) => (x.id === s.id ? { ...x, ...p } : x)) })} />}
              {s.kind !== 'note' && s.kind !== 'scene' && s.kind !== 'combat' && (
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
        <button type="button" className="btn-secondary" onClick={() => void save({ steps: [...plan.steps, { id: `s${Date.now().toString(36)}`, kind: 'note', refId: null, text: '', done: false, scene: null, combat: null }] })}>
          <Plus className="h-4 w-4" />
          {t('plan.addStep')}
        </button>
      )}
      {!plan && <div className="parchment px-6 py-10 text-center italic">{t('plan.empty')}</div>}
    </div>
  );
}

type CombatPlan = NonNullable<PlanStep['combat']>;
const EMPTY_COMBAT: CombatPlan = { templateId: null, mapId: null, initiative: true };

/** Kampf-Schritt: vorbereiteter Kampf oder Begegnungsvorlage, Karte, Initiative beim Start */
function CombatStepEditor({ step, fights, templates, maps, onChange }: { step: PlanStep; fights: Ref[]; templates: Ref[]; maps: Ref[]; onChange: (p: Partial<PlanStep>) => void }) {
  const { t } = useTranslation();
  const c = step.combat ?? EMPTY_COMBAT;
  const value = c.templateId ? `t:${c.templateId}` : step.refId ? `e:${step.refId}` : '';
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5 rounded-md bg-parchment-100/70 p-2 text-sm dark:bg-night-900/50" data-testid="combat-step">
      <select
        className="input !w-auto max-w-full !py-1"
        value={value}
        onChange={(e) => {
          const [kind, id] = [e.target.value.slice(0, 1), e.target.value.slice(2)];
          onChange({ refId: kind === 'e' ? id : null, combat: { ...c, templateId: kind === 't' ? id : null } });
        }}
        aria-label={t('plan.combat.source')}
      >
        <option value="">{t('plan.pick')}</option>
        <optgroup label={t('plan.combat.templates')}>
          {templates.map((r) => (
            <option key={r.id} value={`t:${r.id}`}>
              {r.name}
            </option>
          ))}
          {c.templateId && !templates.some((r) => r.id === c.templateId) && <option value={value}>{t('plan.combat.foreign')}</option>}
        </optgroup>
        <optgroup label={t('plan.combat.fights')}>
          {fights.map((r) => (
            <option key={r.id} value={`e:${r.id}`}>
              {r.name}
            </option>
          ))}
        </optgroup>
      </select>
      <select className="input !w-auto max-w-full !py-1" value={c.mapId ?? ''} onChange={(e) => onChange({ combat: { ...c, mapId: e.target.value || null } })} aria-label={t('plan.combat.map')}>
        <option value="">{t(c.templateId ? 'plan.combat.noMap' : 'plan.combat.keepMap')}</option>
        {maps.map((m) => (
          <option key={m.id} value={m.id}>
            {t('plan.scene.mapOption', { name: m.name })}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={c.initiative} onChange={(e) => onChange({ combat: { ...c, initiative: e.target.checked } })} />
        {t('plan.combat.initiative')}
      </label>
      {templates.length === 0 && <p className="w-full text-xs text-parchment-700 dark:text-parchment-400">{t('plan.combat.templateHint')}</p>}
    </div>
  );
}

type Scene = NonNullable<PlanStep['scene']>;
const EMPTY_SCENE: Scene = { mapId: null, imageUrl: null, title: '', soundId: null, weather: 'keep' };

/** Szenen-Schritt: Karte oder Stimmungsbild, Musik, Wetter */
function SceneStepEditor({ storyId, step, maps, sounds, onChange }: { storyId: string; step: PlanStep; maps: Ref[]; sounds: Ref[]; onChange: (s: Scene) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const sc = step.scene ?? EMPTY_SCENE;
  const set = (p: Partial<Scene>) => onChange({ ...sc, ...p });
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5 rounded-md bg-parchment-100/70 p-2 text-sm dark:bg-night-900/50" data-testid="scene-step">
      <select className="input !w-auto !py-1" value={sc.mapId ?? ''} onChange={(e) => set({ mapId: e.target.value || null })} aria-label={t('plan.scene.map')}>
        <option value="">{t('plan.scene.noMap')}</option>
        {maps.map((m) => (
          <option key={m.id} value={m.id}>
            {t('plan.scene.mapOption', { name: m.name })}
          </option>
        ))}
      </select>
      {!sc.mapId && (
        <>
          <input className="input !w-40 !py-1" value={sc.title} maxLength={120} placeholder={t('plan.scene.titlePlaceholder')} onChange={(e) => set({ title: e.target.value })} aria-label={t('plan.scene.title')} />
          <label className="btn-ghost cursor-pointer !px-2 !py-1 text-xs">
            <ImageIcon className="h-3.5 w-3.5" />
            {sc.imageUrl ? t('plan.scene.imageChange') : t('plan.scene.image')}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  set({ imageUrl: (await api.uploadDmNoteImage(storyId, await resizeImage(f, 2400))).url });
                } catch (err) {
                  toast.error(errorMessage(t, err));
                }
              }}
            />
          </label>
          {sc.imageUrl && <img src={sc.imageUrl} alt="" className="h-8 w-12 rounded object-cover" />}
        </>
      )}
      <select className="input !w-auto !py-1" value={sc.soundId ?? ''} onChange={(e) => set({ soundId: e.target.value || null })} aria-label={t('plan.scene.sound')}>
        <option value="">{t('plan.scene.soundKeep')}</option>
        <option value="stop">{t('plan.scene.soundStop')}</option>
        {sounds.map((m) => (
          <option key={m.id} value={m.id}>
            ♪ {m.name}
          </option>
        ))}
      </select>
      <select className="input !w-auto !py-1" value={sc.weather} onChange={(e) => set({ weather: e.target.value as Scene['weather'] })} aria-label={t('plan.scene.weather')}>
        <option value="keep">{t('plan.scene.weatherKeep')}</option>
        {(['none', 'rain', 'storm', 'snow', 'fog', 'flicker', 'embers'] as const).map((w) => (
          <option key={w} value={w}>
            {t(`ambience.weathers.${w}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
