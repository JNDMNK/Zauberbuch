import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, BringToFront, Check, Copy, Minus, Plus, Redo2, RotateCw, SendToBack, Shapes, SlidersHorizontal, Sofa, Trash2, Undo2 } from 'lucide-react';
import { MATERIALS, OWN_MAX_PARTS, OWN_MAX_SIZE, PART_SHAPES, THINGS, isThingType, type Material, type OwnThing, type PartShape, type ThingPart } from '@zauberbuch/shared';
import { errorMessage } from '../../../lib/errors';
import { useToast } from '../../../context/ToastContext';
import { ConfirmDialog } from '../../ConfirmDialog';
import { Spinner } from '../../ui';
import { Chips, Swatch, ThingPalette, Tile, Tiles } from './controls';
import { drawOwn, drawPart } from './own';
import { S } from './sketch';

type Pt = { x: number; y: number };
type Gesture =
  | { kind: 'move'; n: number; base: OwnThing; dx: number; dy: number }
  | { kind: 'size'; n: number; base: OwnThing; anchor: Pt; off: Pt }
  | { kind: 'turn'; n: number; base: OwnThing; off: number };
type Tab = 'shapes' | 'parts' | 'props';
const TABS: [Tab, typeof Shapes][] = [['shapes', Shapes], ['parts', Sofa], ['props', SlidersHorizontal]];
const LIGHTS = [0, 1.5, 3, 6, 9, 12];
const NO_OWN = {};

const snap = (v: number) => Math.round(v * 16) / 16;
const spin = (p: Pt, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
};
/** Punkt aus Sicht des Bausteins (ohne dessen Drehung) */
const inPart = (p: ThingPart, q: Pt) => spin({ x: q.x - p.x, y: q.y - p.y }, -p.a);
const corner = (p: ThingPart, sx: number, sy: number): Pt => {
  const v = spin({ x: (sx * p.w) / 2, y: (sy * p.h) / 2 }, p.a);
  return { x: p.x + v.x, y: p.y + v.y };
};
const setPart = (d: OwnThing, n: number, c: Partial<ThingPart>): OwnThing => ({ ...d, parts: d.parts.map((p, i) => (i === n ? { ...p, ...c } : p)) });
const within = (v: number, max: number) => Math.max(0, Math.min(max, v));

/** neues Objekt, leer oder mit einem eingebauten Objekt als Vorlage */
export function blankObject(name: string, from?: string): OwnThing {
  const empty: OwnThing = { name, w: 1, h: 1, light: 0, blocks: false, flat: false, container: false, lever: false, passage: false, board: false, parts: [] };
  if (!from || !isThingType(from)) return empty;
  const i: { w: number; h: number; light?: number; blocks?: boolean; flat?: boolean; container?: boolean; lever?: boolean; passage?: boolean; board?: boolean } = THINGS[from];
  return { ...empty, w: i.w, h: i.h, light: i.light ?? 0, blocks: !!i.blocks, flat: !!i.flat, container: !!i.container, lever: !!i.lever, passage: !!i.passage, board: !!i.board, parts: [{ shape: 'thing', thing: from, mat: 'wood', x: i.w / 2, y: i.h / 2, w: i.w, h: i.h, a: 0 }] };
}

