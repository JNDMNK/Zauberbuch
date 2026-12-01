import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Maximize, Minimize, Skull } from 'lucide-react';
import { compareByInitiative, type CombatantDto, type DisplayDto } from '@zauberbuch/shared';
import { emitLiveEvent, type LiveEvent } from '../hooks/useLiveEvents';
import { useAuth } from '../context/AuthContext';
import { MapViewer, type TokenCombatInfo } from '../components/maps/MapViewer';
import { CorkBoard, QuestNote, noteTilt } from '../components/quests/QuestBits';

/**
 * Tisch-Anzeige (TV am Spieltisch): ohne Anmeldung über den geheimen Link. Zeigt, was der DM dorthin schickt, und
 * aktualisiert sich live (eigene Verbindung, nach Abbrüchen automatisch neu; zusätzlich jede Minute).
 */
export function DisplayPage() {
  const { token = '' } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<DisplayDto | null>(null);
  const [gone, setGone] = useState(false);
  const base = `/api/display/t/${encodeURIComponent(token)}`;
  // Ist im selben Browser jemand angemeldet (z. B. zweites Fenster des DMs), kommen Pings schon über dessen Verbindung
  const { user } = useAuth();
  const viaSession = useRef(false);
  viaSession.current = !!user;

  const load = useCallback(async () => {
    try {
      const r = await fetch(base, { credentials: 'omit', cache: 'no-store' });
      if (r.status === 404) return setGone(true);
      if (!r.ok) return;
      setGone(false);
      setData((await r.json()) as DisplayDto);
    } catch {
      /* offline – nächster Versuch über die Live-Verbindung oder den Minuten-Abruf */
    }
  }, [base]);

  // Live-Verbindung: Signale laden nach; Pings gehen direkt an die Karte
  const timer = useRef<number | null>(null);
  useEffect(() => {
    void load();
    const soon = () => {
      if (timer.current !== null) return;
      timer.current = window.setTimeout(() => ((timer.current = null), void load()), 250);
    };
    let es: EventSource | null = null;
    let retry: number | null = null;
    let ready = false;
    const open = () => {
      es = new EventSource(`${base}/events`);
      es.addEventListener('ready', () => (ready ? soon() : (ready = true)));
      es.addEventListener('change', (m) => {
        try {
          const e = JSON.parse((m as MessageEvent<string>).data) as LiveEvent;
          if (e.type === 'map_ping') {
            if (!viaSession.current) emitLiveEvent(e);
          } else soon();
        } catch {
          /* ignorieren */
        }
      });
      es.onerror = () => {
        if (es?.readyState !== EventSource.CLOSED) return;
        es.close();
        retry = window.setTimeout(() => ((retry = null), open(), soon()), 10_000);
      };
    };
    open();
    const poll = window.setInterval(() => void load(), 60_000);
    return () => {
      es?.close();
      if (retry !== null) window.clearTimeout(retry);
      window.clearInterval(poll);
    };
  }, [base, load]);

  // Bildschirm wach halten (wo der Browser es kann)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const request = () => {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wl?.request('screen').then((l) => (lock = l), () => undefined);
    };
    request();
    const onVis = () => document.visibilityState === 'visible' && request();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // Titel und Mauszeiger: nach 3 s ohne Bewegung ausblenden
  const [idleMouse, setIdleMouse] = useState(false);
  useEffect(() => {
    let h = window.setTimeout(() => setIdleMouse(true), 3000);
    const move = () => {
      setIdleMouse(false);
      window.clearTimeout(h);
      h = window.setTimeout(() => setIdleMouse(true), 3000);
    };
    window.addEventListener('pointermove', move);
    return () => (window.removeEventListener('pointermove', move), window.clearTimeout(h));
  }, []);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  useEffect(() => {
    document.title = data ? `${data.storyName} · ${t('display.title')}` : t('display.title');
  }, [data, t]);

  const enc = data?.state.kind === 'combat' ? data.encounter : null;
  const combatInfo = useMemo(() => {
    const out: Record<string, TokenCombatInfo> = {};
    for (const c of enc?.combatants ?? []) out[c.id] = { active: c.id === enc?.turnCombatantId, status: c.status, hpPct: hpPct(c), conditions: c.conditions.map((x) => t(`combat.conditions.${x}`)), conditionKeys: c.conditions, speed: c.speed };
    return out;
  }, [enc, t]);

  const heading = !data ? '' : data.state.kind === 'map' ? data.map?.name : data.state.kind === 'combat' ? enc && `${enc.name} · ${t('display.round', { n: enc.round })}` : data.state.kind === 'handout' ? data.handout?.title : '';

  return (
    <div className={`fixed inset-0 flex flex-col bg-[#0b0806] text-parchment-50 ${idleMouse ? 'cursor-none' : ''}`} data-testid="display">
      {gone ? (
        <div className="m-auto max-w-lg p-6 text-center">
          <p className="font-display text-3xl font-bold">{t('display.goneTitle')}</p>
          <p className="mt-3 text-parchment-300">{t('display.gone')}</p>
        </div>
      ) : !data ? null : (
        <>
          {heading && (
            <header className="flex h-12 shrink-0 items-center justify-between gap-4 px-4">
              <p className="truncate font-display text-xl font-bold tracking-wide">{heading}</p>
              <p className="truncate text-sm text-parchment-400">{data.storyName}</p>
            </header>
          )}
          <main className="min-h-0 flex-1 px-3 pb-3">
            {data.state.kind === 'map' && data.map && <MapViewer key={data.map.id} map={data.map} manage={false} display fitHeight={heading ? 'calc(100vh - 3.75rem)' : 'calc(100vh - 0.75rem)'} />}
            {data.state.kind === 'combat' && enc && (
              <div className={`flex h-full gap-4 ${data.map ? '' : 'items-center justify-center'}`}>
                {data.map && (
                  <div className="min-w-0 flex-1">
                    <MapViewer key={data.map.id} map={data.map} manage={false} display combat={combatInfo} fitHeight="calc(100vh - 3.75rem)" />
                  </div>
                )}
                <InitiativeList list={enc.combatants} activeId={enc.turnCombatantId} large={!data.map} />
              </div>
            )}
            {data.state.kind === 'handout' && data.handout && (
              <div className="flex h-full flex-col items-center justify-center gap-4 overflow-auto">
                {data.handout.imageUrl && <img src={data.handout.imageUrl} alt={data.handout.title} className="max-h-[calc(100vh-8rem)] max-w-full rounded object-contain shadow-2xl" />}
                {data.handout.body.trim() && <p className="max-w-4xl whitespace-pre-wrap text-center text-2xl leading-relaxed text-parchment-100">{data.handout.body}</p>}
              </div>
            )}
            {data.state.kind === 'board' && data.board && (
              <div className="mx-auto h-full max-w-[1800px] overflow-auto">
                <CorkBoard board={data.board} large>
                  {data.board.quests.length === 0 ? (
                    <li className="col-span-full rounded bg-[#f6ecd2]/80 p-6 text-center text-2xl italic text-ink">{t('display.boardEmpty')}</li>
                  ) : (
                    data.board.quests.map((q) => <QuestNote key={q.id} quest={q} rotate={noteTilt(q.id)} large />)
                  )}
                </CorkBoard>
              </div>
            )}
            {(data.state.kind === 'idle' || (!heading && data.state.kind !== 'map' && !(data.state.kind === 'board' && data.board))) && (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="font-display text-6xl font-bold tracking-wide">{data.storyName}</p>
                <p className="mt-4 text-lg text-parchment-400">{t('display.idle')}</p>
              </div>
            )}
          </main>
        </>
      )}
      <button
        type="button"
        className={`fixed bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm transition-opacity hover:bg-white/20 ${idleMouse ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}
      >
        {full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        {full ? t('display.exitFullscreen') : t('display.fullscreen')}
      </button>
    </div>
  );
}

const hpPct = (c: CombatantDto) => (c.hpCurrent !== null && c.hpMax ? Math.max(0, Math.min(100, Math.round((c.hpCurrent / c.hpMax) * 100))) : null);
const STATUS_W: Record<CombatantDto['status'], number> = { unharmed: 100, injured: 70, bloodied: 35, down: 0 };
const STATUS_CLS: Record<CombatantDto['status'], string> = { unharmed: 'bg-emerald-500', injured: 'bg-amber-400', bloodied: 'bg-red-500', down: 'bg-neutral-600' };

function InitiativeList({ list, activeId, large }: { list: CombatantDto[]; activeId: string | null; large: boolean }) {
  const { t } = useTranslation();
  const sorted = [...list].sort(compareByInitiative);
  return (
    <ol className={`flex shrink-0 flex-col gap-2 overflow-y-auto ${large ? 'w-full max-w-2xl text-2xl' : 'w-72 text-lg'}`} aria-label={t('display.initiative')}>
      {sorted.map((c) => {
        const active = c.id === activeId;
        const down = c.status === 'down';
        return (
          <li key={c.id} className={`rounded-lg border-2 px-3 py-2 ${active ? 'border-red-500 bg-red-900/40 shadow-[0_0_24px_rgba(239,68,68,0.45)]' : 'border-white/10 bg-white/5'} ${down ? 'opacity-50' : ''}`} aria-current={active ? 'true' : undefined}>
            <div className="flex items-center gap-3">
              <span className="w-8 text-center font-bold tabular-nums text-parchment-300">{c.initiative ?? '–'}</span>
              <span className={`min-w-0 flex-1 truncate font-semibold ${c.kind === 'character' ? 'text-sky-300' : c.kind === 'ally' ? 'text-emerald-300' : 'text-red-300'}`}>{c.name}</span>
              {down && <Skull className="h-5 w-5" aria-label={t('combat.status.down')} />}
            </div>
            <div className="ml-11 mt-1 h-1.5 overflow-hidden rounded-full bg-black/60">
              <span className={`block h-full ${STATUS_CLS[c.status]}`} style={{ width: `${c.kind === 'character' ? (hpPct(c) ?? STATUS_W[c.status]) : STATUS_W[c.status]}%` }} />
            </div>
            {c.conditions.length > 0 && <p className="ml-11 mt-1 text-sm text-violet-300">{c.conditions.map((x) => t(`combat.conditions.${x}`)).join(', ')}</p>}
          </li>
        );
      })}
    </ol>
  );
}
