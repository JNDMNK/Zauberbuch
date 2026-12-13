import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EyeOff, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import type { FactionDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Alert, PageSpinner } from '../ui';

const REP_CLS: Record<number, string> = {
  [-3]: 'bg-red-700',
  [-2]: 'bg-red-500',
  [-1]: 'bg-orange-400',
  0: 'bg-neutral-400',
  1: 'bg-lime-500',
  2: 'bg-emerald-500',
  3: 'bg-emerald-700',
};

/** Infotafel → Fraktionen: Ansehen der Gruppe von −3 (verfeindet) bis +3 (verbündet) */
export function FactionsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<FactionDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [edit, setEdit] = useState<FactionDto | 'new' | null>(null);
  const load = useCallback(() => {
    api.factions(storyId).then((r) => (setList(r.factions), setCanManage(r.canManage)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'factions' && e.storyId === storyId, load);
  const manage = canManage && !readOnly;
  const setRep = async (f: FactionDto, reputation: number) => {
    try {
      const r = await api.updateFaction(f.id, { reputation: Math.max(-3, Math.min(3, reputation)) });
      setList((l) => l?.map((x) => (x.id === f.id ? r.faction : x)) ?? null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!list) return <PageSpinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'factions.hintDm' : 'factions.hint')}</p>
        {manage && (
          <button type="button" className="btn-primary" onClick={() => setEdit('new')}>
            <Plus className="h-4 w-4" />
            {t('factions.add')}
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(manage ? 'factions.emptyDm' : 'factions.empty')}</div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {list.map((f) => (
            <li key={f.id} className="parchment space-y-2 p-4">
              <div className="flex items-start gap-2">
                <h3 className="flex-1 font-display text-lg font-bold">{f.name}</h3>
                {!f.public && (
                  <span className="badge bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                    <EyeOff className="mr-0.5 inline h-3 w-3" />
                    {t('factions.hidden')}
                  </span>
                )}
                {manage && (
                  <button type="button" className="btn-icon h-8 w-8" onClick={() => setEdit(f)} aria-label={`${t('common.edit')}: ${f.name}`}>
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {manage && (
                  <button type="button" className="btn-icon h-7 w-7" disabled={f.reputation <= -3} onClick={() => void setRep(f, f.reputation - 1)} aria-label={t('factions.down')}>
                    <Minus className="h-4 w-4" />
                  </button>
                )}
                <div className="flex flex-1 gap-1" role="meter" aria-valuemin={-3} aria-valuemax={3} aria-valuenow={f.reputation} aria-label={t('factions.reputation')}>
                  {[-3, -2, -1, 0, 1, 2, 3].map((n) => (
                    <span key={n} className={`h-2.5 flex-1 rounded-full ${n === f.reputation ? REP_CLS[n] : 'bg-parchment-300/60 dark:bg-night-700'}`} />
                  ))}
                </div>
                {manage && (
                  <button type="button" className="btn-icon h-7 w-7" disabled={f.reputation >= 3} onClick={() => void setRep(f, f.reputation + 1)} aria-label={t('factions.up')}>
                    <Plus className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-sm font-semibold">
                {f.reputation > 0 ? '+' : ''}
                {f.reputation} · {t(`factions.levels.l${f.reputation + 3}`)}
              </p>
              {f.description && <p className="whitespace-pre-wrap text-sm">{f.description}</p>}
            </li>
          ))}
        </ul>
      )}
      {edit && <FactionForm storyId={storyId} faction={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), load())} />}
    </div>
  );
}

function FactionForm({ storyId, faction, onClose, onSaved }: { storyId: string; faction: FactionDto | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [f, setF] = useState({ name: faction?.name ?? '', description: faction?.description ?? '', reputation: faction?.reputation ?? 0, public: faction?.public ?? true });
  return (
    <Modal open onClose={onClose} title={faction ? t('factions.edit', { name: faction.name }) : t('factions.add')} size="max-w-lg">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (faction) await api.updateFaction(faction.id, f);
            else await api.createFaction(storyId, f);
            onSaved();
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
        }}
      >
        <label className="block">
          <span className="label">{t('factions.name')}</span>
          <input className="input" value={f.name} maxLength={80} required autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">{t('factions.reputation')}</span>
          <select className="input" value={f.reputation} onChange={(e) => setF({ ...f, reputation: Number(e.target.value) })}>
            {[-3, -2, -1, 0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n > 0 ? `+${n}` : n} · {t(`factions.levels.l${n + 3}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">{t('factions.description')}</span>
          <textarea className="input min-h-[5rem]" value={f.description} maxLength={2000} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.public} onChange={(e) => setF({ ...f, public: e.target.checked })} />
          {t('factions.public')}
        </label>
        <div className="flex justify-end gap-2">
          {faction && (
            <button
              type="button"
              className="btn-ghost mr-auto text-red-700 dark:text-red-400"
              onClick={async () => {
                if (!window.confirm(t('factions.deleteConfirm', { name: faction.name }))) return;
                await api.deleteFaction(faction.id).catch((err) => toast.error(errorMessage(t, err)));
                onSaved();
              }}
            >
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={!f.name.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
