import type { ClockFaceDto, ClockTone } from '@zauberbuch/shared';

const FILL: Record<ClockTone, string> = { danger: 'fill-red-600', progress: 'fill-emerald-600', neutral: 'fill-amber-500' };
const R = 48;
const at = (a: number, r: number) => `${(50 + r * Math.sin(a)).toFixed(2)},${(50 - r * Math.cos(a)).toFixed(2)}`;

/** Kreis mit Abschnitten, oben beginnend; onPick: Abschnitt antippen (die Knöpfe daneben tun dasselbe für Tastatur und Vorleser) */
export function ClockFace({ clock, className, onPick }: { clock: Pick<ClockFaceDto, 'segments' | 'filled' | 'tone'>; className: string; onPick?: (filled: number) => void }) {
  const step = (2 * Math.PI) / clock.segments;
  return (
    <svg viewBox="0 0 100 100" className={`shrink-0 ${className}`} aria-hidden="true" data-testid="clock-face">
      {Array.from({ length: clock.segments }, (_, i) => (
        <path
          key={i}
          d={`M50,50 L${at(i * step, R)} A${R},${R} 0 ${step > Math.PI ? 1 : 0} 1 ${at((i + 1) * step, R)} Z`}
          strokeWidth="2.5"
          strokeLinejoin="round"
          data-filled={i < clock.filled || undefined}
          className={`stroke-parchment-900 transition-colors duration-500 dark:stroke-parchment-200 ${i < clock.filled ? FILL[clock.tone] : 'fill-parchment-50 dark:fill-night-900'} ${onPick ? 'cursor-pointer hover:opacity-75' : ''}`}
          // der letzte gefüllte Abschnitt lässt sich wieder leeren
          onClick={onPick && (() => onPick(i + 1 === clock.filled ? i : i + 1))}
        />
      ))}
    </svg>
  );
}
