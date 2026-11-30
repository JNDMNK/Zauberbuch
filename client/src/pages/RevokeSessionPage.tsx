import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogOut } from 'lucide-react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { Alert, Spinner } from '../components/ui';
import { AuthCard } from './LoginPage';

/** Link aus der E-Mail „Neue Anmeldung“: genau dieses fremde Gerät abmelden (ohne Anmeldung) */
export function RevokeSessionPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'gone'>('idle');
  const [error, setError] = useState<unknown>(null);
  const revoke = async () => {
    setState('busy');
    setError(null);
    try {
      const r = await api.revokeSessionLink(token);
      setState(r.ended ? 'done' : 'gone');
    } catch (err) {
      setError(err);
      setState('idle');
    }
  };
  return (
    <AuthCard title={t('revoke.title')}>
      {!token ? (
        <Alert>{t('errors.revoke_invalid')}</Alert>
      ) : state === 'done' || state === 'gone' ? (
        <div className="space-y-4">
          <Alert kind="success">{t(state === 'done' ? 'revoke.done' : 'revoke.gone')}</Alert>
          <p className="text-sm">{t('revoke.next')}</p>
          <Link to="/login" className="btn-primary w-full">
            {t('revoke.toLogin')}
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <p className="text-sm">{t('revoke.text')}</p>
          <button type="button" className="btn-primary w-full" onClick={() => void revoke()} disabled={state === 'busy'}>
            {state === 'busy' ? <Spinner className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
            {t('revoke.button')}
          </button>
        </div>
      )}
    </AuthCard>
  );
}
