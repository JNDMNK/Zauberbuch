import { useEffect, useState } from 'react';
import type { SpellClass, SpellDto } from '@zauberbuch/shared';
import { api } from '../lib/api';

/**
 * Alle Zauber der genutzten Listen (`lists`) und der Wiki-Klasse (`wikiClassId`) aus der Zauberbibliothek, nach Grad
 * sortiert. `all` = Zauber aller Klassen, `levels` = nur diese Grade, `storyId` = nur Quellen dieser Geschichte.
 * spells ist null, solange geladen wird.
 */
export function useClassSpells({ lists, wikiClassId, storyId, levels, all = false, enabled = true }: { lists: SpellClass[]; wikiClassId?: string; storyId?: string | null; levels?: number[]; all?: boolean; enabled?: boolean }) {
  const [spells, setSpells] = useState<SpellDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const classes = lists.join(',');
  const grades = levels?.join(',');

  useEffect(() => {
    if (!enabled) return;
    setError(null);
    if ((!all && !classes && !wikiClassId) || grades === '') return setSpells([]);
    setSpells(null);
    const ctrl = new AbortController();
    (async () => {
      const found: SpellDto[] = [];
      for (let page = 1; ; page++) {
        const params = new URLSearchParams({ sort: 'level', pageSize: '100', page: String(page) });
        if (!all && classes) params.set('class', classes);
        if (!all && wikiClassId) params.set('wikiClass', wikiClassId);
        if (grades) params.set('level', grades);
        if (storyId) params.set('story', storyId);
        const r = await api.spells(params, ctrl.signal);
        found.push(...r.items);
        if (page >= r.totalPages) break;
      }
      setSpells(found);
    })().catch((err) => {
      if (ctrl.signal.aborted) return;
      setError(err);
      setSpells([]);
    });
    return () => ctrl.abort();
  }, [classes, wikiClassId, storyId, grades, all, enabled]);

  return { spells, error };
}
