import { Face } from '../components/Face';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Maximize, Minimize, Pin, Skull } from 'lucide-react';
import { compareByInitiative, type CombatantDto, type DisplayDto, type DisplayRollDto, type LetterDto, type MapStrokeDto } from '@zauberbuch/shared';
import { emitLiveEvent, type LiveEvent } from '../hooks/useLiveEvents';
import { useEffectPlayer } from '../hooks/useEffectPlayer';
import { useAuth } from '../context/AuthContext';
import { MapViewer, type TokenCombatInfo } from '../components/maps/MapViewer';
import { CorkBoard, QuestNote, noteTilt } from '../components/quests/QuestBits';
import { LetterIcon } from '../components/letters/LetterView';
import { AmbiencePlayer, WeatherLayer } from '../components/display/Ambience';
import { Markdown } from '../components/Markdown';
import { DisplayClocks } from '../components/clocks/DisplayClocks';
import { DiceTumble } from '../components/display/DiceTumble';
import { DiceStatsTable, LuckCards } from '../components/DiceStats';

/**
 * Tisch-Anzeige (TV am Spieltisch): ohne Anmeldung über den geheimen Link. Zeigt, was der DM dorthin schickt, und
 * aktualisiert sich live (eigene Verbindung, nach Abbrüchen automatisch neu; zusätzlich jede Minute).
 */
