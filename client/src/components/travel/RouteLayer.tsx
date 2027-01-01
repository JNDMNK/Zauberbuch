import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Footprints, Tent } from 'lucide-react';
import { formatDistance, routeLength, splitRoute, type JourneyDay, type MapJourneyDto, type RoutePoint } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { MapPopover } from '../maps/MapPopover';
import { Spinner } from '../ui';

const WALK_MS = 2600;
const at = (p: RoutePoint) => ({ left: `${p.x * 100}%`, top: `${p.y * 100}%` });
const line = (l: RoutePoint[], aspect: number) => l.map((p) => `${p.x},${p.y * aspect}`).join(' ');

/** Linien des Wegs: zurückgelegt durchgezogen, noch vor der Gruppe gestrichelt; der helle Rand hebt sie von jeder Karte ab */
export function RouteLines({ done, ahead, aspect, width }: { done: RoutePoint[]; ahead: RoutePoint[]; aspect: number; width: number }) {
  const common = { fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke' } as const;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 1 ${aspect}`} preserveAspectRatio="none" aria-hidden="true">
      {ahead.length > 1 && <polyline points={line(ahead, aspect)} {...common} stroke="#fffbeb" strokeOpacity={0.75} strokeWidth={width * 1.9} />}
      {ahead.length > 1 && <polyline points={line(ahead, aspect)} {...common} stroke="#7f1d1d" strokeWidth={width} strokeDasharray={`${width * 1.5} ${width * 2.5}`} data-testid="route-ahead" />}
      {done.length > 1 && <polyline points={line(done, aspect)} {...common} stroke="#fffbeb" strokeOpacity={0.9} strokeWidth={width * 1.9} />}
      {done.length > 1 && <polyline points={line(done, aspect)} {...common} stroke="#b91c1c" strokeWidth={width} data-testid="route-done" />}
    </svg>
  );
}

/** Nach einem Reisetag wandert die Gruppe den Weg entlang statt zu springen; liefert die gerade gezeigte Länge */
function useWalk(j: MapJourneyDto, aspect: number, still: boolean) {
  const target = routeLength(j.done, aspect);
  const [shown, setShown] = useState(target);
  const now = useRef({ id: j.id, length: target });
  useEffect(() => {
    const from = now.current.id === j.id ? now.current.length : target;
    const put = (length: number) => {
      now.current = { id: j.id, length };
      setShown(length);
    };
    if (still || Math.abs(from - target) < 1e-6) return put(target);
    let frame = 0;
    const start = performance.now();
    const step = (time: number) => {
      const k = Math.min(1, Math.max(0, (time - start) / WALK_MS));
      put(k === 1 ? target : from + (target - from) * (k * k * (3 - 2 * k)));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [j.id, target, still]);
  return shown;
}

/** Reise auf der Karte: Weg, Nachtlager und die Gruppe; ein Klick auf die Gruppe zeigt den Stand, der DM reist dort weiter */
export function RouteLayer({ journey: j, aspect, still, active, manage, tvWidth }: { journey: MapJourneyDto; aspect: number; still: boolean; /** anklickbar */ active: boolean; manage: boolean; /** Tisch-Anzeige: Breite der Karte in Bildpunkten, alles wächst mit */ tvWidth?: number }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const shown = useWalk(j, aspect, still);
  // ganzer bekannter Weg; die Gruppe steht darauf gerade bei „shown“
  const whole = j.ahead.length ? [...j.done, ...j.ahead.slice(1)] : j.done;
  const { done, ahead } = splitRoute(whole, aspect, shown >= routeLength(whole, aspect) - 1e-6 ? Infinity : shown);
  const here = done[done.length - 1];
  const size = tvWidth ? Math.round(Math.min(84, Math.max(36, tvWidth * 0.035))) : 36;
  const text = { fontSize: tvWidth ? Math.round(size * 0.42) : 12 };
  const end = j.ahead.at(-1);
  const dist = (km: number) => formatDistance(km, i18n.language);
  const label = `${t('travel.route.party')}: ${j.name}`;
  const name = (p: RoutePoint, s: string, id: string) =>
    s && (
      <span className="pointer-events-none absolute z-[4] -translate-x-1/2 whitespace-nowrap rounded bg-amber-50/90 px-1.5 font-display font-bold text-red-950 shadow" style={{ ...at(p), ...text, marginTop: size * 0.3 }} data-testid={id}>
        {s}
      </span>
    );
  return (
    <div className="pointer-events-none absolute inset-0 z-[4]" data-testid="route-layer">
      <RouteLines done={done} ahead={j.ahead.length ? ahead : []} aspect={aspect} width={size / 9} />
      {j.camps.map((p, i) => (
        <span key={i} className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-red-900 bg-amber-50 text-red-900 shadow" style={{ ...at(p), width: size * 0.55, height: size * 0.55 }} title={t('travel.dayN', { day: i + 1 })} data-testid="route-camp">
          <Tent className="h-3/5 w-3/5" />
        </span>
      ))}
      {name(j.done[0], j.from, 'route-from')}
      {end && <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-50 bg-red-900 shadow" style={{ ...at(end), width: size * 0.4, height: size * 0.4 }} />}
      {end && name(end, j.to, 'route-to')}
      <div className="absolute z-[6] -translate-x-1/2 -translate-y-1/2" style={at(here)} data-testid="route-party">
        <button type="button" disabled={!active} className={`flex items-center justify-center rounded-full border-2 border-amber-50 bg-red-700 text-white shadow-lg ring-2 ring-red-950/60 ${active ? 'pointer-events-auto hover:bg-red-800' : ''}`} style={{ width: size, height: size }} aria-label={label} title={label} onClick={() => setOpen(!open)}>
          <Footprints className="h-3/5 w-3/5" />
        </button>
        {open && active && (
          <MapPopover label={label} className="w-72" onClose={() => setOpen(false)}>
            <div className="space-y-2" data-testid="route-popover">
              <p className="font-display text-base font-bold">{j.name}</p>
              {(j.from || j.to) && (
                <p>
                  {j.from || '?'} → {j.to || '?'}
                </p>
              )}
              <p>{t('travel.progress', { done: dist(j.travelled), total: dist(j.distance), days: j.days })}</p>
              {j.travelled >= j.distance ? <p className="font-semibold text-emerald-700 dark:text-emerald-400">{t('travel.arrived')}</p> : manage && <TravelDayButton id={j.id} />}
            </div>
          </MapPopover>
        )}
      </div>
    </div>
  );
}

/** Meldungen nach einem Reisetag; steht die Reise nicht daneben, auch die gewürfelte Begegnung */
export function useDayToasts() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  return (d: JourneyDay, withEncounter: boolean) => {
    toast.success(t('travel.dayDone', { day: d.day, km: formatDistance(d.km, i18n.language) }));
    if (d.hungry.length) toast.error(t('travel.hungryToast', { names: d.hungry.join(', ') }));
    if (withEncounter && d.encounter) toast.error(t('travel.route.encounter', { names: d.encounter.groups.map((g) => `${g.count} × ${g.name}`).join(', ') }));
  };
}

function TravelDayButton({ id }: { id: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const announce = useDayToasts();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      // die Karte lädt danach von selbst neu
      announce((await api.travelDay(id)).day, true);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn-primary min-h-11 w-full" disabled={busy} onClick={() => void go()}>
      {busy ? <Spinner className="h-4 w-4" /> : <Footprints className="h-4 w-4" />}
      {t('travel.travelDay')}
    </button>
  );
}
