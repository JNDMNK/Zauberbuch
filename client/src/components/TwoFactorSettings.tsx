import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Download, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import type { TotpSetupDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Spinner } from './ui';

/** Konto → Zwei-Faktor-Anmeldung: einrichten (QR-Code), Wiederherstellungscodes, ausschalten */
export function TwoFactorSettings() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user, setUser } = useAuth();
  const [left, setLeft] = useState<number | null>(null);
  const [setup, setSetup] = useState<TotpSetupDto | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<'disable' | 'regenerate' | null>(null);
  const [busy, setBusy] = useState(false);
  const enabled = !!user?.twoFactorEnabled;
  useEffect(() => {
    if (enabled) api.twoFactorStatus().then((r) => setLeft(r.recoveryCodesLeft), () => undefined);
  }, [enabled, codes]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const reset = () => (setCode(''), setPassword(''), setMode(null));
  const download = () => {
    const blob = new Blob([`Zauberbuch – ${t('twoFactor.codesTitle')} (${user?.username})\n\n${codes!.join('\n')}\n`], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `zauberbuch-recovery-${user?.username}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="parchment space-y-3 p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <ShieldCheck className="h-5 w-5" />
        {t('twoFactor.title')}
      </h2>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('twoFactor.hint')}</p>

      {codes ? (
        <div className="space-y-2 rounded-lg border border-amber-500/60 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100">
          <p className="font-semibold">{t('twoFactor.codesTitle')}</p>
          <p className="text-sm">{t('twoFactor.codesHint')}</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-lg sm:grid-cols-5" aria-label={t('twoFactor.codesTitle')}>
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => void navigator.clipboard?.writeText(codes.join('\n')).then(() => toast.success(t('twoFactor.copied')))}>
              <Copy className="h-4 w-4" />
              {t('twoFactor.copy')}
            </button>
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={download}>
              <Download className="h-4 w-4" />
              {t('twoFactor.download')}
            </button>
            <button type="button" className="btn-primary !py-1 text-sm" onClick={() => setCodes(null)}>
              {t('twoFactor.saved')}
            </button>
          </div>
        </div>
      ) : enabled ? (
        <>
          <p className="font-semibold text-emerald-800 dark:text-emerald-300">
            {t('twoFactor.active')} {left !== null && <span className="font-normal text-parchment-700 dark:text-parchment-400">· {t('twoFactor.codesLeft', { count: left })}</span>}
          </p>
          {mode ? (
            <form
              className="flex max-w-md flex-col gap-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void run(async () => {
                  if (mode === 'disable') {
                    setUser((await api.twoFactorDisable(password, code.trim())).user);
                    toast.success(t('twoFactor.disabled'));
                  } else setCodes((await api.twoFactorRecoveryCodes(password)).recoveryCodes);
                  reset();
                });
              }}
            >
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('account.currentPassword')} aria-label={t('account.currentPassword')} autoFocus />
              {mode === 'disable' && <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('twoFactor.codeOrRecovery')} aria-label={t('twoFactor.codeOrRecovery')} />}
              <div className="flex gap-2">
                <button type="submit" className={mode === 'disable' ? 'btn-danger !py-1 text-sm' : 'btn-primary !py-1 text-sm'} disabled={busy || !password || (mode === 'disable' && code.trim().length < 6)}>
                  {busy && <Spinner className="h-4 w-4" />}
                  {t(mode === 'disable' ? 'twoFactor.disable' : 'twoFactor.regenerate')}
                </button>
                <button type="button" className="btn-secondary !py-1 text-sm" onClick={reset}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setMode('regenerate')}>
                <KeyRound className="h-4 w-4" />
                {t('twoFactor.regenerate')}
              </button>
              <button type="button" className="btn-ghost !py-1 text-sm text-red-700 dark:text-red-400" onClick={() => setMode('disable')}>
                <ShieldOff className="h-4 w-4" />
                {t('twoFactor.disable')}
              </button>
            </div>
          )}
        </>
      ) : setup ? (
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run(async () => {
              const r = await api.twoFactorEnable(code.trim());
              setUser(r.user);
              setCodes(r.recoveryCodes);
              setSetup(null);
              setCode('');
              toast.success(t('twoFactor.enabled'));
            });
          }}
        >
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>{t('twoFactor.step1')}</li>
            <li>{t('twoFactor.step2')}</li>
          </ol>
          <div className="flex flex-wrap items-center gap-4">
            <img src={setup.qr} alt={t('twoFactor.qr')} className="h-48 w-48 rounded-lg bg-white p-2" />
            <div className="min-w-0 text-sm">
              <p>{t('twoFactor.manual')}</p>
              <code className="block break-all rounded bg-parchment-200 px-2 py-1 font-mono dark:bg-night-900">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <input className="input !w-40 text-center font-mono text-lg tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" aria-label={t('twoFactor.code')} autoFocus />
            <button type="submit" className="btn-primary" disabled={busy || code.length !== 6}>
              {busy && <Spinner className="h-4 w-4" />}
              {t('twoFactor.confirm')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => (setSetup(null), setCode(''))}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(async () => setSetup(await api.twoFactorSetup()))}>
          {busy ? <Spinner className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {t('twoFactor.setup')}
        </button>
      )}
    </section>
  );
}
