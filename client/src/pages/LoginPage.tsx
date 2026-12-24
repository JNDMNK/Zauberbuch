import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Fingerprint } from 'lucide-react';
import { loginSchema } from '@zauberbuch/shared';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, fieldMessage } from '../lib/errors';
import { api } from '../lib/api';
import { Alert, Field, Spinner, TextInput } from '../components/ui';

export function AuthCard({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto mt-6 max-w-md sm:mt-12">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src="/favicon.svg" alt="" className="h-20 w-20 drop-shadow" />
        <p className="mt-3 font-display text-3xl font-bold tracking-wider">Zauberbuch</p>
        {intro && <p className="mt-1 italic text-parchment-700 dark:text-parchment-400">{intro}</p>}
      </div>
      <div className="parchment p-6 sm:p-8">
        <h1 className="text-center text-2xl font-bold">{title}</h1>
        <div className="divider-ornament" aria-hidden>
          ✦
        </div>
        {children}
      </div>
    </div>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const { user, login, completeLogin, loginWithPasskey, config } = useAuth();
  const passkeysSupported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;
  const [forgot, setForgot] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/start';
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={from} replace />;
  if (forgot) return <ForgotPassword initial={identifier} onBack={() => setForgot(false)} />;

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticket || code.trim().length < 6) return;
    setBusy(true);
    setError(null);
    try {
      const u = await completeLogin(ticket, code.trim());
      toast.success(t('auth.welcome', { name: u.username }));
      navigate(from, { replace: true });
    } catch (err) {
      // abgelaufenes Ticket → zurück zum Passwort
      if (err instanceof Error && 'code' in err && (err as { code: string }).code === 'login_expired') setTicket(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  if (ticket)
    return (
      <AuthCard title={t('auth.twoFactor.title')}>
        <form onSubmit={submitCode} className="space-y-4" noValidate>
          <p className="text-sm">{t('auth.twoFactor.intro')}</p>
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <Field label={t('auth.twoFactor.code')}>
            {(id) => <TextInput id={id} inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} autoFocus className="text-center font-mono text-xl tracking-widest" />}
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={busy || code.trim().length < 6}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('auth.twoFactor.submit')}
          </button>
          <p className="text-center text-xs text-parchment-700 dark:text-parchment-400">{t('auth.twoFactor.recoveryHint')}</p>
          <button type="button" className="btn-ghost w-full" onClick={() => (setTicket(null), setError(null))}>
            {t('auth.forgot.back')}
          </button>
        </form>
      </AuthCard>
    );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const r = await login(parsed.data.identifier, parsed.data.password);
      if ('ticket' in r) {
        setTicket(r.ticket);
        setCode('');
        return;
      }
      toast.success(t('auth.welcome', { name: r.username }));
      navigate(from, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t('auth.loginTitle')} intro={t('auth.loginIntro')}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
        <Field label={t('auth.identifier')} error={fieldMessage(t, errors.identifier)}>
          {(id) => (
            <TextInput id={id} autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} invalid={!!errors.identifier} autoFocus />
          )}
        </Field>
        <Field label={t('auth.password')} error={fieldMessage(t, errors.password)}>
          {(id) => (
            <TextInput id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
          )}
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy && <Spinner className="h-4 w-4" />}
          {t('auth.loginSubmit')}
        </button>
        {passkeysSupported && (
          <button
            type="button"
            className="btn-secondary w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const u = await loginWithPasskey();
                toast.success(t('auth.welcome', { name: u.username }));
                navigate(from, { replace: true });
              } catch (err) {
                // abgebrochen → keine Fehlermeldung
                if (!(err instanceof Error && /NotAllowedError|AbortError|cancel/i.test(`${err.name} ${err.message}`))) setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Fingerprint className="h-4 w-4" />
            {t('passkeys.login')}
          </button>
        )}
        {config?.mailEnabled && (
          <p className="text-center text-sm">
            <button type="button" className="underline decoration-dotted underline-offset-2 hover:decoration-solid" onClick={() => setForgot(true)}>
              {t('auth.forgot.link')}
            </button>
          </p>
        )}
        <p className="text-center text-sm italic text-parchment-700 dark:text-parchment-400">{t('auth.noSelfRegistration')}</p>
      </form>
    </AuthCard>
  );
}

/** „Passwort vergessen“: Link per E-Mail anfordern (Antwort verrät nicht, ob es das Konto gibt) */
function ForgotPassword({ initial, onBack }: { initial: string; onBack: () => void }) {
  const { t } = useTranslation();
  const [identifier, setIdentifier] = useState(initial);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.forgotPassword(identifier.trim());
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title={t('auth.forgot.title')}>
      {sent ? (
        <div className="space-y-4">
          <Alert kind="success">{t('auth.forgot.sent')}</Alert>
          <button type="button" className="btn-secondary w-full" onClick={onBack}>
            {t('auth.forgot.back')}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <p className="text-sm">{t('auth.forgot.intro')}</p>
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <Field label={t('auth.identifier')}>{(id) => <TextInput id={id} autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus />}</Field>
          <button type="submit" className="btn-primary w-full" disabled={busy || !identifier.trim()}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('auth.forgot.submit')}
          </button>
          <button type="button" className="btn-ghost w-full" onClick={onBack}>
            {t('auth.forgot.back')}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
