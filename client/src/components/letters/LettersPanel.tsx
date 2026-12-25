import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import type { LetterAdminDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { Alert, PageSpinner } from '../ui';
import { GiveLetterDialog, LetterForm, LetterWhere, useLetters } from './LetterForms';
import { LetterIcon, LetterReader } from './LetterView';

/** DM-Bereich: Briefe und Zettel schreiben, übergeben und sehen, wo sie gerade sind */
export function LettersPanel({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, error, reload } = useLetters(storyId);
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'give' | 'read' | 'delete'; id: string | null } | null>(null);
  const close = () => setDialog(null);
  if (error && !data) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!data) return <PageSpinner />;
  const picked = data.letters.find((l) => l.id === dialog?.id) ?? null;
  const open = (kind: 'edit' | 'give' | 'read' | 'delete', l: LetterAdminDto | null) => setDialog({ kind, id: l?.id ?? null });
  const remove = async () => {
    try {
      await api.deleteLetter(picked!.id);
      reload();
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
    close();
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t('letters.hint')}</p>
        <button type="button" className="btn-primary" onClick={() => open('edit', null)}>
          <Plus className="h-4 w-4" />
          {t('letters.new')}
        </button>
      </div>
      {data.letters.length === 0 && <div className="parchment px-6 py-10 text-center italic">{t('letters.empty')}</div>}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {data.letters.map((l) => (
          <li key={l.id} className="parchment flex flex-col gap-2 p-4" data-testid="letter-card">
            <h3 className="flex items-start gap-2 font-display text-lg font-bold leading-tight">
              <LetterIcon kind={l.kind} className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{l.title}</span>
              {l.stays && <span className="shrink-0 rounded-full bg-parchment-200 px-2 py-0.5 text-xs font-normal dark:bg-night-700">{t('letters.staysBadge')}</span>}
            </h3>
            {l.body.trim() && <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm italic">{l.body.replace(/[*_#>`]/g, '')}</p>}
            <LetterWhere letter={l} />
            {l.note && <p className="text-xs">{t('letters.noteLine', { note: l.note })}</p>}
            <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
              <button type="button" className="btn-secondary !px-2.5 !py-1 text-sm" onClick={() => open('give', l)}>
                <Send className="h-4 w-4" />
                {t('letters.give')}
              </button>
              <button type="button" className="btn-ghost !px-2 !py-1 text-sm" onClick={() => open('read', l)}>
                <BookOpen className="h-4 w-4" />
                {t('letters.read')}
              </button>
              <button type="button" className="btn-icon ml-auto" onClick={() => open('edit', l)} title={t('common.edit')} aria-label={`${t('common.edit')}: ${l.title}`}>
                <Pencil className="h-4 w-4" />
              </button>
              <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => open('delete', l)} title={t('common.delete')} aria-label={`${t('common.delete')}: ${l.title}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {/* eigenes div: sonst bekäme das Fenster den Listenabstand */}
      <div>
        {dialog?.kind === 'edit' && (
          <Modal open onClose={close} title={t(picked ? 'letters.edit' : 'letters.new')}>
            <LetterForm storyId={storyId} letter={picked} onDone={() => (reload(), close())} onCancel={close} />
          </Modal>
        )}
        {dialog?.kind === 'give' && picked && <GiveLetterDialog storyId={storyId} letter={picked} characters={data.characters} onDone={reload} onClose={close} />}
        {dialog?.kind === 'read' && picked && <LetterReader letter={picked} onClose={close} />}
        <ConfirmDialog
          open={dialog?.kind === 'delete' && !!picked}
          title={t('letters.deleteTitle')}
          message={[t('letters.deleteText', { title: picked?.title ?? '' }), picked && (picked.maps.length || picked.holders.length) ? t('letters.deleteUsed') : ''].filter(Boolean).join(' ')}
          confirmLabel={t('common.delete')}
          onCancel={close}
          onConfirm={() => void remove()}
        />
      </div>
    </div>
  );
}
