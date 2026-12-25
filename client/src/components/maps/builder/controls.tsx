import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Search, X } from 'lucide-react';
import { THINGS, THING_GROUPS, THING_TYPES, isThingType, ownIdOf, type MapPlan, type ThingGroup } from '@zauberbuch/shared';
import { thingSwatch } from './paint';

export function Swatch({ draw, w, h }: { draw: (c: HTMLCanvasElement) => void; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => void (ref.current && draw(ref.current)), []);
  return <canvas ref={ref} width={w * 2} height={h * 2} style={{ width: w, height: h }} className="block" aria-hidden="true" />;
}

/** am Handy eine Reihe zum Wischen, am Laptop ein Block */
export function Tiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="-mx-2 flex shrink-0 gap-1.5 overflow-x-auto px-2 pb-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
      {children}
    </div>
  );
}
export function Tile({ on, name, onClick, children }: { on: boolean; name: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`flex w-[4.4rem] shrink-0 flex-col items-center gap-1 rounded-lg p-1 text-center text-[13px] leading-tight lg:w-auto ${on ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
      <span className="overflow-hidden rounded">{children}</span>
      <span className="max-w-full hyphens-auto break-words">{name}</span>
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
const plain = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function useThingName(own: MapPlan['own']) {
  const { t } = useTranslation();
  return (type: string) => own[ownIdOf(type) ?? '']?.name ?? t(`maps.builder.things.${type}`);
}

/** Objektauswahl mit Suche und Gruppen; types = eigene Objekte („own-<id>“), onNew öffnet den Baukasten */
export function ThingPalette({ own, types, value, onPick, onNew, actions }: { own: MapPlan['own']; types: string[]; value: string | null; onPick: (type: string) => void; onNew?: () => void; actions?: ReactNode }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<ThingGroup | 'all' | 'own'>('all');
  const name = useThingName(own);
  const hits = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    const all: string[] = [...types, ...THING_TYPES];
    // die Suche gilt immer für alle Objekte, Treffer im Namen stehen vorn
    if (words.length) {
      const score = (type: string) => {
        const n = plain(name(type));
        const more = isThingType(type) ? plain(`${t(`maps.builder.words.${type}`, { defaultValue: '' })} ${t(`maps.builder.groups.${THINGS[type].group}`)}`) : '';
        if (!words.every((w) => n.includes(w) || more.includes(w))) return 0;
        return n.startsWith(words[0]) ? 3 : n.includes(words[0]) ? 2 : 1;
      };
      return all.map((type) => [type, score(type)] as const).filter(([, s]) => s).sort((a, b) => b[1] - a[1]).map(([type]) => type);
    }
    return group === 'all' ? all : group === 'own' ? types : THING_TYPES.filter((k) => THINGS[k].group === group);
  }, [q, group, types, own, t]);
  const groups = (['all', ...(onNew ? (['own'] as const) : []), ...THING_GROUPS] as const).map((g) => [g, t(`maps.builder.groups.${g}`)] as const);
  return (
    <>
      <div className="flex shrink-0 items-center gap-1.5">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            className="input !px-9"
            value={q}
            maxLength={40}
            placeholder={t('maps.builder.search')}
            aria-label={t('maps.builder.search')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' ? setQ('') : null)}
          />
          {q && (
            <button type="button" className="absolute right-0 top-1/2 grid h-10 w-9 -translate-y-1/2 place-items-center" onClick={() => setQ('')} aria-label={t('maps.builder.clearSearch')}>
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        {actions}
      </div>
      {!q.trim() && <Chips row label={t('maps.builder.group')} items={groups} value={group} onPick={setGroup} />}
      <Tiles label={t('maps.builder.tools.thing')}>
        {onNew && !q.trim() && (group === 'all' || group === 'own') && (
          <Tile on={false} name={t('maps.builder.newObject')} onClick={onNew}>
            <span className="grid h-11 w-11 place-items-center rounded border-2 border-dashed border-current">
              <Plus className="h-5 w-5" />
            </span>
          </Tile>
        )}
        {hits.map((k) => (
          <Tile key={k + (ownIdOf(k) ? JSON.stringify(own[ownIdOf(k)!]) : '')} on={value === k} onClick={() => onPick(k)} name={name(k)}>
            <span className="grid h-11 w-11 place-items-center bg-[#b9a27c]">
              <Swatch w={40} h={40} draw={(c) => thingSwatch({ own }, k, c)} />
            </span>
          </Tile>
        ))}
        {!hits.length && q.trim() && <p className="py-3 text-sm lg:col-span-4" role="status">{t('maps.builder.noHits')}</p>}
      </Tiles>
    </>
  );
}
