import { useEffect, useState, type FormEvent } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Castle, Check, Pencil, Plus, Swords, Trash2, X } from 'lucide-react';
import { eventTitle, type CombatEventDto, type CombatEventInput, type CombatNotice, type EncounterDto, type EventMonster, type MonsterTemplateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** Geplante Ereignisse im Kampf (nur DM): Liste, Formular und der Kasten mit allem, was gerade fällig ist */

type Act = (fn: () => Promise<{ encounter: EncounterDto; notices?: CombatNotice[] }>) => Promise<void>;
const MUTED = 'text-xs text-parchment-700 dark:text-parchment-400';

const whenText = (t: TFunction, e: Pick<CombatEventDto, 'round' | 'initiative' | 'repeat'>) =>
  e.initiative === null ? t(e.repeat ? 'combatEvents.everyRound' : 'combatEvents.whenRound', { round: e.round }) : t(e.repeat ? 'combatEvents.everyInit' : 'combatEvents.whenInit', { round: e.round, initiative: e.initiative });
const monsterText = (list: EventMonster[]) => list.map((m) => `${m.count}× ${m.name}`).join(', ');

/** Eingetreten und noch nicht abgehakt: bleibt stehen, bis der DM „Erledigt“ tippt */
export function CombatEventBox({ enc, act }: { enc: EncounterDto; act: Act }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const due = enc.events.filter((e) => e.fired && !e.fired.done);
  if (!due.length) return null;
  const run = async (e: CombatEventDto, what: 'done' | 'arrive') => {
    setBusy(true);
    await act(() => api.combatEvent(enc.id, e.id, what));
    setBusy(false);
  };
  return (
    <ul className="space-y-1.5" role="status" aria-label={t('combatEvents.box')} data-testid="combat-events-due">
      {due.map((e) => {
        const f = e.fired!;
        const wait = e.monsters.length > 0 && !f.names.length;
        return (
          <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-violet-600 bg-violet-100 px-3 py-1.5 text-sm text-violet-950 dark:border-violet-500 dark:bg-violet-950 dark:text-violet-100">
            <CalendarClock className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-[12rem] flex-1">
              <strong className="break-words">{eventTitle(e)}</strong>
              <span className="ml-2 text-xs">{whenText(t, e)}</span>
              {e.note && <p className="whitespace-pre-wrap break-words">{e.note}</p>}
              {f.names.length > 0 && <p className="text-xs">{t('combatEvents.arrivedNames', { names: f.names.join(', ') })}</p>}
              {wait && e.title && <p className="text-xs">{t('combatEvents.waiting', { names: monsterText(e.monsters) })}</p>}
              {f.problem && <p className="text-xs font-semibold">{t(f.problem === 'full' ? 'combatEvents.problemFull' : 'combatEvents.problemMissing')}</p>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {wait && (
                <button type="button" className="btn-primary min-h-9 !px-2.5 !py-0.5 text-sm" disabled={busy} onClick={() => void run(e, 'arrive')}>
                  <Swords className="h-4 w-4" />
                  {t('combatEvents.arrive')}
                </button>
              )}
              <button type="button" className="btn-secondary min-h-9 !px-2.5 !py-0.5 text-sm" disabled={busy} onClick={() => void run(e, 'done')}>
                <Check className="h-4 w-4" />
                {t('combatEvents.done')}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** vor dem Start: was geplant ist, und der Weg zum Planen */
export function CombatEventStrip({ enc, onOpen }: { enc: EncounterDto; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="combat-events-strip">
      <button type="button" className="btn-secondary !px-3 !py-1" onClick={onOpen}>
        <CalendarClock className="h-4 w-4" />
        {enc.events.length ? t('combatEvents.buttonCount', { count: enc.events.length }) : t('combatEvents.button')}
      </button>
      {enc.events.map((e) => (
        <span key={e.id} className="badge max-w-full bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">
          <span className="truncate">
            {whenText(t, e)}: {eventTitle(e)}
          </span>
        </span>
      ))}
    </div>
  );
}

type Draft = { id: string | null; title: string; note: string; round: string; atInitiative: boolean; initiative: string; repeat: boolean; monsters: EventMonster[]; auto: boolean };
const draftOf = (e: CombatEventDto): Draft => ({ id: e.id, title: e.title, note: e.note, round: String(e.round), atInitiative: e.initiative !== null, initiative: String(e.initiative ?? 20), repeat: e.repeat, monsters: e.monsters, auto: e.auto });

export function CombatEventsDialog({ enc, act, onClose }: { enc: EncounterDto; act: Act; onClose: () => void }) {
  const { t } = useTranslation();
  const started = !!enc.turnCombatantId;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const run: Act = async (fn) => {
    setBusy(true);
    await act(fn);
    setBusy(false);
  };
  const fresh: Draft = { id: null, title: '', note: '', round: String(started ? enc.round + 1 : 2), atInitiative: false, initiative: '20', repeat: false, monsters: [], auto: true };
  return (
    <Modal open onClose={onClose} title={draft?.id ? t('combatEvents.edit') : draft ? t('combatEvents.add') : t('combatEvents.title')} size="max-w-xl">
      {draft ? (
        <EventForm
          start={draft}
          storyId={enc.storyId}
          onCancel={() => setDraft(null)}
          onSave={async (data) => {
            let ok = false;
            await act(async () => {
              const r = await api.saveCombatEvent(enc.id, draft.id, data);
              ok = true;
              return r;
            });
            if (ok) setDraft(null);
          }}
        />
      ) : (
        <div className="space-y-4" data-testid="combat-events">
          <p className={MUTED}>{t('combatEvents.hint')}</p>
          {enc.events.length === 0 ? (
            <p className="text-sm italic">{t('combatEvents.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {enc.events.map((e) => {
                const past = !e.fired && !e.repeat && e.round < enc.round;
                return (
                  <li key={e.id} className="parchment flex items-start gap-2 p-3">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="break-words font-semibold">{eventTitle(e)}</p>
                      <p>{whenText(t, e)}</p>
                      {e.title && e.monsters.length > 0 && <p className="break-words">{monsterText(e.monsters)}</p>}
                      {e.monsters.length > 0 && e.auto && <p className={MUTED}>{t('combatEvents.autoShort')}</p>}
                      {e.note && <p className={`${MUTED} whitespace-pre-wrap break-words`}>{e.note}</p>}
                      {e.fired && <p className="text-xs text-emerald-800 dark:text-emerald-300">{t('combatEvents.happened', { round: e.fired.round })}</p>}
                      {past && <p className="text-xs text-amber-800 dark:text-amber-300">{t('combatEvents.past')}</p>}
                      {e.monsters.length > 0 && !e.fired && started && !enc.ended && (
                        <button type="button" className="btn-secondary mt-1.5 !px-2 !py-0.5 text-xs" disabled={busy} onClick={() => void run(() => api.combatEvent(enc.id, e.id, 'arrive'))}>
                          <Swords className="h-3.5 w-3.5" />
                          {t('combatEvents.arriveNow')}
                        </button>
                      )}
                    </div>
                    <button type="button" className="btn-icon h-9 w-9" disabled={busy} onClick={() => setDraft(draftOf(e))} aria-label={`${t('common.edit')}: ${eventTitle(e)}`} title={t('common.edit')}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="btn-icon h-9 w-9 text-red-700 dark:text-red-400"
                      disabled={busy}
                      onClick={() => window.confirm(t('combatEvents.confirmDelete', { title: eventTitle(e) })) && void run(() => api.deleteCombatEvent(enc.id, e.id))}
                      aria-label={`${t('common.delete')}: ${eventTitle(e)}`}
                      title={t('common.delete')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => setDraft(fresh)}>
              <Plus className="h-4 w-4" />
              {t('combatEvents.add')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDraft({ ...fresh, title: t('combatEvents.lairTitle'), round: String(started ? enc.round : 1), atInitiative: true, repeat: true })}>
              <Castle className="h-4 w-4" />
              {t('combatEvents.lair')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function EventForm({ start, storyId, onSave, onCancel }: { start: Draft; storyId: string; onSave: (data: CombatEventInput) => Promise<void>; onCancel: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState(start);
  const [templates, setTemplates] = useState<MonsterTemplateDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.monsterTemplates(storyId).then((r) => setTemplates(r.templates), () => setTemplates([]));
  }, [storyId]);
  const set = (x: Partial<Draft>) => setD((v) => ({ ...v, ...x }));
  const setMonster = (at: number, x: Partial<EventMonster>) => set({ monsters: d.monsters.map((m, n) => (n === at ? { ...m, ...x } : m)) });
  const round = Number(d.round);
  const roundOk = /^\d{1,3}$/.test(d.round) && round >= 1;
  const initOk = !d.atInitiative || (/^-?\d{1,2}$/.test(d.initiative) && Number(d.initiative) >= -20);
  const ok = roundOk && initOk && (!!d.title.trim() || d.monsters.length > 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    await onSave({ title: d.title, note: d.note, round, initiative: d.atInitiative ? Number(d.initiative) : null, repeat: d.repeat, monsters: d.monsters, auto: d.monsters.length > 0 && d.auto });
    setBusy(false);
  };
  return (
    <form className="space-y-4" onSubmit={submit} data-testid="combat-event-form">
      <div>
        <label htmlFor="ev-title" className="label">
          {t('combatEvents.name')}
        </label>
        <input id="ev-title" className="input" value={d.title} maxLength={80} autoFocus onChange={(e) => set({ title: e.target.value })} placeholder={t('combatEvents.namePlaceholder')} />
      </div>
      <fieldset className="space-y-2">
        <legend className="label">{t('combatEvents.when')}</legend>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            {t(d.repeat ? 'combatEvents.fromRound' : 'combatEvents.round')}
            <input className="input !w-20 text-center" inputMode="numeric" value={d.round} onChange={(e) => set({ round: e.target.value.replace(/\D/g, '').slice(0, 3) })} aria-invalid={!roundOk} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={d.repeat} onChange={(e) => set({ repeat: e.target.checked })} />
            {t('combatEvents.repeat')}
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="ev-when" checked={!d.atInitiative} onChange={() => set({ atInitiative: false })} />
            {t('combatEvents.atStart')}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="ev-when" checked={d.atInitiative} onChange={() => set({ atInitiative: true })} />
            {t('combatEvents.atInitiative')}
          </label>
          {d.atInitiative && <input className="input !w-20 text-center" value={d.initiative} onChange={(e) => set({ initiative: e.target.value.replace(/[^\d-]/g, '').slice(0, 3) })} aria-label={t('combatEvents.initiative')} aria-invalid={!initOk} />}
        </div>
        {d.atInitiative && <p className={MUTED}>{t('combatEvents.initiativeHint')}</p>}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="label">{t('combatEvents.monsters')}</legend>
        {d.monsters.map((m, n) => (
          <div key={m.templateId} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="event-monster">
            <select className="input !w-20 !py-1" value={m.count} onChange={(e) => setMonster(n, { count: Number(e.target.value) })} aria-label={t('combatEvents.count', { name: m.name })}>
              {Array.from({ length: 20 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}×
                </option>
              ))}
            </select>
            <span className="min-w-32 flex-1 break-words font-semibold">{m.name}</span>
            <label className="flex items-center gap-1.5" title={t('combatEvents.hiddenHint')}>
              <input type="checkbox" checked={m.hidden} onChange={(e) => setMonster(n, { hidden: e.target.checked })} />
              {t('combatEvents.hidden')}
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={m.allied} onChange={(e) => setMonster(n, { allied: e.target.checked })} />
              {t('combatEvents.ally')}
            </label>
            <button type="button" className="btn-icon h-8 w-8" onClick={() => set({ monsters: d.monsters.filter((_, i) => i !== n) })} aria-label={t('combatEvents.removeMonster', { name: m.name })}>
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {!templates ? (
          <Spinner className="h-4 w-4" />
        ) : templates.length === 0 ? (
          <p className={MUTED}>{t('combatEvents.noMonsters')}</p>
        ) : (
          d.monsters.length < 10 && (
            <select
              className="input"
              value=""
              aria-label={t('combatEvents.monsters')}
              onChange={(e) => {
                const m = templates.find((x) => x.id === e.target.value);
                if (m) set({ monsters: [...d.monsters, { templateId: m.id, name: m.name, count: 1, hidden: false, allied: false }] });
              }}
            >
              <option value="">{t('combatEvents.pickMonster')}</option>
              {templates
                .filter((x) => !d.monsters.some((m) => m.templateId === x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          )
        )}
        {d.monsters.length > 0 && (
          <div className="flex flex-col gap-1.5 text-sm">
            {([true, false] as const).map((auto) => (
              <label key={String(auto)} className="flex items-center gap-2">
                <input type="radio" name="ev-auto" checked={d.auto === auto} onChange={() => set({ auto })} />
                {t(auto ? 'combatEvents.auto' : 'combatEvents.remind')}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div>
        <label htmlFor="ev-note" className="label">
          {t('combatEvents.note')}
        </label>
        <textarea id="ev-note" className="input" rows={2} maxLength={500} value={d.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('combatEvents.notePlaceholder')} />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={!ok || busy}>
          {busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {t('combatEvents.save')}
        </button>
      </div>
    </form>
  );
}
