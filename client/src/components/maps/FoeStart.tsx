import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Swords } from 'lucide-react';
import type { FoeGroup, StartFoesResult } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Spinner } from '../ui';

/** Fenster am Raum: welche Monster warten hier, und ihr Kampf startet mit einem Klick (nur DM) */
export function FoeStart({ mapId, group, encounterId, onStarted }: { mapId: string; group: FoeGroup; /** Kampf, der gerade offen ist */ encounterId?: string; onStarted: (r: StartFoesResult) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const kinds = new Map<string, { name: string; hidden: boolean; ids: string[] }>();
  for (const f of group.foes) {
    const k = `${f.templateId}:${f.hidden}`;
    kinds.set(k, { name: f.name, hidden: f.hidden, ids: [...(kinds.get(k)?.ids ?? []), f.id] });
  }
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<{ id: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    api.runningEncounters(mapId).then((r) => on && setRunning(r.encounters), (err) => on && (setRunning([]), toast.error(errorMessage(t, err))));
    return () => void (on = false);
  }, [mapId]);
  const foeIds = [...kinds].flatMap(([k, v]) => (skip.has(k) ? [] : v.ids));
  const start = async (into: string | null) => {
    setBusy(true);
    try {
      const r = await api.startFoes(mapId, { foeIds, encounterId: into });
      if (r.missing.length) toast.error(t('maps.foe.missing', { names: r.missing.join(', ') }));
      toast.success(r.created ? t('maps.foe.started', { count: r.added }) : t('maps.foe.joined', { count: r.added }));
      onStarted(r);
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  // im Kampf zählt nur dieser, sonst der jüngste laufende auf dieser Karte
  const join = running?.find((e) => e.id === encounterId) ?? running?.[0];
  const off = busy || !running || !foeIds.length;
  return (
    <div className="space-y-3" data-testid="foe-start">
      <p className="font-display text-base font-bold">{group.title || t(group.room === null ? 'maps.foe.here' : 'maps.foe.inRoom')}</p>
      <ul className="space-y-1">
        {[...kinds].map(([k, v]) => (
          <li key={k}>
            <label className="flex min-h-9 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={!skip.has(k)} disabled={busy} onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; })} />
              <span className="min-w-0 flex-1 break-words">
                {v.ids.length} × {v.name}
                {v.hidden && <span className="ml-1 text-xs italic">({t('maps.foe.hidden')})</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {join && (
        <button type="button" className="btn-primary min-h-11 w-full" disabled={off} onClick={() => void start(join.id)}>
          {busy ? <Spinner className="h-4 w-4" /> : <Swords className="h-4 w-4" />}
          <span className="min-w-0 truncate">{t('maps.foe.join', { name: join.name })}</span>
        </button>
      )}
      <button type="button" className={`${join ? 'btn-secondary' : 'btn-primary'} min-h-11 w-full`} disabled={off} onClick={() => void start(null)}>
        {busy && !join ? <Spinner className="h-4 w-4" /> : <Swords className="h-4 w-4" />}
        {t(join ? 'maps.foe.startNew' : 'maps.foe.start')}
      </button>
      <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(join ? 'maps.foe.joinHint' : 'maps.foe.startHint')}</p>
    </div>
  );
}
