import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Coins as CoinsIcon, Hand, KeyRound, Lock, Package, PackageOpen, Trash2, Users } from 'lucide-react';
import { COIN_KEYS, MAX_CONTAINER_ITEMS, containerEmpty, gridOf, planContainers, snapToGrid, standsAt, type Coins, type ContainerTakeInput, type MapContainerDto, type StoryMapDto } from '@zauberbuch/shared';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent, useLiveEventRaw } from '../../hooks/useLiveEvents';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import { CoinInputs, LootItemInput, useLootSuggestions } from '../party/LootItemInput';

/** Behälter in der Ansicht; ohne id = noch nicht gespeichert (Objekt des Bauplans oder gerade gesetzt) */
export type EditContainer = MapContainerDto & { w: number; h: number };

const noCoins = (): Coins => ({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
export const newContainer = (map: StoryMapDto, at: { x: number; y: number }, name: string): EditContainer => ({ id: '', mapId: map.id, storyId: '', thingId: null, name, x: at.x, y: at.y, coins: noCoins(), items: [], taken: [], open: false, openFor: [], openCount: 0, note: '', rev: '', w: 1, h: 1 });

/** Behälter einer Karte; der DM bekommt auch alle noch leeren Truhen, Fässer usw. aus dem Bauplan */
export function useContainers(map: StoryMapDto, manage: boolean, enabled: boolean) {
  const { t } = useTranslation();
  const [data, setData] = useState<{ storyId: string; containers: MapContainerDto[]; characters: { id: string; name: string }[] }>({ storyId: '', containers: [], characters: [] });
  const reload = useCallback(() => {
    if (enabled) void api.mapContainers(map.id).then(setData, () => undefined);
  }, [map.id, enabled]);
  // nach dem Weiterbauen (neues Bild) können Behälter gewandert sein
  useEffect(reload, [reload, manage ? map.imageUrl : '']);
  useLiveEvent((e) => e.type === 'containers' && e.mapId === map.id, reload);
  const list = useMemo<EditContainer[]>(() => {
    const things = manage && map.plan ? planContainers(map.plan) : [];
    const byThing = new Map(things.map((x) => [x.id, x]));
    const used = new Set(data.containers.map((c) => c.thingId));
    return [
      ...data.containers.map((c) => ({ ...c, w: byThing.get(c.thingId ?? '')?.w ?? 1, h: byThing.get(c.thingId ?? '')?.h ?? 1 })),
      ...things.filter((x) => !used.has(x.id)).map((x) => ({ ...newContainer(map, x, x.name || t(`maps.builder.things.${x.type}`, { defaultValue: t('maps.container.container') })), thingId: x.id, w: x.w, h: x.h })),
    ];
  }, [data, map, manage, t]);
  return { list, storyId: data.storyId, characters: data.characters, reload };
}

/** Charaktere, deren Figur an dem Behälter steht */
const charactersAt = (map: StoryMapDto, c: EditContainer) => {
  const g = gridOf(map);
  return map.tokens.filter((tk) => tk.characterId && standsAt(g, c, tk));
};

export function ContainersLayer({ map, list, manage, active, editing, onOpen, onMoved }: { map: StoryMapDto; list: EditContainer[]; manage: boolean; active: boolean; editing: boolean; onOpen: (c: EditContainer) => void; onMoved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const g = gridOf(map);
  const drop = async (id: string, at: { x: number; y: number }) => {
    const p = map.calibrated ? snapToGrid(g, at.x, at.y, 1) : { x: at.x, y: at.y };
    try {
      await api.moveContainer(id, p.x, p.y);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
    onMoved();
  };
  return (
    <>
      {list.map((c) => {
        const pos = drag?.id === c.id && c.id ? drag : c;
        const filled = !containerEmpty(c);
        const near = manage ? charactersAt(map, c) : [];
        const state = !manage ? '' : c.open ? t('maps.container.state_open', { names: c.openFor.map((x) => x.name).join(', ') }) : t(filled ? 'maps.container.state_filled' : 'maps.container.state_empty');
        const label = [`${t('maps.container.container')}: ${c.name}`, state, near.length ? t('maps.container.near', { names: near.map((x) => x.label).join(', ') }) : ''].filter(Boolean).join(' · ');
        // leere Objekte des Bauplans: nur anklickbar, damit die Karte nicht voller Symbole ist
        const quiet = manage && !filled && !c.open && !!c.thingId;
        const Icon = c.open ? PackageOpen : Package;
        const movable = editing && !!c.id && !c.thingId;
        return (
          <button
            key={c.id || c.thingId}
            type="button"
            className={`group absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded ${active ? '' : 'pointer-events-none'} ${quiet ? `z-[4] hover:bg-amber-300/30 hover:ring-2 hover:ring-amber-500 ${editing ? 'bg-amber-300/20 ring-2 ring-dashed ring-amber-500' : ''}` : 'z-[6]'} ${movable ? 'cursor-move touch-none' : ''}`}
            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, width: `${c.w * g.cell * 100}%`, height: `${((c.h * g.cell) / g.aspect) * 100}%`, minWidth: '1.5rem', minHeight: '1.5rem' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!movable) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ id: c.id, x: c.x, y: c.y, moved: false });
            }}
            onPointerMove={(e) => {
              if (!drag || drag.id !== c.id) return;
              const r = (e.currentTarget.offsetParent as HTMLElement).getBoundingClientRect();
              const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
              const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
              if (drag.moved || Math.hypot((x - c.x) * r.width, (y - c.y) * r.height) > 4) setDrag({ id: c.id, x, y, moved: true });
            }}
            onPointerCancel={() => setDrag(null)}
            onClick={() => {
              const d = drag;
              setDrag(null);
              if (d?.moved && d.id === c.id) void drop(c.id, d);
              else onOpen(c);
            }}
            aria-label={label}
            title={label}
            data-testid="container"
          >
            {!quiet && (
              <span className={`relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow ${c.open ? 'bg-emerald-700 text-white' : filled ? 'bg-amber-700 text-white' : 'bg-neutral-600 text-neutral-100'}`}>
                {(near.length > 0 || !manage) && filled && (!c.open || !manage) && <span className="absolute inset-[-4px] animate-pulse rounded-full ring-4 ring-amber-400" aria-hidden="true" />}
                <Icon className="h-3.5 w-3.5" />
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}

export const coinText = (t: TFunction, c: Partial<Coins>) =>
  COIN_KEYS.filter((k) => c[k])
    .map((k) => `${c[k]!.toLocaleString()} ${t(`party.coinShort.${k}`)}`)
    .join(', ');

function TakenList({ taken }: { taken: MapContainerDto['taken'] }) {
  const { t } = useTranslation();
  if (!taken.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold">
        {t('maps.container.taken')} ({taken.length})
      </summary>
      <ul className="mt-1 space-y-0.5 text-xs text-parchment-700 dark:text-parchment-400" data-testid="container-taken">
        {taken.map((x, i) => (
          <li key={i}>{t('maps.container.takenLine', { what: x.coins ? coinText(t, x.coins) : `${(x.qty ?? 1) > 1 ? `${x.qty}× ` : ''}${x.name}`, to: x.to === 'party' ? t('maps.container.party') : x.to })}</li>
        ))}
      </ul>
    </details>
  );
}

export type ContainerDraft = { name: string; note: string; coins: Coins; items: { name: string; qty: number; magicItemId: string | null; catalogId: string | null; keyId: string | null }[] };
const blank = { name: '', qty: 1, magicItemId: null, catalogId: null, keyId: null };
const draftOf = (c: EditContainer): ContainerDraft => ({ name: c.name, note: c.note, coins: { ...c.coins }, items: c.items.map(({ name, qty, magicItemId, catalogId, keyId }) => ({ name, qty, magicItemId, catalogId, keyId })) });
/** leere Zeilen zählen nicht */
export const filledItems = (items: ContainerDraft['items']) => items.filter((i) => i.name.trim()).map((i) => ({ ...i, name: i.name.trim() }));

/** Name, Notiz, Münzen und Gegenstände eines Behälters – in der Kartenansicht und im Karten-Editor */
export function ContainerFields({ value, suggest, onChange }: { value: ContainerDraft; suggest: ReturnType<typeof useLootSuggestions>; onChange: (p: Partial<ContainerDraft>) => void }) {
  const { t } = useTranslation();
  const v = { ...value, items: value.items.length ? value.items : [blank] };
  const setItem = (i: number, p: Partial<ContainerDraft['items'][number]>) => onChange({ items: v.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">{t('maps.container.name')}</span>
          <input className="input" value={v.name} maxLength={60} required placeholder={t('maps.container.namePlaceholder')} onChange={(e) => onChange({ name: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">{t('maps.container.note')}</span>
          <input className="input" value={v.note} maxLength={500} placeholder={t('maps.container.notePlaceholder')} onChange={(e) => onChange({ note: e.target.value })} />
        </label>
      </div>
      <fieldset>
        <legend className="label">{t('maps.container.coins')}</legend>
        <CoinInputs value={v.coins} onChange={(coins) => onChange({ coins })} />
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="label">{t('maps.container.items')}</legend>
        {v.items.map((it, i) => (
          <div key={i} className="flex items-start gap-2">
            <input className="input !w-20 text-center" type="number" min={1} max={100000} value={it.qty} onChange={(e) => setItem(i, { qty: Math.max(1, Math.min(100000, Math.floor(Number(e.target.value) || 1))) })} aria-label={t('loot.qty')} />
            <LootItemInput value={it} suggest={suggest} onChange={(x) => setItem(i, x)} />
            <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => onChange({ items: v.items.length > 1 ? v.items.filter((_, j) => j !== i) : [blank] })} aria-label={t('common.delete')}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {v.items.length < MAX_CONTAINER_ITEMS && (
          <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => onChange({ items: [...v.items, blank] })}>
            + {t('maps.container.addItem')}
          </button>
        )}
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.container.itemsHint')}</p>
      </fieldset>
    </>
  );
}

/** DM: Behälter befüllen und für ausgewählte Charaktere öffnen */
export function ContainerDialog({ map, storyId, container, characters, onSaved, onClose }: { map: StoryMapDto; storyId: string; container: EditContainer; characters: { id: string; name: string }[]; onSaved: (c: EditContainer) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [base, setBase] = useState(container);
  const [v, setV] = useState(() => draftOf(container));
  const [dirty, setDirty] = useState(false);
  const near = useMemo(() => new Set(charactersAt(map, base).map((x) => x.characterId!)), [map, base]);
  const [picked, setPicked] = useState<Set<string>>(() => (container.open ? new Set(container.openFor.map((x) => x.id)) : near));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const edit = (p: Partial<ContainerDraft>) => (setDirty(true), setV((x) => ({ ...x, ...p })));
  const adopt = (c: EditContainer) => (setBase(c), setV(draftOf(c)), setDirty(false));
  // ein Spieler hat etwas genommen: nachziehen, solange hier nichts Ungespeichertes steht
  useEffect(() => {
    if (container.id && container.rev !== base.rev && !dirty && !busy) adopt(container);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container.rev]);
  const suggest = useLootSuggestions(storyId);

  const store = async (): Promise<EditContainer> => {
    if (base.id && !dirty) return base;
    const { container: c } = await api.saveContainer(map.id, { id: base.id || null, thingId: base.thingId, x: base.x, y: base.y, name: v.name.trim(), note: v.note, coins: v.coins, items: filledItems(v.items), rev: base.rev || null });
    const next = { ...c, w: base.w, h: base.h };
    adopt(next);
    onSaved(next);
    return next;
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(t, err));
      if (err instanceof ApiError && err.code === 'container_changed') {
        const fresh = (await api.mapContainers(map.id).catch(() => null))?.containers.find((c) => (base.id ? c.id === base.id : c.thingId === base.thingId));
        if (fresh) adopt({ ...fresh, w: base.w, h: base.h });
      }
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await store();
      toast.success(t('maps.container.saved'));
      onClose();
    });
  };
  const openFor = (ids: string[]) =>
    run(async () => {
      const c = await store();
      await api.openContainer(c.id, ids);
      toast.success(t(ids.length ? 'maps.container.opened' : 'maps.container.closed', { name: c.name }));
      onClose();
    });
  const remove = () =>
    run(async () => {
      if (base.id) await api.deleteContainer(base.id);
      onClose();
    });
  return (
    <>
      <Modal open onClose={onClose} title={base.name || t('maps.container.container')} size="max-w-2xl">
        <form className="space-y-4" onSubmit={save} data-testid="container-dialog">
          <ContainerFields value={v} suggest={suggest} onChange={edit} />
          <TakenList taken={base.taken} />
          <fieldset className="rounded-lg border border-parchment-400/60 p-3 dark:border-night-700">
            <legend className="label px-1">{t('maps.container.openFor')}</legend>
            {characters.length === 0 ? (
              <p className="text-sm">{t('maps.container.noCharacters')}</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                  {characters.map((c) => (
                    <label key={c.id} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => setPicked((s) => new Set(e.target.checked ? [...s, c.id] : [...s].filter((x) => x !== c.id)))} />
                      {c.name}
                      {near.has(c.id) && <span className="rounded bg-amber-200 px-1.5 text-[10px] font-semibold text-amber-950 dark:bg-amber-900 dark:text-amber-100">{t('maps.container.standsHere')}</span>}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('maps.container.openForHint')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" disabled={busy || picked.size === 0 || !v.name.trim()} onClick={() => void openFor(characters.filter((c) => picked.has(c.id)).map((c) => c.id))}>
                    <PackageOpen className="h-4 w-4" />
                    {t(base.open ? 'maps.container.apply' : 'maps.container.open')}
                  </button>
                  {base.open && (
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => void openFor([])}>
                      <Lock className="h-4 w-4" />
                      {t('maps.container.shut')}
                    </button>
                  )}
                </div>
              </>
            )}
          </fieldset>
          <div className="flex flex-wrap justify-end gap-2">
            {base.id && (
              <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" disabled={busy} onClick={() => (containerEmpty(base) ? void remove() : setConfirm(true))}>
                <Trash2 className="h-4 w-4" />
                {t('common.delete')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-secondary" disabled={busy || !v.name.trim()}>
              {busy && <Spinner className="h-4 w-4" />}
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog open={confirm} title={t('maps.container.deleteTitle')} message={t('maps.container.deleteText', { name: base.name })} confirmLabel={t('common.delete')} busy={busy} onConfirm={() => (setConfirm(false), void remove())} onCancel={() => setConfirm(false)} />
    </>
  );
}

const SHOW = 'zb-container';
/** Behälter beim Spieler öffnen (auf jeder Seite, siehe ContainerPresenter) */
export const showContainer = (id: string) => window.dispatchEvent(new CustomEvent(SHOW, { detail: id }));

/** Öffnet einen Behälter, den der DM für diesen Spieler aufgemacht hat; bleibt live, während andere zugreifen */
export function ContainerPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const [c, setC] = useState<MapContainerDto | null>(null);
  const [params, setParams] = useSearchParams();
  const linked = params.get('container');
  const load = useCallback((id: string, quiet = false) => api.container(id).then((r) => setC(r.container), (err) => {
    if (!(err instanceof ApiError) || err.status !== 404) return;
    setC(null);
    if (!quiet) toast.show(t('maps.container.shutByDm'));
  }), [t, toast]);
  useEffect(() => {
    const on = (e: Event) => void load((e as CustomEvent<string>).detail);
    window.addEventListener(SHOW, on);
    return () => window.removeEventListener(SHOW, on);
  }, [load]);
  useEffect(() => {
    if (!linked || !user) return;
    void load(linked);
    const next = new URLSearchParams(params);
    next.delete('container');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, user]);
  useLiveEventRaw((e) => {
    if (e.type === 'containers' && e.open && user) void load(e.containerId, true);
  });
  useLiveEvent((e) => e.type === 'containers' && !e.open && e.containerId === c?.id, () => c && void load(c.id));
  return c ? <ContainerView c={c} onChange={setC} onClose={() => setC(null)} /> : null;
}

function ContainerView({ c, onChange, onClose }: { c: MapContainerDto; onChange: (c: MapContainerDto) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [target, setTarget] = useState(c.openFor[0]?.id ?? 'party');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const coins = coinText(t, c.coins);
  const take = async (input: Omit<ContainerTakeInput, 'target'>, what: string) => {
    setBusy(true);
    try {
      onChange((await api.takeFromContainer(c.id, { target, ...input })).container);
      setQty({});
      toast.success(t('maps.container.took', { what }));
    } catch (err) {
      toast.error(errorMessage(t, err));
      await api.container(c.id).then((r) => onChange(r.container), onClose);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><PackageOpen className="h-5 w-5" />{c.name}</span>} size="max-w-lg">
      <div className="space-y-4" data-testid="container-view">
        {containerEmpty(c) ? (
          <p className="py-4 text-center italic">{t('maps.container.empty')}</p>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm">
              <span className="font-semibold">{t('maps.container.for')}</span>
              <select className="input !w-auto min-w-0 flex-1" value={target} onChange={(e) => setTarget(e.target.value)}>
                {c.openFor.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
                <option value="party">{t('maps.container.party')}</option>
              </select>
            </label>
            <ul className="divide-y divide-parchment-400/40 dark:divide-night-700">
              {coins && (
                <li className="flex flex-wrap items-center gap-2 py-2">
                  <CoinsIcon className="h-4 w-4 text-amber-600" />
                  <span className="min-w-0 flex-1 font-semibold">{coins}</span>
                  {c.openCount > 1 && (
                    <button type="button" className="btn-ghost !px-2 !py-1 text-sm" disabled={busy} onClick={() => void take({ coins: 'split' }, coins)}>
                      <Users className="h-4 w-4" />
                      {t('maps.container.splitCoins', { count: c.openCount })}
                    </button>
                  )}
                  <button type="button" className="btn-secondary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void take({ coins: 'all' }, coins)} aria-label={`${t('maps.container.take')}: ${coins}`}>
                    {t('maps.container.take')}
                  </button>
                </li>
              )}
              {c.items.map((i) => {
                const n = Math.min(i.qty, qty[i.id] ?? i.qty);
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 break-words">
                      {i.qty > 1 && <span className="font-semibold">{i.qty}× </span>}
                      {i.name}
                      {i.keyId && <KeyRound className="ml-1.5 inline h-4 w-4 text-amber-700 dark:text-amber-400" aria-label={t('locks.key')} />}
                      {i.magicItemId && <span className="ml-2 rounded bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">{t('loot.magic')}</span>}
                    </span>
                    {i.qty > 1 && <input type="number" className="input !w-20 !py-1 text-center" min={1} max={i.qty} value={n} onChange={(e) => setQty({ ...qty, [i.id]: Math.max(1, Math.min(i.qty, Math.floor(Number(e.target.value) || 1))) })} aria-label={t('maps.container.takeQty', { name: i.name })} />}
                    <button type="button" className="btn-secondary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void take({ items: [{ id: i.id, qty: n }] }, `${n > 1 ? `${n}× ` : ''}${i.name}`)} aria-label={`${t('maps.container.take')}: ${i.name}`}>
                      {t('maps.container.take')}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <TakenList taken={c.taken} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.close')}
          </button>
          {!containerEmpty(c) && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void take({ items: c.items.map((i) => ({ id: i.id, qty: i.qty })), coins: coins ? 'all' : 'none' }, t('maps.container.everything'))}>
              {busy ? <Spinner className="h-4 w-4" /> : <Hand className="h-4 w-4" />}
              {t('maps.container.takeAll')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
