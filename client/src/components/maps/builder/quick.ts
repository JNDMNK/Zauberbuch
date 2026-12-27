import { useCallback, useMemo, useState } from 'react';

/** Favoriten und zuletzt Benutztes im Karten-Editor, je Benutzer auf dem Gerät (localStorage) */
export type QuickKind = 'thing' | 'floor' | 'wall';
type Store = Record<'fav' | 'last', Partial<Record<QuickKind, string[]>>>;
const MAX_LAST = 8;
const MAX_FAV = 24;

export interface Quick {
  /** Favoriten, dann zuletzt Benutztes; nur, was es in all noch gibt */
  list: <K extends string>(kind: QuickKind, all: readonly K[]) => K[];
  isFav: (kind: QuickKind, key: string) => boolean;
  toggle: (kind: QuickKind, key: string) => void;
  /** wurde gerade auf der Karte benutzt */
  used: (kind: QuickKind, key: string) => void;
}
const read = (key: string): Store => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Store> | null;
    return { fav: v?.fav ?? {}, last: v?.last ?? {} };
  } catch {
    return { fav: {}, last: {} };
  }
};

export function useQuick(userId: string): Quick {
  const key = `zb-map-quick:${userId}`;
  const [store, setStore] = useState(() => read(key));
  const change = useCallback((next: (s: Store) => Store) => setStore((s) => {
    const v = next(s);
    if (v !== s)
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* Speicher voll oder gesperrt: gilt dann nur bis zum Schließen */
      }
    return v;
  }), [key]);
  return useMemo<Quick>(() => ({
    list: (kind, all) => {
      const known = new Set<string>(all), fav = store.fav[kind] ?? [];
      return [...fav, ...(store.last[kind] ?? []).filter((k) => !fav.includes(k))].filter((k) => known.has(k)) as (typeof all)[number][];
    },
    isFav: (kind, k) => !!store.fav[kind]?.includes(k),
    toggle: (kind, k) => change((s) => {
      const fav = s.fav[kind] ?? [];
      return { ...s, fav: { ...s.fav, [kind]: fav.includes(k) ? fav.filter((x) => x !== k) : [...fav, k].slice(-MAX_FAV) } };
    }),
    // wer schon in der Liste steht, bleibt an seinem Platz, damit unter dem Finger nichts springt
    used: (kind, k) => change((s) => (s.last[kind]?.includes(k) ? s : { ...s, last: { ...s.last, [kind]: [k, ...(s.last[kind] ?? [])].slice(0, MAX_LAST) } })),
  }), [store, change]);
}
