import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Eintrag aus der Adresse öffnen (z. B. ?npc=<id> aus der Suche), sobald die Liste geladen ist; danach verschwindet der Zusatz */
export function useLinkedEntry<T extends { id: string }>(param: string, list: T[] | null, onFound: (entry: T) => void) {
  const [params, setParams] = useSearchParams();
  const id = params.get(param);
  useEffect(() => {
    if (!id || !list) return;
    const entry = list.find((x) => x.id === id);
    if (entry) onFound(entry);
    const next = new URLSearchParams(params);
    next.delete(param);
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, list]);
}
