import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { ArrowLeft, BrickWall, Check, DoorClosed, DoorOpen, Eraser, Hand, Lightbulb, Maximize, Minus, Moon, Paintbrush, Play, Plus, Redo2, RotateCw, Sofa, SquareDashed, Sun, Trash2, Undo2, X } from 'lucide-react';
import { computeVisibility, type MapWall } from '@zauberbuch/shared';
import { FLOORS, THINGS, addRoom, addThing, changeThing, derive, edgeNear, floorAt, lineEdges, paintFloor, parseEdge, planGrid, removeThing, setEdges, sizeOf, thingAt, type EdgeKind, type Floor, type MapPlan, type ThingType } from './plan';
import { S, floorSwatch, renderPlan, thingSwatch } from './paint';

/** ENTWURF: Karten-Editor. Texte stehen hier noch fest auf Deutsch; Speichern ist noch nicht angebunden. */
type Tool = 'room' | 'floor' | 'edge' | 'thing' | 'erase' | 'pan';
const TOOLS: [Tool, typeof Hand, string, string][] = [
  ['room', SquareDashed, 'Raum', 'Ziehe ein Rechteck auf: Boden und Mauern entstehen zusammen.'],
  ['floor', Paintbrush, 'Boden', 'Male den gewählten Boden auf die Felder.'],
  ['edge', BrickWall, 'Mauer', 'Ziehe entlang der Linien. Türen und Fenster setzt du mit einem Tipp auf eine Kante.'],
  ['thing', Sofa, 'Objekte', 'Tippe auf ein freies Feld zum Aufstellen, auf ein Objekt zum Auswählen, Ziehen verschiebt es.'],
  ['erase', Eraser, 'Radierer', 'Entfernt, was du zuerst triffst: Objekt, Mauer oder Boden.'],
  ['pan', Hand, 'Bewegen', 'Karte verschieben. Zwei Finger verschieben und zoomen immer.'],
];
const EDGES: [EdgeKind, string][] = [['wall', 'Mauer'], ['door', 'Tür'], ['secret', 'Geheimtür'], ['window', 'Fenster']];
type Pt = { x: number; y: number };
type View = { k: number; x: number; y: number };
type Gesture =
  | { kind: 'room'; a: Pt; b: Pt }
  | { kind: 'floor'; base: MapPlan; last: Pt }
  | { kind: 'wall'; a: Pt; b: Pt }
  | { kind: 'erase'; base: MapPlan; what: 'thing' | 'edge' | 'floor' | null }
  | { kind: 'move'; base: MapPlan; id: string; dx: number; dy: number }
  | { kind: 'pan'; sx: number; sy: number; v: View }
  | { kind: 'hero' };

export function Swatch({ draw, w, h }: { draw: (c: HTMLCanvasElement) => void; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void (ref.current && draw(ref.current)), []);
  return <canvas ref={ref} width={w * 2} height={h * 2} style={{ width: w, height: h }} className="block" aria-hidden="true" />;
}

