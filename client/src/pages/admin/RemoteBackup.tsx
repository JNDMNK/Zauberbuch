import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudUpload, PlugZap, Save } from 'lucide-react';
import { REMOTE_BACKUP_TYPES, type RemoteBackupDto, type RemoteBackupType } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Alert, Spinner } from '../../components/ui';

type Form = RemoteBackupDto['settings'] & { pass: string; secretAccessKey: string };

function Text({ label, value, onChange, placeholder, type = 'text', hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} autoComplete={type === 'password' ? 'new-password' : 'off'} />
      {hint && <span className="mt-1 block text-xs text-parchment-700 dark:text-parchment-400">{hint}</span>}
    </label>
  );
}

/** Verwaltung → Externe Sicherung: WebDAV, S3 oder Ordner (eingebundene SMB-/NFS-Freigabe) */
export function RemoteBackup() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [form, setForm] = useState<Form | null>(null);
  const [state, setState] = useState<RemoteBackupDto['state'] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<'save' | 'test' | 'run' | null>(null);
  const apply = (r: RemoteBackupDto) => {
    setForm({ ...r.settings, pass: '', secretAccessKey: '' });
    setState(r.state);
  };
  useEffect(() => {
    api.remoteBackup().then(apply, setError);
  }, []);
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!form || !state) return <Spinner />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const payload = () => {
    const { hasPass, hasSecret, pass, secretAccessKey, ...rest } = form;
    void hasPass;
    void hasSecret;
    return { ...rest, ...(pass ? { pass } : {}), ...(secretAccessKey ? { secretAccessKey } : {}) };
  };
  const run = async (kind: 'save' | 'test' | 'run') => {
    setBusy(kind);
    try {
      if (kind === 'test') {
        await api.testRemoteBackup(payload());
        toast.success(t('remote.testOk'));
      } else if (kind === 'save') {
        apply(await api.saveRemoteBackup(payload()));
        toast.success(t('remote.saved'));
      } else {
        const r = await api.runRemoteBackup();
        apply(r);
        if (r.state.lastError) toast.error(t('remote.runFailed', { error: r.state.lastError }));
        else toast.success(t('remote.runOk', { file: r.state.lastFile }));
      }
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : t('status.never'));
  const secretHint = (has: boolean) => (has ? t('remote.secretKept') : undefined);

  return (
    <section className="parchment space-y-4 p-5">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <CloudUpload className="h-5 w-5" />
          {t('remote.title')}
        </h3>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('remote.hint')}</p>
      </div>
      <label className="chip-check chip-check-block">
        <input type="checkbox" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
        <span>{t('remote.enabled')}</span>
      </label>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('remote.type')}>
        {REMOTE_BACKUP_TYPES.map((k) => (
          <label key={k} className="chip-check">
            <input type="radio" name="remote-type" checked={form.type === k} onChange={() => set('type', k as RemoteBackupType)} />
            {t(`remote.types.${k}`)}
          </label>
        ))}
      </div>
      <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(`remote.typeHints.${form.type}`)}</p>
      {form.type === 'webdav' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="md:col-span-3">
            <Text label={t('remote.url')} value={form.url} onChange={(v) => set('url', v)} placeholder="https://cloud.example.org/remote.php/dav/files/ich/Zauberbuch/" />
          </div>
          <Text label={t('remote.user')} value={form.user} onChange={(v) => set('user', v)} />
          <Text label={t('remote.pass')} type="password" value={form.pass} onChange={(v) => set('pass', v)} hint={secretHint(form.hasPass)} />
        </div>
      )}
      {form.type === 's3' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <Text label={t('remote.endpoint')} value={form.endpoint} onChange={(v) => set('endpoint', v)} placeholder="https://s3.eu-central-1.amazonaws.com" />
          </div>
          <Text label={t('remote.region')} value={form.region} onChange={(v) => set('region', v)} placeholder="eu-central-1" />
          <Text label={t('remote.bucket')} value={form.bucket} onChange={(v) => set('bucket', v)} />
          <Text label={t('remote.prefix')} value={form.prefix} onChange={(v) => set('prefix', v)} placeholder="zauberbuch" />
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={form.pathStyle} onChange={(e) => set('pathStyle', e.target.checked)} />
            {t('remote.pathStyle')}
          </label>
          <Text label={t('remote.accessKeyId')} value={form.accessKeyId} onChange={(v) => set('accessKeyId', v)} />
          <Text label={t('remote.secretAccessKey')} type="password" value={form.secretAccessKey} onChange={(v) => set('secretAccessKey', v)} hint={secretHint(form.hasSecret)} />
        </div>
      )}
      {form.type === 'folder' && <Text label={t('remote.folder')} value={form.folder} onChange={(v) => set('folder', v)} placeholder="/backup-nas" hint={t('remote.folderHint')} />}
      <label className="flex items-center gap-2 text-sm">
        {t('remote.keep')}
        <input type="number" className="input !w-24" min={1} max={365} value={form.keep} onChange={(e) => set('keep', Math.max(1, Math.min(365, Number(e.target.value) || 1)))} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void run('test')}>
          {busy === 'test' ? <Spinner className="h-4 w-4" /> : <PlugZap className="h-4 w-4" />}
          {t('remote.test')}
        </button>
        <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void run('save')}>
          {busy === 'save' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {t('common.save')}
        </button>
        {form.enabled && (
          <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void run('run')}>
            {busy === 'run' ? <Spinner className="h-4 w-4" /> : <CloudUpload className="h-4 w-4" />}
            {t('remote.runNow')}
          </button>
        )}
      </div>
      <div className="rounded-lg border border-parchment-300 bg-white/50 p-3 text-sm dark:border-night-700 dark:bg-night-900/40">
        <p>
          {t('remote.lastSuccess')}: <strong>{date(state.lastSuccessAt)}</strong>
          {state.lastFile && <span className="text-parchment-700 dark:text-parchment-400"> · {state.lastFile}</span>}
        </p>
        {state.lastError && (
          <p className="mt-1 text-red-700 dark:text-red-400">
            {t('remote.lastError')} ({date(state.lastErrorAt)}): {state.lastError}
          </p>
        )}
      </div>
    </section>
  );
}
