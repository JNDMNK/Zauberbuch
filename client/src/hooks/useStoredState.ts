import { useEffect, useState } from 'react';

/** Wert, der das Neuladen und den Wechsel des Bereichs übersteht, solange der Tab offen ist (sessionStorage) */
export function useStoredState<T>(key: string, initial: T): [T, (v: T | ((old: T) => T)) => void] {
  const read = (): T => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  };
  const [state, setState] = useState(() => ({ key, value: read() }));
  // anderer Schlüssel (z. B. andere Geschichte): deren Wert, nicht der alte
  const now = state.key === key ? state : { key, value: read() };
  if (now !== state) setState(now);
  useEffect(() => {
    try {
      sessionStorage.setItem(now.key, JSON.stringify(now.value));
    } catch {
      /* egal */
    }
  }, [now]);
  return [now.value, (v) => setState((s) => ({ key, value: typeof v === 'function' ? (v as (old: T) => T)(s.key === key ? s.value : read()) : v }))];
}
