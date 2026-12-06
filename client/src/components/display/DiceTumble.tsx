import { useEffect, useState } from 'react';

/** Form je Würfelart (SVG-Pfad in einem 100×100-Feld) */
const SHAPES: Record<number, string> = {
  4: 'M50 6 L95 88 L5 88 Z',
  6: 'M14 14 H86 V86 H14 Z',
  8: 'M50 4 L94 50 L50 96 L6 50 Z',
  10: 'M50 4 L92 40 L50 96 L8 40 Z',
  12: 'M50 4 L95 37 L78 92 L22 92 L5 37 Z',
  20: 'M50 3 L92 27 L92 73 L50 97 L8 73 L8 27 Z',
  100: 'M50 4 L92 40 L50 96 L8 40 Z',
};
const INNER: Record<number, string> = {
  20: 'M50 3 L28 62 L72 62 Z M8 27 L28 62 M92 27 L72 62 M50 97 L28 62 M50 97 L72 62',
  12: 'M50 4 L50 28 M95 37 L72 46 M78 92 L64 72 M22 92 L36 72 M5 37 L28 46',
  10: 'M8 40 L50 58 L92 40 M50 58 L50 96',
  8: 'M6 50 L94 50',
};
const COLORS = ['#b91c1c', '#1d4ed8', '#047857', '#7c3aed', '#b45309', '#0e7490'];

/**
 * Würfel rollen über die Tisch-Anzeige: taumeln (CSS-3D) mit flackernden Zahlen, landen und zeigen das Ergebnis.
 * Bei „Bewegung reduzieren“ erscheinen sie sofort ruhig.
 */
export function DiceTumble({ dice, onLanded }: { dice: { sides: number; value: number; dropped?: number }[]; onLanded?: () => void }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shown = dice.slice(0, 8);
  const [faces, setFaces] = useState<number[]>(() => shown.map((d) => (reduced ? d.value : 1 + Math.floor(Math.random() * d.sides))));
  const [landed, setLanded] = useState(!!reduced);
  useEffect(() => {
    if (reduced) return void onLanded?.();
    const tick = window.setInterval(() => setFaces(shown.map((d) => 1 + Math.floor(Math.random() * d.sides))), 70);
    const stop = window.setTimeout(() => {
      window.clearInterval(tick);
      setFaces(shown.map((d) => d.value));
      setLanded(true);
      onLanded?.();
    }, 1100);
    return () => (window.clearInterval(tick), window.clearTimeout(stop));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="flex flex-wrap items-center justify-center gap-4 [perspective:900px]" data-testid="dice-tumble" data-landed={landed ? '' : undefined}>
      {shown.map((d, i) => {
        const nat = d.sides === 20 && landed ? (d.value === 20 ? 'crit' : d.value === 1 ? 'fumble' : '') : '';
        return (
          <div
            key={i}
            className={`relative h-28 w-28 ${landed ? '' : 'animate-[dice-tumble_1.1s_cubic-bezier(.2,.7,.3,1)_both]'} [transform-style:preserve-3d]`}
            style={{ animationDelay: `${i * 60}ms`, filter: nat === 'crit' ? 'drop-shadow(0 0 18px rgba(52,211,153,.9))' : nat === 'fumble' ? 'drop-shadow(0 0 18px rgba(239,68,68,.9))' : 'drop-shadow(0 8px 12px rgba(0,0,0,.6))' }}
          >
            <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
              <path d={SHAPES[d.sides] ?? SHAPES[20]} fill={COLORS[i % COLORS.length]} stroke="#f8eedd" strokeWidth="3" strokeLinejoin="round" />
              {INNER[d.sides] && <path d={INNER[d.sides]} fill="none" stroke="#f8eedd" strokeOpacity="0.35" strokeWidth="2" />}
            </svg>
            <span className={`absolute inset-0 flex items-center justify-center font-display text-4xl font-bold tabular-nums text-white ${d.sides === 4 ? 'pt-6' : ''} ${d.dropped !== undefined && landed ? '' : ''}`}>{faces[i]}</span>
            {d.dropped !== undefined && landed && <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-sm text-parchment-400 line-through">{d.dropped}</span>}
            {landed && <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-xs font-semibold text-parchment-400">W{d.sides}</span>}
          </div>
        );
      })}
      {dice.length > shown.length && <span className="text-2xl text-parchment-300">+{dice.length - shown.length}</span>}
    </div>
  );
}
