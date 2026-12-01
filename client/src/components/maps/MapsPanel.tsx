import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, EyeOff, ImagePlus, Map as MapIcon, Pencil, Trash2 } from 'lucide-react';
import type { StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { resizeImage } from '../sheet/ImageField';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, PageSpinner, Spinner } from '../ui';
import { FogOverlay, MapViewer } from './MapViewer';
import { withWidth } from '../../lib/imageSize';

/** Infotafel → Karten: Liste und Ansicht; DMs laden Karten hoch */
export function MapsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [maps, setMaps] = useState<StoryMapDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [characters, setCharacters] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<StoryMapDto | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    api.maps(storyId).then((r) => (setMaps(r.maps), setCanManage(r.canManage), setCharacters(r.characters ?? [])), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'maps' && e.storyId === storyId, load);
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

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!maps) return <PageSpinner />;
  const open = maps.find((m) => m.id === openId);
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
        </div>
        <MapViewer key={open.id} map={open} manage={manage} onChange={replace} characters={characters} storyId={storyId} maps={maps} onOpenMap={(id) => setOpenId(id)} onTraveled={(m) => (replace(m), setOpenId(m.id), load())} />
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'maps.hintDm' : 'maps.hint')}</p>
        {manage && (
          <>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
              {t('maps.upload')}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={upload} aria-label={t('maps.upload')} />
          </>
        )}
      </div>
      {maps.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(manage ? 'maps.emptyDm' : 'maps.empty')}</div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {maps.map((m) => (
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
                {manage && (m.shown ? <Eye className="h-4 w-4 text-emerald-700" aria-label={t('maps.shown')} /> : <EyeOff className="h-4 w-4 opacity-60" aria-label={t('maps.hiddenMap')} />)}
                {manage && (
                  <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => setConfirm(m)} aria-label={`${t('common.delete')}: ${m.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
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
