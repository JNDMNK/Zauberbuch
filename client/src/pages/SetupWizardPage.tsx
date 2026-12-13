import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Check, CircleDashed, KeyRound, Mail, PartyPopper, Plus, Save, Trash2, Users, Castle, Wand2 } from 'lucide-react';
import type { SetupStatusDto } from '@zauberbuch/shared';
import { api, type AdminUserDto } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { Alert, PageSpinner, Spinner } from '../components/ui';

type Row = { username: string; email: string; password: string; role: 'user' | 'dungeonmaster' };
const STEPS = ['welcome', 'password', 'players', 'story', 'extras'] as const;

/** Einrichtungs-Assistent: Passwort, Spieler, erste Geschichte, E-Mail und Sicherungen */
export function SetupWizardPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState<SetupStatusDto | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Passwort
  const [pw, setPw] = useState({ current: '', next: '', repeat: '' });
  // Spieler
  const [rows, setRows] = useState<Row[]>([{ username: '', email: '', password: '', role: 'user' }]);
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  // Geschichte
  const [storyName, setStoryName] = useState('');
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [storyId, setStoryId] = useState<string | null>(null);

  const refresh = () => api.setupStatus().then(setStatus, setError);
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (STEPS[step] === 'story') api.users().then((r) => (setUsers(r.users.filter((u) => u.role !== 'admin')), setMembers(new Set(r.users.filter((u) => u.role !== 'admin').map((u) => u.id)))), setError);
  }, [step]);

  if (error && !status) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!status) return <PageSpinner />;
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
  const next = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));
  const finish = () =>
    run(async () => {
      await api.setSetupDone(true);
      toast.success(t('setup.finished'));
      navigate(storyId ? `/board/${storyId}` : '/');
    });
  const tick = (ok: boolean, label: string) => (
    <li className="flex items-center gap-2">
      {ok ? <Check className="h-4 w-4 text-emerald-700" /> : <CircleDashed className="h-4 w-4 opacity-60" />}
      <span className={ok ? '' : 'text-parchment-700 dark:text-parchment-400'}>{label}</span>
    </li>
  );
  const s = STEPS[step];
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="setup-wizard">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold">
        <Wand2 className="h-7 w-7" />
        {t('setup.title')}
      </h1>
      <ol className="flex flex-wrap gap-1.5" aria-label={t('setup.steps')}>
        {STEPS.map((k, i) => (
          <li key={k}>
            <button type="button" onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined} className={`rounded-full border px-3 py-1 text-sm ${i === step ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-400 hover:bg-parchment-200 dark:border-night-600 dark:hover:bg-night-700'}`}>
              {i + 1}. {t(`setup.step.${k}`)}
            </button>
          </li>
        ))}
      </ol>
      <section className="parchment space-y-4 p-5">
        {s === 'welcome' && (
          <>
            <p>{t('setup.welcome')}</p>
            <ul className="space-y-1 text-sm">
              {tick(!status.initialPassword, t('setup.check.password'))}
              {tick(status.users > 0, t('setup.check.users', { count: status.users }))}
              {tick(status.stories > 0, t('setup.check.stories', { count: status.stories }))}
              {tick(status.mail, t('setup.check.mail'))}
              {tick(status.autoBackup, t('setup.check.backup'))}
            </ul>
          </>
        )}
        {s === 'password' &&
          (status.initialPassword ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (pw.next !== pw.repeat) return toast.error(t('setup.pwMismatch'));
                void run(async () => {
                  await api.changePassword(pw.current, pw.next);
                  setPw({ current: '', next: '', repeat: '' });
                  toast.success(t('setup.pwChanged'));
                  await refresh();
                  next();
                });
              }}
            >
              <p className="flex items-center gap-2 text-sm">
                <KeyRound className="h-4 w-4" />
                {t('setup.pwHint')}
              </p>
              <label className="block">
                <span className="label">{t('setup.pwCurrent')}</span>
                <input className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">{t('setup.pwNew')}</span>
                  <input className="input" type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
                </label>
                <label className="block">
                  <span className="label">{t('setup.pwRepeat')}</span>
                  <input className="input" type="password" autoComplete="new-password" minLength={8} value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} required />
                </label>
              </div>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                {t('setup.pwSave')}
              </button>
            </form>
          ) : (
            <p className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-700" />
              {t('setup.pwOk')}
            </p>
          ))}
        {s === 'players' && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const todo = rows.filter((r) => r.username.trim());
              if (!todo.length) return next();
              void run(async () => {
                const failed: Row[] = [];
                for (const r of todo) {
                  try {
                    const invite = !r.password && !!r.email && status.mail;
                    await api.createUser({ username: r.username.trim(), email: r.email.trim(), ...(r.password ? { password: r.password } : {}), role: r.role, invite });
                  } catch (err) {
                    failed.push(r);
                    toast.error(`${r.username}: ${errorMessage(t, err)}`);
                  }
                }
                await refresh();
                if (failed.length) setRows(failed);
                else (setRows([{ username: '', email: '', password: '', role: 'user' }]), toast.success(t('setup.playersCreated', { count: todo.length })), next());
              });
            }}
          >
            <p className="flex items-center gap-2 text-sm">
              <Users className="h-4 w-4" />
              {t(status.mail ? 'setup.playersHintMail' : 'setup.playersHint', { count: status.users })}
            </p>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto_auto]" data-testid="setup-player-row">
                <input className="input" placeholder={t('setup.username')} aria-label={t('setup.username')} value={r.username} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, username: e.target.value } : x)))} />
                <input className="input" type="email" placeholder={t('setup.email')} aria-label={t('setup.email')} value={r.email} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
                <input className="input" type="text" autoComplete="off" placeholder={t(status.mail ? 'setup.passwordOrInvite' : 'setup.password')} aria-label={t('setup.password')} value={r.password} minLength={8} required={!status.mail || !r.email} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, password: e.target.value } : x)))} />
                <select className="input !w-auto" aria-label={t('setup.role')} value={r.role} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, role: e.target.value as Row['role'] } : x)))}>
                  <option value="user">{t('role.user')}</option>
                  <option value="dungeonmaster">{t('role.dungeonmaster')}</option>
                </select>
                <button type="button" className="btn-icon text-red-700 dark:text-red-400" aria-label={t('common.delete')} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost" onClick={() => setRows([...rows, { username: '', email: '', password: '', role: 'user' }])}>
                <Plus className="h-4 w-4" />
                {t('setup.addRow')}
              </button>
              <button type="submit" className="btn-primary ml-auto" disabled={busy}>
                {busy ? <Spinner className="h-4 w-4" /> : <Users className="h-4 w-4" />}
                {rows.some((r) => r.username.trim()) ? t('setup.createPlayers') : t('setup.skip')}
              </button>
            </div>
          </form>
        )}
        {s === 'story' &&
          (storyId ? (
            <p className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-700" />
              {t('setup.storyCreated')}
            </p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!storyName.trim()) return next();
                void run(async () => {
                  const r = await api.createStory({ name: storyName.trim(), members: [...members].map((userId) => ({ userId, role: 'player' as const })) });
                  setStoryId(r.story.id);
                  await refresh();
                  next();
                });
              }}
            >
              <p className="flex items-center gap-2 text-sm">
                <Castle className="h-4 w-4" />
                {t('setup.storyHint')}
              </p>
              <label className="block">
                <span className="label">{t('setup.storyName')}</span>
                <input className="input" value={storyName} maxLength={100} placeholder={t('setup.storyPlaceholder')} onChange={(e) => setStoryName(e.target.value)} />
              </label>
              {users.length > 0 && (
                <fieldset>
                  <legend className="label">{t('setup.members')}</legend>
                  <div className="flex flex-wrap gap-3">
                    {users.map((u) => (
                      <label key={u.id} className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" checked={members.has(u.id)} onChange={(e) => setMembers((m) => (e.target.checked ? new Set([...m, u.id]) : new Set([...m].filter((x) => x !== u.id))))} />
                        {u.username}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? <Spinner className="h-4 w-4" /> : <Castle className="h-4 w-4" />}
                {storyName.trim() ? t('setup.createStory') : t('setup.skip')}
              </button>
            </form>
          ))}
        {s === 'extras' && (
          <div className="space-y-3 text-sm">
            <p>{t('setup.extrasHint')}</p>
            <ul className="space-y-2">
              <li className="flex flex-wrap items-center gap-2">
                {status.mail ? <Check className="h-4 w-4 text-emerald-700" /> : <Mail className="h-4 w-4 opacity-60" />}
                <span className="flex-1">{t(status.mail ? 'setup.mailOn' : 'setup.mailOff')}</span>
                <Link to="/admin/mail" className="btn-ghost !py-1">
                  {t('setup.configure')}
                </Link>
              </li>
              <li className="flex flex-wrap items-center gap-2">
                {status.autoBackup ? <Check className="h-4 w-4 text-emerald-700" /> : <CircleDashed className="h-4 w-4 opacity-60" />}
                <span className="flex-1">{t(status.autoBackup ? 'setup.backupOn' : 'setup.backupOff')}{status.remoteBackup ? ` · ${t('setup.remoteOn')}` : ''}</span>
                <Link to="/admin/import-export" className="btn-ghost !py-1">
                  {t('setup.configure')}
                </Link>
              </li>
              <li className="flex flex-wrap items-center gap-2">
                <Castle className="h-4 w-4 opacity-60" />
                <span className="flex-1">{t('setup.displayHint')}</span>
              </li>
            </ul>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void finish()}>
              <PartyPopper className="h-4 w-4" />
              {t('setup.finish')}
            </button>
          </div>
        )}
      </section>
      <div className="flex justify-between gap-2">
        <button type="button" className="btn-ghost" onClick={() => void run(async () => (await api.setSetupDone(true), navigate('/')))}>
          {t('setup.later')}
        </button>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" className="btn-secondary" onClick={() => setStep(step - 1)}>
              {t('setup.back')}
            </button>
          )}
          {step < STEPS.length - 1 && (s === 'welcome' || (s === 'password' && !status.initialPassword) || (s === 'story' && storyId)) && (
            <button type="button" className="btn-primary" onClick={next}>
              {t('setup.next')}
            </button>
          )}
          {s === 'password' && status.initialPassword && (
            <button type="button" className="btn-secondary" onClick={next}>
              {t('setup.skip')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
