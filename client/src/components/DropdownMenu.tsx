import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export const MENU_ITEM = 'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-parchment-200/70 disabled:opacity-40 dark:hover:bg-night-700';

/** Aufklappmenü (Karte, Kampfhilfe): schließt bei Klick daneben und mit Esc; align = Seite, an der das Menü ausgerichtet ist */
export function DropdownMenu({ label, icon, iconOnly = false, active = false, buttonClass, panel = false, align = 'right', labelClass = '', children }: { label: string; icon: ReactNode; iconOnly?: boolean; active?: boolean; buttonClass: string; panel?: boolean; align?: 'left' | 'right'; labelClass?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Platz vor dem Öffnen aus der Lage des Knopfs bestimmen (Handy): passt das Menü nicht zur gewünschten Seite, klappt es
  // zur anderen auf; die Breite bleibt im sichtbaren Bereich – so ragt nie etwas über den Bildschirmrand
  const [place, setPlace] = useState<{ side: 'left' | 'right'; maxWidth: number }>({ side: align, maxWidth: 0 });
  const toggle = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (!open) {
      const r = e.currentTarget.getBoundingClientRect();
      const vw = window.visualViewport?.width ?? document.documentElement.clientWidth;
      const margin = 8;
      const roomLeftAligned = vw - margin - r.left; // Menü beginnt am linken Rand des Knopfs
      const roomRightAligned = r.right - margin; // Menü endet am rechten Rand des Knopfs
      const want = 208; // 13rem
      const side = align === 'left' ? (roomLeftAligned >= want || roomLeftAligned >= roomRightAligned ? 'left' : 'right') : roomRightAligned >= want || roomRightAligned >= roomLeftAligned ? 'right' : 'left';
      setPlace({ side, maxWidth: Math.floor(side === 'left' ? roomLeftAligned : roomRightAligned) });
    }
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => (document.removeEventListener('mousedown', onDown), document.removeEventListener('keydown', onKey));
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className={`flex items-center gap-1 ${buttonClass}`} aria-haspopup={panel ? 'dialog' : 'menu'} aria-expanded={open} aria-label={iconOnly || labelClass ? label : undefined} title={label} data-active={active || undefined} onClick={toggle}>
        {icon}
        {!iconOnly && <span className={labelClass}>{label}</span>}
        {!iconOnly && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
      </button>
      {open && (
        <div
          role={panel ? 'group' : 'menu'}
          aria-label={label}
          style={place.maxWidth ? { maxWidth: place.maxWidth, minWidth: Math.min(208, place.maxWidth) } : undefined}
          className={`parchment absolute top-full z-50 mt-1 min-w-[13rem] max-w-[calc(100vw-1rem)] overflow-hidden py-1 shadow-xl ${place.side === 'left' ? 'left-0' : 'right-0'}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
