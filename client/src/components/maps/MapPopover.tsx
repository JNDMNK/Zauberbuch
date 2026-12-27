import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const MARGIN = 8;

/**
 * Kleines Fenster an einem Symbol der Karte (steht als Kind neben dem Symbol). Hängt direkt am <body>, weil die Karte
 * selbst scrollt und sonst alles abschneidet, was über ihren Rand ragt. Lage: unter dem Symbol, sonst darüber, sonst
 * daneben; immer ganz im sichtbaren Bereich zwischen Kopfzeile, Handy-Leiste und den sicheren Rändern.
 */
export function MapPopover({ label, gap = 4, className = '', sticky = false, beside = false, onClose, children }: { /** lieber neben als unter dem Ziel, damit es ganz zu sehen bleibt (Räume) */ beside?: boolean; /** bleibt offen, bis der Aufrufer es schließt, und nimmt nicht den Fokus (Karten-Editor: Tippen auf die Karte wählt dort etwas anderes) */ sticky?: boolean; label: string; /** Abstand nach unten, z. B. für die Beschriftung unter dem Symbol */ gap?: number; className?: string; onClose: () => void; children: ReactNode }) {
  const mark = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const place = useCallback(() => {
    const anchor = mark.current?.parentElement;
    const el = box.current;
    if (!anchor || !el) return;
    const root = document.documentElement;
    const inset = (name: string) => parseFloat(getComputedStyle(root).getPropertyValue(name)) || 0;
    const area = { left: inset('--sal'), right: root.clientWidth - inset('--sar'), top: inset('--sat'), bottom: window.innerHeight - inset('--sab') };
    // in einem Dialog liegt die Karte über Kopfzeile und Leiste, sonst darunter
    const inDialog = !!anchor.closest('[role="dialog"], [data-popover-top]');
    let barTop = 0;
    let barBottom = window.innerHeight;
    if (!inDialog)
      for (const bar of document.querySelectorAll<HTMLElement>('[data-screen-edge]')) {
        const r = bar.getBoundingClientRect();
        if (!r.height) continue;
        if (bar.dataset.screenEdge === 'top') barTop = Math.max(barTop, r.bottom);
        else barBottom = Math.min(barBottom, r.top);
      }
    area.top = Math.max(area.top, barTop);
    area.bottom = Math.min(area.bottom, barBottom);
    const a = anchor.getBoundingClientRect();
    const map = anchor.closest('[data-map-scroll]')?.getBoundingClientRect();
    const cx = (a.left + a.right) / 2;
    const cy = (a.top + a.bottom) / 2;
    // Symbol ganz aus dem Bild gescrollt: Fenster so lange ausblenden (angeschnitten zählt noch als sichtbar)
    const view = { left: Math.max(0, map?.left ?? 0), right: Math.min(root.clientWidth, map?.right ?? Infinity), top: Math.max(barTop, map?.top ?? 0), bottom: Math.min(barBottom, map?.bottom ?? Infinity) };
    const inView = a.right > view.left && a.left < view.right && a.bottom > view.top && a.top < view.bottom;
    el.style.zIndex = inDialog ? '52' : '37';
    el.style.maxWidth = `${area.right - area.left - 2 * MARGIN}px`;
    el.style.maxHeight = `${area.bottom - area.top - 2 * MARGIN}px`;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    // möglichst über der Karte bleiben, nicht über dem Seitenmenü
    if (map && Math.min(map.right, area.right) - Math.max(map.left, area.left) >= w + 2 * MARGIN) {
      area.left = Math.max(map.left, area.left);
      area.right = Math.min(map.right, area.right);
    }
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const minX = area.left + MARGIN;
    const maxX = area.right - MARGIN - w;
    const minY = area.top + MARGIN;
    const maxY = area.bottom - MARGIN - h;
    let x = clamp(cx - w / 2, minX, maxX);
    let y = a.bottom + gap;
    const right = a.right + gap, left = a.left - gap - w;
    if (beside && (right <= maxX || left >= minX)) {
      x = right <= maxX ? right : left;
      y = clamp(a.top, minY, maxY);
    } else if (y > maxY) {
      const above = a.top - 4 - h;
      if (above >= minY) y = above;
      else {
        y = clamp(cy - h / 2, minY, maxY);
        if (a.right + 4 <= maxX) x = a.right + 4;
        else if (a.left - 4 - w >= minX) x = a.left - 4 - w;
      }
    }
    el.style.left = `${x}px`;
    el.style.top = `${Math.max(y, minY)}px`;
    el.style.visibility = inView ? 'visible' : 'hidden';
  }, [gap, beside]);

  useLayoutEffect(place);
  useEffect(() => {
    const anchor = mark.current?.parentElement;
    // je Bild prüfen, ob sich das Symbol bewegt hat: Scrollen, Zoom und nachgeladene Inhalte über der Karte (kein Ereignis)
    let last = '';
    let frame = 0;
    const follow = () => {
      const r = anchor?.getBoundingClientRect();
      const now = r ? [r.left, r.top, window.innerWidth, window.innerHeight].join() : '';
      if (now !== last) place();
      last = now;
      frame = requestAnimationFrame(follow);
    };
    follow();
    const onDown = (e: MouseEvent) => {
      const at = e.target as Node;
      if (!sticky && !box.current?.contains(at) && !anchor?.contains(at)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || sticky) return;
      // nur dieses Fenster schließen, nicht auch den Dialog darunter
      e.stopPropagation();
      close.current();
      anchor?.querySelector('button')?.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    if (!sticky) box.current?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [place, sticky]);

  return (
    <>
      <span ref={mark} hidden />
      {createPortal(
        <div ref={box} role="dialog" aria-label={label} tabIndex={-1} className={`parchment fixed left-0 top-0 overflow-y-auto p-2 text-sm shadow-xl focus-visible:ring-0 print:hidden ${className}`} onPointerDown={(e) => e.stopPropagation()} data-testid="map-popover" data-sticky={sticky ? '' : undefined}>
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
