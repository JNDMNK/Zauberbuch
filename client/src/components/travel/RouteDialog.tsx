import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Eraser, Trash2, Undo2 } from 'lucide-react';
import { MAX_ROUTE_POINTS, routeLength, simplifyRoute, splitRoute, type JourneyDto, type RoutePoint, type StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { screenWidth, withWidth } from '../../lib/imageSize';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Alert, Spinner } from '../ui';
import { RouteLines } from './RouteLayer';

/** ab so vielen Bildpunkten gilt Ziehen als Zeichnen, darunter als Tippen */
const SLOP = 6;
type Drag = { kind: 'point'; i: number } | { kind: 'draw'; x: number; y: number; line: RoutePoint[] | null };

/** DM: Weg der Reise auf einer Karte einzeichnen: tippen setzt Punkte, ziehen zeichnet frei, Punkte lassen sich verschieben */
export function RouteDialog({ j, maps, onClose, onSave, onMap }: { j: JourneyDto; maps: StoryMapDto[]; onClose: () => void; onSave: (v: { mapId: string | null; route: RoutePoint[] }) => Promise<unknown>; /** Karte geändert (Freigabe, Nebel) */ onMap: (m: StoryMapDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [mapId, setMapId] = useState(j.mapId ?? '');
  const map = maps.find((m) => m.id === mapId);
  const [points, setPoints] = useState<RoutePoint[]>(j.mapId ? j.route : []);
  const [past, setPast] = useState<RoutePoint[][]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [aspect, setAspect] = useState(map?.aspect ?? 1);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void (map && setAspect(map.aspect)), [map?.id]);

  const change = (next: RoutePoint[]) => (setPast((l) => [...l.slice(-50), points]), setPoints(next.slice(0, MAX_ROUTE_POINTS)));
  const rel = (e: PointerEvent): RoutePoint => {
    const r = box.current!.getBoundingClientRect(), unit = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e5) / 1e5;
    return { x: unit((e.clientX - r.left) / r.width), y: unit((e.clientY - r.top) / r.height) };
  };
  /** getippt: auf der Linie ein Punkt dazwischen, sonst hinten anfügen */
  const tap = (p: RoutePoint) => {
    const near = 10 / box.current!.clientWidth;
    let best = -1, dist = near;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = (b.y - a.y) * aspect, len = dx * dx + dy * dy || 1;
      const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * aspect * dy) / len));
      const d = Math.hypot(p.x - a.x - k * dx, (p.y - a.y) * aspect - k * dy);
      if (d < dist) ((dist = d), (best = i));
    }
    const i = best < 0 ? points.length : best;
    change([...points.slice(0, i), p, ...points.slice(i)]);
    setPicked(i);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || drag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: 'draw', x: e.clientX, y: e.clientY, line: null });
  };
  const grab = (e: PointerEvent, i: number) => {
    if (e.button || drag) return;
    e.stopPropagation();
    box.current!.setPointerCapture(e.pointerId);
    setPast((l) => [...l.slice(-50), points]);
    setPicked(i);
    setDrag({ kind: 'point', i });
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const p = rel(e);
    if (drag.kind === 'point') return setPoints((l) => l.map((q, i) => (i === drag.i ? p : q)));
    if (!drag.line && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < SLOP) return;
    setDrag({ ...drag, line: [...(drag.line ?? []), p] });
  };
  const up = (e: PointerEvent) => {
    if (drag?.kind === 'draw') {
      if (drag.line) (change([...points, ...simplifyRoute(drag.line, aspect, 0.004)]), setPicked(null));
      else tap(rel(e));
    }
    setDrag(null);
  };
  const remove = (i: number) => (change(points.filter((_, k) => k !== i)), setPicked(null));
  const keys = (e: KeyboardEvent, i: number) => {
    if (e.key === 'Delete' || e.key === 'Backspace') return (e.preventDefault(), remove(i));
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const unit = (v: number) => Math.min(1, Math.max(0, v));
    change(points.map((q, k) => (k === i ? { x: unit(q.x + d[0] * 0.01), y: unit(q.y + (d[1] * 0.01) / aspect) } : q)));
  };
  const save = async (v: { mapId: string | null; route: RoutePoint[] }) => {
    setBusy(true);
    if (await onSave(v)) onClose();
    else setBusy(false);
  };
  const adjust = async (patch: { shown?: boolean; fogEnabled?: boolean }) => {
    try {
      onMap((await api.updateMap(mapId, patch)).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const all = drag?.kind === 'draw' && drag.line ? [...points, ...drag.line] : points;
  const share = Math.min(1, j.travelled / j.distance);
  const { done, ahead } = splitRoute(all, aspect, share >= 1 ? Infinity : routeLength(all, aspect) * share);
  const hint = (text: string, button: string, patch: { shown?: boolean; fogEnabled?: boolean }) => (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500 bg-amber-100 px-3 py-1.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" role="status">
      <span className="min-w-[12rem] flex-1">{text}</span>
      <button type="button" className="btn-secondary !px-2 !py-0.5 text-xs" onClick={() => void adjust(patch)}>
        {button}
      </button>
    </div>
  );
  return (
    <Modal open onClose={onClose} title={t('travel.route.title')} size="max-w-5xl">
      <div className="space-y-3" data-testid="route-dialog">
        {maps.length === 0 && <Alert>{t('travel.route.noMaps')}</Alert>}
        <div>
          <label htmlFor="route-map" className="label">
            {t('travel.route.map')}
          </label>
          <select id="route-map" className="input" value={mapId} onChange={(e) => (setMapId(e.target.value), setPoints(e.target.value === j.mapId ? j.route : []), setPast([]), setPicked(null))}>
            <option value="">{t('travel.route.pickMap')}</option>
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        {map && (
          <>
            <p className="text-sm">{t('travel.route.hint')}</p>
            {j.public && !map.shown && hint(t('travel.route.notShown'), t('travel.route.show'), { shown: true })}
            {map.fogEnabled && hint(t('travel.route.fog'), t('maps.fogOff'), { fogEnabled: false })}
            <div ref={box} className="relative mx-auto cursor-crosshair touch-none select-none overflow-hidden rounded-lg" style={{ width: `min(100%, calc(62vh / ${aspect}))` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} data-testid="route-canvas">
              <img src={withWidth(map.imageUrl, screenWidth())} alt={map.name} className="block w-full" draggable={false} onLoad={(e) => e.currentTarget.naturalWidth && setAspect(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)} />
              <RouteLines done={done} ahead={ahead} aspect={aspect} width={4} />
              {points.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  className="absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-move items-center justify-center"
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                  aria-label={t('travel.route.point', { n: i + 1 })}
                  aria-pressed={picked === i}
                  onPointerDown={(e) => grab(e, i)}
                  onFocus={() => setPicked(i)}
                  onKeyDown={(e) => keys(e, i)}
                >
                  <span className={`rounded-full border-2 border-red-900 shadow ${i === 0 || i === points.length - 1 ? 'h-4 w-4' : 'h-3 w-3'} ${picked === i ? 'bg-amber-300 ring-2 ring-amber-400' : 'bg-white'}`} />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost text-sm" disabled={!past.length} onClick={() => (setPoints(past[past.length - 1]), setPast(past.slice(0, -1)), setPicked(null))}>
                <Undo2 className="h-4 w-4" />
                {t('travel.route.undo')}
              </button>
              <button type="button" className="btn-ghost text-sm" disabled={picked === null || !points[picked]} onClick={() => remove(picked!)}>
                <Trash2 className="h-4 w-4" />
                {t('travel.route.removePoint')}
              </button>
              <button type="button" className="btn-ghost text-sm" disabled={!points.length} onClick={() => (change([]), setPicked(null))}>
                <Eraser className="h-4 w-4" />
                {t('travel.route.clear')}
              </button>
            </div>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {j.mapId && (
            <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" disabled={busy} onClick={() => void save({ mapId: null, route: [] })}>
              {t('travel.route.remove')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || !map || points.length < 2} onClick={() => void save({ mapId, route: points })}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
