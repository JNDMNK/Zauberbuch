import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { gridOf, tvFocus, tvFollow, tvFrameRect, tvLayout, type StoryMapDto, type TvLayout } from '@zauberbuch/shared';
import type { TokenCombatInfo } from './MapViewer';

const GLIDE_MS = 1100;

/**
 * Tisch-Anzeige: Lage der Karte in ihrem Fenster, je nach Ausschnitt. Ändert er sich, steht die Karte sofort an der neuen
 * Stelle (Bild und Schrift sind dort scharf) und nur eine Verschiebung läuft darüber ab; das schafft auch ein Fernseher flüssig.
 */
export function useTvLayout({ on, map, aspect, combat, whole, still, pane, stage }: { map: StoryMapDto; aspect: number; combat?: Record<string, TokenCombatInfo>; /** ganze Karte, egal was eingestellt ist */ whole: boolean; still: boolean; pane: RefObject<HTMLDivElement | null>; stage: RefObject<HTMLDivElement | null>; on: boolean }): TvLayout | null {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = pane.current;
    if (!on || !el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [on, pane]);
  const { mode, frame } = map.tvView;
  const inCombat = !!combat;
  /** Fenster, Bild und Art des Ausschnitts: ändert sich davon etwas, wird neu gerechnet statt dem alten Bild gefolgt */
  const key = `${size.w}:${size.h}:${aspect}:${mode}:${inCombat}`;
  const last = useRef<{ key: string; layout: TvLayout } | null>(null);
  const layout = useMemo(() => {
    if (!on || !size.w || !size.h || !(aspect > 0)) return null;
    if (whole || mode === 'all') return tvLayout(null, size.w, size.h, aspect);
    if (mode === 'frame') return tvLayout(frame && tvFrameRect(frame, aspect), size.w, size.h, aspect);
    const figures = map.tokens.map((tk) => ({ ...tk, down: !!tk.combatantId && combat?.[tk.combatantId]?.status === 'down' }));
    const prev = last.current?.key === key ? last.current.layout : null;
    return tvFollow(prev, tvFocus({ ...gridOf(map), aspect }, figures, inCombat), size.w, size.h, aspect);
  }, [on, size, aspect, whole, mode, frame, map, combat, inCombat, key]);

  const shown = useRef<{ fit: string; layout: TvLayout } | null>(null);
  const glide = useRef<Animation | null>(null);
  const fit = `${size.w}:${size.h}:${aspect}`;
  useLayoutEffect(() => {
    if (!layout) return;
    last.current = { key, layout };
    const before = shown.current, el = stage.current;
    shown.current = { fit, layout };
    if (!el || !before || (before.layout.width === layout.width && before.layout.x === layout.x && before.layout.y === layout.y)) return;
    // läuft noch eine Fahrt, geht es von dort weiter, wo das Bild gerade steht
    const at = glide.current?.playState === 'running' ? new DOMMatrix(getComputedStyle(el).transform) : new DOMMatrix();
    glide.current?.cancel();
    // neues Fenster oder anderes Bild: ohne Fahrt
    if (still || before.fit !== fit) return;
    const old = before.layout, k = (old.width * at.a) / layout.width;
    glide.current = el.animate([{ transform: `translate(${old.x + at.e - layout.x}px, ${old.y + at.f - layout.y}px) scale(${k})` }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: GLIDE_MS, easing: 'ease-in-out' });
  }, [layout, key, fit, still, stage]);
  return layout;
}
