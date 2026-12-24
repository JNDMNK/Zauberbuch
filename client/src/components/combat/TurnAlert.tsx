import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClipboardList, Swords, X } from 'lucide-react';
import type { EncounterDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw, type LiveEvent } from '../../hooks/useLiveEvents';
import { TurnPlanDialog, planTitle } from './TurnPlan';

type TurnEvent = Extract<LiveEvent, { type: 'turn' }>;

const vibrate = (pattern: number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* nicht unterstützt */
  }
};

/**
 * Initiative-Ansage für Spieler: Ist der eigene Charakter am Zug, erscheint ein großer Hinweis und das Handy vibriert;
 * ist er als Nächstes dran, ein kleiner Hinweis mit „Zug planen“ (Aktion, Ziel oder Zauber schon wählen).
 */
export function TurnAlert() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [alert, setAlert] = useState<{ kind: 'now' | 'next'; e: TurnEvent } | null>(null);
  useLiveEventRaw((e) => {
      if (e.type !== 'turn' || !user) return;
      const ev = e;
      if (ev.userId === user.id) {
        setAlert({ kind: 'now', e: ev });
        vibrate([200, 100, 200]);
      } else if (ev.nextUserId === user.id) {
        setAlert({ kind: 'next', e: ev });
        vibrate([80]);
      } else setAlert((a) => (a && a.e.encounterId === ev.encounterId ? null : a));
  });
  useEffect(() => {
    if (!alert) return;
    const id = window.setTimeout(() => setAlert(null), 20_000);
    return () => window.clearTimeout(id);
  }, [alert]);
  // Kampf dazu laden: vorhandener Plan bzw. Dialog zum Planen (bleibt offen, auch wenn der Hinweis verschwindet)
  const [enc, setEnc] = useState<EncounterDto | null>(null);
  const [planning, setPlanning] = useState<{ enc: EncounterDto; id: string } | null>(null);
  useEffect(() => {
    setEnc(null);
    if (!alert) return;
    let gone = false;
    api.encounter(alert.e.encounterId).then((r) => !gone && setEnc(r.encounter), () => undefined);
    return () => {
      gone = true;
    };
  }, [alert]);
  const planned = planning?.enc.combatants.find((c) => c.id === planning.id);
  const dialog = planning && planned && <TurnPlanDialog enc={planning.enc} c={planned} onClose={() => setPlanning(null)} onSaved={setEnc} />;
  if (!alert) return dialog || null;
  const now = alert.kind === 'now';
  const me = enc?.combatants.find((c) => c.canPlan && c.name === (now ? alert.e.name : alert.e.nextName));
  return createPortal(
    <>
    {dialog}
    <div className="pointer-events-none fixed inset-x-0 top-[calc(5rem+var(--sat))] z-[70] flex justify-center px-4" role="status" aria-live="assertive">
      <div
        className={`pointer-events-auto flex max-w-lg items-center gap-3 rounded-2xl border-2 px-4 py-3 shadow-2xl ${now ? 'border-red-700 bg-red-800 text-white ring-4 ring-red-400/50' : 'border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-50'}`}
        data-testid={now ? 'turn-alert-now' : 'turn-alert-next'}
      >
        <Swords className={now ? 'h-8 w-8' : 'h-5 w-5'} />
        <div className="min-w-0 flex-1">
          <p className={`font-display font-bold ${now ? 'text-2xl' : 'text-base'}`}>{now ? t('turnAlert.now', { name: alert.e.name }) : t('turnAlert.next', { name: alert.e.nextName ?? '' })}</p>
          <p className="text-sm opacity-90">
            {now && alert.e.nextName ? t('turnAlert.after', { name: alert.e.nextName }) : t('turnAlert.current', { name: alert.e.name, round: alert.e.round })}
          </p>
          {me?.plan && enc && (
            <p className="mt-1 line-clamp-3 break-words text-sm font-semibold" data-testid="turn-alert-plan">
              {t('turnPlan.label')} {planTitle(t, me.plan, enc.combatants)}
            </p>
          )}
          {!now && me && enc && (
            <button type="button" className="btn-primary mt-2 !py-1" onClick={() => (setPlanning({ enc, id: me.id }), setAlert(null))}>
              <ClipboardList className="h-4 w-4" />
              {t(me.plan ? 'turnPlan.edit' : 'turnPlan.open')}
            </button>
          )}
        </div>
        <Link to={`/combat/${alert.e.encounterId}`} className={`rounded-lg px-2 py-1 text-sm font-semibold underline ${now ? 'text-white' : ''}`} onClick={() => setAlert(null)}>
          {t('turnAlert.open')}
        </Link>
        <button type="button" className="rounded-full p-1 hover:bg-black/10" onClick={() => setAlert(null)} aria-label={t('common.close')}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
    </>,
    document.body,
  );
}
