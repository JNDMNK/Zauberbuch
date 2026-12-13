import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionRecapDto, SessionRecapSessionDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Modal } from '../Modal';
import { Alert, Spinner } from '../ui';

type Section = 'session' | 'participants' | 'encounters' | 'loot' | 'dice';

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Sitzungsbericht: sammelt Termin, Teilnehmer, Kämpfe (mit EP), Beute und Würfe eines Spielabends
 * und gibt einen Beitragsentwurf zurück, der danach frei bearbeitet wird.
 */
export function SessionRecapDialog({ storyId, onClose, onDraft }: { storyId: string; onClose: () => void; onDraft: (d: { title: string; body: string }) => void }) {
  const { t, i18n } = useTranslation();
  const [sessions, setSessions] = useState<SessionRecapSessionDto[] | null>(null);
  const [source, setSource] = useState<string>(''); // pollId oder 'day'
  const [day, setDay] = useState(localDay(new Date()));
  const [recap, setRecap] = useState<SessionRecapDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sections, setSections] = useState<Set<Section>>(new Set(['session', 'participants', 'encounters', 'loot', 'dice']));

  useEffect(() => {
    api.recapSessions(storyId).then((r) => {
      setSessions(r.sessions);
      setSource(r.sessions[0]?.pollId ?? 'day');
    }, setError);
  }, [storyId]);
  useEffect(() => {
    if (!source) return;
    setRecap(null);
    setError(null);
    let query: { pollId?: string; from?: string; to?: string };
    if (source === 'day') {
      const start = new Date(`${day}T06:00:00`);
      query = { from: start.toISOString(), to: new Date(start.getTime() + 24 * 3600_000).toISOString() };
    } else query = { pollId: source };
    api.recap(storyId, query).then((r) => setRecap(r.recap), setError);
  }, [storyId, source, day]);

  const session = sessions?.find((s) => s.pollId === source);
  const dateLabel = (iso: string) => new Date(iso).toLocaleString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dayLabel = new Date(`${day}T12:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const lootText = (l: SessionRecapDto['loot'][number]) =>
    l.kind === 'coins'
      ? Object.entries(l.coins ?? {})
          .map(([k, v]) => `${v} ${t(`party.coinShort.${k}`)}`)
          .join(', ') + (l.text ? ` (${l.text})` : '')
      : l.text;
  const toggle = (s: Section) => setSections((p) => (p.has(s) ? (p.delete(s), new Set(p)) : new Set(p.add(s))));

  const build = () => {
    if (!recap) return;
    const L: string[] = [`## ${t('recap.md.story')}`, '', t('recap.md.storyPlaceholder'), ''];
    if (sections.has('session')) L.push(`## ${t('recap.md.session')}`, '', session ? `**${session.title}** – ${dateLabel(session.startsAt)}` : dayLabel, '');
    if (sections.has('participants') && recap.participants.length) L.push(`## ${t('recap.md.participants')}`, '', recap.participants.join(', '), '');
    if (sections.has('encounters') && recap.encounters.length) {
      L.push(`## ${t('recap.md.encounters')}`, '');
      for (const e of recap.encounters) {
        const parts = [t('recap.rounds', { count: e.rounds })];
        if (e.defeated.length) parts.push(`${t('recap.defeated')}: ${e.defeated.join(', ')}`);
        if (e.xp.length) parts.push(`${t('recap.xp')}: ${e.xp.map((x) => `${x.name} ${x.xp.toLocaleString(i18n.language)}`).join(', ')}`);
        L.push(`- [${e.name}](/combat/${e.id}) – ${parts.join(' · ')}`);
      }
      L.push('');
    }
    if (sections.has('loot') && recap.loot.length) {
      L.push(`## ${t('recap.md.loot')}`, '');
      for (const l of recap.loot) L.push(`- ${lootText(l)}${l.by ? ` – ${l.by}` : ''}`);
      L.push('');
    }
    if (sections.has('dice') && recap.dice.total) L.push(`## ${t('recap.md.dice')}`, '', t('recap.diceLine', { total: recap.dice.total, crits: recap.dice.crits, fumbles: recap.dice.fumbles }), '');
    onDraft({ title: t('recap.md.title', { date: session ? new Date(session.startsAt).toLocaleDateString(i18n.language) : new Date(`${day}T12:00:00`).toLocaleDateString(i18n.language) }), body: L.join('\n').trim() + '\n' });
  };

  const count: Record<Section, number> = {
    session: 1,
    participants: recap?.participants.length ?? 0,
    encounters: recap?.encounters.length ?? 0,
    loot: recap?.loot.length ?? 0,
    dice: recap?.dice.total ?? 0,
  };
  return (
    <Modal open onClose={onClose} title={t('recap.title')} size="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('recap.hint')}</p>
        {sessions === null && !error ? (
          <Spinner />
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1">
              <span className="label">{t('recap.source')}</span>
              <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                {sessions?.map((s) => (
                  <option key={s.pollId} value={s.pollId}>
                    {s.title} – {new Date(s.startsAt).toLocaleDateString(i18n.language)}
                  </option>
                ))}
                <option value="day">{t('recap.otherDay')}</option>
              </select>
            </label>
            {source === 'day' && (
              <label>
                <span className="label">{t('recap.day')}</span>
                <input type="date" className="input" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
              </label>
            )}
          </div>
        )}
        {error ? <Alert>{errorMessage(t, error)}</Alert> : null}
        {source && !recap && !error && <Spinner />}
        {recap && (
          <div className="space-y-3">
            <fieldset className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <legend className="label">{t('recap.include')}</legend>
              {(['session', 'participants', 'encounters', 'loot', 'dice'] as const).map((s) => (
                <label key={s} className={`flex items-center gap-2 text-sm ${count[s] ? '' : 'opacity-50'}`}>
                  <input type="checkbox" checked={sections.has(s) && count[s] > 0} disabled={!count[s]} onChange={() => toggle(s)} />
                  {t(`recap.sections.${s}`)}
                  {s !== 'session' && <span className="text-xs text-parchment-700 dark:text-parchment-400">({count[s]})</span>}
                </label>
              ))}
            </fieldset>
            <div className="parchment max-h-64 space-y-2 overflow-auto p-3 text-sm">
              {recap.participants.length > 0 && (
                <p>
                  <strong>{t('recap.md.participants')}:</strong> {recap.participants.join(', ')}
                </p>
              )}
              {recap.encounters.map((e) => (
                <p key={e.id}>
                  <strong>{e.name}</strong> – {t('recap.rounds', { count: e.rounds })}
                  {e.defeated.length > 0 && ` · ${t('recap.defeated')}: ${e.defeated.join(', ')}`}
                  {e.xp.length > 0 && ` · ${t('recap.xp')}: ${e.xp.map((x) => `${x.name} ${x.xp}`).join(', ')}`}
                </p>
              ))}
              {recap.loot.map((l, i) => (
                <p key={i}>
                  💰 {lootText(l)}
                  {l.by && <span className="text-parchment-700 dark:text-parchment-400"> – {l.by}</span>}
                </p>
              ))}
              {recap.dice.total > 0 && <p>🎲 {t('recap.diceLine', { total: recap.dice.total, crits: recap.dice.crits, fumbles: recap.dice.fumbles })}</p>}
              {!recap.participants.length && !recap.encounters.length && !recap.loot.length && !recap.dice.total && <p className="italic">{t('recap.nothing')}</p>}
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={!recap} onClick={build}>
            {t('recap.create')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
