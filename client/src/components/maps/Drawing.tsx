import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Brush, MoveUpRight, PenLine, Trash2, Undo2 } from 'lucide-react';
import { DRAW_COLORS, thinStroke, type DrawColor, type MapStroke, type MapStrokeDto } from '@zauberbuch/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { useStoredFlag } from '../../hooks/useStoredFlag';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';

/** Gemeinsam auf der Karte zeichnen: Striche laden und abgleichen, Zeichenfläche und Leiste */

const COLORS: Record<DrawColor, string> = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', yellow: '#facc15', white: '#ffffff', black: '#171717' };
/** wie oft ein entstehender Strich verschickt wird; ohne Nachricht verschwindet er bei den anderen wieder */
const LIVE_MS = 150;
const KEEP_MS = 2000;
const LIVE_TTL = 6000;
/** Punkte, die näher beieinander liegen (Bildbreiten), bringen nichts */
const MIN_STEP = 0.0015;

const newId = () => `${Date.now().toString(36)}${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('')}`;
const round = (v: number) => Math.round(v * 1e4) / 1e4;
type Load = (mapId: string) => Promise<MapStrokeDto[]>;
const loadOwn: Load = async (mapId) => (await api.mapDrawings(mapId)).strokes;

/** Fertige Striche einer Karte; version = danach neu laden (andere Kartengröße, neue Verbindung) */
export function useDrawings(mapId: string, version: string, load: Load = loadOwn) {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [strokes, setStrokes] = useState<MapStrokeDto[]>([]);
  /** Änderungen, die während des Ladens eintreffen: die Antwort kennt sie vielleicht noch nicht */
  const pending = useRef<((l: MapStrokeDto[]) => MapStrokeDto[])[] | null>(null);
  const run = useRef(0);
  const change = useCallback((f: (l: MapStrokeDto[]) => MapStrokeDto[]) => {
    pending.current?.push(f);
    setStrokes(f);
  }, []);
  const put = useCallback((s: MapStrokeDto) => change((l) => (l.some((x) => x.id === s.id) ? l.map((x) => (x.id === s.id ? s : x)) : [...l, s])), [change]);
  const drop = useCallback((ids: string[]) => change((l) => (l.some((x) => ids.includes(x.id)) ? l.filter((x) => !ids.includes(x.id)) : l)), [change]);
  const reload = useCallback(async () => {
    const n = ++run.current;
    pending.current = [];
    try {
      const list = await load(mapId);
      if (n === run.current) setStrokes((pending.current ?? []).reduce((l, f) => f(l), list));
    } catch {
      /* offline oder Karte nicht mehr freigegeben: was da ist, bleibt stehen */
    } finally {
      if (n === run.current) pending.current = null;
    }
  }, [mapId, load]);
  useEffect(() => {
    void reload();
    return () => void run.current++;
  }, [reload, version]);
  useLiveEventRaw((e) => {
    if (e.type === 'resync') return void reload();
    if (e.type !== 'map_draw' || e.mapId !== mapId) return;
    if (e.add) put(e.add);
    if (e.remove) drop(e.remove);
  });
  /** nacheinander: „Rückgängig“ darf das Speichern desselben Strichs nicht überholen */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const attempt = (f: () => Promise<unknown>) => {
    queue.current = queue.current.then(f).catch((err) => {
      toast.error(errorMessage(t, err));
      void reload();
    });
  };
  const mine = strokes.filter((s) => s.userId === user?.id);
  return {
    strokes,
    mine,
    add: (s: MapStroke) => {
      put({ ...s, userId: user?.id ?? '', by: user?.username ?? '' });
      attempt(() => api.addStroke(mapId, s));
    },
    undo: () => {
      const last = mine.at(-1);
      if (!last) return;
      drop([last.id]);
      attempt(() => api.removeStroke(mapId, last.id));
    },
    wipe: (who: 'all' | 'mine') => {
      drop((who === 'all' ? strokes : mine).map((s) => s.id));
      attempt(() => api.wipeDrawings(mapId, who));
    },
  };
}
export type Drawings = ReturnType<typeof useDrawings>;

