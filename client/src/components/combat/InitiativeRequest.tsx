import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Swords } from 'lucide-react';
import type { EncounterDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { RollOrEnter } from '../rolls/RollRequest';

/** Spieler: „Initiative würfeln“ – öffnet sich auf jeder Seite für eigene Charaktere ohne Initiative */
export function InitiativePresenter() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [enc, setEnc] = useState<EncounterDto | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = (e: EncounterDto) => e.combatants.filter((c) => (c.kind === 'character' || c.companion) && c.canTrack && c.initiative === null && !e.canManage);
  useLiveEventRaw((e) => {
    if (e.type !== 'initiative_request' || !user) return;
    api.encounter(e.encounterId).then((r) => mine(r.encounter).length > 0 && setEnc(r.encounter), () => undefined);
  });
  if (!enc) return null;
  const open = mine(enc);
  const close = () => setEnc(null);
  const roll = async (c: (typeof open)[number], how: number | undefined | 'master') => {
    setBusy(true);
    try {
      const r = await api.initiativeRoll(c.id, how);
      const ini = r.encounter.combatants.find((x) => x.id === c.id)?.initiative;
      toast.success(t('initiativeRequest.result', { name: c.name, value: ini }));
      setEnc(r.encounter);
      if (mine(r.encounter).length === 0) window.setTimeout(close, 1500);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={close} title={t('initiativeRequest.title')} size="max-w-md">
      <div className="space-y-3" data-testid="initiative-request">
        <p className="flex items-center gap-2 text-sm">
          <Swords className="h-4 w-4" />
          {t('initiativeRequest.intro', { name: enc.name })}
        </p>
        {open.length === 0 ? (
          <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t('initiativeRequest.done')}</p>
        ) : (
          <ul className="space-y-2">
            {open.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-md bg-parchment-100/80 px-2 py-1.5 dark:bg-night-900/60">
                <span className="flex-1 font-semibold text-sky-800 dark:text-sky-300">{c.name}</span>
                <RollOrEnter size="md" busy={busy} onRoll={(total) => void roll(c, total)} />
                {c.companion && c.companion.masterInitiative !== null && (
                  <button type="button" className="btn-ghost !px-2 !py-1 text-sm" disabled={busy} onClick={() => void roll(c, 'master')}>
                    {t('companions.combat.sameInitiative', { name: c.companion.master, value: c.companion.masterInitiative })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Link to={`/combat/${enc.id}`} className="btn-ghost" onClick={close}>
            {t('saves.toCombat')}
          </Link>
          <button type="button" className="btn-secondary" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
