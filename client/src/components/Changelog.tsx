import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';
import type { ChangelogEntryDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { Alert } from './ui';

/** so viele Versionen sind ohne Aufklappen zu sehen */
const SHORT = 5;

/** Art der Änderung ergibt sich aus der Nummer: x.0.0 groß, x.y.0 Neuerung, sonst Korrektur */
const kindOf = (version: string) => (version.endsWith('.0.0') ? 'major' : version.endsWith('.0') ? 'minor' : 'patch');
const TONE = {
  major: 'bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-100',
  minor: 'bg-emerald-200 text-emerald-950 dark:bg-emerald-900 dark:text-emerald-100',
  patch: 'bg-parchment-300 text-parchment-900 dark:bg-night-700 dark:text-parchment-200',
};

/** Änderungsverlauf auf der Status-Seite; installed darf den Commit enthalten (2.11.0-abc1234) */
export function Changelog({ installed }: { installed: string }) {
  const { t, i18n } = useTranslation();
  const [entries, setEntries] = useState<ChangelogEntryDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    api.changelog().then((r) => setEntries(r.entries), setError);
  }, []);
  const current = installed.split('-')[0];
  const lang = i18n.language.startsWith('en') ? 'en' : 'de';

  return (
    <section className="parchment p-5" aria-labelledby="changelog-title">
      <h2 id="changelog-title" className="flex items-center gap-2 font-display text-lg font-bold">
        <History className="h-5 w-5" />
        {t('status.changelog.title')}
      </h2>
      <p className="mb-4 mt-1 text-sm text-parchment-700 dark:text-parchment-400">{t('status.changelog.hint')}</p>
      {error !== null && <Alert>{errorMessage(t, error)}</Alert>}
      {entries && (
        <>
          <ol className="divide-y divide-parchment-400/50 dark:divide-night-700">
            {(all ? entries : entries.slice(0, SHORT)).map((e) => {
              const kind = kindOf(e.version);
              return (
                <li key={e.version} className="grid gap-x-6 gap-y-1.5 py-3 first:pt-0 sm:grid-cols-[13rem_1fr]">
                  <div className="flex flex-wrap content-start items-center gap-x-2 gap-y-1">
                    <h3 className="font-display text-base font-bold">{e.version}</h3>
                    <span className={`badge ${TONE[kind]}`}>{t(`status.changelog.kind.${kind}`)}</span>
                    {e.version === current && <span className="badge bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink">{t('status.changelog.installed')}</span>}
                    <time dateTime={e.date} className="basis-full text-xs text-parchment-700 dark:text-parchment-400">
                      {new Date(`${e.date}T12:00:00`).toLocaleDateString(i18n.language, { dateStyle: 'medium' })}
                    </time>
                  </div>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm">
                    {e[lang].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
          {entries.length > SHORT && (
            <button type="button" className="btn-secondary mt-3" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t('status.changelog.showLess') : t('status.changelog.showAll', { count: entries.length })}
            </button>
          )}
        </>
      )}
    </section>
  );
}
