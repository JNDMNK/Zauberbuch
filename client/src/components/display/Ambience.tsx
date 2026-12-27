import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudFog, CloudLightning, CloudRain, CloudSnow, Flame, Music, Pause, Play, Repeat, Sparkles, SunMedium, Timer, Trash2, Upload, Volume2 } from 'lucide-react';
import { WEATHER_KINDS, decodeFog, type Ambience, type DisplaySettingsDto, type SoundDto, type StoryMapDto, type WeatherKind } from '@zauberbuch/shared';
import { api, uploadSound } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Spinner } from '../ui';

const WEATHER_ICON: Record<WeatherKind, typeof CloudRain> = { none: SunMedium, rain: CloudRain, storm: CloudLightning, snow: CloudSnow, fog: CloudFog, flicker: Flame, embers: Sparkles };

/** DM: Geräuschkulisse und Wetter der Tisch-Anzeige */
export function AmbienceEditor({ storyId, ambience, onChange }: { storyId: string; ambience: Ambience; onChange: (s: DisplaySettingsDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [sounds, setSounds] = useState<SoundDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(ambience.volume);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setVolume(ambience.volume), [ambience.volume]);
  const load = useCallback(() => void api.sounds(storyId).then((r) => setSounds(r.sounds.filter((x) => x.kind === 'music')), (err) => toast.error(errorMessage(t, err))), [storyId, t, toast]);
  useEffect(load, [load]);
  const set = (input: Partial<Ambience>) => void api.setAmbience(storyId, input).then(onChange, (err) => toast.error(errorMessage(t, err)));
  return (
    <section className="space-y-3 border-t border-parchment-400/50 pt-3 dark:border-night-700" data-testid="ambience">
      <h3 className="sheet-label flex items-center gap-1.5">
        <Music className="h-4 w-4" />
        {t('ambience.title')}
      </h3>
      <div>
        <p className="mb-1 text-xs text-parchment-700 dark:text-parchment-400">{t('ambience.weather')}</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('ambience.weather')}>
          {WEATHER_KINDS.map((w) => {
            const Icon = WEATHER_ICON[w];
            return (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={ambience.weather === w}
                onClick={() => set({ weather: w })}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${ambience.weather === w ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700'}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t(`ambience.weathers.${w}`)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-xs text-parchment-700 dark:text-parchment-400">{t('ambience.soundsHint')}</p>
          <label className="btn-secondary cursor-pointer !py-1 text-xs">
            {busy ? <Spinner className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
            {t('ambience.upload')}
            <input
              type="file"
              accept="audio/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > 20 * 1024 * 1024) return toast.error(t('ambience.tooBig'));
                setBusy(true);
                try {
                  const r = await uploadSound(storyId, f);
                  setSounds((l) => [...(l ?? []), r.sound].sort((a, b) => a.name.localeCompare(b.name)));
                } catch (err) {
                  toast.error(errorMessage(t, err));
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        </div>
        {sounds && sounds.length === 0 && <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('ambience.noSounds')}</p>}
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {sounds?.map((s) => {
            const active = ambience.soundId === s.id && ambience.playing;
            return (
              <li key={s.id} className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm ${active ? 'bg-emerald-100 dark:bg-emerald-900/40' : 'bg-parchment-100/70 dark:bg-night-900/50'}`}>
                <button type="button" className="btn-icon h-7 w-7" onClick={() => set(active ? { playing: false } : { soundId: s.id, playing: true })} aria-label={active ? t('ambience.stop') : t('ambience.play', { name: s.name })} title={active ? t('ambience.stop') : t('ambience.play', { name: s.name })}>
                  {active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="text-xs tabular-nums text-parchment-700 dark:text-parchment-400">{s.size < 1024 * 1024 ? `${Math.max(1, Math.round(s.size / 1024))} KB` : `${(s.size / 1024 / 1024).toFixed(1)} MB`}</span>
                <button
                  type="button"
                  className="btn-icon h-7 w-7 text-red-700 dark:text-red-400"
                  onClick={() => window.confirm(t('ambience.deleteConfirm', { name: s.name })) && void api.deleteSound(s.id).then(() => (setSounds((l) => l?.filter((x) => x.id !== s.id) ?? null), active && set({})))}
                  aria-label={t('common.delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex flex-1 items-center gap-2">
            <Volume2 className="h-4 w-4" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              className="flex-1"
              aria-label={t('ambience.volume')}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => set({ volume: v }), 250);
              }}
            />
            <span className="w-10 text-right tabular-nums text-xs">{Math.round(volume * 100)} %</span>
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={ambience.loop} onChange={(e) => set({ loop: e.target.checked })} />
            <Repeat className="h-4 w-4" />
            {t('ambience.loop')}
          </label>
        </div>
      </div>
      <TimerControls ambience={ambience} onSet={set} />
    </section>
  );
}

/** Countdown (Pause) und Zug-Uhr für die Anzeige */
function TimerControls({ ambience, onSet }: { ambience: Ambience; onSet: (a: Partial<Ambience>) => void }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(ambience.timer?.label || t('displayTimer.pause'));
  const [custom, setCustom] = useState('');
  const start = (min: number) => onSet({ timer: { label: label.trim(), endsAt: new Date(Date.now() + min * 60_000).toISOString() } });
  const running = ambience.timer && new Date(ambience.timer.endsAt).getTime() > Date.now();
  return (
    <div className="space-y-2 border-t border-parchment-400/50 pt-3 text-sm dark:border-night-700" data-testid="timer-controls">
      <p className="flex items-center gap-1.5 text-xs text-parchment-700 dark:text-parchment-400">
        <Timer className="h-4 w-4" />
        {t('displayTimer.hint')}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <input className="input !w-36 !py-1" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} aria-label={t('displayTimer.label')} />
        {[5, 10, 15].map((m) => (
          <button key={m} type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => start(m)}>
            {t('displayTimer.minutes', { n: m })}
          </button>
        ))}
        <input className="input !w-16 !py-1 text-center" inputMode="numeric" value={custom} placeholder="min" onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label={t('displayTimer.custom')} />
        <button type="button" className="btn-secondary !px-2 !py-1 text-xs" disabled={!Number(custom)} onClick={() => start(Number(custom))}>
          {t('displayTimer.start')}
        </button>
        {ambience.timer && (
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs text-red-700 dark:text-red-400" onClick={() => onSet({ timer: null })}>
            {t(running ? 'displayTimer.stop' : 'displayTimer.clear')}
          </button>
        )}
      </div>
      <label className="flex flex-wrap items-center gap-2">
        {t('displayTimer.turnClock')}
        <select className="input !w-auto !py-1" value={ambience.turnSeconds} onChange={(e) => onSet({ turnSeconds: Number(e.target.value) })}>
          {[0, 30, 60, 90, 120, 180].map((n) => (
            <option key={n} value={n}>
              {n === 0 ? t('displayTimer.off') : t('displayTimer.seconds', { n })}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Tisch-Anzeige: spielt die Geräuschkulisse (mit Überblenden); Browser verlangen beim ersten Mal einen Klick */
export function AmbiencePlayer({ url, playing, loop, volume, effects }: { url: string | null; playing: boolean; loop: boolean; volume: number; /** kurze Geräusche: ein Klick gibt den Ton für beides frei */ effects: { blocked: boolean; unlock: () => Promise<void> } }) {
  const { t } = useTranslation();
  const audio = useRef<HTMLAudioElement | null>(null);
  const fade = useRef<number | undefined>(undefined);
  const [blocked, setBlocked] = useState(false);
  const ramp = useCallback((el: HTMLAudioElement, to: number, done?: () => void) => {
    window.clearInterval(fade.current);
    fade.current = window.setInterval(() => {
      const diff = to - el.volume;
      if (Math.abs(diff) < 0.04) {
        el.volume = to;
        window.clearInterval(fade.current);
        done?.();
      } else el.volume = Math.max(0, Math.min(1, el.volume + Math.sign(diff) * 0.04));
    }, 60);
  }, []);
  const start = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    el.play().then(
      () => (setBlocked(false), ramp(el, volume)),
      () => setBlocked(true),
    );
  }, [ramp, volume]);
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    el.loop = loop;
    if (!url || !playing) return void ramp(el, 0, () => el.pause());
    const src = new URL(url, window.location.href).href;
    if (el.src !== src) {
      // neue Datei: alte ausblenden, dann neu starten
      ramp(el, 0, () => {
        el.src = src;
        el.volume = 0;
        start();
      });
    } else if (el.paused) start();
    else ramp(el, volume);
  }, [url, playing, loop, volume, ramp, start]);
  useEffect(() => () => window.clearInterval(fade.current), []);
  return (
    <>
      <audio ref={audio} preload="auto" />
      {((blocked && playing && url) || effects.blocked) && (
        <button type="button" className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-lg font-semibold text-white shadow-xl" onClick={() => (void effects.unlock(), playing && url && start())} data-testid="enable-sound">
          <Volume2 className="h-5 w-5" />
          {t('ambience.enableSound')}
        </button>
      )}
    </>
  );
}

type P = { x: number; y: number; vx: number; vy: number; r: number; a: number };

/** Wetter, das unter Dächern nicht zu sehen ist (Funken und Fackelschein gibt es auch drinnen) */
const OUTSIDE: WeatherKind[] = ['rain', 'storm', 'snow', 'fog'];

/** Wetter-/Stimmungseffekt über dem Inhalt (Canvas, ohne Mausereignisse); bei „weniger Bewegung“ stark reduziert */
export function WeatherLayer({ kind, map }: { kind: WeatherKind; map: StoryMapDto | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dry = useMemo(() => {
    if (!map?.dry) return null;
    const cv = Object.assign(document.createElement('canvas'), { width: map.cols, height: map.rows }), c = cv.getContext('2d')!;
    decodeFog(map.dry, map.cols * map.rows).forEach((v, n) => v && c.fillRect(n % map.cols, Math.floor(n / map.cols), 1, 1));
    return cv;
  }, [map?.dry, map?.cols, map?.rows]);
  const dryRef = useRef(dry);
  dryRef.current = dry;
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    const c = canvas.current;
    if (!c || kind === 'none') return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    const resize = () => {
      w = c.width = window.innerWidth;
      h = c.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const count = reduced ? 0.25 : 1;
    const make = (): P => {
      switch (kind) {
        case 'rain':
        case 'storm':
          return { x: rnd(0, w), y: rnd(-h, h), vx: kind === 'storm' ? -4 : -1.2, vy: rnd(14, 22), r: rnd(10, 22), a: rnd(0.2, 0.5) };
        case 'snow':
          return { x: rnd(0, w), y: rnd(-h, h), vx: rnd(-0.6, 0.6), vy: rnd(0.6, 1.8), r: rnd(1.5, 4), a: rnd(0.5, 0.95) };
        case 'embers':
          return { x: rnd(0, w), y: rnd(h * 0.3, h * 1.2), vx: rnd(-0.4, 0.4), vy: -rnd(0.6, 1.8), r: rnd(1, 3), a: rnd(0.4, 1) };
        case 'fog':
          return { x: rnd(-w * 0.3, w), y: rnd(h * 0.2, h), vx: rnd(0.15, 0.45), vy: 0, r: rnd(180, 380), a: rnd(0.05, 0.12) };
        default:
          return { x: 0, y: 0, vx: 0, vy: 0, r: 0, a: 0 };
      }
    };
    const n = Math.round(({ rain: 380, storm: 600, snow: 260, embers: 120, fog: 14, flicker: 0, none: 0 }[kind] ?? 0) * count);
    const ps: P[] = Array.from({ length: n }, make);
    let raf = 0;
    let tick = 0;
    let nextBolt = performance.now() + rnd(4000, 9000);
    const draw = (now: number) => {
      tick++;
      ctx.clearRect(0, 0, w, h);
      if (kind === 'flicker') {
        // Fackel-/Kerzenschein: dunkle Ränder, die unruhig atmen
        const k = 0.55 + Math.sin(tick / 7) * 0.05 + Math.sin(tick / 2.3) * 0.03 + (Math.random() - 0.5) * 0.05;
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75);
        g.addColorStop(0, 'rgba(255,140,40,0.04)');
        g.addColorStop(1, `rgba(10,4,0,${k})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      for (const p of ps) {
        p.x += p.vx;
        p.y += p.vy;
        if (kind === 'snow' || kind === 'embers') p.x += Math.sin((p.y + tick) / 40) * 0.3;
        if (p.y > h + 30 || p.x < -400 || p.x > w + 400 || p.y < -40) Object.assign(p, make(), kind === 'embers' ? { y: h + 10 } : kind === 'fog' ? { x: -p.r } : { y: -20 });
        if (kind === 'rain' || kind === 'storm') {
          ctx.strokeStyle = `rgba(190,210,235,${p.a})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 1.5, p.y + p.r);
          ctx.stroke();
        } else if (kind === 'snow') {
          ctx.fillStyle = `rgba(255,255,255,${p.a})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'embers') {
          ctx.fillStyle = `rgba(255,${120 + Math.round(p.a * 80)},40,${p.a * (0.6 + Math.random() * 0.4)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 'fog') {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          g.addColorStop(0, `rgba(220,220,225,${p.a})`);
          g.addColorStop(1, 'rgba(220,220,225,0)');
          ctx.fillStyle = g;
          ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        }
      }
      // die Karte liegt als Element auf der Seite, das Wetter darüber: trockene Räume wieder freiwischen
      const dry = dryRef.current && OUTSIDE.includes(kind) ? document.querySelector('[data-dry-box]') : null;
      const box = dry?.getBoundingClientRect();
      if (box && dryRef.current) {
        ctx.save();
        // zeigt der Fernseher nur einen Ausschnitt, reicht die Karte über ihr Fenster hinaus
        const pane = dry?.closest('[data-map-scroll]')?.getBoundingClientRect();
        if (pane) (ctx.beginPath(), ctx.rect(pane.left, pane.top, pane.width, pane.height), ctx.clip());
        ctx.globalCompositeOperation = 'destination-out';
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(dryRef.current, box.left, box.top, box.width, box.height);
        ctx.restore();
      }
      if (kind === 'storm' && !reduced && now > nextBolt) {
        setFlash(1);
        window.setTimeout(() => setFlash(0.4), 90);
        window.setTimeout(() => setFlash(0), 260);
        nextBolt = now + rnd(5000, 12000);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [kind]);
  if (kind === 'none') return null;
  return (
    <>
      <canvas ref={canvas} className="pointer-events-none fixed inset-0 z-40" aria-hidden="true" data-testid="weather" data-weather={kind} />
      {kind === 'storm' && <div className="pointer-events-none fixed inset-0 z-40 bg-white transition-opacity duration-100" style={{ opacity: flash * 0.55 }} aria-hidden="true" />}
    </>
  );
}
