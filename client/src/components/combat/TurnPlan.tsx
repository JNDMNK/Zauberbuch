import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Check, ClipboardList, Pencil, Play, Trash2 } from 'lucide-react';
import {
  TURN_PLAN_KINDS,
  abilityModifier,
  attackBonus,
  characterSheetSchema, sheetPatch,
  compareByInitiative,
  lowestFreeSlot,
  type CharacterSheet,
  type CombatantDto,
  type EncounterDto,
  type SheetSpell,
  type TurnPlan,
  type TurnPlanKind,
} from '@zauberbuch/shared';
import { api, type SpellNameDto } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { syncPendingSheets } from '../../lib/offlineSheets';
import { useToast } from '../../context/ToastContext';
import { AttackRollDialog } from '../sheet/AttackRoll';
import { CastDialog } from '../sheet/Casting';
import { SheetContext, setIn, type Path, type SheetCtx } from '../sheet/SheetContext';
import { Modal } from '../Modal';
import { Alert, Spinner } from '../ui';

/** Angriffe des Bogens; in Tiergestalt die der Gestalt */
function attacksOf(sheet: CharacterSheet) {
  const ws = sheet.wildShape;
  if (ws.active)
    return ws.attacks.filter((a) => a.name.trim()).map((a) => ({ name: a.name, bonus: a.bonus, damage: a.damage, mod: 0, damageType: a.damageType, ammo: '' }));
  return sheet.attacks
    .filter((a) => a.name.trim())
    .map((a) => ({ name: a.name, bonus: attackBonus(sheet, a), damage: a.damage, mod: a.ability === 'none' ? 0 : abilityModifier(sheet.abilities[a.ability]), damageType: a.damageType, ammo: a.ammo }));
}

/** „Langschwert → Ork 1“ */
export function planTitle(t: TFunction, plan: TurnPlan, combatants: CombatantDto[]): string {
  const targets = plan.targets.map((id) => combatants.find((c) => c.id === id)).filter((c): c is CombatantDto => !!c);
  const what = plan.name || t(`turnPlan.kinds.${plan.kind}`);
  return `${what}${targets.length ? ` → ${targets.map((c) => (c.status === 'down' && c.kind === 'monster' ? `${c.name} (${t('combat.status.down')})` : c.name)).join(', ')}` : ''}`;
}

