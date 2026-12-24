import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, Map as MapIcon, MessageSquare, RotateCcw, ScrollText, Trash2 } from 'lucide-react';
import { TRASH_DAYS, type TrashItemDto, type TrashKind } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { reloadMyStories } from '../hooks/useActiveStory';
import { Alert, PageSpinner, Spinner } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { formatDateTime } from '../components/board/boardUtils';

const ICON: Record<TrashKind, typeof BookOpen> = { character: ScrollText, map: MapIcon, story: BookOpen };

/** Papierkorb: eigene Charaktere, für den DM Karten seiner Geschichten, für den Admin alles */
export function TrashPage() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [items, setItems] = useState<TrashItemDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toPurge, setToPurge] = useState<TrashItemDto | null>(null);
  const [assign, setAssign] = useState<TrashItemDto | null>(null);
  const load = useCallback(() => {
    api.trash().then((r) => setItems(r.items), setError);
  }, []);
  useEffect(load, [load]);

  const restore = async (i: TrashItemDto, ownerId?: string) => {
    setBusy(i.id);
    try {
      const r = await api.restoreTrash(i.id, ownerId);
      setAssign(null);
      if (r.kind === 'story') reloadMyStories();
      toast.success(t('trash.restored', { name: i.name || t('characters.unnamed') }));
      load();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };
  const purge = async () => {
    if (!toPurge) return;
    setBusy(toPurge.id);
    try {
      await api.purgeTrash(toPurge.id);
      setItems((l) => l?.filter((x) => x.id !== toPurge.id) ?? null);
      setToPurge(null);
      toast.success(t('trash.purged'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold">{t('trash.title')}</h1>
          <p className="mt-1 text-sm text-parchment-700 dark:text-parchment-400">{t(isAdmin ? 'trash.hintAdmin' : 'trash.hint', { days: TRASH_DAYS })}</p>
        </div>
        {isAdmin && (
          <Link to="/board/trash" className="btn-secondary">
            <MessageSquare className="h-4 w-4" />
            {t('trash.posts')}
          </Link>
        )}
      </div>
      {error ? (
        <Alert>{errorMessage(t, error)}</Alert>
      ) : !items ? (
        <PageSpinner />
      ) : items.length === 0 ? (
        <p className="parchment p-8 text-center text-parchment-700 dark:text-parchment-400">{t('trash.empty')}</p>
      ) : (
        <ul className="space-y-3" data-testid="trash-list">
          {items.map((i) => {
            const Icon = ICON[i.kind];
            return (
              <li key={i.id} className="parchment flex flex-wrap items-start gap-3 p-4">
                <Icon className="mt-1 h-6 w-6 shrink-0 text-parchment-700 dark:text-parchment-400" aria-hidden />
                <div className="min-w-0 flex-1 basis-56">
                  <h2 className="break-words font-display text-lg font-bold">{i.name || t('characters.unnamed')}</h2>
                  <p className="text-sm">
                    {[t(`trash.kinds.${i.kind}`), i.storyName && t('trash.fromStory', { name: i.storyName }), i.ownerName && t('trash.owner', { name: i.ownerName })].filter(Boolean).join(' · ')}
                  </p>
                  <p className="mt-1 text-sm text-red-800 dark:text-red-300">
                    {t('trash.info', { name: i.deletedBy, date: formatDateTime(i.deletedAt, i18n.language), purge: new Date(i.purgeAt).toLocaleDateString(i18n.language) })}
                  </p>
                  {i.storyGone && <p className="mt-1 text-sm italic">{t('trash.storyGone')}</p>}
                  {i.needsOwner && <p className="mt-1 text-sm italic">{t('trash.needsOwner')}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn-secondary" disabled={busy !== null || i.storyGone} onClick={() => (i.needsOwner ? setAssign(i) : void restore(i))}>
                    {busy === i.id ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                    {t('board.restore')}
                  </button>
                  <button type="button" className="btn-icon text-red-700 dark:text-red-400" disabled={busy !== null} onClick={() => setToPurge(i)} title={t('board.purge')} aria-label={`${t('board.purge')}: ${i.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog open={!!toPurge} title={t('board.purge')} message={t('trash.purgeText', { name: toPurge?.name || t('characters.unnamed') })} busy={busy !== null} onConfirm={purge} onCancel={() => setToPurge(null)} />
      {assign && <AssignDialog item={assign} busy={busy !== null} onClose={() => setAssign(null)} onPick={(id) => void restore(assign, id)} />}
    </div>
  );
}

/** Admin: neuer Besitzer für den Charakter eines gelöschten Benutzers */
function AssignDialog({ item, busy, onClose, onPick }: { item: TrashItemDto; busy: boolean; onClose: () => void; onPick: (userId: string) => void }) {
  const { t } = useTranslation();
  const [users, setUsers] = useState<{ id: string; username: string }[]>([]);
  const [id, setId] = useState('');
  useEffect(() => {
    api.storyUsers().then((r) => setUsers([...r.users].sort((a, b) => a.username.localeCompare(b.username))), () => undefined);
  }, []);
  return (
    <Modal open title={t('trash.assignTitle', { name: item.name || t('characters.unnamed') })} onClose={onClose} size="max-w-md">
      <div className="space-y-4">
        <label className="block">
          <span className="label">{t('trash.newOwner')}</span>
          <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">—</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.username}
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={!id || busy} onClick={() => onPick(id)}>
            <RotateCcw className="h-4 w-4" />
            {t('board.restore')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
