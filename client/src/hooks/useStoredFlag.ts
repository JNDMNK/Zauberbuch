import { useState } from 'react';

/** Ja/Nein-Einstellung, im Browser gemerkt (z. B. auf-/zugeklappt); ohne Speicher gilt der Vorgabewert */
export function useStoredFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key);
      return s === null ? initial : s === '1';
    } catch {
      return initial;
    }
  });
  const set = (next: boolean) => {
    setV(next);
    try {
      localStorage.setItem(key, next ? '1' : '0');
    } catch {
      /* egal */
    }
  };
  return [v, set];
}
