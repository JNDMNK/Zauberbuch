import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionRecapDto, SessionRecapSessionDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { RECAP_SECTIONS, recapDraft, recapLootText, type RecapSection } from '../../lib/recapDraft';
import { Modal } from '../Modal';
import { Alert, Spinner } from '../ui';

const keyOf = (s: SessionRecapSessionDto) => (s.nightId ? `night:${s.nightId}` : `poll:${s.pollId}`);
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Sitzungsbericht: sammelt Teilnehmer, Kämpfe (mit EP), Quests, Beute und Würfe eines Spielabends
 * und gibt einen Beitragsentwurf zurück, der danach frei bearbeitet wird.
 */
export function SessionRecapDialog({ storyId, onClose, onDraft }: { storyId: string; onClose: () => void; onDraft: (d: { title: string; body: string }) => void }) {
  const { t, i18n } = useTranslation();
  const [sessions, setSessions] = useState<SessionRecapSessionDto[] | null>(null);
  const [source, setSource] = useState<string>(''); // Spielabend, Termin oder 'day'
  const [day, setDay] = useState(localDay(new Date()));
  const [recap, setRecap] = useState<SessionRecapDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sections, setSections] = useState<Set<RecapSection>>(new Set(RECAP_SECTIONS));

  useEffect(() => {
    api.recapSessions(storyId).then((r) => {
      setSessions(r.sessions);
      setSource(r.sessions[0] ? keyOf(r.sessions[0]) : 'day');
    }, setError);
  }, [storyId]);
  useEffect(() => {
    if (!source) return;
    setRecap(null);
    setError(null);
    let query: { nightId?: string; pollId?: string; from?: string; to?: string };
    if (source === 'day') {
      const start = new Date(`${day}T06:00:00`);
      query = { from: start.toISOString(), to: new Date(start.getTime() + 24 * 3600_000).toISOString() };
    } else {
      const [kind, id] = source.split(':');
      query = kind === 'night' ? { nightId: id } : { pollId: id };
    }
    api.recap(storyId, query).then((r) => setRecap(r.recap), setError);
  }, [storyId, source, day]);

  const session = sessions?.find((s) => keyOf(s) === source);
  const toggle = (s: RecapSection) => setSections((p) => (p.has(s) ? (p.delete(s), new Set(p)) : new Set(p.add(s))));

  const build = () => recap && onDraft(recapDraft(recap, session ?? { day }, t, i18n.language, sections));

  const count: Record<RecapSection, number> = {
    session: 1,
    participants: recap?.participants.length ?? 0,
    encounters: recap?.encounters.length ?? 0,
    quests: recap?.quests.length ?? 0,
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
                  <option key={keyOf(s)} value={keyOf(s)}>
                    {s.title || t('gameNight.name')} – {new Date(s.startsAt).toLocaleDateString(i18n.language)}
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
              {RECAP_SECTIONS.map((s) => (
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
              {recap.quests.map((q, i) => (
                <p key={i}>
                  ✔ {t('recap.questDone')}: {q.title}
                </p>
              ))}
              {recap.loot.map((l, i) => (
                <p key={i}>
                  💰 {recapLootText(l, t)}
                  {l.by && <span className="text-parchment-700 dark:text-parchment-400"> – {l.by}</span>}
                </p>
              ))}
              {recap.dice.total > 0 && <p>🎲 {t('recap.diceLine', { total: recap.dice.total, crits: recap.dice.crits, fumbles: recap.dice.fumbles })}</p>}
              {!recap.participants.length && !recap.encounters.length && !recap.quests.length && !recap.loot.length && !recap.dice.total && <p className="italic">{t('recap.nothing')}</p>}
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