/** Nächsten Zug am Handy vorplanen: Aktion, Angriff oder Zauber aus dem Bogen, Ziele, Bonusaktion, Notiz */
export function TurnPlanDialog({ enc, c, onClose, onSaved }: { enc: EncounterDto; c: CombatantDto; onClose: () => void; onSaved: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [plan, setPlan] = useState<TurnPlan>(c.plan ?? { kind: 'attack', name: '', targets: [], bonus: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!c.characterId) return;
    api.character(c.characterId).then((r) => setSheet(characterSheetSchema.parse(r.character.data)), setError);
  }, [c.characterId]);
  const attacks = useMemo(() => (sheet ? attacksOf(sheet) : []), [sheet]);
  const spells = useMemo(() => {
    const all = (sheet?.spellcasting.spells ?? []).filter((s) => s.name.trim()).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
    const ready = (s: SheetSpell) => s.level === 0 || s.prepared || s.extra;
    return { ready: all.filter(ready), other: all.filter((s) => !ready(s)) };
  }, [sheet]);
  const patch = (p: Partial<TurnPlan>) => setPlan((x) => ({ ...x, ...p }));
  const save = async (next: TurnPlan | null) => {
    setBusy(true);
    try {
      const r = await api.setTurnPlan(c.id, next);
      onSaved(r.encounter);
      toast.success(t(next ? 'turnPlan.saved' : 'turnPlan.cleared'));
      onClose();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  const spell = plan.kind === 'spell' ? [...spells.ready, ...spells.other].find((s) => s.name === plan.name) : undefined;
  const noSlot = !!sheet && !!spell && spell.level > 0 && lowestFreeSlot(sheet, spell.level) === null;
  const needsName = plan.kind === 'attack' || plan.kind === 'spell';
  const others = [...enc.combatants].sort(compareByInitiative).filter((x) => x.id !== c.id || plan.targets.includes(x.id));
  const spellOption = (s: SheetSpell, i: number) => (
    <option key={`${s.name}-${i}`} value={s.name}>
      {s.name} ({s.level === 0 ? t('turnPlan.cantrip') : t('cast.slotLevel', { level: s.level })})
    </option>
  );
  return (
    <Modal open onClose={onClose} title={t('turnPlan.title', { name: c.name })} size="max-w-lg">
      <div className="space-y-4" data-testid="turn-plan-dialog">
        {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
        {!sheet && !error && <Spinner />}
        <fieldset>
          <legend className="label">{t('turnPlan.action')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {TURN_PLAN_KINDS.map((k: TurnPlanKind) => (
              <label key={k} className="chip-check !px-2.5 text-sm">
                <input type="radio" name="plan-kind" checked={plan.kind === k} onChange={() => patch({ kind: k, name: '' })} />
                {t(`turnPlan.kinds.${k}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {plan.kind === 'attack' && sheet && (
          <label className="block">
            <span className="label">{t('turnPlan.weapon')}</span>
            <select className="input" value={plan.name} onChange={(e) => patch({ name: e.target.value })}>
              <option value="">{t('plan.pick')}</option>
              {attacks.map((a, i) => (
                <option key={`${a.name}-${i}`} value={a.name}>
                  {a.name}
                </option>
              ))}
              {plan.name && !attacks.some((a) => a.name === plan.name) && <option value={plan.name}>{plan.name}</option>}
            </select>
            {attacks.length === 0 && <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('turnPlan.noAttacks')}</span>}
          </label>
        )}
        {plan.kind === 'spell' && sheet && (
          <label className="block">
            <span className="label">{t('turnPlan.spell')}</span>
            <select className="input" value={plan.name} onChange={(e) => patch({ name: e.target.value })}>
              <option value="">{t('plan.pick')}</option>
              {spells.ready.length > 0 && <optgroup label={t('turnPlan.prepared')}>{spells.ready.map(spellOption)}</optgroup>}
              {spells.other.length > 0 && <optgroup label={t('turnPlan.notPrepared')}>{spells.other.map(spellOption)}</optgroup>}
              {plan.name && !spell && <option value={plan.name}>{plan.name}</option>}
            </select>
            {noSlot && <span className="text-sm font-semibold text-red-800 dark:text-red-300">{t('cast.noSlots')}</span>}
          </label>
        )}
        <fieldset>
          <legend className="label">{t('turnPlan.targets')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {others.map((x) => (
              <label key={x.id} className={`chip-check !px-2.5 text-sm ${x.status === 'down' ? 'opacity-50' : ''}`}>
                <input type="checkbox" checked={plan.targets.includes(x.id)} onChange={(e) => patch({ targets: e.target.checked ? [...plan.targets, x.id] : plan.targets.filter((id) => id !== x.id) })} />
                <span className={x.kind === 'monster' ? 'text-red-800 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'}>{x.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          <span className="label">{t('turnPlan.bonus')}</span>
          <input className="input" value={plan.bonus} maxLength={120} onChange={(e) => patch({ bonus: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">{t('turnPlan.note')}</span>
          <input className="input" value={plan.note} maxLength={300} placeholder={t('turnPlan.notePlaceholder')} onChange={(e) => patch({ note: e.target.value })} />
        </label>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('turnPlan.hint')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {c.plan && (
            <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" disabled={busy} onClick={() => void save(null)}>
              <Trash2 className="h-4 w-4" />
              {t('turnPlan.clear')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || (needsName && !plan.name)} onClick={() => void save(plan)}>
            <Check className="h-4 w-4" />
            {t('turnPlan.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Vorgeplanten Angriff oder Zauber ausführen: Bogen laden, bekannten Würfeldialog öffnen, Änderungen (Platz, Munition) speichern */
function ExecutePlan({ characterId, plan, target, onClose, onDone }: { characterId: string; plan: TurnPlan; target: string; onClose: () => void; onDone: (slot: 'action' | 'bonus' | 'reaction' | null) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);
  const [storyId, setStoryId] = useState<string | null>(null);
  const [names, setNames] = useState<SpellNameDto[] | null>(null);
  const latest = useRef<CharacterSheet | null>(null);
  /** zuletzt gespeicherter Stand: nur Änderungen daran werden geschickt */
  const base = useRef<CharacterSheet | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    let gone = false;
    // erst offline gemerkte Änderungen hochladen, damit nichts überschrieben wird
    void syncPendingSheets()
      .catch(() => undefined)
      .then(() => Promise.all([api.character(characterId), plan.kind === 'spell' ? api.spellNames().then((r) => r.spells, () => []) : []]))
      .then(
        ([r, spells]) => {
          if (gone) return;
          base.current = latest.current = characterSheetSchema.parse(r.character.data);
          setStoryId(r.character.story?.id ?? null);
          setNames(spells);
          setSheet(latest.current);
        },
        (err) => {
          if (gone) return;
          toast.error(errorMessage(t, err));
          onClose();
        },
      );
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId]);
  const flush = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    const sent = latest.current;
    const patch = sent && base.current && sheetPatch(base.current, sent);
    if (patch) api.patchCharacter(characterId, patch).then(() => (base.current = sent), (err) => toast.error(errorMessage(t, err)));
  }, [characterId, t, toast]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);
  const set = useCallback((path: Path, value: unknown) => {
    if (!latest.current) return;
    latest.current = setIn(latest.current, path, value);
    setSheet(latest.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    // mehrere Änderungen eines Wurfs (Platz und Konzentration) zusammen speichern
    timer.current = window.setTimeout(() => flushRef.current(), 50);
  }, []);
  const ctx = useMemo<SheetCtx | null>(
    () =>
      sheet && {
        sheet,
        set,
        readOnly: false,
        lifestyles: [],
        languages: [],
        tools: [],
        gods: [],
        items: { data: null, reload: () => undefined },
        catalog: [],
        storyId,
        characterId,
        sources: null,
        milestone: { active: false, level: null, isStoryDm: false, grant: async () => undefined, inspire: async () => undefined },
      },
    [sheet, set, storyId, characterId],
  );
  const attack = sheet && plan.kind === 'attack' ? attacksOf(sheet).find((a) => a.name === plan.name) : undefined;
  const spell = sheet && plan.kind === 'spell' ? sheet.spellcasting.spells.find((s) => s.name === plan.name) : undefined;
  const missing = !!sheet && !attack && !spell;
  useEffect(() => {
    if (!missing) return;
    toast.error(t('turnPlan.missing', { name: plan.name }));
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  if (!ctx || missing) return null;
  return (
    <SheetContext.Provider value={ctx}>
      {attack && <AttackRollDialog {...attack} name={target ? `${attack.name.slice(0, 50)} → ${target.slice(0, 40)}` : attack.name} onClose={onClose} onDone={() => onDone('action')} />}
      {spell && (
        <CastDialog
          spell={spell}
          info={names?.find((n) => n.slug === spell.slug) ?? null}
          onClose={onClose}
          onDone={(time) => onDone(time === 'bonus_action' ? 'bonus' : time === 'reaction' ? 'reaction' : time === 'longer' ? null : 'action')}
        />
      )}
    </SheetContext.Provider>
  );
}

/** Auf der Karte des Teilnehmers: „Zug planen“ bzw. der Plan; am eigenen Zug direkt ausführbar (DM sieht ihn nur) */
export function TurnPlanBox({ enc, c, onChange }: { enc: EncounterDto; c: CombatantDto; onChange: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [running, setRunning] = useState(false);
  const active = enc.turnCombatantId === c.id;
  const plan = c.plan;
  const mark = (slot: 'action' | 'bonus' | 'reaction' | null) => {
    if (slot) api.turnState(c.id, { [slot]: true }).then((r) => onChange(r.encounter), (err) => toast.error(errorMessage(t, err)));
  };
  const dialogs = (
    <>
      {editing && <TurnPlanDialog enc={enc} c={c} onClose={() => setEditing(false)} onSaved={onChange} />}
      {running && plan && c.characterId && (
        <ExecutePlan characterId={c.characterId} plan={plan} target={plan.targets.length === 1 ? (enc.combatants.find((x) => x.id === plan.targets[0])?.name ?? '') : ''} onClose={() => setRunning(false)} onDone={mark} />
      )}
    </>
  );
  if (!plan)
    return c.canPlan ? (
      <>
        <button type="button" className="btn-secondary w-full justify-center !py-1.5" onClick={() => setEditing(true)}>
          <ClipboardList className="h-4 w-4" />
          {t('turnPlan.open')}
        </button>
        {dialogs}
      </>
    ) : null;
  const rollable = plan.kind === 'attack' || plan.kind === 'spell';
  return (
    <div className={`space-y-1.5 rounded-lg border px-3 py-2 text-sm ${active ? 'border-red-700/60 bg-red-50 dark:bg-red-950/30' : 'border-parchment-400/70 bg-parchment-100/70 dark:border-night-700 dark:bg-night-900/60'}`} data-testid="turn-plan">
      <p className="flex items-start gap-1.5">
        <ClipboardList className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 break-words">
          <span className="sheet-label">{t('turnPlan.label')}</span> <strong>{planTitle(t, plan, enc.combatants)}</strong>
        </span>
        {c.canPlan && (
          <button type="button" className="btn-icon h-7 w-7 shrink-0" onClick={() => setEditing(true)} title={t('turnPlan.edit')} aria-label={t('turnPlan.edit')}>
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </p>
      {plan.bonus && (
        <p>
          <span className="sheet-label">{t('combat.turn.bonus')}</span> {plan.bonus}
        </p>
      )}
      {plan.note && <p className="italic">{plan.note}</p>}
      {active && c.canPlan && !c.turnState.action && (
        <button type="button" className="btn-primary w-full justify-center !py-1.5" onClick={() => (rollable ? setRunning(true) : mark('action'))}>
          {rollable ? <Play className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {t(plan.kind === 'spell' ? 'turnPlan.cast' : plan.kind === 'attack' ? 'turnPlan.attack' : 'turnPlan.done')}
        </button>
      )}
      {dialogs}
    </div>
  );
}
