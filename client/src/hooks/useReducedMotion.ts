import { useEffect, useState } from 'react';

const REDUCED = '(prefers-reduced-motion: reduce)';
/** Systemeinstellung „Bewegung reduzieren“, auch wenn sie sich zwischendurch ändert */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia(REDUCED).matches);
  useEffect(() => {
    const q = window.matchMedia(REDUCED);
    const on = () => setReduced(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}