/** Farbe, Strichstärke und Pfeil, im Browser gemerkt; ohne Wahl hat jeder nach Möglichkeit eine andere Farbe */
export function useDrawStyle() {
  const { user } = useAuth();
  const [color, setColor] = useState<DrawColor>(() => {
    try {
      const c = localStorage.getItem('zb-draw-color') as DrawColor | null;
      if (c && DRAW_COLORS.includes(c)) return c;
    } catch {
      /* egal */
    }
    return DRAW_COLORS[[...(user?.id ?? '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 0) % 4];
  });
  const [thick, setThick] = useStoredFlag('zb-draw-thick', false);
  const [arrow, setArrow] = useStoredFlag('zb-draw-arrow', false);
  return {
    color,
    setColor: (c: DrawColor) => {
      setColor(c);
      try {
        localStorage.setItem('zb-draw-color', c);
      } catch {
        /* egal */
      }
    },
    thick,
    setThick,
    arrow,
    setArrow,
  };
}
export type DrawStyle = ReturnType<typeof useDrawStyle>;

const W = 1000;

/** Linie durch die Punkte, an den Ecken gerundet; h = Höhe der Zeichenfläche bei Breite W */
function linePath(p: number[], h: number) {
  const at = (n: number) => [p[n * 2] * W, p[n * 2 + 1] * h] as const;
  const last = p.length / 2 - 1;
  let d = `M${at(0).join(' ')}`;
  for (let n = 1; n < last; n++) {
    const [x, y] = at(n), [nx, ny] = at(n + 1);
    d += `Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  return `${d}L${at(last).join(' ')}`;
}

/** Spitze in Richtung des letzten Stücks (bei gezitterten Linien zählt ein Punkt etwas davor) */
function headPath(p: number[], h: number, size: number) {
  const ex = p[p.length - 2] * W, ey = p[p.length - 1] * h;
  let n = p.length - 4;
  while (n > 0 && Math.hypot(p[n] * W - ex, p[n + 1] * h - ey) < size) n -= 2;
  const a = Math.atan2(ey - p[n + 1] * h, ex - p[n] * W);
  const wing = (s: number) => `${ex - size * Math.cos(a + s)} ${ey - size * Math.sin(a + s)}`;
  return `M${wing(0.5)}L${ex} ${ey}L${wing(-0.5)}`;
}

const Stroke = memo(function Stroke({ s, h, unit }: { s: MapStroke; h: number; unit: number }) {
  const width = (s.thick ? 2 : 1) * unit;
  const d = linePath(s.points, h) + (s.arrow ? headPath(s.points, h, width * 4.5) : '');
  return (
    <g data-stroke={s.id}>
      {/* heller bzw. dunkler Saum: auf jedem Untergrund zu erkennen */}
      <path d={d} stroke={s.color === 'black' ? '#fff' : '#000'} strokeOpacity={0.45} strokeWidth={width * 1.6} />
      <path d={d} stroke={COLORS[s.color]} strokeWidth={width} />
    </g>
  );
});

/** Zeichnungen über der Karte; mit style lässt sich zeichnen (ein Finger, zwei Finger zoomen) */
export function DrawLayer({ mapId, aspect, drawings, style }: { mapId: string; aspect: number; drawings: Drawings; style: DrawStyle | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(W);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e.contentRect.width && setPx(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Striche, die andere gerade ziehen
  const [live, setLive] = useState<MapStrokeDto[]>([]);
  const timers = useRef(new Map<string, number>());
  /** eigene und fertige Striche: verspätete Zwischenstände zählen nicht mehr */
  const own = useRef(new Set<string>());
  const done = useRef(new Set<string>());
  const endLive = (id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setLive((l) => (l.some((x) => x.id === id) ? l.filter((x) => x.id !== id) : l));
  };
  useLiveEventRaw((e) => {
    if (e.type !== 'map_draw' || e.mapId !== mapId) return;
    if (e.add) (done.current.add(e.add.id), endLive(e.add.id));
    const s = e.live;
    if (!s || own.current.has(s.id) || done.current.has(s.id)) return;
    window.clearTimeout(timers.current.get(s.id));
    timers.current.set(s.id, window.setTimeout(() => endLive(s.id), LIVE_TTL));
    setLive((l) => [...l.filter((x) => x.id !== s.id), s]);
  });
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((n) => window.clearTimeout(n));
  }, []);

  // eigener Strich
  const [current, setCurrent] = useState<MapStroke | null>(null);
  const drawing = useRef<{ pointer: number; stroke: MapStroke } | null>(null);
  const sender = useRef<number | undefined>(undefined);
  const stop = () => {
    window.clearInterval(sender.current);
    drawing.current = null;
    setCurrent(null);
  };
  useEffect(() => () => window.clearInterval(sender.current), []);
  const active = !!style;
  useEffect(() => {
    if (!active) stop();
  }, [active]);
  const pos = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    const share = (v: number) => round(Math.min(1, Math.max(0, v)));
    return [share((e.clientX - r.left) / r.width), share((e.clientY - r.top) / r.height)];
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (!style || e.button !== 0) return;
    // zweiter Finger: zoomen statt zeichnen
    if (drawing.current) return stop();
    if (!e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: MapStroke = { id: newId(), color: style.color, thick: style.thick, arrow: style.arrow, points: pos(e) };
    own.current.add(stroke.id);
    drawing.current = { pointer: e.pointerId, stroke };
    let sent: MapStroke | null = null, at = 0, busy = false;
    window.clearInterval(sender.current);
    sender.current = window.setInterval(() => {
      const s = drawing.current?.stroke;
      if (!s || busy || s.points.length < 4 || (s === sent && Date.now() - at < KEEP_MS)) return;
      busy = true;
      sent = s;
      at = Date.now();
      // geht eine Zwischenmeldung verloren, kommt gleich die nächste
      void api.liveStroke(mapId, { ...s, points: thinStroke(s.points) }).catch(() => undefined).finally(() => (busy = false));
    }, LIVE_MS);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drawing.current;
    if (!d || d.pointer !== e.pointerId) return;
    const old = d.stroke.points;
    // der Pfeil ist gerade: Anfang und jetzige Stelle
    let points = d.stroke.arrow ? [old[0], old[1], ...pos(e)] : old;
    if (!d.stroke.arrow) {
      const more = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const q of more.length ? more : [e]) {
        const [x, y] = pos(q);
        if (Math.hypot(x - points[points.length - 2], (y - points[points.length - 1]) * aspect) >= MIN_STEP) points = [...points, x, y];
      }
    }
    if (points === old) return;
    d.stroke = { ...d.stroke, points };
    setCurrent(d.stroke);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drawing.current;
    if (!d || d.pointer !== e.pointerId) return;
    const { stroke } = d;
    stop();
    const p = stroke.points;
    // ein bloßer Tipp ist kein Strich
    const long = p.some((v, n) => Math.abs(v - p[n % 2]) * px * (n % 2 ? aspect : 1) > 4);
    if (p.length >= 4 && long) drawings.add({ ...stroke, points: thinStroke(p) });
  };

  const h = W * (aspect || 0.66);
  // auf kleinen Bildschirmen nicht dünner als gut 2 Pixel
  const unit = Math.max(3.5, Math.min(9, (2.2 * W) / px));
  return (
    <div
      ref={box}
      className={`absolute inset-0 ${style ? 'z-30 cursor-crosshair' : 'pointer-events-none z-[21]'}`}
      style={{ touchAction: style ? 'none' : undefined }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={stop}
      onClick={(e) => e.stopPropagation()}
      data-testid="draw-layer"
      aria-hidden="true"
    >
      <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {drawings.strokes.map((s) => (
          <Stroke key={s.id} s={s} h={h} unit={unit} />
        ))}
        {live.map((s) => (
          <Stroke key={s.id} s={s} h={h} unit={unit} />
        ))}
        {current && current.points.length >= 4 && <Stroke s={current} h={h} unit={unit} />}
      </svg>
      {live.map((s) => (
        <span key={s.id} className="pointer-events-none absolute ml-2 mt-2 whitespace-nowrap rounded bg-black/75 px-1.5 text-xs font-semibold text-white" style={{ left: `${s.points[s.points.length - 2] * 100}%`, top: `${s.points[s.points.length - 1] * 100}%` }} data-testid="draw-name">
          {s.by}
        </span>
      ))}
    </div>
  );
}

/** Leiste unter den Werkzeugen: Stift oder Pfeil, Farbe, Stärke, zurücknehmen, wegwischen */
export function DrawBar({ style, drawings, manage, shown }: { style: DrawStyle; drawings: Drawings; manage: boolean; shown: boolean }) {
  const { t } = useTranslation();
  const chip = (on: boolean) => `flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${on ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="flex gap-1" role="radiogroup" aria-label={t('maps.draw.shape')}>
        <button type="button" role="radio" aria-checked={!style.arrow} className={chip(!style.arrow)} onClick={() => style.setArrow(false)}>
          <PenLine className="h-3.5 w-3.5" />
          {t('maps.draw.pen')}
        </button>
        <button type="button" role="radio" aria-checked={style.arrow} className={chip(style.arrow)} onClick={() => style.setArrow(true)}>
          <MoveUpRight className="h-3.5 w-3.5" />
          {t('maps.draw.arrow')}
        </button>
      </div>
      <div className="flex gap-1.5" role="radiogroup" aria-label={t('maps.color')}>
        {DRAW_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={style.color === c} onClick={() => style.setColor(c)} className={`h-6 w-6 rounded-full border-2 border-white shadow ${style.color === c ? 'ring-2 ring-parchment-900 dark:ring-parchment-200' : 'ring-1 ring-parchment-500/60'}`} style={{ background: COLORS[c] }} aria-label={t(`maps.draw.colors.${c}`)} title={t(`maps.draw.colors.${c}`)} />
        ))}
      </div>
      <button type="button" aria-pressed={style.thick} className={chip(style.thick)} onClick={() => style.setThick(!style.thick)}>
        {t('maps.draw.thick')}
      </button>
      <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" disabled={!drawings.mine.length} onClick={drawings.undo}>
        <Undo2 className="h-3.5 w-3.5" />
        {t('maps.draw.undo')}
      </button>
      {!manage && (
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs text-red-700 dark:text-red-400" disabled={!drawings.mine.length} onClick={() => drawings.wipe('mine')}>
          <Trash2 className="h-3.5 w-3.5" />
          {t('maps.draw.wipeMine')}
        </button>
      )}
      <span className="text-xs text-parchment-700 dark:text-parchment-400">{t(manage && !shown ? 'maps.draw.hintHidden' : 'maps.draw.hint')}</span>
    </div>
  );
}

/** DM: alles mit einem Klick weg; schwebt in der Ecke der Karte, solange etwas gezeichnet ist (in der Leiste rückte sonst die Karte) */
export function WipeButton({ drawings, className }: { drawings: Drawings; className: string }) {
  const { t } = useTranslation();
  if (!drawings.strokes.length) return null;
  return (
    <button type="button" className={`btn-secondary absolute z-30 !bg-parchment-50 !px-2.5 !py-1 text-xs shadow-lg dark:!bg-night-900 ${className}`} onClick={() => drawings.wipe('all')} title={t('maps.draw.wipeHint')}>
      <Brush className="h-4 w-4" />
      {t('maps.draw.wipe')}
    </button>
  );
}
