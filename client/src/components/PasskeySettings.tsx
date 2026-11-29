import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Fingerprint, Pencil, Plus, Trash2 } from 'lucide-react';
import type { PasskeyDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from './ConfirmDialog';
import { Spinner } from './ui';

/** Konto → Passkeys: hinzufügen (Browser-Dialog), umbenennen, entfernen */
export function PasskeySettings() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<PasskeyDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<PasskeyDto | null>(null);
  const supported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;
  const load = useCallback(() => {
    api.passkeys().then((r) => setList(r.passkeys), () => setList([]));
  }, []);
  useEffect(load, [load]);

  const add = async () => {
    setBusy(true);
    try {
      const { startRegistration } = await import('@simplewebauthn/browser');
      const options = await api.passkeyRegisterOptions();
      const response = await startRegistration({ optionsJSON: options });
      const guess = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone/iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : /Windows/.test(navigator.userAgent) ? 'Windows' : '';
      await api.passkeyRegister(response, guess);
      toast.success(t('passkeys.added'));
      load();
    } catch (err) {
      if (err instanceof Error && /NotAllowedError|AbortError|cancel/i.test(`${err.name} ${err.message}`)) return;
      toast.error(err instanceof Error && err.name === 'InvalidStateError' ? t('passkeys.alreadyRegistered') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const rename = async (p: PasskeyDto) => {
    const name = window.prompt(t('passkeys.renamePrompt'), p.name)?.trim();
    if (!name || name === p.name) return;
    try {
      const r = await api.passkeyRename(p.id, name.slice(0, 60));
      setList((l) => l?.map((x) => (x.id === p.id ? r.passkey : x)) ?? null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { dateStyle: 'medium' });

  return (
    <section className="parchment space-y-3 p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Fingerprint className="h-5 w-5" />
        {t('passkeys.title')}
      </h2>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('passkeys.hint')}</p>
      {!supported ? (
        <p className="text-sm italic">{t('passkeys.unsupported')}</p>
      ) : list === null ? (
        <Spinner />
      ) : (
        <>
          {list.length > 0 && (
            <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
              {list.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Fingerprint className="h-4 w-4 shrink-0" />
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-xs text-parchment-700 dark:text-parchment-400">
                    {t('passkeys.created', { date: date(p.createdAt) })}
                    {p.lastUsedAt && ` · ${t('passkeys.lastUsed', { date: date(p.lastUsedAt) })}`}
                  </span>
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="btn-icon h-8 w-8" onClick={() => rename(p)} title={t('passkeys.rename')} aria-label={`${t('passkeys.rename')}: ${p.name}`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => setConfirm(p)} title={t('common.delete')} aria-label={`${t('common.delete')}: ${p.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void add()}>
            {busy ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {t('passkeys.add')}
          </button>
        </>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={t('passkeys.deleteTitle')}
        message={t('passkeys.deleteText', { name: confirm?.name ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.passkeyDelete(confirm.id);
            setList((l) => l?.filter((x) => x.id !== confirm.id) ?? null);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </section>
  );
}
