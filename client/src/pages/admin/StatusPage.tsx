import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Archive, Bell, CheckCircle2, Database, HardDrive, Mail, RefreshCw, Server, Users } from 'lucide-react';
import type { ServerStatusDto } from '@zauberbuch/shared';
import { Changelog } from '../../components/Changelog';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Alert, PageSpinner } from '../../components/ui';

export const formatBytes = (n: number, lang: string) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) ((v /= 1024), i++);
  return `${v.toLocaleString(lang, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
};

function Card({ icon, title, children, tone }: { icon: ReactNode; title: string; children: ReactNode; tone?: 'ok' | 'warn' }) {
  return (
    <section className="parchment p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold">
        {icon}
        <span className="flex-1">{title}</span>
        {tone === 'ok' && <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />}
        {tone === 'warn' && <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-400" />}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">{children}</dl>
    </section>
  );
}
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-parchment-700 dark:text-parchment-400">{label}</dt>
    <dd className="min-w-0 break-words font-semibold">{children}</dd>
  </>
);

/** Verwaltung → Status: Speicher, Datenbank, Sicherungen, Mail/Push, Version */
export function StatusPage() {
  const { t, i18n } = useTranslation();
  const [s, setS] = useState<ServerStatusDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    setLoading(true);
    api.serverStatus().then((r) => (setS(r.status), setError(null)), setError).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!s) return <PageSpinner />;
  const lang = i18n.language;
  const bytes = (n: number) => formatBytes(n, lang);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }) : t('status.never'));
  const uptime = () => {
    const d = Math.floor(s.uptimeSec / 86400);
    const h = Math.floor((s.uptimeSec % 86400) / 3600);
    const m = Math.floor((s.uptimeSec % 3600) / 60);
    return d ? t('status.uptimeDays', { d, h }) : t('status.uptimeHours', { h, m });
  };
  const has = (k: string) => s.warnings.some((w) => w.key === k);
  const diskUsed = s.disk ? 1 - s.disk.free / s.disk.total : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t('status.hint')}</p>
        <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {t('status.refresh')}
        </button>
      </div>
      {s.warnings.length === 0 ? (
        <Alert kind="success">{t('status.allGood')}</Alert>
      ) : (
        <div className="space-y-2" role="list" aria-label={t('status.warningsTitle')}>
          {s.warnings.map((w) => (
            <div key={w.key} role="listitem" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t(`status.warnings.${w.key}`, w.values)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        <Card icon={<Server className="h-5 w-5" />} title={t('status.server')}>
          <Row label={t('status.version')}>{s.version}</Row>
          <Row label="Node.js">{s.node}</Row>
          <Row label={t('status.uptime')}>{uptime()}</Row>
          <Row label={t('status.startedAt')}>{date(s.startedAt)}</Row>
          <Row label={t('status.memory')}>{s.memoryMb} MB</Row>
          <Row label={t('status.appUrl')}>{s.appUrl || <span className="text-amber-700 dark:text-amber-400">{t('status.notSet')}</span>}</Row>
        </Card>
        <Card icon={<HardDrive className="h-5 w-5" />} title={t('status.storage')} tone={has('diskLow') ? 'warn' : 'ok'}>
          {s.disk ? (
            <>
              <Row label={t('status.diskFree')}>
                {bytes(s.disk.free)} / {bytes(s.disk.total)}
              </Row>
              <dd className="col-span-2 mb-1">
                <div className="h-2 overflow-hidden rounded-full bg-parchment-300 dark:bg-night-700" role="progressbar" aria-valuenow={Math.round(diskUsed * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t('status.diskUsed')}>
                  <div className={`h-full ${diskUsed > 0.9 ? 'bg-red-600' : diskUsed > 0.75 ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${Math.round(diskUsed * 100)}%` }} />
                </div>
              </dd>
            </>
          ) : (
            <Row label={t('status.diskFree')}>–</Row>
          )}
          <Row label={t('status.dataDir')}>{s.disk?.path ?? '–'}</Row>
          <Row label={t('status.uploads')}>{bytes(s.dataSize.uploads)}</Row>
          <Row label={t('status.backupsSize')}>{bytes(s.dataSize.backups)}</Row>
          <Row label={t('status.logs')}>{bytes(s.dataSize.logs)}</Row>
        </Card>
        <Card icon={<Database className="h-5 w-5" />} title={t('status.database')} tone="ok">
          <Row label={t('status.dbSize')}>{bytes(s.database.size)}</Row>
          <Row label={t('status.users')}>{s.counts.users}</Row>
          <Row label={t('status.stories')}>{s.counts.stories}</Row>
          <Row label={t('status.characters')}>{s.counts.characters}</Row>
          <Row label={t('status.spells')}>{s.counts.spells}</Row>
        </Card>
        <Card icon={<Archive className="h-5 w-5" />} title={t('status.backups')} tone={has('backupsOff') || has('backupOld') || has('backupFailed') || has('remoteFailed') ? 'warn' : 'ok'}>
          <Row label={t('status.autoBackup')}>{s.backups.enabled ? t('status.everyHours', { count: s.backups.intervalHours, keep: s.backups.keep }) : t('status.off')}</Row>
          <Row label={t('status.lastAuto')}>{date(s.backups.lastAuto)}</Row>
          <Row label={t('status.lastAny')}>{date(s.backups.lastAny)}</Row>
          <Row label={t('status.backupCount')}>{s.backups.count}</Row>
          {s.backups.lastError && <Row label={t('status.lastError')}>{`${s.backups.lastError} (${date(s.backups.lastErrorAt)})`}</Row>}
          <Row label={t('status.remote')}>{s.remote.enabled ? `${t(`remote.types.${s.remote.type}`)} · ${date(s.remote.lastSuccessAt)}` : t('status.off')}</Row>
          <dd className="col-span-2 mt-1">
            <Link to="/admin/import-export" className="text-sm underline">
              {t('status.toBackups')}
            </Link>
          </dd>
        </Card>
        <Card icon={<Mail className="h-5 w-5" />} title={t('status.mailPush')} tone={s.mail.enabled && s.push.enabled ? 'ok' : 'warn'}>
          <Row label={t('status.mail')}>{s.mail.enabled ? t(`status.mailSource.${s.mail.source}`) : t('status.off')}</Row>
          <Row label={t('status.push')}>{s.push.enabled ? t('status.on') : t('status.off')}</Row>
          <Row label={t('status.pushDevices')}>{s.push.subscriptions}</Row>
          <dd className="col-span-2 mt-1">
            <Link to="/admin/mail" className="text-sm underline">
              {t('status.toMail')}
            </Link>
          </dd>
        </Card>
        <Card icon={<Users className="h-5 w-5" />} title={t('status.activity')}>
          <Row label={t('status.sessions')}>{s.counts.sessions}</Row>
          <Row label={t('status.live')}>{s.counts.live}</Row>
          <dd className="col-span-2 mt-1 flex items-center gap-1 text-xs text-parchment-700 dark:text-parchment-400">
            <Bell className="h-3.5 w-3.5" />
            {t('status.liveHint')}
          </dd>
        </Card>
      </div>
      <Changelog installed={s.version} />
    </div>
  );
}
