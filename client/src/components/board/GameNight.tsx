import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCheck, PartyPopper, Square, Users } from 'lucide-react';
import type { GameNightDto, GameNightPrepareDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Markdown } from '../Markdown';
import { Modal } from '../Modal';
import { PrepCheck } from '../story/PrepCheck';
import { Alert, Spinner } from '../ui';

/** laufender Spielabend einer Geschichte; hält sich live aktuell */
export function useGameNight(storyId: string, enabled = true) {
  const [night, setNight] = useState<GameNightDto | null | undefined>(undefined);
  const load = useCallback(() => {
    if (enabled) api.gameNight(storyId).then((r) => setNight(r.night), () => undefined);
  }, [storyId, enabled]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'game_night' && e.storyId === storyId, load);
  return { night, setNight };
}

type Member = GameNightPrepareDto['members'][number];

function Attendance({ members, present, onChange }: { members: Member[]; present: Set<string>; onChange: (s: Set<string>) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="label">{t('gameNight.present', { count: present.size })}</legend>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {members.map((m) => (
          <label key={m.userId} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-parchment-400/60 px-3 py-2 dark:border-night-700">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={present.has(m.userId)}
              onChange={(e) => {
                const next = new Set(present);
                if (e.target.checked) next.add(m.userId);
                else next.delete(m.userId);
                onChange(next);
              }}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {m.username}
                {m.role === 'dm' && ` (${t('storyRole.dmShort')})`}
              </span>
              {m.characters.length > 0 && <span className="block truncate text-xs text-parchment-700 dark:text-parchment-400">{m.characters.join(', ')}</span>}
            </span>
            {m.rsvp && <span className="shrink-0 text-xs italic text-parchment-700 dark:text-parchment-400">{t(`series.status.${m.rsvp}`)}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function StartDialog({ storyId, onClose, onStarted }: { storyId: string; onClose: () => void; onStarted: (night: GameNightDto, planId: string | null) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [data, setData] = useState<GameNightPrepareDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [showRecap, setShowRecap] = useState(true);
  const [planId, setPlanId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.prepareGameNight(storyId).then((d) => {
      setData(d);
      setPresent(new Set(d.members.filter((m) => m.present).map((m) => m.userId)));
      // zuletzt bearbeiteter Ablauf mit offenen Schritten
      setPlanId((d.plans.find((p) => p.open > 0) ?? d.plans[0])?.id ?? '');
    }, setError);
  }, [storyId]);
  const start = async () => {
    setBusy(true);
    try {
      const r = await api.startGameNight(storyId, { title: data?.title ?? '', present: [...present], showRecap: showRecap && !!data?.recap, planId: planId || null });
      onStarted(r.night, r.plan?.id ?? null);
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('gameNight.start')}>
      {error ? (
        <Alert>{errorMessage(t, error)}</Alert>
      ) : !data ? (
        <Spinner />
      ) : (
        <div className="space-y-5">
          {data.title && <p className="text-sm">{t('gameNight.today', { title: data.title })}</p>}
          <Attendance members={data.members} present={present} onChange={setPresent} />
          <div className="space-y-2">
            <p className="label">{t('gameNight.recap')}</p>
            {data.recap ? (
              <>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={showRecap} onChange={(e) => setShowRecap(e.target.checked)} />
                  {t('gameNight.showRecap')}
                </label>
                <div className="max-h-40 overflow-auto rounded-md bg-parchment-100/70 p-3 text-sm dark:bg-night-900/50">
                  <p className="font-semibold">
                    {data.recap.title || t('gameNight.recap')} · {new Date(data.recap.date).toLocaleDateString(i18n.language)}
                  </p>
                  <Markdown>{data.recap.text}</Markdown>
                </div>
              </>
            ) : (
              <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('gameNight.noRecap')}</p>
            )}
          </div>
          <label className="block">
            <span className="label">{t('gameNight.plan')}</span>
            <select className="input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">{t('gameNight.noPlan')}</option>
              {data.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({t('gameNight.openSteps', { open: p.open, total: p.total })})
                </option>
              ))}
            </select>
          </label>
          <PrepCheck storyId={storyId} planId={planId || null} onNavigate={onClose} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void start()}>
              <PartyPopper className="h-4 w-4" />
              {t('gameNight.go')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function PresentDialog({ night, onClose, onSaved }: { night: GameNightDto; onClose: () => void; onSaved: (n: GameNightDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [present, setPresent] = useState(() => new Set(night.present.map((p) => p.userId)));
  useEffect(() => {
    api.prepareGameNight(night.storyId).then((d) => setMembers(d.members), (err) => toast.error(errorMessage(t, err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [night.storyId]);
  return (
    <Modal open onClose={onClose} title={t('gameNight.attendance')}>
      {!members ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          <Attendance members={members} present={present} onChange={setPresent} />
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={() => void api.updateGameNight(night.id, [...present]).then((r) => (onSaved(r.night), onClose()), (err) => toast.error(errorMessage(t, err)))}>
              <CheckCheck className="h-4 w-4" />
              {t('common.save')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Kopf der Infotafel (DM): Spielabend starten; solange er läuft, Beginn, Anwesende und Beenden */
export function GameNightBar({ storyId, onStarted, onEnded, className = 'mt-3' }: { storyId: string; className?: string; onStarted: (planId: string | null) => void; onEnded?: (n: GameNightDto) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { night, setNight } = useGameNight(storyId);
  const [dialog, setDialog] = useState<'start' | 'present' | null>(null);
  if (night === undefined) return null;
  return (
    <div className={className} data-testid="game-night">
      {night ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-700/50 bg-emerald-100/60 px-3 py-2 dark:bg-emerald-950/40">
          <p className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
            <strong>{night.title || t('gameNight.name')}</strong> · {t('gameNight.since', { time: new Date(night.startedAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) })}
          </p>
          <button type="button" className="btn-secondary !py-1" onClick={() => setDialog('present')} title={night.present.map((p) => p.username).join(', ')}>
            <Users className="h-4 w-4" />
            {t('gameNight.present', { count: night.present.length })}
          </button>
          <button
            type="button"
            className="btn-secondary !py-1"
            onClick={() => {
              if (!window.confirm(t('gameNight.endConfirm'))) return;
              void api.endGameNight(night.id).then((r) => (setNight(null), toast.success(t('gameNight.ended')), onEnded?.(r.night)), (err) => toast.error(errorMessage(t, err)));
            }}
          >
            <Square className="h-4 w-4" />
            {t('gameNight.end')}
          </button>
        </div>
      ) : (
        <button type="button" className="btn-primary" onClick={() => setDialog('start')}>
          <PartyPopper className="h-4 w-4" />
          {t('gameNight.start')}
        </button>
      )}
      {dialog === 'start' && (
        <StartDialog
          storyId={storyId}
          onClose={() => setDialog(null)}
          onStarted={(n, planId) => {
            setDialog(null);
            setNight(n);
            toast.success(t('gameNight.started'));
            onStarted(planId);
          }}
        />
      )}
      {dialog === 'present' && night && <PresentDialog night={night} onClose={() => setDialog(null)} onSaved={setNight} />}
    </div>
  );
}
