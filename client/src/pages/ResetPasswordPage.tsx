import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { Alert, Field, Spinner, TextInput } from '../components/ui';
import { AuthCard } from './LoginPage';

/** Neues Passwort mit dem Link aus der E-Mail „Passwort vergessen“ setzen */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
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
      await api.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title={t('auth.reset.title')}>
      {done ? (
        <div className="space-y-4">
          <Alert kind="success">{t('auth.reset.done')}</Alert>
          <Link to="/login" className="btn-primary w-full">
            {t('auth.reset.toLogin')}
          </Link>
        </div>
      ) : !token ? (
        <Alert>{t('errors.reset_invalid')}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <Field label={t('auth.reset.password')} error={tooShort ? t('errors.password_too_short') : undefined}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={tooShort} autoFocus />}
          </Field>
          <Field label={t('auth.reset.repeat')} error={mismatch ? t('auth.reset.mismatch') : undefined}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} invalid={mismatch} />}
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={busy || !password || !repeat || mismatch || tooShort}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('auth.reset.submit')}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
