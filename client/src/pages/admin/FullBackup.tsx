import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DatabaseBackup, Download, FileUp, ShieldAlert, Upload } from 'lucide-react';
import { api, uploadBackup, type BackupSummary } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Alert, Spinner } from '../../components/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog';

/** Wichtige Tabellen mit Namen für die Vorschau (Rest erscheint unter „Weitere Datensätze“) */
const MAIN_TABLES = ['User', 'Spell', 'Character', 'Story', 'BoardPost', 'Encounter', 'MonsterTemplate', 'BestiaryEntry', 'MagicItem', 'CatalogItem', 'WikiEntry', 'Source', 'DmNote'] as const;

/** Gesamtsicherung: alle Daten als eine Datei exportieren bzw. komplett wiederherstellen (nur Admin) */
export function FullBackup() {
  const { t, i18n } = useTranslation();
  const [file, setFile] = useState<{ id: string; name: string; backup: BackupSummary } | null>(null);
  /** hochgeladene Datei, die noch auf dem Server liegt */
  const uploaded = useRef<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ total: number; safetyCopy: string } | null>(null);

  /** nicht eingespielte Datei auf dem Server wieder löschen */
  const discard = () => {
    if (uploaded.current) api.deleteUploadedBackup(uploaded.current).catch(() => undefined);
    uploaded.current = null;
  };
  useEffect(() => discard, []);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    setFile(null);
    setError(null);
    setDone(null);
    discard();
    if (!f) return;
    setBusy(true);
    try {
      const id = await uploadBackup(f, (percent) => setStep(t('backup.uploading', { percent })));
      uploaded.current = id;
      setStep(t('backup.checking'));
      setFile({ id, name: f.name, backup: await api.checkUploadedBackup(id) });
    } catch (err) {
      discard();
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setConfirm(false);
    setStep(t('backup.restoring'));
    try {
      // ab jetzt gehört die Datei der Wiederherstellung: auch beim Verlassen der Seite nicht löschen
      uploaded.current = null;
      const r = await api.restoreUploadedBackup(file.id);
      setFile(null);
      setDone({ total: Object.values(r.counts).reduce((a, b) => a + b, 0), safetyCopy: r.safetyCopy });
    } catch (err) {
      uploaded.current = file.id;
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const count = (name: string) => file?.backup.counts[name] ?? 0;
  const total = file ? Object.values(file.backup.counts).reduce((a, n) => a + n, 0) : 0;
  const mainTotal = MAIN_TABLES.reduce((a, n) => a + count(n), 0);

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <section className="parchment h-fit p-6">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <DatabaseBackup className="h-5 w-5" />
          {t('admin.export')}
        </h3>
        <p className="mt-2 text-sm">{t('backup.exportText')}</p>
        <p className="mt-2 flex gap-2 text-sm text-amber-800 dark:text-amber-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {t('backup.sensitive')}
        </p>
        <a href="/api/backup/export" download className="btn-primary mt-4">
          <Download className="h-4 w-4" />
          {t('backup.exportButton')}
        </a>
      </section>

      <section className="parchment p-6 xl:col-span-2">
        <h3 className="text-lg font-bold">{t('admin.import')}</h3>
        <p className="mt-2 text-sm">{t('backup.importText')}</p>
        <label className={`btn-secondary mt-4 ${busy ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
          <FileUp className="h-4 w-4" />
          {t('backup.chooseFile')}
          <input type="file" accept="application/json,.json,.gz,application/gzip" className="sr-only" disabled={busy} onChange={onFile} />
        </label>
        {step && (
          <p className="mt-4 flex items-center gap-2 text-sm" role="status">
            <Spinner className="h-4 w-4" />
            {step}
          </p>
        )}
        {error && (
          <div className="mt-4">
            <Alert>{error}</Alert>
          </div>
        )}
        {done && (
          <div className="mt-4 space-y-2">
            <Alert kind="success">
              <p className="font-semibold">{t('backup.done', { count: done.total })}</p>
              <p className="text-sm">{t('backup.safetyCopy', { file: done.safetyCopy })}</p>
            </Alert>
            <button type="button" className="btn-primary" onClick={() => window.location.assign('/')}>
              {t('backup.reload')}
            </button>
          </div>
        )}
        {file && (
          <div className="mt-4 space-y-3">
            <p className="text-sm">
              <strong>{file.name}</strong>
              {file.backup.exportedAt && <> · {t('backup.exportedAt', { date: new Date(file.backup.exportedAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) })}</>}
              {file.backup.appVersion && <> · v{file.backup.appVersion}</>}
            </p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              {MAIN_TABLES.filter((n) => count(n) > 0).map((n) => (
                <li key={n} className="flex justify-between gap-2 border-b border-parchment-300/60 py-0.5 dark:border-night-700">
                  <span>{t(`backup.tables.${n}`)}</span>
                  <span className="tabular-nums font-semibold">{count(n)}</span>
                </li>
              ))}
              {total - mainTotal > 0 && (
                <li className="flex justify-between gap-2 border-b border-parchment-300/60 py-0.5 dark:border-night-700">
                  <span>{t('backup.otherRows')}</span>
                  <span className="tabular-nums font-semibold">{total - mainTotal}</span>
                </li>
              )}
            </ul>
            <Alert kind="info">{t('backup.warning')}</Alert>
            <button type="button" className="btn-danger" onClick={() => setConfirm(true)} disabled={busy}>
              {busy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
              {t('backup.importButton')}
            </button>
          </div>
        )}
      </section>
      <ConfirmDialog
        open={confirm}
        title={t('backup.confirmTitle')}
        message={t('backup.confirmText', { count: total })}
        confirmLabel={t('backup.importButton')}
        busy={busy}
        onConfirm={run}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