/** Objekt-Baukasten: eigene Objekte aus Formen und vorhandenen Objekten zusammensetzen */
export function ObjectBuilder({ initial, onSave, onDelete, onClose }: { initial: OwnThing; onSave: (d: OwnThing) => Promise<void>; onDelete?: () => Promise<void>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState(initial.name);
  const [hist, setHist] = useState<{ past: OwnThing[]; now: OwnThing; next: OwnThing[] }>({ past: [], now: initial, next: [] });
  const [live, setLive] = useState<OwnThing | null>(null);
  const d = live ?? hist.now;
  const [sel, setSel] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('shapes');
  const [mat, setMat] = useState<Material>('wood');
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [ask, setAsk] = useState<'leave' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const part = sel === null ? undefined : d.parts[sel];

  const commit = useCallback((n: OwnThing) => setHist((h) => (n === h.now ? h : { past: [...h.past.slice(-79), h.now], now: n, next: [] })), []);
  const undo = () => (setSel(null), setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next] } : h)));
  const redo = () => (setSel(null), setHist((h) => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1) } : h)));
  const dirty = hist.now !== initial || name !== initial.name;
  const leave = () => (dirty ? setAsk('leave') : onClose());
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
      setAsk(null);
    }
  };

  const add = (p: Pick<ThingPart, 'shape' | 'thing' | 'w' | 'h'>) => {
    if (d.parts.length >= OWN_MAX_PARTS) return toast.error(t('maps.builder.object.full', { count: OWN_MAX_PARTS }));
    // leicht versetzt, damit ein zweites gleiches Teil zu sehen ist
    const o = (hist.now.parts.length % 5) * 0.0625;
    commit({ ...hist.now, parts: [...hist.now.parts, { mat, a: 0, ...p, x: d.w / 2 + o, y: d.h / 2 + o }] });
    setSel(hist.now.parts.length);
  };
  const addShape = (shape: PartShape) => {
    const s = snap(Math.min(d.w, d.h) * (hist.now.parts.length ? 0.4 : 0.8));
    add({ shape, w: shape === 'rect' && !hist.now.parts.length ? snap(d.w * 0.8) : s, h: s });
  };
  const addThing = (type: string) => {
    if (!isThingType(type)) return;
    const { w, h } = THINGS[type];
    const k = Math.min(1, d.w / w, d.h / h);
    add({ shape: 'thing', thing: type, w: w * k, h: h * k });
  };
  const change = (c: Partial<ThingPart>) => sel !== null && commit(setPart(hist.now, sel, c));
  const order = (to: 'front' | 'back') => {
    if (sel === null) return;
    const rest = hist.now.parts.filter((_, i) => i !== sel), p = hist.now.parts[sel];
    commit({ ...hist.now, parts: to === 'front' ? [...rest, p] : [p, ...rest] });
    setSel(to === 'front' ? rest.length : 0);
  };
  const copy = () => {
    if (sel === null) return;
    if (hist.now.parts.length >= OWN_MAX_PARTS) return void toast.error(t('maps.builder.object.full', { count: OWN_MAX_PARTS }));
    const p = hist.now.parts[sel];
    commit({ ...hist.now, parts: [...hist.now.parts, { ...p, x: within(p.x + 0.125, d.w), y: within(p.y + 0.125, d.h) }] });
    setSel(hist.now.parts.length);
  };
  const drop = () => sel !== null && (commit({ ...hist.now, parts: hist.now.parts.filter((_, i) => i !== sel) }), setSel(null));
  const resize = (c: { w?: number; h?: number }) => {
    // Bausteine bleiben zur Mitte ausgerichtet
    const w = c.w ?? d.w, h = c.h ?? d.h, dx = (w - d.w) / 2, dy = (h - d.h) / 2;
    commit({ ...hist.now, w, h, parts: hist.now.parts.map((p) => ({ ...p, x: within(p.x + dx, w), y: within(p.y + dy, h) })) });
  };

  // ---- Zeichenfläche
  const box = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = Math.max(10, Math.min(230, size.w / (d.w + 0.8), size.h / (d.h + 0.9)));
  const ox = (size.w - d.w * k) / 2, oy = (size.h - d.h * k) / 2;
  /** Griffe liegen etwas außerhalb des Bausteins, damit auch kleine Teile zu greifen sind */
  const handles = (p: ThingPart) => {
    const c = corner(p, 1, 1), t = corner(p, 0, -1);
    const o = spin({ x: 14 / k, y: 14 / k }, p.a), u = spin({ x: 0, y: -26 / k }, p.a);
    return { size: { x: c.x + o.x, y: c.y + o.y }, turn: { x: t.x + u.x, y: t.y + u.y }, top: t };
  };
  useEffect(() => {
    const cv = screen.current;
    if (!cv || !size.w) return;
    const id = requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(size.w * dpr);
      cv.height = Math.round(size.h * dpr);
      const c = cv.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.translate(ox, oy);
      c.fillStyle = '#b9a27c';
      c.fillRect(0, 0, d.w * k, d.h * k);
      c.strokeStyle = 'rgba(40,26,12,.3)';
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i <= d.w; i++) (c.moveTo(i * k, 0), c.lineTo(i * k, d.h * k));
      for (let j = 0; j <= d.h; j++) (c.moveTo(0, j * k), c.lineTo(d.w * k, j * k));
      c.stroke();
      c.save();
      c.translate((d.w * k) / 2, (d.h * k) / 2);
      c.scale(k / S, k / S);
      drawOwn(c, d);
      c.restore();
      if (!part) return;
      const H = handles(part);
      for (const [w, col] of [[4.5, '#1b130b'], [2.2, '#ffd65a']] as const) {
        c.strokeStyle = col;
        c.lineWidth = w;
        c.beginPath();
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y]) => { const q = corner(part, x, y); c.lineTo(q.x * k, q.y * k); });
        c.closePath(), c.moveTo(H.top.x * k, H.top.y * k), c.lineTo(H.turn.x * k, H.turn.y * k);
        c.stroke();
      }
      for (const [q, col] of [[H.size, '#ffd65a'], [H.turn, '#7cc4ff']] as const) {
        c.fillStyle = col;
        c.strokeStyle = '#1b130b';
        c.lineWidth = 2;
        c.beginPath(), c.arc(q.x * k, q.y * k, 9, 0, 7), c.fill(), c.stroke();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [d, size, sel, part, k, ox, oy]);

  const local = (e: RPointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - ox) / k, y: (e.clientY - r.top - oy) / k };
  };
  const angle = (p: ThingPart, q: Pt) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  const down = (e: RPointerEvent) => {
    if (gesture) return;
    const q = local(e), base = hist.now;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (part && sel !== null) {
      const H = handles(part), near = (p: Pt) => Math.hypot(p.x - q.x, p.y - q.y) * k < 22;
      if (near(H.size)) {
        const c = corner(part, 1, 1);
        return setGesture({ kind: 'size', n: sel, base, anchor: corner(part, -1, -1), off: { x: c.x - q.x, y: c.y - q.y } });
      }
      if (near(H.turn)) return setGesture({ kind: 'turn', n: sel, base, off: part.a - angle(part, q) });
    }
    const hit = (p: ThingPart) => { const v = inPart(p, q), r = 8 / k; return Math.abs(v.x) <= Math.max(p.w / 2, r) && Math.abs(v.y) <= Math.max(p.h / 2, r); };
    // das gewählte Teil bleibt greifbar, auch wenn etwas darüber liegt
    const n = part && sel !== null && hit(part) ? sel : base.parts.map(hit).lastIndexOf(true);
    if (n < 0) return setSel(null);
    setSel(n);
    setGesture({ kind: 'move', n, base, dx: base.parts[n].x - q.x, dy: base.parts[n].y - q.y });
  };
  const move = (e: RPointerEvent) => {
    if (!gesture) return;
    const q = local(e), p = gesture.base.parts[gesture.n];
    let c: Partial<ThingPart>;
    if (gesture.kind === 'move') c = { x: within(snap(q.x + gesture.dx), d.w), y: within(snap(q.y + gesture.dy), d.h) };
    else if (gesture.kind === 'turn') c = { a: ((Math.round((angle(p, q) + gesture.off) / 15) * 15) % 360 + 360) % 360 };
    else {
      const v = spin({ x: q.x + gesture.off.x - gesture.anchor.x, y: q.y + gesture.off.y - gesture.anchor.y }, -p.a);
      let w = Math.max(0.0625, Math.min(OWN_MAX_SIZE, snap(v.x))), h = Math.max(0.0625, Math.min(OWN_MAX_SIZE, snap(v.y)));
      if (p.shape === 'thing') {
        // fertige Teile behalten ihr Seitenverhältnis
        const f = Math.max(0.15, Math.min(OWN_MAX_SIZE / Math.max(p.w, p.h), Math.max(w / p.w, h / p.h)));
        (w = p.w * f), (h = p.h * f);
      }
      const m = spin({ x: w / 2, y: h / 2 }, p.a);
      c = { w, h, x: within(gesture.anchor.x + m.x, d.w), y: within(gesture.anchor.y + m.y, d.h) };
    }
    if ((Object.keys(c) as (keyof ThingPart)[]).some((key) => c[key] !== d.parts[gesture.n][key])) setLive(setPart(gesture.base, gesture.n, c));
  };
  const up = (e: RPointerEvent) => {
    if (live && e.type !== 'pointercancel') commit(live);
    setLive(null);
    setGesture(null);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea') || ask) return;
      const mod = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
      if (mod && letter === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
      if (mod && letter === 'y') return e.preventDefault(), redo();
      if (mod || !part) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step && !(e.target as HTMLElement).closest('[role=radiogroup]')) (e.preventDefault(), change({ x: within(part.x + step[0] / 16, d.w), y: within(part.y + step[1] / 16, d.h) }));
      else if (letter === 'r') change({ a: (part.a + 45) % 360 });
      else if (e.key === 'Delete' || e.key === 'Backspace') drop();
      else if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const icon = (I: typeof Plus, label: string, onClick: () => void, off = false) => (
    <button key={label} type="button" className="grid h-11 w-11 place-items-center hover:bg-parchment-200 disabled:opacity-35 dark:hover:bg-night-700" onClick={onClick} disabled={off} aria-label={label} title={label}>
      <I className="h-5 w-5" />
    </button>
  );
  const group = 'absolute flex overflow-hidden rounded-lg bg-parchment-50 text-ink shadow-lg dark:bg-night-800 dark:text-parchment-100';
  const o = (s: string) => t(`maps.builder.object.${s}`);
  const stepper = (label: string, v: number, set: (v: number) => void) => (
    <div className="flex items-center justify-between gap-2">
      <span className="label !mb-0">{label}</span>
      <span className="flex items-center">
        <button type="button" className="btn-icon h-11 w-11 disabled:opacity-35" disabled={v <= 1} onClick={() => set(v - 1)} aria-label={t('maps.builder.object.less', { what: label })}><Minus className="h-4 w-4" /></button>
        <b className="w-6 text-center tabular-nums" aria-live="polite">{v}</b>
        <button type="button" className="btn-icon h-11 w-11 disabled:opacity-35" disabled={v >= OWN_MAX_SIZE} onClick={() => set(v + 1)} aria-label={t('maps.builder.object.more', { what: label })}><Plus className="h-4 w-4" /></button>
      </span>
    </div>
  );
  const flag = (key: 'blocks' | 'flat' | 'container' | 'lever' | 'passage' | 'board', hint?: string) => (
    <label className="flex min-h-11 items-start gap-2.5 py-1.5">
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={d[key]} onChange={(e) => commit({ ...hist.now, [key]: e.target.checked })} />
      <span>
        {o(key)}
        {hint && <span className="block text-sm opacity-80">{hint}</span>}
      </span>
    </label>
  );
  const panel: ReactNode =
    tab === 'shapes' ? (
      <>
        <p className="hidden text-sm leading-snug lg:block">{o('shapesHint')}</p>
        <Tiles label={o('shape')}>
          {PART_SHAPES.map((s) => (
            <Tile key={s + mat} on={part?.shape === s} name={o(`shapes.${s}`)} onClick={() => addShape(s)}>
              <span className="grid h-11 w-11 place-items-center bg-[#d8c8a6]">
                <Swatch w={36} h={36} draw={(cv) => { const c = cv.getContext('2d')!; c.scale(cv.width / S, cv.height / S); c.translate(S / 2, S / 2); drawPart(c, { shape: s, mat, w: 0.88, h: s === 'rect' || s === 'rounded' ? 0.62 : 0.88 }); }} />
              </span>
            </Tile>
          ))}
        </Tiles>
        <Tiles label={o('material')}>
          {MATERIALS.map((m) => (
            <Tile key={m} on={(part && part.shape !== 'thing' ? part.mat : mat) === m} name={o(`materials.${m}`)} onClick={() => (setMat(m), part && part.shape !== 'thing' && change({ mat: m }))}>
              <Swatch w={44} h={44} draw={(cv) => { const c = cv.getContext('2d')!; c.scale(cv.width / S, cv.height / S); c.translate(S / 2, S / 2); drawPart(c, { shape: 'rect', mat: m, w: 1.2, h: 1.2 }); }} />
            </Tile>
          ))}
        </Tiles>
      </>
    ) : tab === 'parts' ? (
      <>
        <p className="hidden text-sm leading-snug lg:block">{o('partsHint')}</p>
        <ThingPalette own={NO_OWN} types={NONE} value={part?.thing ?? null} onPick={addThing} />
      </>
    ) : (
      <div className="space-y-2 overflow-y-auto pb-2 lg:overflow-visible">
        {stepper(o('width'), d.w, (w) => resize({ w }))}
        {stepper(o('height'), d.h, (h) => resize({ h }))}
        <span className="label">{o('light')}</span>
        <Chips label={o('light')} items={[...new Set([...LIGHTS, d.light])].sort((a, b) => a - b).map((m) => [m, m ? t('maps.builder.object.meters', { m: m.toLocaleString(i18n.language) }) : o('noLight')] as const)} value={d.light} onPick={(light) => commit({ ...hist.now, light })} />
        {flag('blocks')}
        {flag('flat', o('flatHint'))}
        {flag('container', o('containerHint'))}
        {flag('lever', o('leverHint'))}
        {flag('passage', o('passageHint'))}
        {flag('board', o('boardHint'))}
        {onDelete && (
          <button type="button" className="btn-secondary min-h-11 text-red-800 dark:text-red-300" onClick={() => setAsk('delete')}>
            <Trash2 className="h-4 w-4" />
            {o('delete')}
          </button>
        )}
      </div>
    );

  return (
    <div className="safe-frame fixed inset-0 z-[55] flex flex-col bg-parchment-100 dark:bg-night-900" role="dialog" aria-modal="true" aria-label={o('title')} data-testid="object-builder">
      <form className="flex items-center gap-2 border-b border-parchment-400/60 px-2 py-1.5 dark:border-night-700 sm:px-3" onSubmit={(e) => (e.preventDefault(), void run(() => onSave({ ...hist.now, name: name.trim() || o('untitled') })))}>
        <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={leave} aria-label={o('close')}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="hidden font-display text-lg font-bold sm:block">{o('title')}</h1>
        <input className="input min-w-0 flex-1 sm:max-w-xs" value={name} maxLength={60} placeholder={o('namePlaceholder')} aria-label={o('name')} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn-primary ml-auto min-h-11 shrink-0 !px-3" disabled={busy || !hist.now.parts.length}>
          {busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {o('save')}
        </button>
      </form>
      <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        <aside className="flex max-h-[46%] shrink-0 flex-col-reverse border-t border-parchment-400/60 dark:border-night-700 lg:max-h-none lg:w-80 lg:flex-col lg:border-r lg:border-t-0">
          <div role="radiogroup" aria-label={o('tabs')} className="grid shrink-0 grid-cols-3 gap-1 p-1.5 lg:p-2">
            {TABS.map(([key, I]) => (
              <button key={key} type="button" role="radio" aria-checked={tab === key} onClick={() => setTab(key)} className={`flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-lg text-[13px] font-semibold leading-tight ${tab === key ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
                <I className="h-5 w-5" />
                {o(`tab.${key}`)}
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-col gap-2 px-2 pt-2 lg:flex-1 lg:overflow-y-auto lg:border-t lg:border-parchment-400/60 lg:p-3 lg:dark:border-night-700">{panel}</div>
        </aside>
        <div className="relative min-h-0 flex-1 bg-[#15110f]">
          <div ref={box} className="absolute inset-0 touch-none select-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="object-stage">
            <canvas ref={screen} className="block h-full w-full" role="img" aria-label={`${o('stage')}, ${d.w} × ${d.h}`} />
          </div>
          {!d.parts.length && <p className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit rounded-lg bg-parchment-50 px-3 py-2 text-ink">{o('empty')}</p>}
          <div className={`${group} left-2 top-2`}>
            {icon(Undo2, t('maps.builder.undo'), undo, !hist.past.length)}
            {icon(Redo2, t('maps.builder.redo'), redo, !hist.next.length)}
          </div>
          {part && (
            <div className={`${group} right-2 top-2 flex-col`}>
              {icon(RotateCw, o('turn'), () => change({ a: (part.a + 45) % 360 }))}
              {icon(Copy, o('copy'), copy)}
              {icon(BringToFront, o('front'), () => order('front'))}
              {icon(SendToBack, o('back'), () => order('back'))}
              {icon(Trash2, t('common.delete'), drop)}
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog open={ask === 'leave'} title={t('maps.builder.leaveTitle')} message={o('leave')} confirmLabel={t('maps.builder.discard')} onCancel={() => setAsk(null)} onConfirm={onClose} />
      <ConfirmDialog open={ask === 'delete'} title={o('deleteTitle')} message={t('maps.builder.object.deleteText', { name: initial.name })} confirmLabel={t('common.delete')} busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void run(onDelete!)} />
    </div>
  );
}
const NONE: string[] = [];
