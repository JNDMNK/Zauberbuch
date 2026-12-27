import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Copy, Eye, EyeOff, Hammer, Layers, Map as MapIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import { containerEmpty, mergeLive, planContainers, splitMarks, withMarks, type MapContainerDto, type MapPlan, type PlanLoot, type StoryMapDto } from '@zauberbuch/shared';
import { useStoredState } from '../../hooks/useStoredState';
import { useAuth } from '../../context/AuthContext';
import { draftKey, draftsOf, dropDraft, type MapDraft } from '../../lib/mapDrafts';
import { DuplicateDialog } from './DuplicateDialog';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { resizeImage } from '../sheet/ImageField';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, PageSpinner, Spinner } from '../ui';
import { FogOverlay, MapViewer } from './MapViewer';
import { withWidth } from '../../lib/imageSize';
import { Modal } from '../Modal';

// der Editor kommt erst beim Öffnen dazu, damit die Kartenliste schnell bleibt
const MapBuilder = lazy(() => import('./builder/MapBuilder').then((m) => ({ default: m.MapBuilder })));
const NewMapDialog = lazy(() => import('./builder/NewMapDialog').then((m) => ({ default: m.NewMapDialog })));

/** Karten: Liste und Ansicht; DMs laden Karten hoch oder bauen sie selbst */
export function MapsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [maps, setMaps] = useState<StoryMapDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [characters, setCharacters] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<unknown>(null);
  const { user } = useAuth();
  // die offene Karte steht in der Adresse; für den Wechsel in einen anderen Bereich merkt sie sich zusätzlich der Tab
  const [params, setParams] = useSearchParams();
  const openId = params.get('map');
  const setOpenId = (id: string | null, replace = false) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (id) next.set('map', id);
      else next.delete('map');
      return next;
    }, { replace });
  const [last, setLast] = useStoredState<string | null>(`zb-open-map:${user?.id}:${storyId}`, null);
  useEffect(() => {
    if (!openId && last) setOpenId(last, true);
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || openId) setLast(openId);
    started.current = true;
  }, [openId]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<StoryMapDto | null>(null);
  const [floorEdit, setFloorEdit] = useState<StoryMapDto | null>(null);
  const [creating, setCreating] = useState(false);
  /** offener Editor: neue Karte (id null) oder der Bauplan einer vorhandenen */
  const [builder, setBuilder] = useState<{ id: string | null; /** Platz des Entwurfs */ key: string; name: string; /** gespeicherter Stand */ base: MapPlan | null; plan: MapPlan; indoor: boolean } | null>(null);
  const [copying, setCopying] = useState<StoryMapDto | null>(null);
  /** nicht gespeicherte Stände aus dem Editor auf diesem Gerät */
  const [drafts, setDrafts] = useState<MapDraft[]>(() => (user ? draftsOf(user.id, storyId) : []));
  /** Entwurf zur Karte, die gerade weitergebaut werden soll */
  const [offer, setOffer] = useState<MapDraft | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    api.maps(storyId).then((r) => (setMaps(r.maps), setCanManage(r.canManage), setCharacters(r.characters ?? [])), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'maps' && e.storyId === storyId, load);
  // gelöscht oder nicht (mehr) freigegeben
  useEffect(() => {
    if (maps && openId && !maps.some((m) => m.id === openId)) setOpenId(null, true);
  }, [maps, openId]);
  const manage = canManage && !readOnly;

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const data = await resizeImage(file, 2400);
      // Seitenverhältnis → Raster für den Nebel (32 Spalten)
      const img = new Image();
      await new Promise((ok, fail) => ((img.onload = ok), (img.onerror = fail), (img.src = data)));
      const cols = 32;
      const rows = Math.max(4, Math.min(120, Math.round((cols * img.naturalHeight) / img.naturalWidth)));
      const { url } = await api.uploadDmNoteImage(storyId, data);
      const r = await api.createMap(storyId, { name: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || t('maps.untitled'), imageUrl: url, cols, rows, aspect: img.naturalHeight / img.naturalWidth });
      setMaps((l) => [...(l ?? []), r.map]);
      setOpenId(r.map.id);
    } catch (err) {
      toast.error(err instanceof Error && err.message === 'too_large' ? t('sheet.imageError') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const replace = (m: StoryMapDto) => setMaps((l) => l?.map((x) => (x.id === m.id ? m : x)) ?? null);

  const startBuild = async (m: StoryMapDto) => {
    try {
      const { containers } = await api.mapContainers(m.id);
      const plan = { ...withMarks(m.plan!, m), loot: lootOf(containers) };
      setBuilder({ id: m.id, key: draftKey(user!.id, storyId, m.id), name: m.name, base: plan, plan, indoor: m.indoor });
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const build = (name: string, plan: MapPlan, base: MapPlan | null) => (setCreating(false), setBuilder({ id: null, key: draftKey(user!.id, storyId, null), name, base, plan, indoor: true }));
  const resume = (d: MapDraft) => {
    const m = maps?.find((x) => x.id === d.mapId);
    setOffer(null);
    // gelöscht oder inzwischen anders groß: der Entwurf wird eine eigene Karte
    const lost = !!d.mapId && draftState(d, m) === 'lost';
    // Entwurf von früher: Räume ohne Dach lagen noch neben dem Bauplan, in Anteilen der gespeicherten Karte
    const from = d.base ?? d.plan, old = d.skies && !d.plan.skies ? withMarks(from, { traps: [], notes: [], skies: d.skies }).skies! : null;
    const x = (d.plan.shift?.x ?? 0) - (from.shift?.x ?? 0), y = (d.plan.shift?.y ?? 0) - (from.shift?.y ?? 0);
    const plan = old ? { ...d.plan, skies: old.map((s) => ({ ...s, x: s.x + x, y: s.y + y })).filter((s) => s.x >= 0 && s.y >= 0 && s.x <= d.plan.cols && s.y <= d.plan.rows) } : d.plan;
    setBuilder({ id: lost ? null : d.mapId, key: d.key, name: d.name, base: lost ? null : d.base && old ? { ...d.base, skies: old } : d.base, plan, indoor: d.indoor });
  };
  /** weiterbauen; liegt noch ein Entwurf da, erst fragen */
  const rebuild = (m: StoryMapDto) => {
    const d = drafts.find((x) => x.mapId === m.id);
    if (d) setOffer(d);
    else void startBuild(m);
  };
  const forget = (d: MapDraft) => (dropDraft(d.key), setDrafts((l) => l.filter((x) => x.key !== d.key)));
  /** Karte, die der Editor zuletzt gespeichert hat */
  const built = useRef<string | null>(null);
  const closeBuilder = () => {
    setBuilder(null);
    setDrafts(draftsOf(user!.id, storyId));
    if (built.current && built.current !== openId) setOpenId(built.current);
    built.current = null;
  };

  const saveBuilt = async (before: MapPlan | null, edited: MapPlan, image: string) => {
    // während des Bauens kann am Spieltisch eine Falle ausgelöst oder ein Übergang geändert worden sein
    const live = builder!.id ? maps?.find((x) => x.id === builder!.id) : undefined;
    const { loot, shift, ...plan } = before && live ? mergeLive(before, edited, withMarks(live.plan ?? edited, live)) : edited;
    const x = (shift?.x ?? 0) - (before?.shift?.x ?? 0), y = (shift?.y ?? 0) - (before?.shift?.y ?? 0);
    const resize = before && (x || y || plan.cols !== before.cols || plan.rows !== before.rows) ? { x, y, cols: before.cols, rows: before.rows } : undefined;
    const { url } = await api.uploadDmNoteImage(storyId, image);
    const { map } = builder!.id ? await api.updateMapPlan(builder!.id, { plan, imageUrl: url, resize }) : await api.createBuiltMap(storyId, { name: builder!.name, plan, imageUrl: url });
    // die Live-Aktualisierung kann die neue Karte schon geholt haben
    setMaps((l) => (l?.some((m) => m.id === map.id) ? l.map((m) => (m.id === map.id ? map : m)) : [...(l ?? []), map]));
    // gleich merken: scheitert danach etwas, darf das nächste Speichern keine zweite Karte anlegen
    setBuilder((b) => b && { ...b, id: map.id });
    built.current = map.id;

    // Inhalt der Behälter; was am Spieltisch inzwischen herausgenommen wurde, wird nicht überschrieben
    const was = new Map(before?.loot?.map((l) => [l.id, l])), mine = new Map(loot?.map((l) => [l.id, l])), unsaved: PlanLoot[] = [];
    for (const { id } of planContainers(plan)) {
      const old = was.get(id), now = mine.get(id) ?? (old && emptied(old));
      if (!now || (old ? sameLoot(now, old) : containerEmpty(now) && !now.note)) continue;
      const { rev: _rev, id: thingId, ...rest } = now;
      try {
        await api.saveContainer(map.id, { ...rest, thingId, x: 0, y: 0, rev: old?.rev ?? null });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'container_changed') toast.error(t('maps.builder.loot.changed', { name: now.name }));
        else (unsaved.push(now), toast.error(errorMessage(t, err)));
      }
    }
    const fresh = await api.mapContainers(map.id).then((r) => lootOf(r.containers), () => null);
    const saved: MapPlan = { ...withMarks(map.plan!, map), ...(shift && { shift }), loot: fresh ?? before?.loot };
    // ohne frischen Stand bliebe unklar, was angekommen ist: beim nächsten Speichern noch einmal prüfen
    const open = fresh ? unsaved : [...mine.values()];
    return { saved, now: open.length ? { ...saved, loot: [...(saved.loot ?? []).filter((l) => !open.some((u) => u.id === l.id)), ...open] } : saved };
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!maps) return <PageSpinner />;
  if (builder)
    return (
      <Suspense fallback={<PageSpinner />}>
        <MapBuilder userId={user!.id} storyId={storyId} initial={builder.plan} base={builder.base} draftKey={builder.key} name={builder.name} indoor={builder.indoor} mapId={builder.id} maps={maps} onClose={closeBuilder} onSave={saveBuilt} />
      </Suspense>
    );
  const open = maps.find((m) => m.id === openId);
  const floors = open?.building ? maps.filter((m) => m.building === open.building).sort(byFloor) : [];
  const buildings = [...new Set(maps.map((m) => m.building).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const floorDialog = floorEdit && (
    <FloorDialog
      map={floorEdit}
      buildings={buildings}
      onClose={() => setFloorEdit(null)}
      onSave={async (v) => {
        try {
          replace((await api.updateMap(floorEdit.id, v)).map);
          setFloorEdit(null);
        } catch (err) {
          toast.error(errorMessage(t, err));
        }
      }}
    />
  );
  const when = (at: number) => new Date(at).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' });
  const copyDialog = copying && (
    <DuplicateDialog
      map={copying}
      onClose={() => setCopying(null)}
      onDone={(copy) => {
        setMaps((l) => (l?.some((m) => m.id === copy.id) ? l : [...(l ?? []), copy]));
        setCopying(null);
        setOpenId(copy.id);
        toast.success(t('maps.duplicate.done', { name: copy.name }));
      }}
    />
  );
  if (open)
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost !px-2" onClick={() => setOpenId(null)}>
            <ArrowLeft className="h-4 w-4" />
            {t('maps.all')}
          </button>
          <h2 className="flex-1 font-display text-xl font-bold">{open.name}</h2>
          {manage && (
            <button
              type="button"
              className="btn-icon"
              onClick={async () => {
                const name = window.prompt(t('maps.renamePrompt'), open.name)?.trim();
                if (name && name !== open.name) replace((await api.updateMap(open.id, { name: name.slice(0, 100) })).map);
              }}
              aria-label={t('maps.rename')}
              title={t('maps.rename')}
            >
              <Pencil className="h-4 w-4" />
            </button>
          )}
          {manage && open.plan && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => rebuild(open)}>
              <Hammer className="h-4 w-4" />
              {t('maps.builder.edit')}
            </button>
          )}
          {manage && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => setCopying(open)}>
              <Copy className="h-4 w-4" />
              {t('common.duplicate')}
            </button>
          )}
          {manage && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => setFloorEdit(open)} title={t('maps.floors.edit')}>
              <Layers className="h-4 w-4" />
              {t('maps.floors.edit')}
            </button>
          )}
        </div>
        {floors.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('maps.floors.switch', { building: open.building })} data-testid="floor-switch">
            <Building2 className="h-4 w-4 shrink-0 text-parchment-700 dark:text-parchment-400" aria-hidden="true" />
            <span className="mr-1 text-sm font-semibold">{open.building}</span>
            {floors.map((f) => (
              <button key={f.id} type="button" aria-pressed={f.id === open.id} onClick={() => setOpenId(f.id)} className={`rounded-full border px-3 py-0.5 text-sm ${f.id === open.id ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-400 hover:bg-parchment-200 dark:border-night-600 dark:hover:bg-night-700'} inline-flex items-center gap-1`}>
                {manage && !f.shown && <EyeOff className="h-3 w-3 opacity-70" aria-label={t('maps.hiddenMap')} />}
                {f.floorLabel || f.name}
              </button>
            ))}
          </div>
        )}
        {floorDialog}
        {copyDialog}
        {offer && (
          <Modal open title={t('maps.builder.draft.title')} onClose={() => setOffer(null)} size="max-w-md">
            <p>{t('maps.builder.draft.found', { at: when(offer.at) })}</p>
            {draftState(offer, open) !== 'same' && <p className="mt-2 font-semibold">{t(`maps.builder.draft.${draftState(offer, open)}`)}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary min-h-11" onClick={() => (forget(offer), setOffer(null), void startBuild(open))}>
                {t('maps.builder.draft.drop')}
              </button>
              <button type="button" className="btn-primary min-h-11" onClick={() => resume(offer)}>
                <Hammer className="h-4 w-4" />
                {t('maps.builder.draft.resume')}
              </button>
            </div>
          </Modal>
        )}
        <MapViewer key={open.id} map={open} onBuild={() => rebuild(open)} manage={manage} onChange={replace} characters={characters} storyId={storyId} maps={maps} onOpenMap={(id) => setOpenId(id)} onTraveled={(m) => (replace(m), setOpenId(m.id), load())} />
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'maps.hintDm' : 'maps.hint')}</p>
        {manage && (
          <>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => setCreating(true)}>
              {busy ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {t('maps.new')}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={upload} aria-label={t('maps.upload')} />
            <Link to="/trash" className="btn-ghost">
              <Trash2 className="h-4 w-4" />
              {t('trash.title')}
            </Link>
          </>
        )}
      </div>
      {manage && drafts.length > 0 && (
        <ul className="space-y-2" aria-label={t('maps.builder.draft.title')} data-testid="map-drafts">
          {drafts.map((d) => (
            <li key={d.key} className="parchment flex flex-wrap items-center gap-2 px-4 py-2">
              <span className="min-w-0 flex-[1_1_14rem]">{t('maps.builder.draft.listed', { name: d.name, at: when(d.at) })}</span>
              <button type="button" className="btn-ghost min-h-11 !px-3 text-sm text-red-800 dark:text-red-300" onClick={() => forget(d)}>
                {t('maps.builder.discard')}
              </button>
              <button type="button" className="btn-secondary min-h-11 !px-3 text-sm" onClick={() => resume(d)}>
                <Hammer className="h-4 w-4" />
                {t('maps.builder.edit')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {maps.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(manage ? 'maps.emptyDm' : 'maps.empty')}</div>
      ) : (
        <div className="space-y-5">
        {groupMaps(maps).map(([building, list]) => (
        <section key={building || '-'} aria-label={building || undefined}>
        {building && (
          <h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold">
            <Building2 className="h-5 w-5" />
            {building}
            <span className="text-sm font-normal text-parchment-700 dark:text-parchment-400">{t('maps.floors.count', { count: list.length })}</span>
          </h3>
        )}
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((m) => (
            <li key={m.id} className="parchment overflow-hidden">
              <button type="button" className="block w-full" onClick={() => setOpenId(m.id)} aria-label={`${t('maps.open')}: ${m.name}`}>
                <div className="h-44 overflow-hidden">
                  <div className="relative">
                    <img src={withWidth(m.imageUrl, 960)} alt="" loading="lazy" className="block w-full" />
                    {/* Vorschau mit Nebel, damit Spieler nicht mehr sehen als auf der Karte */}
                    {m.fogEnabled && !manage && <FogOverlay map={m} />}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-2 p-3">
                <MapIcon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate font-semibold">{m.name}</span>
                {m.building && m.floorLabel && <span className="shrink-0 rounded-full bg-parchment-200 px-2 text-xs dark:bg-night-700">{m.floorLabel}</span>}
                {manage && (m.shown ? <Eye className="h-4 w-4 text-emerald-700" aria-label={t('maps.shown')} /> : <EyeOff className="h-4 w-4 opacity-60" aria-label={t('maps.hiddenMap')} />)}
                {manage && (
                  <button type="button" className="btn-icon h-8 w-8" onClick={() => setCopying(m)} aria-label={`${t('common.duplicate')}: ${m.name}`} title={t('common.duplicate')}>
                    <Copy className="h-4 w-4" />
                  </button>
                )}
                {manage && (
                  <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => setConfirm(m)} aria-label={`${t('common.delete')}: ${m.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        </section>
        ))}
        </div>
      )}
      {floorDialog}
      {/* eigenes div: sonst bekäme das Fenster den Listenabstand und oben bliebe ein Streifen frei */}
      <div>
        {copyDialog}
        {creating && (
          <Suspense fallback={null}>
            <NewMapDialog
              storyId={storyId}
              onClose={() => setCreating(false)}
              onUpload={() => (setCreating(false), fileRef.current?.click())}
              onBuild={build}
            />
          </Suspense>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={t('maps.deleteTitle')}
        message={t('maps.deleteText', { name: confirm?.name ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.deleteMap(confirm.id);
            setMaps((l) => l?.filter((x) => x.id !== confirm.id) ?? null);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </div>
  );
}

/** Behälter des Bauplans, wie sie der Editor führt; frei gesetzte bleiben Sache der Kartenansicht */
const lootOf = (l: MapContainerDto[]): PlanLoot[] => l.flatMap(({ thingId, name, note, coins, items, rev }) => (thingId ? [{ id: thingId, name, note, coins, items: items.map(({ id: _id, ...i }) => i), rev }] : []));
const emptied = (l: PlanLoot): PlanLoot => ({ ...l, note: '', coins: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, items: [] });
const sameLoot = (a: PlanLoot, b: PlanLoot) => {
  const key = ({ name, note, coins, items }: PlanLoot) => JSON.stringify([name, note, coins.pp, coins.gp, coins.ep, coins.sp, coins.cp, items.map((i) => [i.name, i.qty, i.magicItemId, i.catalogId, i.keyId])]);
  return key(a) === key(b);
};
/** same = Karte unverändert seit dem Entwurf, changed = inzwischen gespeichert, lost = gelöscht oder anders groß */
function draftState(d: MapDraft, m: StoryMapDto | undefined): 'same' | 'changed' | 'lost' {
  if (!m?.plan || !d.base || m.cols !== d.base.cols || m.rows !== d.base.rows) return 'lost';
  return JSON.stringify(splitMarks(d.base).plan) === JSON.stringify(m.plan) ? 'same' : 'changed';
}

const byFloor = (a: StoryMapDto, b: StoryMapDto) => a.floor - b.floor || a.name.localeCompare(b.name);

/** Karten ohne Gebäude zuerst, danach je Gebäude die Ebenen in Reihenfolge */
function groupMaps(maps: StoryMapDto[]): [string, StoryMapDto[]][] {
  const groups = new Map<string, StoryMapDto[]>();
  for (const m of maps) groups.set(m.building, [...(groups.get(m.building) ?? []), m]);
  return [...groups.entries()].sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : 1) : -1)).map(([k, l]) => [k, k ? [...l].sort(byFloor) : l]);
}

function FloorDialog({ map, buildings, onClose, onSave }: { map: StoryMapDto; buildings: string[]; onClose: () => void; onSave: (v: { building: string; floor: number; floorLabel: string }) => void }) {
  const { t } = useTranslation();
  const [building, setBuilding] = useState(map.building);
  const [floorLabel, setFloorLabel] = useState(map.floorLabel);
  const [floor, setFloor] = useState(map.floor);
  return (
    <Modal open onClose={onClose} title={t('maps.floors.title')} size="max-w-md">
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), onSave({ building: building.trim(), floor, floorLabel: floorLabel.trim() }))}>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('maps.floors.hint')}</p>
        <label className="block">
          <span className="label">{t('maps.floors.building')}</span>
          <input className="input" list="map-buildings" value={building} maxLength={60} placeholder={t('maps.floors.buildingPlaceholder')} onChange={(e) => setBuilding(e.target.value)} autoFocus />
          <datalist id="map-buildings">
            {buildings.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </label>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <label className="block">
            <span className="label">{t('maps.floors.label')}</span>
            <input className="input" value={floorLabel} maxLength={40} placeholder={t('maps.floors.labelPlaceholder')} onChange={(e) => setFloorLabel(e.target.value)} disabled={!building.trim()} />
          </label>
          <label className="block">
            <span className="label">{t('maps.floors.order')}</span>
            <input className="input" type="number" min={-20} max={50} value={floor} onChange={(e) => setFloor(Math.max(-20, Math.min(50, Math.round(Number(e.target.value) || 0))))} disabled={!building.trim()} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary">
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
