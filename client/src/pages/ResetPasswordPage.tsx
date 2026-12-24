import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { Alert, Field, Spinner, TextInput } from '../components/ui';
import { AuthCard } from './LoginPage';

/** Neues Passwort mit dem Link aus der E-Mail setzen: „Passwort vergessen“ oder Einladung (danach direkt angemeldet) */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [info, setInfo] = useState<{ kind: 'reset' | 'invite'; username: string } | null>(null);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (token) api.resetInfo(token).then(setInfo, () => setInvalid(true));
  }, [token]);
  const invite = info ? info.kind === 'invite' : params.get('invite') === '1';
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = repeat !== '' && repeat !== password;
  const tooShort = password !== '' && password.length < 8;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || mismatch || tooShort) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.resetPassword(token, password);
      if (r?.user) {
        setUser(r.user);
        navigate('/start', { replace: true });
        return;
      }
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title={t(invite ? 'auth.invite.title' : 'auth.reset.title')}>
      {done ? (
        <div className="space-y-4">
          <Alert kind="success">{t('auth.reset.done')}</Alert>
          <Link to="/login" className="btn-primary w-full">
            {t('auth.reset.toLogin')}
          </Link>
        </div>
      ) : !token || invalid ? (
        <Alert>{t(invite ? 'auth.invite.invalid' : 'errors.reset_invalid')}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {info && <p className="text-sm">{t(invite ? 'auth.invite.welcome' : 'auth.reset.forUser', { name: info.username })}</p>}
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <Field label={t('auth.reset.password')} error={tooShort ? t('errors.password_too_short') : undefined}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={tooShort} autoFocus />}
          </Field>
          <Field label={t('auth.reset.repeat')} error={mismatch ? t('auth.reset.mismatch') : undefined}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} invalid={mismatch} />}
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={busy || !password || !repeat || mismatch || tooShort}>
            {busy && <Spinner className="h-4 w-4" />}
            {t(invite ? 'auth.invite.submit' : 'auth.reset.submit')}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
