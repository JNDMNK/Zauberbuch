import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ClockDto, ClockInput } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';

/** Fortschrittsuhren einer Geschichte, live; Änderungen melden, wenn eine Uhr dadurch voll wird */
export function useClocks(storyId: string) {
  const { t } = useTranslation();
  const toast = useToast();
  const [clocks, setClocks] = useState<ClockDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    api.clocks(storyId).then((r) => (setClocks(r.clocks), setCanManage(r.canManage), setError(null)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'clocks' && e.storyId === storyId, load);

  const apply = async (before: ClockDto, change: Promise<{ clock: ClockDto }>) => {
    try {
      const { clock } = await change;
      setClocks((l) => l?.map((c) => (c.id === clock.id ? clock : c)) ?? null);
      if (clock.filled === clock.segments && before.filled < before.segments) toast.show([t('clocks.fullToast', { name: clock.name }), clock.note].filter(Boolean).join(' '));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  return {
    clocks,
    canManage,
    error,
    load,
    tick: (c: ClockDto, delta: number) => void apply(c, api.tickClock(c.id, delta)),
    update: (c: ClockDto, patch: Partial<ClockInput>) => void apply(c, api.updateClock(c.id, patch)),
  };
}
