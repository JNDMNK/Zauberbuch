import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Search, Star, X } from 'lucide-react';
import { THINGS, THING_GROUPS, THING_TYPES, isThingType, ownIdOf, type MapPlan, type ThingGroup } from '@zauberbuch/shared';
import { thingSwatch } from './paint';
import type { Quick, QuickKind } from './quick';

export function Swatch({ draw, w, h }: { draw: (c: HTMLCanvasElement) => void; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => void (ref.current && draw(ref.current)), []);
  return <canvas ref={ref} width={w * 2} height={h * 2} style={{ width: w, height: h }} className="block" aria-hidden="true" />;
}

/** am Handy eine Reihe zum Wischen, am Laptop ein Block; row = immer eine Reihe; lead = Favoriten und zuletzt Benutztes davor */
export function Tiles({ label, children, lead, row }: { label: string; children: ReactNode; lead?: ReactNode; row?: boolean }) {
  const { t } = useTranslation();
  const group = row ? 'contents' : 'contents lg:grid lg:grid-cols-4 lg:gap-1.5';
  return (
    <div className={`-mx-2 flex shrink-0 gap-1.5 overflow-x-auto px-2 pb-2 ${row ? '' : 'lg:mx-0 lg:block lg:overflow-visible lg:px-0'}`}>
      {lead && (
        <>
          <div role="group" aria-label={t('maps.builder.quick.label')} className={group}>
            {lead}
          </div>
          <span className={`w-px shrink-0 self-stretch bg-parchment-500/60 dark:bg-night-600 ${row ? '' : 'lg:my-2 lg:block lg:h-px lg:w-full'}`} />
        </>
      )}
      <div role="group" aria-label={label} className={group}>
        {children}
      </div>
    </div>
  );
}
/** Kacheln einer festen Liste (Böden, Mauerarten) mit Favoriten und zuletzt Benutztem davor */
export function PickTiles<K extends string>({ kind, label, all, value, quick, name, draw, onPick, row }: { kind: QuickKind; label: string; all: readonly K[]; value: K | null; quick: Quick; name: (k: K) => string; draw: (k: K, c: HTMLCanvasElement) => void; onPick: (k: K) => void; row?: boolean }) {
  const lead = quick.list(kind, all);
  const tile = (k: K) => (
    <Tile key={k} on={value === k} star={quick.isFav(kind, k)} onClick={() => onPick(k)} name={name(k)} row={row}>
      <Swatch w={44} h={44} draw={(c) => draw(k, c)} />
    </Tile>
  );
  return (
    <Tiles label={label} row={row} lead={lead.length > 0 && lead.map(tile)}>
      {all.map(tile)}
    </Tiles>
  );
}
export function StarButton({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  const { t } = useTranslation();
  const label = t(on ? 'maps.builder.quick.remove' : 'maps.builder.quick.add', { name });
  return (
    <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" aria-pressed={on} aria-label={label} title={label} onClick={onClick}>
      <Star className={`h-4 w-4 ${on ? 'fill-amber-500 text-amber-600' : ''}`} />
    </button>
  );
}
export function Tile({ on, name, onClick, children, star, row, note, fill }: { on: boolean; name: string; onClick: () => void; children: ReactNode; /** Favorit */ star?: boolean; row?: boolean; /** zweite Zeile, z. B. die Art des Treffers */ note?: string; /** ganze Spalte füllen */ fill?: boolean }) {
  return (
    <button type="button" aria-pressed={on} aria-label={name} onClick={onClick} className={`relative flex ${fill ? 'w-full' : 'w-[4.4rem]'} shrink-0 flex-col items-center gap-1 rounded-lg p-1 text-center text-[13px] leading-tight ${row ? '' : 'lg:w-auto'} ${on ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
      <span className="overflow-hidden rounded">{children}</span>
      {star && <Star className="absolute right-1.5 top-0.5 h-4 w-4 fill-amber-400 text-amber-800" aria-hidden="true" />}
      <span className="max-w-full hyphens-auto break-words">{name}</span>
      {note && <span className="max-w-full hyphens-auto break-words text-[11px] opacity-75">{note}</span>}
    </button>
  );
}
/** row = eine Zeile zum Wischen am Handy */
export function Chips<V extends string | number | boolean>({ label, items, value, onPick, icon, row }: { label: string; items: readonly (readonly [V, string])[]; value: V; onPick: (v: V) => void; icon?: ReactNode; row?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex shrink-0 items-center gap-1.5 pb-1 ${row ? '-mx-2 overflow-x-auto px-2 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0' : 'flex-wrap'}`}>
      {icon}
      {items.map(([v, n]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onPick(v)} className={`${value === v ? 'chip-on' : 'chip-off'} min-h-11 shrink-0 whitespace-nowrap`}>
          {n}
        </button>
      ))}
    </div>
  );
}

