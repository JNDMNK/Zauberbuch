import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { ArrowBigUpDash } from 'lucide-react';
import type { StoryLevelDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { PageSpinner, Spinner } from '../ui';

/** DM in Geschichten mit Meilensteinen: der ganzen Gruppe eine Stufe geben */
export function PartyLevelUpButton({ storyId, className = 'btn-secondary !py-1' }: { storyId: string; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title={t('milestone.hint')}>
        <ArrowBigUpDash className="h-4 w-4" />
        {t('milestone.button')}
      </button>
      {open && <PartyLevelUpDialog storyId={storyId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function PartyLevelUpDialog({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<StoryLevelDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.storyLevels(storyId).then(
      (r) => setList(r.characters),
      (err) => (toast.error(errorMessage(t, err)), onClose()),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);
  const run = async (action: 'grant' | 'revoke') => {
    setBusy(true);
    try {
      const r = await api.storyLevelUp(storyId, action);
      toast.success(action === 'grant' ? t('milestone.done', { count: r.changed }) : t('milestone.revoked'));
      onClose();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  const target = (c: StoryLevelDto) => Math.min(20, (c.granted ?? c.level) + 1);
  const possible = list?.some((c) => target(c) > (c.granted ?? c.level)) ?? false;
  return (
    <Modal open title={t('milestone.title')} onClose={onClose} size="max-w-lg">
      {!list ? (
        <PageSpinner />
      ) : (
        <div className="space-y-4">
          <p className="text-sm">{list.length ? t('milestone.text') : t('milestone.empty')}</p>
          <ul className="divide-y divide-parchment-300/70 dark:divide-night-700" data-testid="party-levels">
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{c.name}</span> <span className="text-xs text-parchment-700 dark:text-parchment-400">({c.player})</span>
                  {c.granted && <span className="block text-xs text-amber-800 dark:text-amber-300">{t('milestone.open', { level: c.granted })}</span>}
                </span>
                <span className="tabular-nums">{target(c) > (c.granted ?? c.level) ? t('milestone.fromTo', { from: c.level, to: target(c) }) : t('milestone.max')}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            {list.some((c) => c.granted) && (
              <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={() => void run('revoke')}>
                {t('milestone.revoke')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={busy || !possible} onClick={() => void run('grant')}>
              {busy ? <Spinner className="h-4 w-4" /> : <ArrowBigUpDash className="h-4 w-4" />}
              {t('milestone.submit')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Spieler: Hat der DM eine Stufe gegeben, erscheint das auf jeder Seite; im offenen Bogen öffnet sich der Aufstieg direkt */
export function LevelUpPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [shown, setShown] = useState<{ id: string; name: string; level: number }[]>([]);
  useLiveEventRaw((e) => {
    if (e.type !== 'level_up' || !user || pathname === `/characters/${e.characterId}`) return;
    api.character(e.characterId).then(
      ({ character: c }) => c.milestoneLevel && setShown((s) => [...s.filter((x) => x.id !== c.id), { id: c.id, name: c.name, level: c.milestoneLevel! }]),
      () => undefined,
    );
  });
  const c = shown[0];
  if (!c) return null;
  const close = () => setShown((s) => s.slice(1));
  return (
    <Modal open title={t('milestone.playerTitle')} onClose={close} size="max-w-md">
      <div className="space-y-4 text-center">
        <ArrowBigUpDash className="mx-auto h-12 w-12 text-amber-600" />
        <p className="text-lg">{t('milestone.playerText', { name: c.name || '—', level: c.level })}</p>
        <div className="flex justify-center gap-2">
          <button type="button" className="btn-secondary" onClick={close}>
            {t('milestone.later')}
          </button>
          <Link to={`/characters/${c.id}?levelup=1`} className="btn-primary" onClick={close}>
            {t('milestone.now')}
          </Link>
        </div>
      </div>
    </Modal>
  );
}
