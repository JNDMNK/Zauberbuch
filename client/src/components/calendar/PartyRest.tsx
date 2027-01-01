import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble, Swords } from 'lucide-react';
import type { CalendarDto, PartyRestDto, RestCharacterDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { PageSpinner, Spinner } from '../ui';

/** DM: lange Rast für die ganze Gruppe – füllt die Bögen auf, beendet Effekte und stellt die Uhr 8 Stunden vor */
export function PartyRestButton({ storyId, className = 'btn-secondary !py-1 text-sm', disabled, onDone }: { storyId: string; className?: string; disabled?: boolean; onDone: (c: CalendarDto) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)} title={t('partyRest.hint')}>
        <BedDouble className="h-4 w-4" />
        {t('partyRest.button')}
      </button>
      {open && <PartyRestDialog storyId={storyId} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

function PartyRestDialog({ storyId, onClose, onDone }: { storyId: string; onClose: () => void; onDone: (c: CalendarDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [data, setData] = useState<PartyRestDto | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.partyRest(storyId).then(
      (r) => (setData(r), setSkip(new Set(r.characters.filter((c) => c.dead).map((c) => c.id)))),
      (err) => (toast.error(errorMessage(t, err)), onClose()),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);
  const chosen = data?.characters.filter((c) => !skip.has(c.id)) ?? [];
  const run = async () => {
    setBusy(true);
    try {
      const c = await api.advanceCalendar(storyId, 8, 'long', chosen.map((x) => x.id));
      toast.success(t('partyRest.done', { count: chosen.length }));
      if (c.endedEffects?.length) toast.show(t('effects.endedList', { list: c.endedEffects.map((e) => `${e.name} (${e.character})`).join(', ') }));
      onDone(c);
      onClose();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  const gains = (c: RestCharacterDto) =>
    [
      c.hpGained > 0 ? t('rest.summary.hp', { n: c.hpGained }) : '',
      c.hitDiceRegained ? t('rest.summary.hdRegained', { count: c.hitDiceRegained }) : '',
      c.slotsRestored ? t('rest.summary.slots') : '',
      c.resourcesReset.length ? t('rest.summary.resources', { list: c.resourcesReset.join(', ') }) : '',
      c.recharged.length ? t('rest.summary.charges', { list: c.recharged.join(', ') }) : '',
    ].filter(Boolean);
  return (
    <Modal open title={t('partyRest.title')} onClose={onClose} size="max-w-lg">
      {!data ? (
        <PageSpinner />
      ) : (
        <div className="space-y-4">
          <p className="text-sm">{t('partyRest.text')}</p>
          {data.fight && (
            <p className="flex items-center gap-2 rounded-lg border border-red-700/40 p-2 text-sm">
              <Swords className="h-4 w-4 shrink-0 text-red-800 dark:text-red-300" />
              {t('partyRest.fight', { name: data.fight })}
            </p>
          )}
          {data.characters.length === 0 && <p className="text-sm italic">{t('partyRest.empty')}</p>}
          <ul className="divide-y divide-parchment-300/70 dark:divide-night-700" data-testid="party-rest">
            {data.characters.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-start gap-3 py-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!skip.has(c.id)}
                    onChange={(e) => {
                      const next = new Set(skip);
                      if (e.target.checked) next.delete(c.id);
                      else next.add(c.id);
                      setSkip(next);
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{c.name}</span> <span className="text-xs text-parchment-700 dark:text-parchment-400">({c.player})</span>
                    <span className="block text-xs text-parchment-700 dark:text-parchment-400">{c.dead ? t('partyRest.dead') : gains(c).join(' · ') || t('partyRest.fresh')}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    {c.hp}/{c.hpMax} {t('rest.hp')}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void run()}>
              {busy ? <Spinner className="h-4 w-4" /> : <BedDouble className="h-4 w-4" />}
              {t('partyRest.submit')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