/** „Größe“, „große“ und „Grosse“ sollen gleich gefunden werden */
export const plain = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function SearchBox({ value, onChange, label, autoFocus, inputRef }: { value: string; onChange: (q: string) => void; label: string; autoFocus?: boolean; inputRef?: Ref<HTMLInputElement> }) {
  const { t } = useTranslation();
  return (
    <label className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" />
      <input
        ref={inputRef}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        className="input !px-9"
        value={value}
        maxLength={40}
        autoFocus={autoFocus}
        placeholder={label}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' ? onChange('') : null)}
      />
      {value && (
        <button type="button" className="absolute right-0 top-1/2 grid h-10 w-9 -translate-y-1/2 place-items-center" onClick={() => onChange('')} aria-label={t('maps.builder.clearSearch')}>
          <X className="h-4 w-4" />
        </button>
      )}
    </label>
  );
}

export function useThingName(own: MapPlan['own']) {
  const { t } = useTranslation();
  return (type: string) => own[ownIdOf(type) ?? '']?.name ?? t(`maps.builder.things.${type}`);
}

/** Punkte eines Objekts für die Suche, 0 = passt nicht; Treffer im Namen stehen vorn */
export function useThingScore(own: MapPlan['own']) {
  const { t } = useTranslation();
  const name = useThingName(own);
  return (type: string, q: string) => matchScore(q, name(type), isThingType(type) ? `${t(`maps.builder.words.${type}`, { defaultValue: '' })} ${t(`maps.builder.groups.${THINGS[type].group}`)}` : '');
}
export function matchScore(q: string, name: string, more = ''): number {
  const words = plain(q).split(/\s+/).filter(Boolean), n = plain(name), m = plain(more);
  if (!words.length || !words.every((w) => n.includes(w) || m.includes(w))) return 0;
  return n.startsWith(words[0]) ? 3 : n.includes(words[0]) ? 2 : 1;
}

/** Objektauswahl mit Gruppen; types = eigene Objekte („own-<id>“), onNew öffnet den Baukasten; ohne quick mit eigenem Suchfeld */
export function ThingPalette({ own, types, value, onPick, onNew, actions, quick }: { own: MapPlan['own']; types: string[]; value: string | null; onPick: (type: string) => void; onNew?: () => void; actions?: ReactNode; quick?: Quick }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<ThingGroup | 'all' | 'own'>('all');
  const name = useThingName(own);
  const score = useThingScore(own);
  const hits = useMemo(() => {
    const all: string[] = [...types, ...THING_TYPES];
    // die Suche gilt immer für alle Objekte
    if (q.trim()) return all.map((type) => [type, score(type, q)] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([type]) => type);
    return group === 'all' ? all : group === 'own' ? types : THING_TYPES.filter((k) => THINGS[k].group === group);
  }, [q, group, types, own, t]);
  const groups = (['all', ...(onNew ? (['own'] as const) : []), ...THING_GROUPS] as const).map((g) => [g, t(`maps.builder.groups.${g}`)] as const);
  const lead = quick?.list('thing', [...types, ...THING_TYPES]);
  const tile = (k: string) => (
    <Tile key={k + (ownIdOf(k) ? JSON.stringify(own[ownIdOf(k)!]) : '')} on={value === k} star={quick?.isFav('thing', k)} onClick={() => onPick(k)} name={name(k)}>
      <ThingSwatch own={own} type={k} />
    </Tile>
  );
  return (
    <>
      {(!quick || actions) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {!quick && <SearchBox value={q} onChange={setQ} label={t('maps.builder.search')} />}
          {actions}
        </div>
      )}
      {!q.trim() && <Chips row label={t('maps.builder.group')} items={groups} value={group} onPick={setGroup} />}
      <Tiles label={t('maps.builder.tools.thing')} lead={!!lead?.length && lead.map(tile)}>
        {onNew && !q.trim() && (group === 'all' || group === 'own') && (
          <Tile on={false} name={t('maps.builder.newObject')} onClick={onNew}>
            <span className="grid h-11 w-11 place-items-center rounded border-2 border-dashed border-current">
              <Plus className="h-5 w-5" />
            </span>
          </Tile>
        )}
        {hits.map(tile)}
        {!hits.length && q.trim() && <p className="py-3 text-sm lg:col-span-4" role="status">{t('maps.builder.noHits')}</p>}
      </Tiles>
    </>
  );
}
export function ThingSwatch({ own, type }: { own: MapPlan['own']; type: string }) {
  return (
    <span className="grid h-11 w-11 place-items-center bg-[#b9a27c]">
      <Swatch w={40} h={40} draw={(c) => thingSwatch({ own }, type, c)} />
    </span>
  );
}
