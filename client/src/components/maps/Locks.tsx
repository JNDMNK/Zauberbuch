import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices, Gift, KeyRound, LockOpen, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { DoorKeyDto, DoorLockViewDto, DoorUnlockInput, MapWall, PlanLock, StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { MapPopover } from './MapPopover';

type Keys = { keys: DoorKeyDto[]; characters: { id: string; name: string }[] };
/** Schlüssel der Geschichte (nur DM) */
function useKeys(storyId: string) {
  const [data, setData] = useState<Keys | null>(null);
  const reload = useCallback(() => void (storyId && api.keys(storyId).then(setData, () => undefined)), [storyId]);
  useEffect(reload, [reload]);
  useLiveEvent((e) => e.type === 'keys' && e.storyId === storyId, reload);
  return { data, reload };
}
const noLock: PlanLock = { keyId: null, dc: null, retry: false };
const DCS = Array.from({ length: 26 }, (_, n) => n + 5);

/** Schloss einer Tür: passender Schlüssel, SG zum Knacken, neue Versuche – im Karten-Editor und auf der Karte */
export function LockFields({ storyId, lock = noLock, onChange, onManage }: { storyId: string; lock?: PlanLock; onChange: (l: PlanLock) => void; onManage: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, reload } = useKeys(storyId);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // sofort anzeigen, auch wenn das Speichern noch läuft: zwei schnelle Änderungen gehen nicht verloren
  const [draft, setDraft] = useState(lock);
  useEffect(() => setDraft({ keyId: lock.keyId, dc: lock.dc, retry: lock.retry }), [lock.keyId, lock.dc, lock.retry]);
  const { keyId, dc, retry } = draft;
  const set = (p: Partial<PlanLock>) => {
    const next = { keyId, dc, retry, ...p };
    setDraft(next);
    onChange(next);
  };
  const create = async () => {
    if (!name?.trim() || busy) return;
    setBusy(true);
    try {
      const { key } = await api.createKey(storyId, name.trim());
      reload();
      set({ keyId: key.id });
      setName(null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2" data-testid="lock-fields">
      <label className="block">
        <span className="label">{t('locks.key')}</span>
        <select className="input min-h-11" aria-label={t('locks.key')} value={name !== null ? '+' : (keyId ?? '')} onChange={(e) => (e.target.value === '+' ? setName('') : (setName(null), set({ keyId: e.target.value || null })))}>
          <option value="">{t('locks.noKey')}</option>
          {keyId && !data?.keys.some((k) => k.id === keyId) && <option value={keyId}>…</option>}
          {data?.keys.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          <option value="+">{t('locks.newKey')}</option>
        </select>
      </label>
      {name !== null && (
        <div className="flex gap-1.5">
          <input className="input min-h-11 min-w-0 flex-1" autoFocus value={name} maxLength={120} placeholder={t('locks.namePlaceholder')} aria-label={t('locks.keyName')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void create())} />
          <button type="button" className="btn-primary min-h-11" disabled={busy || !name.trim()} onClick={() => void create()}>{t('locks.create')}</button>
        </div>
      )}
      <label className="block">
        <span className="label">{t('locks.pick')}</span>
        <select className="input min-h-11" aria-label={t('locks.pick')} value={dc ?? ''} onChange={(e) => set({ dc: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{t('locks.unpickable')}</option>
          {(dc === null || DCS.includes(dc) ? DCS : [dc, ...DCS]).map((n) => <option key={n} value={n}>{t('locks.dc', { dc: n })}</option>)}
        </select>
      </label>
      {dc !== null && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={retry} onChange={(e) => set({ retry: e.target.checked })} />
          <span>{t('locks.retry')}</span>
        </label>
      )}
      <button type="button" className="btn-ghost min-h-11 w-full !px-2 text-sm" onClick={onManage}>
        <KeyRound className="h-4 w-4" />
        {t('locks.manage')}
      </button>
    </div>
  );
}

/** DM: alle Schlüssel der Geschichte, wo sie passen und wer sie hat */
export function KeysDialog({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, reload } = useKeys(storyId);
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [give, setGive] = useState<{ id: string; to: string[] } | null>(null);
  const [drop, setDrop] = useState<DoorKeyDto | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      reload();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const where = (k: DoorKeyDto) => [
    k.doors.length ? t('locks.fits', { list: k.doors.map((d) => (d.count > 1 ? `${d.map} (${d.count})` : d.map)).join(', ') }) : t('locks.fitsNone'),
    k.holders.length ? t('locks.heldBy', { names: k.holders.map((h) => h.name).join(', ') }) : '',
    ...k.chests.map((c) => t('locks.inChest', c)),
    k.inStash ? t('locks.inStash') : '',
    !k.holders.length && !k.chests.length && !k.inStash ? t('locks.nowhere') : '',
  ].filter(Boolean);
  return (
    <>
      <Modal open onClose={onClose} title={t('locks.title')} size="max-w-lg">
        <div className="space-y-3 text-sm" data-testid="keys-dialog">
          <p>{t('locks.hint')}</p>
          <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), void (name.trim() && run(async () => (await api.createKey(storyId, name.trim()), setName('')))))}>
            <input className="input min-h-11 min-w-0 flex-1" value={name} maxLength={120} placeholder={t('locks.namePlaceholder')} aria-label={t('locks.keyName')} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn-primary min-h-11" disabled={busy || !name.trim()}>
              <Plus className="h-4 w-4" />
              {t('locks.create')}
            </button>
          </form>
          {!data ? (
            <Spinner className="mx-auto h-6 w-6" />
          ) : (
            <ul className="divide-y divide-parchment-400/40 dark:divide-night-700">
              {data.keys.map((k) => (
                <li key={k.id} className="space-y-2 py-2" data-testid="key-row">
                  {edit?.id === k.id ? (
                    <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), void (edit.name.trim() && run(async () => (await api.renameKey(k.id, edit.name.trim()), setEdit(null)))))}>
                      <input className="input min-h-11 min-w-0 flex-1" autoFocus value={edit.name} maxLength={120} aria-label={t('locks.keyName')} onChange={(e) => setEdit({ id: k.id, name: e.target.value })} />
                      <button type="submit" className="btn-primary min-h-11" disabled={busy || !edit.name.trim()}>{t('common.save')}</button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1">
                      <KeyRound className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                      <span className="min-w-0 flex-1 break-words font-semibold">{k.name}</span>
                      <button type="button" className="btn-secondary min-h-11 !px-3" onClick={() => setGive(give?.id === k.id ? null : { id: k.id, to: [] })} aria-expanded={give?.id === k.id} aria-label={`${t('locks.give')}: ${k.name}`}>
                        <Gift className="h-4 w-4" />
                        {t('locks.give')}
                      </button>
                      <button type="button" className="btn-icon h-11 w-11" onClick={() => setEdit({ id: k.id, name: k.name })} aria-label={`${t('locks.rename')}: ${k.name}`} title={t('locks.rename')}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" className="btn-icon h-11 w-11 text-red-700 dark:text-red-400" onClick={() => setDrop(k)} aria-label={`${t('common.delete')}: ${k.name}`} title={t('common.delete')}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  <p className="text-xs text-parchment-700 dark:text-parchment-400">{where(k).join(' · ')}</p>
                  {give?.id === k.id && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {data.characters.map((c) => {
                        const has = k.holders.some((h) => h.id === c.id);
                        return (
                          <label key={c.id} className="flex min-h-11 items-center gap-1.5">
                            <input type="checkbox" disabled={has} checked={has || give.to.includes(c.id)} onChange={(e) => setGive({ ...give, to: e.target.checked ? [...give.to, c.id] : give.to.filter((x) => x !== c.id) })} />
                            {c.name}
                          </label>
                        );
                      })}
                      {data.characters.length ? (
                        <button type="button" className="btn-primary min-h-11" disabled={busy || !give.to.length} onClick={() => void run(async () => (await api.giveKey(k.id, give.to), toast.success(t('locks.given')), setGive(null)))}>{t('locks.giveNow')}</button>
                      ) : (
                        <p>{t('maps.container.noCharacters')}</p>
                      )}
                    </div>
                  )}
                </li>
              ))}
              {!data.keys.length && <li className="py-3 italic">{t('locks.none')}</li>}
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={!!drop} title={t('locks.deleteTitle')} message={t('locks.deleteText', { name: drop?.name ?? '' })} confirmLabel={t('common.delete')} busy={busy} onCancel={() => setDrop(null)} onConfirm={() => void run(async () => (await api.deleteKey(drop!.id), setDrop(null)))} />
    </>
  );
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="flex items-center justify-between gap-2 font-semibold">
      <span>{title}</span>
      <button type="button" className="btn-icon h-9 w-9" onClick={onClose} aria-label={t('common.close')}>
        <X className="h-4 w-4" />
      </button>
    </p>
  );
}

type DoorProps = { map: StoryMapDto; door: MapWall; onChange: (m: StoryMapDto) => void; onClose: () => void };
/** DM: verschlossene Tür auf der Karte – öffnen und ihr Schloss einstellen */
export function DoorLockSettings({ map, door, storyId, onChange, onManage, onClose }: DoorProps & { storyId: string; onManage: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [failed, setFailed] = useState(0);
  const run = (p: Promise<{ map: StoryMapDto }>, close = false) =>
    void p.then((r) => (onChange(r.map), close && onClose()), (err) => (toast.error(errorMessage(t, err)), setFailed((n) => n + 1)));
  const tried = door.lock?.tried.length ?? 0;
  return (
    <MapPopover label={t('locks.doorTitle')} gap={6} className="w-72 space-y-2" onClose={onClose}>
      <Head title={t('locks.doorTitle')} onClose={onClose} />
      <button type="button" className="btn-primary min-h-11 w-full" onClick={() => run(api.toggleDoor(map.id, door.id, { open: true, locked: false }), true)}>
        <LockOpen className="h-4 w-4" />
        {t('locks.unlockOpen')}
      </button>
      <button type="button" className="btn-secondary min-h-11 w-full" onClick={() => run(api.toggleDoor(map.id, door.id, { open: false, locked: false }), true)}>{t('locks.unlockOnly')}</button>
      <LockFields key={failed} storyId={storyId} lock={door.lock} onChange={(l) => run(api.setDoorLock(map.id, door.id, l))} onManage={onManage} />
      {tried > 0 && !door.lock?.retry && (
        <button type="button" className="btn-secondary min-h-11 w-full" onClick={() => run(api.setDoorLock(map.id, door.id, { reset: true }))}>
          <RotateCcw className="h-4 w-4" />
          {t('locks.reset', { count: tried })}
        </button>
      )}
    </MapPopover>
  );
}

/** Spieler: vor einer verschlossenen Tür – aufschließen oder das Schloss knacken */
export function DoorTry({ map, door, onChange, onClose }: DoorProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const [view, setView] = useState<DoorLockViewDto | null>(null);
  const [who, setWho] = useState('');
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState<number | null>(null);
  const spots = map.tokens.filter((x) => x.mine && !x.companion).map((x) => `${x.x},${x.y}`).join();
  const load = useCallback(() => api.doorLock(map.id, door.id).then(setView, (err) => (toast.error(errorMessage(t, err)), onClose())), [map.id, door.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // neu laden, wenn die eigene Figur herantritt oder der DM etwas am Schloss ändert
  useEffect(() => void load(), [load, spots, map.updatedAt]);
  const c = view?.characters.find((x) => x.id === who) ?? view?.characters.find((x) => x.near) ?? view?.characters[0];
  const total = own.trim() === '' ? undefined : Number(own);
  const go = async (how: DoorUnlockInput['how'], value?: number) => {
    if (!c) return;
    setBusy(true);
    setMissed(null);
    try {
      const { map: next, result } = await api.unlockDoor(map.id, door.id, { characterId: c.id, how, ...(value !== undefined && { total: value }) });
      onChange(next);
      if (result.success) {
        toast.success(how === 'key' ? t('locks.opened') : t('locks.picked', { total: result.total }));
        return onClose();
      }
      setMissed(result.total);
      setOwn('');
      await load();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const canPick = !!view?.pickable && !!c?.tool && !c.tried;
  const why = !view ? '' : !c ? t('locks.noToken') : !c.near ? t('errors.door_too_far') : c.tried ? t('errors.lock_tried') : !view.pickable ? (c.key ? '' : t('locks.stuck')) : !c.tool ? t(c.key ? 'locks.toolOnly' : 'locks.noTool') : '';
  return (
    <MapPopover label={t('locks.doorTitle')} gap={6} className="w-72 space-y-2" onClose={onClose}>
      <Head title={t('locks.doorTitle')} onClose={onClose} />
      {!view ? (
        <Spinner className="mx-auto h-5 w-5" />
      ) : (
        <div className="space-y-2" data-testid="door-try">
          {view.characters.length > 1 && (
            <select className="input min-h-11" value={c?.id} onChange={(e) => (setWho(e.target.value), setMissed(null))} aria-label={t('locks.who')}>
              {view.characters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
          {missed !== null && <p role="status" className="font-semibold text-red-800 dark:text-red-300">{t('locks.missed', { total: missed })}</p>}
          {why && <p>{why}</p>}
          {c?.near && c.key && (
            <button type="button" className="btn-primary min-h-11 w-full" disabled={busy} onClick={() => void go('key')}>
              <KeyRound className="h-4 w-4" />
              {t('locks.useKey')}
            </button>
          )}
          {c?.near && canPick && (
            <>
              <button type="button" className={`${c.key ? 'btn-secondary' : 'btn-primary'} min-h-11 w-full`} disabled={busy} onClick={() => void go('pick')}>
                <Dices className="h-4 w-4" />
                {t('locks.pickNow', { bonus: `${c.bonus < 0 ? '−' : '+'} ${Math.abs(c.bonus)}` })}
              </button>
              <form className="flex items-end gap-1.5" onSubmit={(e) => (e.preventDefault(), void (total !== undefined && go('pick', total)))}>
                <label className="min-w-0 flex-1">
                  <span className="label">{t('locks.ownRoll')}</span>
                  <input type="number" className="input min-h-11" min={-20} max={99} value={own} onChange={(e) => setOwn(e.target.value)} />
                </label>
                <button type="submit" className="btn-secondary min-h-11" disabled={busy || total === undefined}>{t('locks.enter')}</button>
              </form>
            </>
          )}
        </div>
      )}
    </MapPopover>
  );
}