export function DisplayPage() {
  const { token = '' } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<DisplayDto | null>(null);
  // Würfe laden die Anzeige nur neu, solange die Statistik gezeigt wird
  const kindRef = useRef<string>('idle');
  kindRef.current = data?.state.kind ?? 'idle';
  const [gone, setGone] = useState(false);
  // Würfe: groß einblenden, nach 7 s wieder weg (bis zu drei gleichzeitig)
  const [rolls, setRolls] = useState<DisplayRollDto[]>([]);
  const addRoll = useCallback((r: DisplayRollDto) => {
    setRolls((l) => [...l.filter((x) => x.id !== r.id), r].slice(-3));
    window.setTimeout(() => setRolls((l) => l.filter((x) => x.id !== r.id)), 8500);
  }, []);
  // Zugwechsel: groß einblenden, wer dran ist und wer folgt (5 s)
  const [turn, setTurn] = useState<{ name: string; nextName: string | null; round: number; key: number } | null>(null);
  const showTurn = useCallback((e: { name: string; nextName: string | null; round: number }) => {
    const key = Date.now();
    setTurn({ name: e.name, nextName: e.nextName, round: e.round, key });
    window.setTimeout(() => setTurn((x) => (x?.key === key ? null : x)), 5000);
  }, []);
  const [reconnects, setReconnects] = useState(0);
  const base = `/api/display/t/${encodeURIComponent(token)}`;
  // kurze Geräusche über der Musik; jeder Klick auf der Seite (z. B. „Vollbild“) gibt den Ton frei
  const effects = useEffectPlayer((id) => `${base}/effects/${id}`);
  const { play: playEffect, stop: stopEffects, unlock } = effects;
  useEffect(() => {
    const on = () => void unlock();
    window.addEventListener('pointerup', on);
    window.addEventListener('keydown', on);
    return () => (window.removeEventListener('pointerup', on), window.removeEventListener('keydown', on));
  }, [unlock]);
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

  const loadDrawings = useCallback(async (mapId: string) => {
    const r = await fetch(`${base}/maps/${mapId}/drawings`, { credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return ((await r.json()) as { strokes: MapStrokeDto[] }).strokes;
  }, [base]);

  // Live-Verbindung: Signale laden nach; Pings und Zeichnungen gehen direkt an die Karte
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
      es.addEventListener('ready', () => {
        if (ready) (soon(), setReconnects((n) => n + 1));
        ready = true;
      });
      es.addEventListener('change', (m) => {
        try {
          const e = JSON.parse((m as MessageEvent<string>).data) as LiveEvent;
          if (e.type === 'map_ping' || e.type === 'map_draw') {
            if (!viaSession.current) emitLiveEvent(e);
          } else if (e.type === 'display_roll') addRoll(e.roll);
          else if (e.type === 'display_sound') {
            if (e.stop) stopEffects();
            else playEffect(e, e.volume).catch(() => undefined);
          }
          else if (e.type === 'turn') {
            showTurn(e);
            soon();
          } else if (e.type === 'dice') {
            if (kindRef.current === 'stats') soon();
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
  }, [base, load, addRoll, showTurn, playEffect, stopEffects]);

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
    <div className={`safe-frame fixed inset-0 flex flex-col bg-[#0b0806] text-parchment-50 ${idleMouse ? 'cursor-none' : ''}`} data-testid="display">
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
            {data.state.kind === 'map' && data.map && <MapViewer key={data.map.id} map={data.map} manage={false} display loadDrawings={loadDrawings} drawingsKey={reconnects} fitHeight={heading ? 'calc(100vh - 3.75rem - var(--sat) - var(--sab))' : 'calc(100vh - 0.75rem - var(--sat) - var(--sab))'} />}
            {data.state.kind === 'combat' && enc && (
              <div className={`flex h-full gap-4 ${data.map ? '' : 'items-center justify-center'}`}>
                {data.map && (
                  <div className="min-w-0 flex-1">
                    <MapViewer key={data.map.id} map={data.map} manage={false} display loadDrawings={loadDrawings} drawingsKey={reconnects} combat={combatInfo} fitHeight="calc(100vh - 3.75rem - var(--sat) - var(--sab))" />
                  </div>
                )}
                <InitiativeList list={enc.combatants} activeId={enc.turnCombatantId} large={!data.map} />
              </div>
            )}
            {data.state.kind === 'handout' && data.handout && (
              <div className="flex h-full flex-col items-center justify-center gap-4 overflow-auto">
                {data.handout.imageUrl && <img src={data.handout.imageUrl} alt={data.handout.title} className="max-h-[calc(100vh-8rem-var(--sat)-var(--sab))] max-w-full rounded object-contain shadow-2xl" />}
                {data.handout.body.trim() && <p className="max-w-4xl whitespace-pre-wrap text-center text-2xl leading-relaxed text-parchment-100">{data.handout.body}</p>}
              </div>
            )}
            {data.state.kind === 'board' && data.board && (
              <div className="mx-auto h-full max-w-[1800px] overflow-auto">
                <CorkBoard board={data.board} large>
                  {data.board.letters.map((l) => (
                    <TvLetter key={l.id} letter={l} />
                  ))}
                  {data.board.quests.length === 0 && data.board.letters.length > 0 ? null : data.board.quests.length === 0 ? (
                    <li className="col-span-full rounded bg-[#f6ecd2]/80 p-6 text-center text-2xl italic text-ink">{t('display.boardEmpty')}</li>
                  ) : (
                    data.board.quests.map((q) => <QuestNote key={q.id} quest={q} rotate={noteTilt(q.id)} large />)
                  )}
                </CorkBoard>
              </div>
            )}
            {data.state.kind === 'scene' && data.scene && <Scene scene={data.scene} />}
            {data.state.kind === 'recap' && data.recap && <Recap recap={data.recap} storyName={data.storyName} />}
            {data.state.kind === 'stats' && data.diceStats && (
              <div className="mx-auto flex h-full max-w-5xl flex-col justify-center gap-8 overflow-auto px-4" data-testid="display-stats">
                <p className="text-center font-display text-5xl font-bold tracking-wide">{t('diceStats.tvTitle')}</p>
                <LuckCards stats={data.diceStats} big />
                <div className="rounded-2xl bg-white/5 p-6 text-parchment-100 [&_td]:py-2">
                  <DiceStatsTable stats={data.diceStats} big />
                </div>
              </div>
            )}
            {(data.state.kind === 'idle' || (!heading && data.state.kind !== 'map' && data.state.kind !== 'scene' && data.state.kind !== 'stats' && !(data.state.kind === 'recap' && data.recap) && !(data.state.kind === 'board' && data.board))) && (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="font-display text-6xl font-bold tracking-wide">{data.storyName}</p>
                <p className="mt-4 text-lg text-parchment-400">{t('display.idle')}</p>
              </div>
            )}
          </main>
        </>
      )}
      {data && <WeatherLayer kind={data.ambience.weather} map={data.map} />}
      {data && <DisplayClocks clocks={data.clocks} />}
      {data?.ambience.timer && <TimerOverlay label={data.ambience.timer.label} endsAt={data.ambience.timer.endsAt} />}
      {enc && data && data.ambience.turnSeconds > 0 && !enc.ended && enc.turnCombatantId && <TurnClock key={enc.turnCombatantId + ':' + enc.round} seconds={data.ambience.turnSeconds} name={enc.combatants.find((c) => c.id === enc.turnCombatantId)?.name ?? ''} />}
      {data && <AmbiencePlayer url={data.ambience.soundUrl} playing={data.ambience.playing} loop={data.ambience.loop} volume={data.ambience.volume} effects={effects} />}
      <span hidden data-testid="display-effect" data-last={effects.last} />
      {turn && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+var(--sab))] z-40 flex justify-center px-4" aria-live="polite" data-testid="display-turn">
          <div className="flex items-center gap-6 rounded-2xl border-2 border-red-700 bg-black/85 px-8 py-4 shadow-2xl">
            <div>
              <p className="text-sm uppercase tracking-widest text-parchment-400">{t('turnAlert.tvNow', { round: turn.round })}</p>
              <p className="font-display text-5xl font-bold text-parchment-50">{turn.name}</p>
            </div>
            {turn.nextName && (
              <div className="border-l border-parchment-700 pl-6">
                <p className="text-sm uppercase tracking-widest text-parchment-400">{t('turnAlert.tvNext')}</p>
                <p className="font-display text-3xl text-parchment-200">{turn.nextName}</p>
              </div>
            )}
          </div>
        </div>
      )}
      {rolls.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(4rem+var(--sat))] z-50 flex flex-wrap items-start justify-center gap-4 px-4" aria-live="polite" data-testid="display-rolls">
          {rolls.map((r) => (
            <RollCard key={r.id} roll={r} />
          ))}
        </div>
      )}
      <button
        type="button"
        className={`fixed bottom-[calc(0.75rem+var(--sab))] right-[calc(0.75rem+var(--sar))] flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm transition-opacity hover:bg-white/20 ${idleMouse ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}
      >
        {full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        {full ? t('display.exitFullscreen') : t('display.fullscreen')}
      </button>
    </div>
  );
}

/** Brief oder Zettel am schwarzen Brett: gleich lesbar, lange Texte gekürzt */
function TvLetter({ letter }: { letter: LetterDto }) {
  return (
    <li className={`letter-paper relative rounded-sm p-4 pt-6 text-ink shadow-[2px_4px_10px_rgba(0,0,0,0.35)] ${letter.kind === 'note' ? 'bg-[#f8e9a8]' : 'bg-[#f6ecd2]'}`} style={{ transform: `rotate(${noteTilt(letter.id)}deg)` }} data-testid="tv-letter">
      <Pin className="absolute left-1/2 top-1 h-4 w-4 -translate-x-1/2 fill-red-700 text-red-900" aria-hidden="true" />
      <h4 className="flex items-start gap-3 font-display text-3xl font-bold leading-tight">
        <LetterIcon kind={letter.kind} className="mt-1 h-7 w-7 shrink-0" />
        <span className="min-w-0 break-words">{letter.title}</span>
      </h4>
      {letter.imageUrl && <img src={letter.imageUrl} alt="" className="mx-auto mt-3 max-h-[35vh] rounded-sm" />}
      {letter.body.trim() && (
        <div className="mt-3 line-clamp-[12] break-words text-xl">
          <Markdown className="[&_p]:whitespace-pre-line">{letter.body}</Markdown>
        </div>
      )}
      {letter.sender && <p className="mt-3 text-right text-xl italic">{letter.sender}</p>}
    </li>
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
              {c.portraitUrl && <Face src={c.portraitUrl} className={large ? 'h-14 w-14' : 'h-10 w-10'} />}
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

/** Stimmungsbild: Bild bildschirmfüllend mit Titel und Untertitel */
function Scene({ scene }: { scene: NonNullable<DisplayDto['scene']> }) {
  return (
    <div className="relative -mx-3 -mb-3 h-[calc(100%+0.75rem)] overflow-hidden" data-testid="display-scene">
      {scene.imageUrl && <img src={scene.imageUrl} alt="" className="absolute inset-0 h-full w-full animate-[scene-zoom_40s_ease-in-out_infinite_alternate] object-cover" />}
      <div className={`absolute inset-0 flex flex-col items-center justify-end p-10 text-center ${scene.imageUrl ? 'bg-gradient-to-t from-black/80 via-black/10 to-transparent' : 'justify-center'}`}>
        {scene.title && <p className="font-display text-6xl font-bold tracking-wide drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">{scene.title}</p>}
        {scene.subtitle && <p className="mt-4 max-w-4xl text-2xl text-parchment-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">{scene.subtitle}</p>}
      </div>
    </div>
  );
}

/** Rückblick „Was bisher geschah“: langer Text läuft langsam durch und beginnt nach einer Pause von vorn */
function Recap({ recap, storyName }: { recap: NonNullable<DisplayDto['recap']>; storyName: string }) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    let pos = 0;
    let wait = 60; // Ticks à 100 ms: oben und unten stehen lassen
    const h = window.setInterval(() => {
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 4) return;
      if (wait > 0) return void (wait -= 1);
      if (pos >= max) {
        pos = 0;
        wait = 60;
      } else {
        pos = Math.min(max, pos + 2.5);
        if (pos >= max) wait = 80;
      }
      el.scrollTop = pos;
    }, 100);
    return () => window.clearInterval(h);
  }, [recap.body]);
  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col py-8" data-testid="display-recap">
      <p className="text-center text-xl uppercase tracking-[0.3em] text-amber-400">{t('display.recapTitle')}</p>
      <p className="mt-2 text-center font-display text-5xl font-bold tracking-wide">{recap.title || storyName}</p>
      <p className="mb-6 mt-2 text-center text-lg text-parchment-400">{new Date(recap.date).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-4 [scrollbar-width:none]">
        <Markdown className="recap-tv">{recap.body}</Markdown>
      </div>
    </div>
  );
}

/** Ein Wurf, groß eingeblendet */
function RollCard({ roll }: { roll: DisplayRollDto }) {
  const { t } = useTranslation();
  // selbst gewürfelt: keine Einzelwürfel, gleich das Ergebnis zeigen
  const [landed, setLanded] = useState(roll.dice.length === 0);
  if (!landed)
    return (
      <div className="flex flex-col items-center gap-2">
        <p className="rounded bg-black/60 px-3 py-1 text-xl font-semibold text-sky-300">{roll.name}</p>
        <DiceTumble dice={roll.dice} onLanded={() => window.setTimeout(() => setLanded(true), 450)} />
      </div>
    );
  const nat = roll.dice.length === 1 && roll.dice[0].sides === 20 ? roll.dice[0].value : null;
  const tone = roll.success === true || nat === 20 ? 'border-emerald-400 shadow-[0_0_40px_rgba(52,211,153,0.5)]' : roll.success === false || nat === 1 ? 'border-red-500 shadow-[0_0_40px_rgba(239,68,68,0.5)]' : 'border-amber-400 shadow-[0_0_40px_rgba(251,191,36,0.4)]';
  return (
    <div className={`min-w-[18rem] animate-[roll-in_0.35s_ease-out] rounded-2xl border-4 bg-[#1a120c]/95 px-8 py-5 text-center ${tone}`} data-testid="display-roll">
      <p className="truncate text-xl font-semibold text-sky-300">{roll.name}</p>
      {roll.label && <p className="truncate text-lg text-parchment-300">{roll.label}</p>}
      <p className="font-display text-8xl font-bold leading-none tabular-nums">{roll.total}</p>
      <p className="mt-2 text-base text-parchment-400">
        {roll.expression}
        {roll.mode !== 'normal' && ` · ${t(`dice.${roll.mode}`)}`}
        {roll.dice.length === 0 && ` · ${t('rolls.manual')}`}
        {roll.dice.length > 0 && roll.dice.length <= 8 && ` · [${roll.dice.map((d) => (d.dropped !== undefined ? `${d.value}/${d.dropped}` : d.value)).join(', ')}]`}
      </p>
      {nat === 20 && <p className="mt-1 text-lg font-bold text-emerald-300">{t('display.crit')}</p>}
      {nat === 1 && <p className="mt-1 text-lg font-bold text-red-400">{t('display.fumble')}</p>}
      {roll.success !== undefined && roll.success !== null && <p className={`mt-1 text-lg font-bold ${roll.success ? 'text-emerald-300' : 'text-red-400'}`}>{t(roll.success ? 'saves.success' : 'saves.fail')}</p>}
    </div>
  );
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Countdown (z. B. Pause) groß unten auf der Anzeige; danach kurz „Weiter geht's“ */
function TimerOverlay({ label, endsAt }: { label: string; endsAt: string }) {
  const { t } = useTranslation();
  const end = new Date(endsAt).getTime();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(h);
  }, []);
  const left = end - now;
  if (left < -15_000) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(2rem+var(--sab))] z-50 flex justify-center" data-testid="display-timer">
      <div className={`rounded-2xl border-4 px-10 py-4 text-center shadow-2xl ${left > 0 ? 'border-amber-400 bg-[#1a120c]/90' : 'border-emerald-400 bg-emerald-950/90'}`}>
        {left > 0 ? (
          <>
            <p className="text-2xl font-semibold text-parchment-200">{label || t('displayTimer.pause')}</p>
            <p className="font-display text-7xl font-bold tabular-nums">{mmss(left)}</p>
          </>
        ) : (
          <p className="font-display text-5xl font-bold text-emerald-200">{t('displayTimer.over')}</p>
        )}
      </div>
    </div>
  );
}

