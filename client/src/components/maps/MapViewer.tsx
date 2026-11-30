import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Brush, Eraser, Eye, EyeOff, Hand, MapPin, Minus, Plus, Presentation, Trash2 } from 'lucide-react';
import { MAP_COLORS, decodeFog, encodeFog, type MapMarker, type StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';

const PIN_CLS: Record<MapMarker['color'], string> = {
  red: 'bg-red-600',
  blue: 'bg-blue-600',
  green: 'bg-emerald-600',
  amber: 'bg-amber-500',
  purple: 'bg-purple-600',
  black: 'bg-neutral-900',
};

type Tool = 'view' | 'reveal' | 'hide' | 'marker';

/**
 * Karte mit Nebel des Krieges und Markierungen. DM: aufdecken/verdecken mit Pinsel, Markierungen setzen, freigeben;
 * Spieler: nur ansehen (Nebel deckend, nur sichtbare Markierungen).
 */
export function MapViewer({ map, manage, onChange }: { map: StoryMapDto; manage: boolean; onChange?: (m: StoryMapDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const count = map.cols * map.rows;
  const [cells, setCells] = useState(() => decodeFog(map.fog, count));
  const [tool, setTool] = useState<Tool>('view');
  const [brush, setBrush] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [marker, setMarker] = useState<MapMarker | null>(null);
  const [openPin, setOpenPin] = useState<string | null>(null);
  const painting = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const latest = useRef(cells);
  latest.current = cells;
  // Änderungen von außen (live), solange nicht gerade gemalt wird
  useEffect(() => {
    if (!painting.current && saveTimer.current === undefined) setCells(decodeFog(map.fog, count));
  }, [map.fog, count]);

  const save = async (patch: Parameters<typeof api.updateMap>[1]) => {
    try {
      onChange?.((await api.updateMap(map.id, patch)).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const scheduleFogSave = () => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = undefined;
      void save({ fog: encodeFog(latest.current) });
    }, 500);
  };
  const paint = (e: RPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = Math.floor(((e.clientX - rect.left) / rect.width) * map.cols);
    const cy = Math.floor(((e.clientY - rect.top) / rect.height) * map.rows);
    const value = tool === 'reveal';
    setCells((prev) => {
      let changed = false;
      const next = [...prev];
      for (let dy = -(brush - 1); dy <= brush - 1; dy++)
        for (let dx = -(brush - 1); dx <= brush - 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
          const i = y * map.cols + x;
          if (next[i] !== value) ((next[i] = value), (changed = true));
        }
      return changed ? next : prev;
    });
    scheduleFogSave();
  };
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!manage) return;
    if (tool === 'reveal' || tool === 'hide') {
      painting.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      paint(e);
    } else if (tool === 'marker') {
      const rect = e.currentTarget.getBoundingClientRect();
      setMarker({ id: `m${Date.now().toString(36)}`, x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, label: '', color: 'red', visible: true, note: '' });
    }
  };
  const all = (value: boolean) => {
    const next = Array.from({ length: count }, () => value);
    setCells(next);
    void save({ fog: encodeFog(next) });
  };
  const saveMarker = (m: MapMarker) => {
    const exists = map.markers.some((x) => x.id === m.id);
    void save({ markers: exists ? map.markers.map((x) => (x.id === m.id ? m : x)) : [...map.markers, m] });
    setMarker(null);
  };

  const fogOn = map.fogEnabled;
  return (
    <div className="space-y-2">
      {manage && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div role="radiogroup" aria-label={t('maps.tool')} className="flex overflow-hidden rounded-full border border-parchment-500/60 dark:border-night-700">
            {(
              [
                ['view', Hand, t('maps.tools.view')],
                ['reveal', Brush, t('maps.tools.reveal')],
                ['hide', Eraser, t('maps.tools.hide')],
                ['marker', MapPin, t('maps.tools.marker')],
              ] as const
            ).map(([k, Icon, label]) => (
              <button key={k} type="button" aria-pressed={tool === k} disabled={!fogOn && (k === 'reveal' || k === 'hide')} onClick={() => setTool(k)} className={`flex items-center gap-1 px-2.5 py-1 disabled:opacity-40 ${tool === k ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200 dark:hover:bg-night-700'}`}>
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
          {(tool === 'reveal' || tool === 'hide') && (
            <label className="flex items-center gap-1">
              {t('maps.brush')}
              <select className="input !w-auto !py-0.5" value={brush} onChange={(e) => setBrush(Number(e.target.value))}>
                <option value={1}>1</option>
                <option value={2}>3 × 3</option>
                <option value={3}>5 × 5</option>
              </select>
            </label>
          )}
          {fogOn && (
            <>
              <button type="button" className="btn-ghost !px-2 !py-0.5" onClick={() => all(true)}>
                {t('maps.revealAll')}
              </button>
              <button type="button" className="btn-ghost !px-2 !py-0.5" onClick={() => all(false)}>
                {t('maps.hideAll')}
              </button>
            </>
          )}
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={fogOn} onChange={(e) => void save({ fogEnabled: e.target.checked })} />
            {t('maps.fog')}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={map.shown} onChange={(e) => void save({ shown: e.target.checked })} />
            {t('maps.shown')}
          </label>
          <button type="button" className="btn-secondary !py-1" onClick={() => void api.presentMap(map.id).then((r) => (onChange?.(r.map), toast.success(t('maps.presented'))), (err) => toast.error(errorMessage(t, err)))}>
            <Presentation className="h-4 w-4" />
            {t('maps.present')}
          </button>
        </div>
      )}
      <div className="flex items-center gap-1 text-sm">
        <button type="button" className="btn-icon h-8 w-8" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label={t('maps.zoomOut')} disabled={zoom <= 1}>
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)} %</span>
        <button type="button" className="btn-icon h-8 w-8" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label={t('maps.zoomIn')} disabled={zoom >= 4}>
          <Plus className="h-4 w-4" />
        </button>
        {manage && fogOn && <span className="ml-2 text-xs text-parchment-700 dark:text-parchment-400">{t('maps.dmFogHint')}</span>}
      </div>
      <div className="max-h-[75vh] overflow-auto rounded-lg border border-parchment-400/60 bg-black/5 dark:border-night-700">
        <div className="relative select-none" style={{ width: `${zoom * 100}%` }}>
          <img src={map.imageUrl} alt={map.name} className="block w-full" draggable={false} />
          {/* Nebel: deckend für Spieler, halbdurchsichtig für den DM */}
          {fogOn && (
            <div className="pointer-events-none absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${map.cols}, 1fr)`, gridTemplateRows: `repeat(${map.rows}, 1fr)` }} aria-hidden="true">
              {cells.map((open, i) => (
                <div key={i} className={open ? '' : manage ? 'bg-black/55' : 'bg-[#0b0806]'} />
              ))}
            </div>
          )}
          <div
            className={`absolute inset-0 ${manage && tool !== 'view' ? (tool === 'marker' ? 'cursor-crosshair' : 'cursor-cell') : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={(e) => painting.current && paint(e)}
            onPointerUp={() => (painting.current = false)}
            onPointerCancel={() => (painting.current = false)}
            style={{ touchAction: manage && tool !== 'view' ? 'none' : 'auto' }}
          />
          {map.markers.map((m) => {
            const cell = Math.min(map.rows - 1, Math.floor(m.y * map.rows)) * map.cols + Math.min(map.cols - 1, Math.floor(m.x * map.cols));
            if (!manage && fogOn && !cells[cell]) return null;
            return (
              <div key={m.id} className="absolute -translate-x-1/2 -translate-y-full" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}>
                <button type="button" onClick={() => setOpenPin((p) => (p === m.id ? null : m.id))} className="group flex flex-col items-center" aria-label={m.label || t('maps.marker')}>
                  {m.label && <span className="mb-0.5 whitespace-nowrap rounded bg-white/90 px-1.5 text-xs font-semibold text-neutral-900 shadow">{m.label}</span>}
                  <span className={`h-4 w-4 rounded-full border-2 border-white shadow ${PIN_CLS[m.color]} ${!m.visible ? 'opacity-60 ring-2 ring-dashed ring-white' : ''}`} />
                </button>
                {openPin === m.id && (
                  <div className="parchment absolute left-1/2 top-full z-10 mt-1 w-56 -translate-x-1/2 p-2 text-sm shadow-xl">
                    <p className="font-semibold">{m.label || t('maps.marker')}</p>
                    {manage && m.note && <p className="mt-1 whitespace-pre-wrap text-xs">{m.note}</p>}
                    {manage && (
                      <div className="mt-2 flex gap-1">
                        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => (setMarker(m), setOpenPin(null))}>
                          {t('common.edit')}
                        </button>
                        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void save({ markers: map.markers.map((x) => (x.id === m.id ? { ...x, visible: !x.visible } : x)) })}>
                          {m.visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          {m.visible ? t('maps.hideMarker') : t('maps.showMarker')}
                        </button>
                        <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" onClick={() => (void save({ markers: map.markers.filter((x) => x.id !== m.id) }), setOpenPin(null))} aria-label={t('common.delete')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {marker && <MarkerDialog marker={marker} onClose={() => setMarker(null)} onSave={saveMarker} />}
    </div>
  );
}

function MarkerDialog({ marker, onClose, onSave }: { marker: MapMarker; onClose: () => void; onSave: (m: MapMarker) => void }) {
  const { t } = useTranslation();
  const [m, setM] = useState(marker);
  return (
    <Modal open onClose={onClose} title={t('maps.marker')} size="max-w-md">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...m, label: m.label.trim() });
        }}
      >
        <input className="input" value={m.label} maxLength={80} autoFocus onChange={(e) => setM({ ...m, label: e.target.value })} placeholder={t('maps.labelPlaceholder')} aria-label={t('maps.label')} />
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('maps.color')}>
          {MAP_COLORS.map((c) => (
            <button key={c} type="button" aria-pressed={m.color === c} onClick={() => setM({ ...m, color: c })} className={`h-7 w-7 rounded-full border-2 ${PIN_CLS[c]} ${m.color === c ? 'border-parchment-900 ring-2 ring-offset-2 dark:border-white' : 'border-white'}`} aria-label={t(`maps.colors.${c}`)} />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={m.visible} onChange={(e) => setM({ ...m, visible: e.target.checked })} />
          {t('maps.visibleToPlayers')}
        </label>
        <textarea className="input min-h-[4rem]" value={m.note} maxLength={1000} onChange={(e) => setM({ ...m, note: e.target.value })} placeholder={t('maps.notePlaceholder')} aria-label={t('maps.note')} />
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

/** Deckender Nebel (Spieleransicht), z. B. für Vorschaubilder */
export function FogOverlay({ map }: { map: StoryMapDto }) {
  const cells = decodeFog(map.fog, map.cols * map.rows);
  return (
    <div className="pointer-events-none absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${map.cols}, 1fr)`, gridTemplateRows: `repeat(${map.rows}, 1fr)` }} aria-hidden="true">
      {cells.map((open, i) => (
        <div key={i} className={open ? '' : 'bg-[#0b0806]'} />
      ))}
    </div>
  );
}
