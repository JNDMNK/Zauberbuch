import { useEffect, useState } from 'react';
import type { NpcDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';

/** NPCs des DMs aus dem Verzeichnis der Geschichte (nach Namen), z. B. zur Auswahl für Figuren */
export function useStoryNpcs(storyId: string | undefined, active = true): NpcDto[] {
  const [npcs, setNpcs] = useState<NpcDto[]>([]);
  useEffect(() => {
    if (!storyId || !active) return;
    let on = true;
    api.npcs(storyId).then((r) => on && setNpcs(r.npcs.filter((n) => !n.own)), () => undefined);
    return () => {
      on = false;
    };
  }, [storyId, active]);
  return npcs;
}