export function MapBuilder({ initial, name, onClose, onChange }: { initial: MapPlan; name: string; onClose: () => void; onChange?: (p: MapPlan) => void }) {
  const [hist, setHist] = useState<{ past: MapPlan[]; now: MapPlan; next: MapPlan[] }>({ past: [], now: initial, next: [] });
  const [live, setLive] = useState<MapPlan | null>(null);
  const plan = live ?? hist.now;
  const [tool, setTool] = useState<Tool>('room');
  const [floor, setFloor] = useState<Floor>('s');
  const [brush, setBrush] = useState(1);
  const [edge, setEdge] = useState<EdgeKind>('wall');
  const [thing, setThing] = useState<ThingType>('table');
  const [rot, setRot] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [done, setDone] = useState(false);
  // Probespiel
  const [play, setPlay] = useState(false);
  const [hero, setHero] = useState<Pt>({ x: 0, y: 0 });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [dark, setDark] = useState(false);
  const [seen, setSeen] = useState<boolean[]>([]);

  const box = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const baked = useRef<HTMLCanvasElement | null>(null);
  const bakedFor = useRef<MapPlan | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; m: Pt; v: View } | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);

  const commit = useCallback((p: MapPlan) => setHist((h) => (p === h.now ? h : { past: [...h.past.slice(-79), h.now], now: p, next: [] })), []);
  const undo = () => (setSel(null), setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next] } : h)));
  const redo = () => (setSel(null), setHist((h) => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1) } : h)));
  useEffect(() => onChange?.(hist.now), [hist.now, onChange]);

  // ---- Größe und Ausschnitt
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fitTo = useCallback((s: { w: number; h: number }): View => {
    const k = Math.max(4, Math.min((s.w - 24) / plan.cols, (s.h - 24) / plan.rows));
    return { k, x: (s.w - plan.cols * k) / 2, y: (s.h - plan.rows * k) / 2 };
  }, [plan.cols, plan.rows]);
  const lastSize = useRef<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!size.w || !size.h) return;
    const old = lastSize.current;
    lastSize.current = size;
    setView((v) => {
      // ganze Karte im Bild: neu einpassen; sonst den gewählten Ausschnitt behalten (z. B. wenn die Leiste höher wird)
      if (!v || !old || Math.abs(v.k - fitTo(old).k) < 0.01) return fitTo(size);
      return { ...v, x: v.x + (size.w - old.w) / 2, y: v.y + (size.h - old.h) / 2 };
    });
  }, [size, fitTo]);
  const zoomAt = useCallback((f: number, p: Pt) => setView((v) => {
    if (!v) return v;
    const k = Math.max(8, Math.min(120, v.k * f));
    return { k, x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k };
  }), []);
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || !e.shiftKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), { x: e.clientX - r.left, y: e.clientY - r.top });
      else setView((v) => v && { ...v, x: v.x - e.deltaY - e.deltaX });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomAt]);

  // ---- Probespiel: dieselbe Sichtberechnung wie auf den fertigen Karten
  const made = useMemo(() => derive(plan), [plan]);
  const walls = useMemo<MapWall[]>(() => made.walls.map((w) => (open.has(w.id) ? { ...w, open: true } : w)), [made, open]);
  const visible = useMemo(() => (play ? computeVisibility(planGrid(plan), walls, dark ? 'dark' : 'bright', [{ x: hero.x / plan.cols, y: hero.y / plan.rows, darkvision: 0 }], made.lights) : null), [play, plan, walls, dark, hero, made]);
  useEffect(() => {
    if (visible) setSeen((s) => visible.map((v, i) => v || !!s[i]));
  }, [visible]);
  const startPlay = () => {
    // Figur auf ein freies Feld: erste Treppe, sonst Boden möglichst in der Mitte
    const st = plan.things.find((t) => t.type === 'stairs');
    let best: Pt = { x: plan.cols / 2, y: plan.rows / 2 }, score = Infinity;
    if (st) best = { x: st.i + 0.5, y: st.j + 0.5 };
    else
      for (let j = 0; j < plan.rows; j++)
        for (let i = 0; i < plan.cols; i++) {
          const d = Math.hypot(i - plan.cols / 2, j - plan.rows / 2);
          if (floorAt(plan, i, j) !== '.' && !thingAt(plan, i + 0.5, j + 0.5) && d < score) ((score = d), (best = { x: i + 0.5, y: j + 0.5 }));
        }
    setHero(best);
    setOpen(new Set());
    setSeen([]);
    setSel(null);
    // am Handy näher heran, sonst ist die Figur kaum zu greifen
    if (view && view.k < 30) setView({ k: 32, x: size.w / 2 - best.x * 32, y: size.h / 2 - best.y * 32 });
    setPlay(true);
  };

  // ---- Zeichnen
  useEffect(() => {
    const cv = screen.current;
    if (!cv || !view || !size.w) return;
    const id = requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) ((cv.width = Math.round(size.w * dpr)), (cv.height = Math.round(size.h * dpr)));
      if (bakedFor.current !== plan) ((baked.current = renderPlan(plan, Math.min(S, 3600 / Math.max(plan.cols, plan.rows)), baked.current ?? undefined)), (bakedFor.current = plan));
      const c = cv.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size.w, size.h);
      c.imageSmoothingQuality = 'high';
      c.drawImage(baked.current!, view.x, view.y, plan.cols * view.k, plan.rows * view.k);
      c.translate(view.x, view.y);
      c.scale(view.k, view.k);
      const px = 1 / view.k;
      if (!play) {
        // Raster auch über leeren Feldern
        c.strokeStyle = 'rgba(255,240,210,.16)';
        c.lineWidth = px;
        c.beginPath();
        for (let i = 0; i <= plan.cols; i++) (c.moveTo(i, 0), c.lineTo(i, plan.rows));
        for (let j = 0; j <= plan.rows; j++) (c.moveTo(0, j), c.lineTo(plan.cols, j));
        c.stroke();
        for (const [k, kind] of Object.entries(plan.edges)) {
          if (kind !== 'secret') continue;
          const e = parseEdge(k);
          c.strokeStyle = '#c084fc';
          c.lineWidth = 0.13;
          c.setLineDash([0.18, 0.1]);
          c.beginPath(), c.moveTo(e.i, e.j), c.lineTo(e.i + (e.dir === 'h' ? 1 : 0), e.j + (e.dir === 'v' ? 1 : 0)), c.stroke();
          c.setLineDash([]);
        }
        const hot = '#ffd65a';
        const frame = (x: number, y: number, w: number, h: number) => {
          c.fillStyle = 'rgba(255,214,90,.22)';
          c.fillRect(x, y, w, h);
          c.strokeStyle = '#1b130b';
          c.lineWidth = 4.5 * px;
          c.strokeRect(x, y, w, h);
          c.strokeStyle = hot;
          c.lineWidth = 2.5 * px;
          c.strokeRect(x, y, w, h);
        };
        const line = (keys: string[], bad = false) => {
          for (const [w, col] of [[8, '#1b130b'], [5, bad ? '#ff8f7a' : hot]] as const) {
            c.strokeStyle = col;
            c.lineWidth = w * px;
            c.beginPath();
            for (const k of keys) {
              const e = parseEdge(k);
              c.moveTo(e.i, e.j), c.lineTo(e.i + (e.dir === 'h' ? 1 : 0), e.j + (e.dir === 'v' ? 1 : 0));
            }
            c.stroke();
          }
        };
        if (gesture?.kind === 'room') {
          const r = rectOf(gesture.a, gesture.b);
          frame(r.i, r.j, r.w, r.h);
          const s = `${r.w} × ${r.h} · ${(r.w * 1.5).toLocaleString('de')} × ${(r.h * 1.5).toLocaleString('de')} m`;
          c.font = `600 ${15 * px}px Georgia, serif`;
          const w = c.measureText(s).width + 14 * px, y = r.j * view.k + view.y > 32 ? r.j - 28 * px : r.j + 6 * px;
          c.fillStyle = '#1b130b';
          c.fillRect(r.i, y, w, 23 * px);
          c.fillStyle = '#ffe9b0';
          c.fillText(s, r.i + 7 * px, y + 16.5 * px);
        } else if (gesture?.kind === 'wall') line(lineEdges(gesture.a, gesture.b));
        else if (!gesture && hover) {
          if (tool === 'room') frame(Math.floor(hover.x), Math.floor(hover.y), 1, 1);
          else if (tool === 'floor') {
            const o = Math.floor((brush - 1) / 2);
            frame(Math.floor(hover.x) - o, Math.floor(hover.y) - o, brush, brush);
          } else if (tool === 'edge' && edge !== 'wall') {
            const k = edgeNear(plan, hover.x, hover.y);
            if (k) line([k]);
          } else if (tool === 'edge') {
            c.fillStyle = hot;
            c.beginPath(), c.arc(Math.round(hover.x), Math.round(hover.y), 6 * px, 0, 7), c.fill();
          } else if (tool === 'thing' && !thingAt(plan, hover.x, hover.y)) {
            const s = sizeOf({ type: thing, rot });
            frame(Math.min(plan.cols - s.w, Math.floor(hover.x)), Math.min(plan.rows - s.h, Math.floor(hover.y)), s.w, s.h);
          }
        }
        const t = sel && plan.things.find((x) => x.id === sel);
        if (t) {
          const s = sizeOf(t);
          frame(t.i, t.j, s.w, s.h);
        }
      } else if (visible) {
        for (const w of walls) {
          if (w.kind !== 'door' || !w.open) continue;
          c.strokeStyle = '#4ade80';
          c.lineWidth = 0.14;
          c.setLineDash([0.12, 0.14]);
          c.beginPath(), c.moveTo(w.x1 * plan.cols, w.y1 * plan.rows), c.lineTo(w.x2 * plan.cols, w.y2 * plan.rows), c.stroke();
          c.setLineDash([]);
        }
        for (let j = 0; j < plan.rows; j++)
          for (let i = 0; i < plan.cols; i++) {
            const n = j * plan.cols + i;
            if (visible[n]) continue;
            c.fillStyle = seen[n] ? 'rgba(8,6,10,.62)' : '#0b0910';
            c.fillRect(i - px / 2, j - px / 2, 1 + px, 1 + px);
          }
        c.fillStyle = '#1d4ed8';
        c.strokeStyle = '#fff';
        c.lineWidth = 0.09;
        c.beginPath(), c.arc(hero.x, hero.y, 0.4, 0, 7), c.fill(), c.stroke();
        c.fillStyle = '#fff';
        c.font = '700 .46px Georgia, serif';
        c.textAlign = 'center';
        c.fillText('V', hero.x, hero.y + 0.16);
        c.textAlign = 'left';
      }
    });
    return () => cancelAnimationFrame(id);
  }, [plan, view, size, gesture, hover, tool, brush, edge, thing, rot, sel, play, visible, seen, hero, walls]);

  // ---- Zeiger
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toMap = (p: Pt): Pt => ({ x: (p.x - view!.x) / view!.k, y: (p.y - view!.y) / view!.k });
  const inside = (p: Pt) => p.x >= 0 && p.y >= 0 && p.x < plan.cols && p.y < plan.rows;
  const clampCell = (p: Pt): Pt => ({ x: Math.max(0, Math.min(plan.cols - 1, Math.floor(p.x))), y: Math.max(0, Math.min(plan.rows - 1, Math.floor(p.y))) });
  const clampNode = (p: Pt): Pt => ({ x: Math.max(0, Math.min(plan.cols, Math.round(p.x))), y: Math.max(0, Math.min(plan.rows, Math.round(p.y))) });
  const dab = (base: MapPlan, p: Pt, f: Floor) => {
    const o = Math.floor((brush - 1) / 2);
    return paintFloor(base, Math.floor(p.x) - o, Math.floor(p.y) - o, brush, brush, f);
  };
  const eraseAt = (base: MapPlan, p: Pt, what: 'thing' | 'edge' | 'floor' | null): [MapPlan, typeof what] => {
    if (!inside(p)) return [base, what];
    const k = edgeNear(base, p.x, p.y, 0.2, true);
    if (k && (what === null || what === 'edge') && !(what === null && thingAt(base, p.x, p.y))) return [setEdges(base, [k], null), 'edge'];
    const t = thingAt(base, p.x, p.y);
    if (t && (what === null || what === 'thing')) return [removeThing(base, t.id), 'thing'];
    if (what === null || what === 'floor') return [paintFloor(base, Math.floor(p.x), Math.floor(p.y), 1, 1, '.'), 'floor'];
    return [base, what];
  };

  const down = (e: RPointerEvent) => {
    if (!view) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = local(e);
    pointers.current.set(e.pointerId, s);
    if (e.pointerType !== 'mouse') setHover(null);
    if (pointers.current.size === 2) {
      // zweiter Finger: angefangene Zeichnung verwerfen, stattdessen zoomen
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: view };
      setLive(null);
      setGesture(null);
      return;
    }
    if (pointers.current.size > 2) return;
    const p = toMap(s);
    if (tool === 'pan' && !play || e.button === 1 || e.button === 2) return setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view });
    if (play) {
      if (Math.hypot(p.x - hero.x, p.y - hero.y) < Math.max(0.7, 24 / view.k)) return setGesture({ kind: 'hero' });
      return setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view });
    }
    if (!inside(p)) return;
    const base = hist.now;
    if (tool === 'room') setGesture({ kind: 'room', a: clampCell(p), b: clampCell(p) });
    else if (tool === 'floor') (setGesture({ kind: 'floor', base, last: p }), setLive(dab(base, p, floor)));
    else if (tool === 'edge') {
      if (edge === 'wall') setGesture({ kind: 'wall', a: clampNode(p), b: clampNode(p) });
      else {
        const k = edgeNear(base, p.x, p.y);
        if (k) commit(setEdges(base, [k], base.edges[k] === edge ? 'wall' : edge));
      }
    } else if (tool === 'erase') {
      const [n, what] = eraseAt(base, p, null);
      setLive(n);
      setGesture({ kind: 'erase', base, what });
    } else if (tool === 'thing') {
      const t = thingAt(base, p.x, p.y);
      // Teppiche und Treppen sind Unterlage: darauf lässt sich weiter aufstellen, solange sie nicht gewählt sind
      if (t && !((THINGS[t.type] as { flat?: boolean }).flat && t.id !== sel && !(THINGS[thing] as { flat?: boolean }).flat)) (setSel(t.id), setGesture({ kind: 'move', base, id: t.id, dx: p.x - t.i, dy: p.y - t.j }));
      else if (sel) setSel(null);
      else commit(addThing(base, thing, Math.floor(p.x), Math.floor(p.y), rot));
    }
  };
  const move = (e: RPointerEvent) => {
    if (!view) return;
    const s = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, s);
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const g = pinch.current;
      const k = Math.max(8, Math.min(120, (g.v.k * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(10, g.d)));
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return setView({ k, x: m.x - ((g.m.x - g.v.x) * k) / g.v.k, y: m.y - ((g.m.y - g.v.y) * k) / g.v.k });
    }
    const p = toMap(s);
    if (!gesture) return setHover(e.pointerType === 'mouse' && inside(p) ? p : null);
    if (gesture.kind === 'pan') setView({ ...gesture.v, x: gesture.v.x + s.x - gesture.sx, y: gesture.v.y + s.y - gesture.sy });
    else if (gesture.kind === 'hero') {
      const c = clampCell(p);
      if (c.x + 0.5 !== hero.x || c.y + 0.5 !== hero.y) setHero({ x: c.x + 0.5, y: c.y + 0.5 });
    } else if (gesture.kind === 'room') setGesture({ ...gesture, b: clampCell(p) });
    else if (gesture.kind === 'wall') setGesture({ ...gesture, b: clampNode(p) });
    else if (gesture.kind === 'floor') {
      // auch bei schnellen Bewegungen keine Lücken
      let q = live ?? gesture.base;
      const n = Math.ceil(Math.hypot(p.x - gesture.last.x, p.y - gesture.last.y) * 2) || 1;
      for (let k = 1; k <= n; k++) q = dab(q, { x: gesture.last.x + ((p.x - gesture.last.x) * k) / n, y: gesture.last.y + ((p.y - gesture.last.y) * k) / n }, floor);
      setLive(q);
      setGesture({ ...gesture, last: p });
    } else if (gesture.kind === 'erase') {
      const [n, what] = eraseAt(live ?? gesture.base, p, gesture.what);
      if (n !== live) setLive(n);
      if (what !== gesture.what) setGesture({ ...gesture, what });
    } else if (gesture.kind === 'move') {
      const i = Math.round(p.x - gesture.dx), j = Math.round(p.y - gesture.dy);
      const t = plan.things.find((x) => x.id === gesture.id);
      if (t && (t.i !== i || t.j !== j)) setLive(changeThing(gesture.base, gesture.id, { i, j }));
    }
  };
  const up = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null;
      return;
    }
    if (!gesture) return;
    if (e.type === 'pointercancel') return setLive(null), setGesture(null);
    if (gesture.kind === 'room') {
      const r = rectOf(gesture.a, gesture.b);
      commit(addRoom(hist.now, r.i, r.j, r.w, r.h, floor));
    } else if (gesture.kind === 'wall') {
      const keys = lineEdges(gesture.a, gesture.b);
      if (keys.length) commit(setEdges(hist.now, keys, 'wall'));
    } else if (live) commit(live);
    setLive(null);
    setGesture(null);
  };

  const picked = hist.now.things.find((t) => t.id === sel);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea') || done) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') (e.preventDefault(), e.shiftKey ? redo() : undo());
      else if (mod && e.key.toLowerCase() === 'y') (e.preventDefault(), redo());
      else if (mod || play) return;
      else if (e.key.toLowerCase() === 'r') picked ? commit(changeThing(hist.now, picked.id, { rot: (picked.rot + 1) % 4 })) : setRot((r) => (r + 1) % 4);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picked) (commit(removeThing(hist.now, picked.id)), setSel(null));
      else if (e.key === 'Escape') setSel(null);
      else if (/^[1-6]$/.test(e.key)) (setTool(TOOLS[Number(e.key) - 1][0]), setSel(null));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const hint = TOOLS.find(([k]) => k === tool)![3];
  const floorsRow = (
    <Tiles label="Böden">
      {(Object.keys(FLOORS) as Floor[]).filter((f) => f !== '.').map((f) => (
        <Tile key={f} on={floor === f} onClick={() => setFloor(f)} name={FLOORS[f].name}>
          <Swatch w={44} h={44} draw={(c) => floorSwatch(f, c)} />
        </Tile>
      ))}
    </Tiles>
  );
  const options: ReactNode =
    tool === 'room' ? (
      floorsRow
    ) : tool === 'floor' ? (
      <>
        <Chips label="Pinsel" items={[[1, '1 Feld'], [2, '2 × 2'], [3, '3 × 3'], [5, '5 × 5']]} value={brush} onPick={setBrush} />
        {floorsRow}
      </>
    ) : tool === 'edge' ? (
      <Chips label="Art" items={EDGES} value={edge} onPick={setEdge} />
    ) : tool === 'thing' ? (
      <>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" className="btn-secondary !px-3" onClick={() => (picked ? commit(changeThing(hist.now, picked.id, { rot: (picked.rot + 1) % 4 })) : setRot((r) => (r + 1) % 4))}>
            <RotateCw className="h-4 w-4" style={{ transform: `rotate(${(picked?.rot ?? rot) * 90}deg)` }} />
            Drehen
          </button>
          {picked && (
            <button type="button" className="btn-secondary !px-3 text-red-800 dark:text-red-300" onClick={() => (commit(removeThing(hist.now, picked.id)), setSel(null))}>
              <Trash2 className="h-4 w-4" />
              {THINGS[picked.type].name} löschen
            </button>
          )}
        </div>
        <Tiles label="Objekte">
          {(Object.keys(THINGS) as ThingType[]).map((k) => (
            <Tile key={k} on={thing === k} onClick={() => (setThing(k), setSel(null))} name={THINGS[k].name}>
              <span className="grid h-11 w-11 place-items-center bg-[#b9a27c]">
                <Swatch w={40} h={40} draw={(c) => thingSwatch(k, c)} />
              </span>
            </Tile>
          ))}
        </Tiles>
      </>
    ) : null;

  return (
    <div className="safe-frame fixed inset-0 z-50 flex flex-col bg-parchment-100 dark:bg-night-900" data-testid="map-builder">
      <header className="flex items-center gap-1 border-b border-parchment-400/60 px-2 py-1.5 dark:border-night-700 sm:gap-2 sm:px-3">
        <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={play ? () => setPlay(false) : onClose} aria-label={play ? 'Zurück zum Bauen' : 'Editor schließen'}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="min-w-0 flex-1 truncate font-display text-base font-bold sm:text-lg">{play ? 'Probespiel' : name}</h1>
        {play ? (
          <button type="button" className="btn-primary min-h-11" onClick={() => setPlay(false)}>
            Weiterbauen
          </button>
        ) : (
          <>
            <button type="button" className="btn-icon h-11 w-11 shrink-0 disabled:opacity-35" onClick={undo} disabled={!hist.past.length} aria-label="Rückgängig" title="Rückgängig (Strg+Z)">
              <Undo2 className="h-5 w-5" />
            </button>
            <button type="button" className="btn-icon h-11 w-11 shrink-0 disabled:opacity-35" onClick={redo} disabled={!hist.next.length} aria-label="Wiederholen" title="Wiederholen (Strg+Umschalt+Z)">
              <Redo2 className="h-5 w-5" />
            </button>
            <button type="button" className="btn-secondary min-h-11 !px-3" onClick={startPlay} aria-label="Ausprobieren">
              <Play className="h-4 w-4" />
              <span className="hidden sm:inline">Ausprobieren</span>
            </button>
            <button type="button" className="btn-primary min-h-11 !px-3" onClick={() => (setSel(null), setDone(true))}>
              <Check className="h-4 w-4" />
              Fertig
            </button>
          </>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        {play ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-parchment-400/60 p-3 dark:border-night-700 lg:w-72 lg:flex-col lg:items-stretch lg:border-r lg:border-t-0">
            <p className="w-full text-sm">Ziehe die blaue Figur durch die Karte. Sie sieht nur, was Mauern und Türen freigeben. Tippe auf eine Tür, um sie zu öffnen.</p>
            <Chips label="Helligkeit" items={[[false, 'Hell'], [true, 'Dunkel']]} value={dark} onPick={(v) => (setDark(v), setSeen([]))} icon={dark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />} />
            {dark && <p className="flex w-full gap-2 text-sm"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />Licht kommt nur von Fackeln, Kerzen und Feuerstellen.</p>}
          </div>
        ) : (
          <aside className="flex max-h-[46%] shrink-0 flex-col-reverse border-t border-parchment-400/60 dark:border-night-700 lg:max-h-none lg:w-72 lg:flex-col lg:border-r lg:border-t-0">
            <div role="radiogroup" aria-label="Werkzeug" className="grid shrink-0 grid-cols-6 gap-0.5 p-1.5 lg:grid-cols-3 lg:gap-1 lg:p-2">
              {TOOLS.map(([k, I, label]) => (
                <button key={k} type="button" role="radio" aria-checked={tool === k} onClick={() => (setTool(k), setSel(null), setHover(null))} className={`flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-lg text-[13px] font-semibold leading-tight ${tool === k ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
                  <I className="h-5 w-5" />
                  {label}
                </button>
              ))}
            </div>
            <div className="flex min-h-0 flex-col gap-2 px-2 pt-2 lg:flex-1 lg:overflow-y-auto lg:border-t lg:border-parchment-400/60 lg:p-3 lg:dark:border-night-700">
              <p className="text-sm leading-snug lg:mb-1">{hint}</p>
              {options}
            </div>
          </aside>
        )}
        <div className="relative min-h-0 flex-1 bg-[#15110f]">
          <div
            ref={box}
            className={`absolute inset-0 touch-none select-none overflow-hidden ${tool === 'pan' || play ? 'cursor-grab' : 'cursor-crosshair'}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="builder-stage"
          >
            <canvas ref={screen} className="block h-full w-full" role="img" aria-label={`Karte ${name}, ${plan.cols} mal ${plan.rows} Felder`} />
          </div>
          {play &&
            view &&
            walls
              .filter((w) => w.kind === 'door')
              .map((w) => {
                const x = ((w.x1 + w.x2) / 2) * plan.cols, y = ((w.y1 + w.y2) / 2) * plan.rows;
                const near = [[-0.3, -0.3], [0.3, 0.3]].some(([a, b]) => seen[Math.floor(y + b) * plan.cols + Math.floor(x + a)]);
                if (!near) return null;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setOpen((o) => { const n = new Set(o); if (!n.delete(w.id)) n.add(w.id); return n; })}
                    className={`absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-white shadow-lg ${w.open ? 'bg-emerald-700' : w.secret ? 'bg-purple-700' : 'bg-amber-800'}`}
                    style={{ left: view.x + x * view.k, top: view.y + y * view.k }}
                    aria-label={`${w.secret ? 'Geheimtür' : 'Tür'} ${w.open ? 'schließen' : 'öffnen'}`}
                  >
                    {w.open ? <DoorOpen className="h-4 w-4" /> : <DoorClosed className="h-4 w-4" />}
                  </button>
                );
              })}
          <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg bg-parchment-50 text-ink shadow-lg dark:bg-night-800 dark:text-parchment-100">
            {([[Plus, 'Vergrößern', () => zoomAt(1.3, { x: size.w / 2, y: size.h / 2 })], [Minus, 'Verkleinern', () => zoomAt(1 / 1.3, { x: size.w / 2, y: size.h / 2 })], [Maximize, 'Ganze Karte', () => setView(fitTo(size))]] as const).map(([I, l, f]) => (
              <button key={l} type="button" className="grid h-11 w-11 place-items-center hover:bg-parchment-200 dark:hover:bg-night-700" onClick={f} aria-label={l} title={l}>
                <I className="h-5 w-5" />
              </button>
            ))}
          </div>
        </div>
      </div>
      {done && <DoneDialog plan={hist.now} name={name} onClose={() => setDone(false)} />}
    </div>
  );
}

const rectOf = (a: Pt, b: Pt) => ({ i: Math.min(a.x, b.x), j: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 });

/** am Handy eine Reihe zum Wischen, am Laptop ein Block */
function Tiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="-mx-2 flex gap-1.5 overflow-x-auto px-2 pb-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
      {children}
    </div>
  );
}
function Tile({ on, name, onClick, children }: { on: boolean; name: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`flex w-[4.4rem] shrink-0 flex-col items-center gap-1 rounded-lg p-1 text-center text-[13px] leading-tight lg:w-auto ${on ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
      <span className="overflow-hidden rounded">{children}</span>
      <span className="max-w-full hyphens-auto break-words" lang="de">{name}</span>
    </button>
  );
}
function Chips<V extends string | number | boolean>({ label, items, value, onPick, icon }: { label: string; items: readonly (readonly [V, string])[]; value: V; onPick: (v: V) => void; icon?: ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 flex-wrap items-center gap-1.5 pb-1">
      {icon}
      {items.map(([v, n]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onPick(v)} className={`${value === v ? 'chip-on' : 'chip-off'} min-h-11`}>
          {n}
        </button>
      ))}
    </div>
  );
}

function DoneDialog({ plan, name, onClose }: { plan: MapPlan; name: string; onClose: () => void }) {
  const d = useMemo(() => derive(plan), [plan]);
  const count = (f: (w: MapWall) => boolean) => d.walls.filter(f).length;
  const rows: [string, string, number][] = [
    ['Mauerstrecke, die Sicht und Weg versperrt', 'Mauerstrecken, die Sicht und Weg versperren', count((w) => w.kind === 'wall')],
    ['Tür zum Öffnen', 'Türen zum Öffnen', count((w) => w.kind === 'door' && !w.secret)],
    ['Geheimtür, für Spieler eine Mauer', 'Geheimtüren, für Spieler eine Mauer', count((w) => w.secret)],
    ['Fenster', 'Fenster', count((w) => w.kind === 'window')],
    ['Lichtquelle', 'Lichtquellen', d.lights.length],
    ['Feld schwieriges Gelände', 'Felder schwieriges Gelände', d.hardCells],
  ];
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Karte fertig" className="parchment w-full max-w-lg space-y-3 p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 font-display text-lg font-bold">{name}</h2>
          <button type="button" className="btn-icon h-11 w-11" onClick={onClose} aria-label="Schließen" autoFocus>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-hidden rounded-lg">
          <Swatch w={440} h={Math.round((440 * plan.rows) / plan.cols)} draw={(c) => { renderPlan(plan, c.width / plan.cols, c); c.style.width = '100%'; c.style.height = 'auto'; }} />
        </div>
        <p className="text-sm">Aus deinem Bauplan übernimmt die Karte automatisch:</p>
        <ul className="space-y-1 text-base">
          {rows.filter(([, , n]) => n > 0).map(([one, many, n]) => (
            <li key={one} className="flex gap-3">
              <b className="w-8 shrink-0 text-right tabular-nums">{n}</b>
              {n === 1 ? one : many}
            </li>
          ))}
        </ul>
        <p className="text-sm">Danach liegt sie wie jede andere Karte im DM-Bereich, mit Figuren, Nebel, Fallen, Raumnotizen und Wetter. Im Entwurf wird noch nichts gespeichert.</p>
        <button type="button" className="btn-primary min-h-11 w-full" onClick={onClose}>
          Weiterbauen
        </button>
      </div>
    </div>
  );
}
