import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Mail, Save, Send } from 'lucide-react';
import { api, type MailSettingsDto } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Alert, PageSpinner, Spinner } from '../../components/ui';

/** Bekannte Anbieter: Server, Port, Verschlüsselung */
const PRESETS: { name: string; host: string; port: number; secure: boolean; hintKey?: string }[] = [
  { name: 'Gmail', host: 'smtp.gmail.com', port: 587, secure: false, hintKey: 'appPassword' },
  { name: 'GMX', host: 'mail.gmx.net', port: 587, secure: false, hintKey: 'enableSmtp' },
  { name: 'web.de', host: 'smtp.web.de', port: 587, secure: false, hintKey: 'enableSmtp' },
  { name: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false },
  { name: 'iCloud', host: 'smtp.mail.me.com', port: 587, secure: false, hintKey: 'appPassword' },
  { name: 'Strato', host: 'smtp.strato.de', port: 465, secure: true },
  { name: 'IONOS', host: 'smtp.ionos.de', port: 587, secure: false },
];

/**
 * Verwaltung → E-Mail: SMTP-Server für „Passwort vergessen“ (und Testmails). Gespeicherte Einstellungen gehen den
 * Umgebungsvariablen vor; das Passwort wird verschlüsselt gespeichert und nie wieder angezeigt.
 */
export function MailSettingsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState<MailSettingsDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [form, setForm] = useState({ host: '', port: '587', secure: false, user: '', pass: '', from: '', appUrl: '' });
  const [changePass, setChangePass] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const apply = (d: MailSettingsDto) => {
    setData(d);
    const s = d.settings;
    setForm({ host: s.host, port: String(s.port), secure: s.secure, user: s.user, pass: '', from: s.from, appUrl: s.appUrl });
    setChangePass(!s.hasPassword);
  };
  useEffect(() => {
    api.mailSettings().then(apply, setError);
  }, []);
  useEffect(() => setTo(user?.email ?? ''), [user?.email]);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy('save');
    try {
      apply(
        await api.saveMailSettings({
          host: form.host.trim(),
          port: Math.max(1, Math.min(65535, Number.parseInt(form.port, 10) || 587)),
          secure: form.secure,
          user: form.user.trim(),
          from: form.from.trim(),
          appUrl: form.appUrl.trim(),
          ...(changePass ? { pass: form.pass } : {}),
        }),
      );
      toast.success(t('mailSettings.saved'));
      return true;
    } catch (err) {
      toast.error(errorMessage(t, err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setTestError(null);
    // ungespeicherte Änderungen zuerst speichern
    if (dirty && !(await save())) return;
    setBusy('test');
    try {
      const r = await api.testMail(to.trim() || undefined);
      toast.success(t('mailSettings.testSent', { to: r.sent }));
    } catch (err) {
      setTestError(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!data) return <PageSpinner />;
  const s = data.settings;
  const dirty = form.host !== s.host || form.port !== String(s.port) || form.secure !== s.secure || form.user !== s.user || form.from !== s.from || form.appUrl !== s.appUrl || (changePass && (form.pass !== '' || s.hasPassword));
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="space-y-6">
      <section className="parchment space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex flex-1 items-center gap-2 text-xl font-bold">
            <Mail className="h-5 w-5" />
            {t('mailSettings.title')}
          </h2>
          <span className={`badge ${data.enabled ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200'}`}>{t(`mailSettings.source.${data.source}`)}</span>
        </div>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('mailSettings.hint')}</p>
        {data.source !== 'admin' && data.env.host && <Alert kind="info">{t('mailSettings.envActive', { host: data.env.host })}</Alert>}

        <div>
          <span className="label">{t('mailSettings.presets')}</span>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.name} type="button" className="btn-ghost !px-2.5 !py-1 text-sm" onClick={() => (set({ host: p.host, port: String(p.port), secure: p.secure }), setHint(p.hintKey ?? null))}>
                {p.name}
              </button>
            ))}
          </div>
          {hint && <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{t(`mailSettings.presetHint.${hint}`)}</p>}
        </div>

        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ms-host" className="label">
              {t('mailSettings.host')}
            </label>
            <input id="ms-host" className="input" value={form.host} maxLength={200} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.example.org" />
          </div>
          <div className="flex gap-3">
            <div className="w-28">
              <label htmlFor="ms-port" className="label">
                {t('mailSettings.port')}
              </label>
              <input id="ms-port" className="input text-center" inputMode="numeric" value={form.port} onChange={(e) => set({ port: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
            </div>
            <div className="flex-1">
              <label htmlFor="ms-secure" className="label">
                {t('mailSettings.security')}
              </label>
              <select id="ms-secure" className="input" value={form.secure ? 'tls' : 'starttls'} onChange={(e) => set({ secure: e.target.value === 'tls', port: e.target.value === 'tls' && form.port === '587' ? '465' : e.target.value === 'starttls' && form.port === '465' ? '587' : form.port })}>
                <option value="starttls">{t('mailSettings.starttls')}</option>
                <option value="tls">{t('mailSettings.tls')}</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="ms-user" className="label">
              {t('mailSettings.user')}
            </label>
            <input id="ms-user" className="input" value={form.user} maxLength={200} autoComplete="off" onChange={(e) => set({ user: e.target.value })} placeholder="name@example.org" />
          </div>
          <div>
            <label htmlFor="ms-pass" className="label">
              {t('mailSettings.password')}
            </label>
            {changePass ? (
              <input id="ms-pass" className="input" type="password" value={form.pass} maxLength={500} autoComplete="new-password" onChange={(e) => set({ pass: e.target.value })} placeholder={s.hasPassword ? t('mailSettings.passwordNew') : ''} />
            ) : (
              <div className="flex items-center gap-2">
                <span className="input flex-1 !bg-transparent text-parchment-700 dark:text-parchment-400">••••••••</span>
                <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setChangePass(true)}>
                  {t('mailSettings.passwordChange')}
                </button>
              </div>
            )}
            <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('mailSettings.passwordHint')}</p>
          </div>
          <div>
            <label htmlFor="ms-from" className="label">
              {t('mailSettings.from')}
            </label>
            <input id="ms-from" className="input" value={form.from} maxLength={200} onChange={(e) => set({ from: e.target.value })} placeholder={form.user || 'zauberbuch@example.org'} />
          </div>
          <div>
            <label htmlFor="ms-url" className="label">
              {t('mailSettings.appUrl')}
            </label>
            <input id="ms-url" className="input" value={form.appUrl} maxLength={300} onChange={(e) => set({ appUrl: e.target.value })} placeholder={data.env.appUrl || 'https://zauberbuch.example.duckdns.org'} />
            <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('mailSettings.appUrlHint', { current: window.location.origin })}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <button type="submit" className="btn-primary" disabled={busy !== null || !dirty}>
              {busy === 'save' ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {t('common.save')}
            </button>
            {!form.host.trim() && <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('mailSettings.emptyHost')}</span>}
          </div>
        </form>
      </section>

      <section className="parchment space-y-3 p-6">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <Send className="h-5 w-5" />
          {t('mailSettings.testTitle')}
        </h3>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1">
            <label htmlFor="ms-to" className="label">
              {t('mailSettings.testTo')}
            </label>
            <input id="ms-to" className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.org" />
          </div>
          <button type="button" className="btn-secondary" disabled={busy !== null || !form.host.trim() || !to.trim()} onClick={() => void test()}>
            {busy === 'test' ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {t('mailSettings.testSend')}
          </button>
        </div>
        {testError && <Alert>{t('mailSettings.testFailed', { error: testError })}</Alert>}
      </section>
    </div>
  );
}
