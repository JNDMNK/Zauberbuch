import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, DatabaseBackup, Download, History, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { AutoBackupSettings, BackupFileDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Alert, Spinner } from '../../components/ui';

const INTERVALS = [6, 12, 24, 48, 168];

/**
 * Automatische Sicherungen: Zeitplan und Aufbewahrung einstellen, jetzt sichern, Sicherungen herunterladen,
 * direkt wiederherstellen oder löschen (nur Admin).
 */
export function AutoBackups() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [settings, setSettings] = useState<AutoBackupSettings | null>(null);
  const [saved, setSaved] = useState<AutoBackupSettings | null>(null);
  const [files, setFiles] = useState<BackupFileDto[]>([]);
  const [directory, setDirectory] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'restore' | 'delete'; file: BackupFileDto } | null>(null);

  useEffect(() => {
    api.autoBackups().then((r) => (setSettings(r.settings), setSaved(r.settings), setFiles(r.files), setDirectory(r.directory)), setError);
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };
  const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const date = (iso: string) => new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const last = files.find((f) => f.kind === 'auto');
  const next = settings?.enabled && last ? new Date(new Date(last.createdAt).getTime() + settings.intervalHours * 3600_000) : null;
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!settings) return <Spinner />;

  return (
    <section className="parchment space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 text-lg font-bold">
          <Clock className="h-5 w-5" />
          {t('autoBackup.title')}
        </h3>
        <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => run('run', async () => (setFiles((await api.runBackup()).files), toast.success(t('autoBackup.created'))))}>
          {busy === 'run' ? <Spinner className="h-4 w-4" /> : <DatabaseBackup className="h-4 w-4" />}
          {t('autoBackup.runNow')}
        </button>
      </div>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('autoBackup.hint', { dir: directory })}</p>

      <div className="flex flex-wrap items-end gap-4">
        <label className="chip-check">
          <input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} />
          {t('autoBackup.enabled')}
        </label>
        <div>
          <label htmlFor="ab-interval" className="label">
            {t('autoBackup.interval')}
          </label>
          <select id="ab-interval" className="input !w-auto" value={settings.intervalHours} disabled={!settings.enabled} onChange={(e) => setSettings({ ...settings, intervalHours: Number(e.target.value) })}>
            {[...new Set([...INTERVALS, settings.intervalHours])]
              .sort((a, b) => a - b)
              .map((h) => (
                <option key={h} value={h}>
                  {t(`autoBackup.every.${h}`, { defaultValue: t('autoBackup.everyHours', { count: h }) })}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label htmlFor="ab-keep" className="label">
            {t('autoBackup.keep')}
          </label>
          <input id="ab-keep" type="number" min={1} max={365} className="input !w-24" value={settings.keep} onChange={(e) => setSettings({ ...settings, keep: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} />
        </div>
        <button type="button" className="btn-secondary" disabled={!dirty || busy !== null} onClick={() => run('save', async () => {
          const r = await api.saveAutoBackupSettings(settings);
          setSaved(r.settings);
          setFiles(r.files);
          toast.success(t('autoBackup.saved'));
        })}>
          {busy === 'save' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {t('common.save')}
        </button>
      </div>
      <p className="text-xs text-parchment-700 dark:text-parchment-400">
        {saved?.enabled ? (last ? t('autoBackup.lastNext', { last: date(last.createdAt), next: next ? date(next.toISOString()) : '–' }) : t('autoBackup.firstSoon')) : t('autoBackup.disabled')}
      </p>

      {files.length === 0 ? (
        <p className="italic text-parchment-700 dark:text-parchment-400">{t('autoBackup.none')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-parchment-700 dark:text-parchment-400">
                <th className="py-1 pr-3">{t('autoBackup.date')}</th>
                <th className="py-1 pr-3">{t('autoBackup.kind')}</th>
                <th className="py-1 pr-3 text-right">{t('autoBackup.size')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-parchment-300/70 dark:divide-night-700">
              {files.map((f) => (
                <tr key={f.name}>
                  <td className="py-1.5 pr-3" title={f.name}>
                    {date(f.createdAt)}
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${f.kind === 'auto' ? 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' : f.kind === 'manual' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`}>
                      {t(`autoBackup.kinds.${f.kind}`)}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{size(f.size)}</td>
                  <td className="py-1.5">
                    <div className="flex justify-end gap-1">
                      <a className="btn-icon" href={`/api/backup/files/${encodeURIComponent(f.name)}`} download={f.name} title={t('autoBackup.download')} aria-label={`${t('autoBackup.download')}: ${f.name}`}>
                        <Download className="h-4 w-4" />
                      </a>
                      {f.restorable && (
                        <button type="button" className="btn-icon" onClick={() => setConfirm({ kind: 'restore', file: f })} title={t('autoBackup.restore')} aria-label={`${t('autoBackup.restore')}: ${f.name}`}>
                          <History className="h-4 w-4" />
                        </button>
                      )}
                      <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => setConfirm({ kind: 'delete', file: f })} title={t('common.delete')} aria-label={`${t('common.delete')}: ${f.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex items-start gap-2 text-xs text-parchment-700 dark:text-parchment-400">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        {t('autoBackup.restoreHint')}
      </p>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'restore' ? t('autoBackup.restoreTitle') : t('autoBackup.deleteTitle')}
        message={confirm ? t(confirm.kind === 'restore' ? 'autoBackup.restoreText' : 'autoBackup.deleteText', { date: date(confirm.file.createdAt) }) : ''}
        confirmLabel={confirm?.kind === 'restore' ? t('autoBackup.restore') : t('common.delete')}
        busy={busy === 'confirm'}
        onCancel={() => setConfirm(null)}
        onConfirm={() =>
          run('confirm', async () => {
            if (!confirm) return;
            if (confirm.kind === 'delete') {
              setFiles((await api.deleteBackupFile(confirm.file.name)).files);
              toast.success(t('autoBackup.deleted'));
            } else {
              const r = await api.restoreBackupFile(confirm.file.name);
              setFiles(r.files);
              toast.success(t('autoBackup.restored', { safety: r.safetyCopy }));
              // alles neu laden – Benutzer, Einstellungen und Daten können sich geändert haben
              window.setTimeout(() => window.location.reload(), 1200);
            }
            setConfirm(null);
          })
        }
      />
    </section>
  );
}
