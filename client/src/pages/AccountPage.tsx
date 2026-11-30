import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Avatar, avatarFromFile } from '../components/Avatar';
import { PushSettings } from '../components/PushSettings';
import { TwoFactorSettings } from '../components/TwoFactorSettings';
import { SessionSettings } from '../components/SessionSettings';
import { PasskeySettings } from '../components/PasskeySettings';
import { useTranslation } from 'react-i18next';
import { LOCALES, changePasswordSchema } from '@zauberbuch/shared';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { errorMessage, fieldMessage } from '../lib/errors';
import { Alert, Field, Spinner, TextInput } from '../components/ui';

export function AccountPage() {
  const { t, i18n } = useTranslation();
  const { user, setUser, language, setLanguage } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  if (!user) return null;

  const saveAvatar = async (avatar: string | null) => {
    setAvatarBusy(true);
    try {
      setUser((await api.setAvatar(avatar)).user);
      toast.success(t(avatar ? 'account.avatarSaved' : 'account.avatarRemoved'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setAvatarBusy(false);
    }
  };
  const onAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await saveAvatar(await avatarFromFile(file));
    } catch {
      toast.error(t('sheet.imageError'));
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = changePasswordSchema.safeParse(form);
    const errs: Record<string, string> = parsed.success
      ? {}
      : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), fieldMessage(t, i.message) ?? i.message]));
    if (form.newPassword !== form.confirm) errs.confirm = t('auth.passwordMismatch');
    setErrors(errs);
    if (!parsed.success || Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await api.changePassword(parsed.data.currentPassword, parsed.data.newPassword);
      setUser(res.user);
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success(t('account.passwordChanged'));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold sm:text-3xl">{t('account.title')}</h1>

      <section className="parchment p-6">
        <h2 className="text-lg font-bold">{t('account.profile')}</h2>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Avatar src={user.avatarUrl} name={user.username} className="h-20 w-20 text-3xl" />
          <div className="space-y-2">
            <p className="label !mb-0">{t('account.avatar')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={avatarBusy}>
                {avatarBusy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
                {t(user.avatarUrl ? 'account.avatarChange' : 'account.avatarAdd')}
              </button>
              {user.avatarUrl && (
                <button type="button" className="btn-secondary text-red-700 dark:text-red-400" onClick={() => saveAvatar(null)} disabled={avatarBusy}>
                  <Trash2 className="h-4 w-4" />
                  {t('account.avatarRemove')}
                </button>
              )}
            </div>
            <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('account.avatarHint')}</p>
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={onAvatarFile} tabIndex={-1} aria-label={t('account.avatarAdd')} />
        </div>
        <dl className="mt-4 grid grid-cols-[auto,1fr] gap-x-6 gap-y-2">
          <dt className="label !mb-0 self-center">{t('auth.username')}</dt>
          <dd>{user.username}</dd>
          <dt className="label !mb-0 self-center">{t('auth.email')}</dt>
          <dd>
            <EmailEditor />
          </dd>
          <dt className="label !mb-0 self-center">{t('account.role')}</dt>
          <dd>{t(`role.${user.role}`)}</dd>
          <dt className="label !mb-0 self-center">{t('account.memberSince')}</dt>
          <dd>{new Date(user.createdAt).toLocaleDateString(i18n.language)}</dd>
        </dl>
        <div className="mt-6">
          <label className="label" htmlFor="lang">
            {t('nav.language')}
          </label>
          <select id="lang" className="input !w-auto" value={language} onChange={(e) => setLanguage(e.target.value as 'de' | 'en')}>
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {t(`langName.${l}`)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('account.languageHint')}</p>
        </div>
      </section>

      <PasskeySettings />

      <TwoFactorSettings />

      <PushSettings />

      <SessionSettings />

      <section className="parchment p-6">
        <h2 className="text-lg font-bold">{t('account.changePassword')}</h2>
        <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
          {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
          <Field label={t('account.currentPassword')} error={errors.currentPassword}>
            {(id) => <TextInput id={id} type="password" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} invalid={!!errors.currentPassword} />}
          </Field>
          <Field label={t('account.newPassword')} error={errors.newPassword}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} invalid={!!errors.newPassword} />}
          </Field>
          <Field label={t('auth.passwordConfirm')} error={errors.confirm}>
            {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} invalid={!!errors.confirm} />}
          </Field>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('account.changePassword')}
          </button>
        </form>
      </section>
    </div>
  );
}

/** Eigene E-Mail-Adresse ändern (für „Passwort vergessen“), mit aktuellem Passwort */
function EmailEditor() {
  const { t } = useTranslation();
  const { user, config, setUser } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  if (!open)
    return (
      <span className="flex flex-wrap items-center gap-2">
        {user.email ?? '–'}
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => (setEmail(user.email ?? ''), setPassword(''), setOpen(true))}>
          {t('account.emailChange')}
        </button>
        {!user.email && config?.mailEnabled && <span className="text-xs text-amber-800 dark:text-amber-300">{t('account.emailHint')}</span>}
      </span>
    );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setUser((await api.changeEmail(email.trim(), password)).user);
      toast.success(t('account.emailSaved'));
      setOpen(false);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="flex max-w-md flex-col gap-2">
      <input className="input" type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} aria-label={t('auth.email')} placeholder="name@example.com" autoFocus />
      <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label={t('account.currentPassword')} placeholder={t('account.currentPassword')} />
      <div className="flex gap-2">
        <button type="submit" className="btn-primary !py-1 text-sm" disabled={busy || !password}>
          {t('common.save')}
        </button>
        <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
