import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Download, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** DM: Inhalte der Geschichte als Datei sichern bzw. aus einer Datei hinzufügen */
export function StoryTransferDialog({ storyId, readOnly, open, onClose }: { storyId: string; readOnly: boolean; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [result, setResult] = useState<Record<string, number | boolean> | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const doExport = async () => {
    setBusy('export');
    try {
      const r = await fetch(`/api/story-tools/stories/${storyId}/export`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error(String(r.status));
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'geschichte.zauberbuch.json');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };
  const doImport = async (f: File) => {
    setBusy('import');
    setResult(null);
    try {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        throw new Error(t('transfer.badFile'));
      }
      setResult((await api.importStory(storyId, data)).imported);
      toast.success(t('transfer.imported'));
    } catch (err) {
      toast.error(err instanceof Error && err.message === t('transfer.badFile') ? err.message : errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };
  return (
      <Modal open={open} onClose={onClose} title={t('transfer.title')} size="max-w-lg">
        <div className="space-y-4 text-sm">
          <p className="text-parchment-700 dark:text-parchment-400">{t('transfer.intro')}</p>
          <section className="space-y-2">
            <h3 className="sheet-label">{t('transfer.exportTitle')}</h3>
            <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void doExport()}>
              {busy === 'export' ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}
              {t('transfer.export')}
            </button>
          </section>
          {!readOnly && (
            <section className="space-y-2 border-t border-parchment-400/50 pt-3 dark:border-night-700">
              <h3 className="sheet-label">{t('transfer.importTitle')}</h3>
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('transfer.importHint')}</p>
              <input
                ref={file}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f && window.confirm(t('transfer.importConfirm', { name: f.name }))) void doImport(f);
                }}
              />
              <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => file.current?.click()}>
                {busy === 'import' ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                {t('transfer.import')}
              </button>
              {result && (
                <p className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200" data-testid="import-result">
                  {(['notes', 'maps', 'handouts', 'letters', 'npcs', 'quests', 'boards', 'factions', 'events', 'plans', 'images'] as const)
                    .filter((k) => Number(result[k]) > 0)
                    .map((k) => `${t(`transfer.kinds.${k}`)}: ${Number(result[k])}`)
                    .join(' · ') || t('transfer.nothing')}
                  {result.calendar === true && ` · ${t('transfer.calendar')}`}
                </p>
              )}
            </section>
          )}
        </div>
      </Modal>
  );
}

/** Knopf mit dem Dialog dahinter */
export function StoryTransferButton({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary !py-1" onClick={() => setOpen(true)} title={t('transfer.hint')}>
        <ArrowLeftRight className="h-4 w-4" />
        <span className="hidden sm:inline">{t('transfer.button')}</span>
      </button>
      <StoryTransferDialog storyId={storyId} readOnly={readOnly} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
