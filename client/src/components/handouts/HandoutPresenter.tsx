import { useState } from 'react';
import type { HandoutDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { HandoutViewer } from './HandoutViewer';

/** Öffnet ein vom DM gezeigtes Handout sofort bei allen Empfängern (auf jeder Seite der App) */
export function HandoutPresenter() {
  const { user } = useAuth();
  const [shown, setShown] = useState<HandoutDto | null>(null);
  useLiveEventRaw((e) => {
    if (e.type !== 'handout' || !user || e.by === user.id) return;
    api.handout(e.handoutId).then((r) => setShown(r.handout), () => undefined);
  });
  return shown ? <HandoutViewer handout={shown} onClose={() => setShown(null)} /> : null;
}