/** Zug-Uhr: läuft ab, sobald jemand am Zug ist (Neustart bei jedem Zugwechsel) */
function TurnClock({ seconds, name }: { seconds: number; name: string }) {
  const { t } = useTranslation();
  const [start] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const h = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(h);
  }, []);
  const left = seconds * 1000 - (now - start);
  const frac = Math.max(0, Math.min(1, left / (seconds * 1000)));
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="pointer-events-none fixed right-[calc(1rem+var(--sar))] top-[calc(3.5rem+var(--sat))] z-40 flex items-center gap-3 rounded-full bg-black/60 py-1.5 pl-1.5 pr-4" data-testid="turn-clock">
      <svg viewBox="0 0 100 100" className="h-16 w-16 -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="10" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={left <= 10_000 ? '#ef4444' : '#f59e0b'} strokeWidth="10" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} strokeLinecap="round" />
      </svg>
      <div>
        <p className="max-w-[12rem] truncate text-sm text-parchment-300">{t('displayTimer.turn', { name })}</p>
        <p className={`font-display text-3xl font-bold tabular-nums ${left <= 0 ? 'animate-pulse text-red-400' : ''}`}>{left > 0 ? mmss(left) : t('displayTimer.turnOver')}</p>
      </div>
    </div>
  );
}
