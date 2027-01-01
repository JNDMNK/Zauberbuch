import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bomb, EyeOff, Flame, FlameKindling, Joystick, Lock, Pin, Signpost, Skull, StickyNote, Trash2, Users, X } from 'lucide-react';
import { MAP_COLORS, METERS_PER_CELL, decodeFog, bindLinks, gridOf, onPassage, planPassages, lightPolygons, reliefOf, sightPath, toCell, templatePath, type MapGrid, type MapLeverDto, type MapPinDto, type MapLight, type MapLink, type MapNote, type MapTrap, type StoryMapDto } from '@zauberbuch/shared';
import { Modal } from '../Modal';
import { MapPopover } from './MapPopover';
import { gridBoxStyle } from './gridStyle';
import { withWidth } from '../../lib/imageSize';

type Pt = { x: number; y: number };

/** Übergänge zu anderen Karten (Treppen, Türen): Symbol mit Beschriftung, Klick öffnet die Aktionen */
export function LinksLayer({
  map,
  manage,
  editing,
  inCombat,
  onEdit,
  onTravel,
  onOpenMap,
  onMove,
}: {
  map: Pick<StoryMapDto, 'links'>;
  manage: boolean;
  editing: boolean;
  inCombat: boolean;
  onEdit: (l: MapLink) => void;
  onTravel: (l: MapLink, withCombat: boolean) => void;
  onOpenMap?: (mapId: string) => void;
  /** DM im Werkzeug „Übergang“: Symbol per Ziehen verschieben */
  onMove?: (l: MapLink, x: number, y: number) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  return (
    <>
      {map.links.map((l) => {
        const pos = drag?.id === l.id ? drag : l;
        return (
        <div key={l.id} className="absolute z-[7] -translate-x-1/2 -translate-y-1/2" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}>
          <button
            type="button"
            className={`flex h-7 w-7 touch-none items-center justify-center rounded-full border-2 border-white bg-indigo-700 text-white shadow-lg ${editing && onMove ? 'cursor-move' : ''} ${drag?.id === l.id && drag.moved ? 'ring-4 ring-indigo-300' : ''}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!editing || !onMove) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ id: l.id, x: l.x, y: l.y, moved: false });
            }}
            onPointerMove={(e) => {
              if (drag?.id !== l.id) return;
              const stage = (e.currentTarget.parentElement?.offsetParent as HTMLElement | null)?.getBoundingClientRect();
              if (!stage?.width) return;
              const x = Math.max(0, Math.min(1, (e.clientX - stage.left) / stage.width));
              const y = Math.max(0, Math.min(1, (e.clientY - stage.top) / stage.height));
              if (drag.moved || Math.hypot(x - l.x, y - l.y) * stage.width > 4) setDrag({ id: l.id, x, y, moved: true });
            }}
            onPointerUp={() => {
              if (drag?.id === l.id && drag.moved) onMove?.(l, drag.x, drag.y);
            }}
            onClick={() => {
              if (drag?.id === l.id) {
                const wasMoved = drag.moved;
                setDrag(null);
                if (wasMoved) return;
              }
              if (editing) onEdit(l);
              else setOpen((o) => (o === l.id ? null : l.id));
            }}
            aria-label={`${t('maps.link.link')}: ${l.label || l.targetName}`}
            title={`${l.label || t('maps.link.link')} → ${l.targetName}`}
          >
            <Signpost className="h-4 w-4" />
          </button>
          {l.label && <span className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded bg-indigo-950/80 px-1 text-[10px] font-semibold text-white">{l.label}</span>}
          {open === l.id && (
            <MapPopover label={`${t('maps.link.link')}: ${l.label || l.targetName}`} gap={l.label ? 20 : 6} className="w-64 space-y-1" onClose={() => setOpen(null)}>
              <p className="flex items-center justify-between gap-2 font-semibold">
                <span>→ {l.targetName}</span>
                <button type="button" className="btn-icon h-6 w-6" onClick={() => setOpen(null)} aria-label={t('common.close')}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </p>
              {/* im Kampf zuerst: ganzer Kampf geht mit (Spieler und Tisch-Anzeige folgen der neuen Karte) */}
              {manage && inCombat && (
                <button type="button" className="btn-primary w-full !py-1 text-sm" onClick={() => (setOpen(null), onTravel(l, true))}>
                  {t('maps.link.travelCombat')}
                </button>
              )}
              {manage && (
                <button type="button" className={`${inCombat ? 'btn-secondary' : 'btn-primary'} w-full !py-1 text-sm`} onClick={() => (setOpen(null), onTravel(l, false))}>
                  {t(inCombat ? 'maps.link.travelPartyOnly' : 'maps.link.travelParty')}
                </button>
              )}
              {onOpenMap && (
                <button type="button" className="btn-ghost w-full !py-1 text-sm" onClick={() => (setOpen(null), onOpenMap(l.targetMapId))}>
                  {t('maps.link.view', { name: l.targetName })}
                </button>
              )}
              {manage && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.link.travelHint')}</p>}
            </MapPopover>
          )}
        </div>
        );
      })}
    </>
  );
}

/** Treppen und Leitern einer selbst gebauten Zielkarte, dort lässt sich gut ankommen */
const passagesOf = (m: StoryMapDto | undefined) => (m?.plan ? planPassages(m.plan) : []);
/** vorgeschlagener Ankunftspunkt: die erste Treppe, die noch nirgends hinführt, sonst die Kartenmitte */
function arrivalOn(m: StoryMapDto | undefined): { tx: number; ty: number } {
  const taken = m?.plan ? new Set(bindLinks(m.plan, m.links).map((l) => l.id)) : null;
  const free = passagesOf(m).find((q) => !taken!.has(`plan-${q.id}`));
  return free ? { tx: free.x, ty: free.y } : { tx: 0.5, ty: 0.5 };
}

/** DM: Übergang anlegen/bearbeiten – Zielkarte und Ankunftspunkt (Klick ins Vorschaubild), optional Rückweg */
export function LinkDialog({
  map,
  maps,
  link,
  wantsBack,
  hasBack,
  onClose,
  onSave,
  onDelete,
}: {
  /** Karte, auf der der Übergang liegt (id null = im Editor, noch nicht gespeichert) */
  map: { id: string | null; name: string; links: { id: string }[] };
  maps: StoryMapDto[];
  link: MapLink;
  /** im Editor: Rückweg schon vorgemerkt? */
  wantsBack?: boolean;
  /** im Editor: führt von der Zielkarte schon ein Weg hierher zurück? Sonst wird er nur beim Anlegen angeboten */
  hasBack?: (targetMapId: string) => boolean;
  onClose: () => void;
  onSave: (l: MapLink, back: boolean) => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const others = maps.filter((m) => m.id !== map.id);
  const isNew = !map.links.some((x) => x.id === link.id);
  const [l, setL] = useState<MapLink>(link.targetMapId ? link : { ...link, targetMapId: others[0]?.id ?? '', ...arrivalOn(others[0]) });
  const [back, setBack] = useState(wantsBack ?? isNew);
  const offerBack = hasBack ? !hasBack(l.targetMapId) : isNew;
  const target = others.find((m) => m.id === l.targetMapId);
  return (
    <Modal open onClose={onClose} title={isNew ? t('maps.link.add') : t('maps.link.edit')} size="max-w-xl">
      {others.length === 0 ? (
        <p className="text-sm">{t('maps.link.noOtherMaps')}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(l, offerBack && back);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{t('maps.link.label')}</span>
              <input className="input" value={l.label} maxLength={60} autoFocus placeholder={t('maps.link.labelPlaceholder')} onChange={(e) => setL({ ...l, label: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">{t('maps.link.target')}</span>
              <select className="input" value={l.targetMapId} onChange={(e) => setL({ ...l, targetMapId: e.target.value, ...arrivalOn(others.find((m) => m.id === e.target.value)) })}>
                {others.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {target && (
            <div>
              <p className="label">{t('maps.link.arrival')}</p>
              {/* so breit wie das Bild: seitliche Ränder würden den Punkt verschieben */}
              <div
                className="relative mx-auto w-fit cursor-crosshair overflow-hidden rounded ring-1 ring-parchment-400/60 dark:ring-night-700"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
                  const q = passagesOf(target).find((k) => onPassage(target, k, x, y));
                  setL({ ...l, tx: q?.x ?? x, ty: q?.y ?? y });
                }}
                data-testid="arrival-picker"
              >
                <img src={withWidth(target.imageUrl, 960)} alt={target.name} className="block max-h-72 max-w-full" draggable={false} />
                {passagesOf(target).map((q) => (
                  <span key={q.id} className="pointer-events-none absolute rounded border-2 border-indigo-300 bg-indigo-500/30" style={{ left: `${(q.x - q.w / 2 / target.cols) * 100}%`, top: `${(q.y - q.h / 2 / target.rows) * 100}%`, width: `${(q.w / target.cols) * 100}%`, height: `${(q.h / target.rows) * 100}%` }} />
                ))}
                <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-indigo-700 shadow" style={{ left: `${l.tx * 100}%`, top: `${l.ty * 100}%` }} />
              </div>
              <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t(passagesOf(target).length ? 'maps.link.arrivalHintStairs' : 'maps.link.arrivalHint')}</p>
            </div>
          )}
          {offerBack && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} />
              {t('maps.link.back', { name: map.name })}
            </label>
          )}
          <div className="flex justify-end gap-2">
            {onDelete && !isNew && (
              <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" onClick={onDelete}>
                <Trash2 className="h-4 w-4" />
                {t('common.delete')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={!l.targetMapId}>
              {t('common.save')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** schwieriges Gelände: schraffierte Felder */
/** `all`: beim Malen auch dort schraffieren, wo der gezeichnete Boden (Wasser, Eis …) es schon zeigt */
export function TerrainOverlay({ map, cells: marked, all }: { map: StoryMapDto; cells: boolean[]; all: boolean }) {
  const drawn = all ? [] : decodeFog(map.roughFloor, marked.length);
  const cells = marked.map((v, n) => v && !drawn[n]);
  if (!cells.some(Boolean)) return null;
  const g = gridOf(map);
  return (
    <div className="pointer-events-none absolute z-[3] grid" style={gridBoxStyle(g)} aria-hidden="true" data-testid="terrain-overlay">
      {cells.map((v, i) => (
        <div key={i} style={v ? { backgroundImage: 'repeating-linear-gradient(45deg, rgba(120,72,20,0.55) 0 2px, transparent 2px 7px)' } : undefined} data-terrain={v ? '' : undefined} />
      ))}
    </div>
  );
}

/** feste Lichtquellen: DM sieht Symbole (Klick = an/aus) und den Lichtschein */
export function LightsLayer({ map, editing, onToggle, onRemove }: { map: StoryMapDto; editing: boolean; onToggle: (l: MapLight) => void; onRemove: (l: MapLight) => void }) {
  const { t } = useTranslation();
  const uid = useId();
  // Schein (hell + dämmrig), endet an Mauern und geschlossenen Türen
  const { g, glow } = useMemo(() => {
    const g = gridOf(map);
    const on = map.lights.filter((l) => l.on && l.bright > 0).map((l) => ({ id: l.id, x: l.x, y: l.y, radius: (l.bright * 2) / METERS_PER_CELL }));
    const shapes = lightPolygons(g, map.walls, on, reliefOf(map));
    return { g, glow: on.map((l, n) => ({ ...l, c: toCell(g, l.x, l.y), d: sightPath([shapes[n]]) })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.lights, map.walls, map.heights, map.arcs, map.cols, map.rows, map.gridX0, map.gridY0, map.cell, map.aspect]);
  return (
    <>
      <svg className={`pointer-events-none absolute z-[2] ${map.lightUrl && !editing ? 'opacity-0' : ''}`} style={gridBoxStyle(g)} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true" data-testid="light-glow">
        {glow.map((l, n) => (
          <g key={l.id}>
            <radialGradient id={`${uid}${n}`} gradientUnits="userSpaceOnUse" cx={l.c.x} cy={l.c.y} r={l.radius}>
              <stop offset="0" stopColor="rgb(255,196,64)" stopOpacity={0.36} />
              <stop offset="0.5" stopColor="rgb(255,170,40)" stopOpacity={0.2} />
              <stop offset="1" stopColor="rgb(255,170,40)" stopOpacity={0} />
            </radialGradient>
            <path d={l.d} fill={`url(#${uid}${n})`} />
          </g>
        ))}
      </svg>
      {map.lights.map((l) => (
        <div key={l.id}>
          <button
            type="button"
            className={`absolute z-[7] flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white shadow ${l.on ? 'bg-amber-500 text-white' : 'bg-neutral-600 text-neutral-200'}`}
            style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => (editing ? onRemove(l) : onToggle(l))}
            aria-label={`${t('maps.light.light')}: ${l.label || t('maps.light.light')} (${l.on ? t('maps.light.on') : t('maps.light.off')})`}
            title={editing ? t('maps.light.removeHint') : t('maps.light.toggleHint')}
          >
            {l.on ? <Flame className="h-3.5 w-3.5" /> : <FlameKindling className="h-3.5 w-3.5" />}
          </button>
        </div>
      ))}
    </>
  );
}

/** Schablonen als echte Formen (Kreis, Kegel, Balken, Quadrat) über dem Raster */
export function TemplateShapes({ g, paths, className, testId }: { g: MapGrid; paths: string[]; className: string; testId: string }) {
  return (
    <svg className="pointer-events-none absolute z-[4]" style={gridBoxStyle(g)} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true" data-testid={testId}>
      {paths.map((d, i) => (
        <path key={i} d={d} className={className} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

/** für alle geteilte Schablonen: Form und Namensschild mit Entfernen */
export function SharedTemplates({ map, userId, manage, onRemove }: { map: StoryMapDto; userId: string | null; manage: boolean; onRemove: (id: string) => void }) {
  const { t } = useTranslation();
  if (!map.templates.length) return null;
  const g = gridOf(map);
  return (
    <>
      <TemplateShapes g={g} paths={map.templates.map((tp) => templatePath(g, tp.shape, { x: tp.ox, y: tp.oy }, { x: tp.tx, y: tp.ty }, tp.size))} className="fill-fuchsia-500/35 stroke-fuchsia-600" testId="shared-templates" />
      {map.templates.map((tp) => (
        <div key={tp.id} className="absolute z-[8] -translate-x-1/2 translate-y-1" style={{ left: `${tp.ox * 100}%`, top: `${tp.oy * 100}%` }}>
          <span className="flex items-center gap-1 whitespace-nowrap rounded bg-fuchsia-900/85 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
            {tp.label || t(`maps.templateShapes.${tp.shape}`)} · {tp.byName}
            {(manage || tp.by === userId) && (
              <button type="button" className="ml-0.5 rounded hover:bg-white/20" onPointerDown={(e) => e.stopPropagation()} onClick={() => onRemove(tp.id)} aria-label={`${t('maps.sharedTemplate.remove')}: ${tp.label || tp.shape}`}>
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        </div>
      ))}
    </>
  );
}

export type { Pt };

/** Fallen (nur DM): Bereich und Symbol; scharf rot, entschärft grau */
export function TrapsLayer({ map, editing, onEdit }: { map: MapGrid & Pick<StoryMapDto, 'traps'>; editing: boolean; onEdit: (t: MapTrap) => void }) {
  const { t } = useTranslation();
  const g = gridOf(map);
  return (
    <>
      {map.traps.map((tr) => {
        const size = (tr.radius * 2 + 1) * g.cell;
        return (
          <div key={tr.id}>
            <span
              className={`pointer-events-none absolute z-[3] -translate-x-1/2 -translate-y-1/2 border-2 border-dashed ${tr.armed ? 'border-red-600 bg-red-600/15' : 'border-neutral-500 bg-neutral-500/10'}`}
              style={{ left: `${tr.x * 100}%`, top: `${tr.y * 100}%`, width: `${size * 100}%`, aspectRatio: '1' }}
              aria-hidden="true"
            />
            <button
              type="button"
              className={`absolute z-[7] flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white shadow ${tr.armed ? 'bg-red-700 text-white' : 'bg-neutral-500 text-neutral-100'}`}
              style={{ left: `${tr.x * 100}%`, top: `${tr.y * 100}%` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onEdit(tr)}
              title={`${tr.label || t('maps.trap.trap')}${tr.armed ? '' : ` (${t('maps.trap.disarmed')})`}${tr.note ? ` – ${tr.note}` : ''}`}
              aria-label={`${t('maps.trap.trap')}: ${tr.label || t('maps.trap.trap')}`}
              data-testid="trap"
              data-editing={editing ? '' : undefined}
            >
              <Bomb className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </>
  );
}

/** Startplätze für den Kampf (nur DM); getippt wird auf die Karte darunter */
export function StartsLayer({ map, className = '' }: { map: MapGrid & Pick<StoryMapDto, 'starts'>; className?: string }) {
  const { t } = useTranslation();
  const g = gridOf(map);
  return (
    <>
      {map.starts.map((s) => {
        const Icon = s.side === 'party' ? Users : Skull;
        return (
          <span
            key={s.id}
            role="img"
            aria-label={t(`maps.start.${s.side}`)}
            className={`pointer-events-none absolute z-[2] flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border-2 border-dashed ${s.side === 'party' ? 'border-sky-300 bg-sky-800/70' : 'border-red-300 bg-red-900/70'} text-white ${className}`}
            style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${g.cell * 88}%`, aspectRatio: '1' }}
            data-testid={`start-${s.side}`}
          >
            <Icon className="h-3/5 w-3/5" />
          </span>
        );
      })}
    </>
  );
}

/** Monster, die auf ihren Kampf warten (nur DM). Ohne onOpen reine Anzeige; used = auch die, die schon im Kampf waren */
export function FoesLayer({ map, faces = {}, picked, used, onOpen, className = '' }: { map: MapGrid & Pick<StoryMapDto, 'foes'>; /** Vorlage → Bild */ faces?: Record<string, string>; picked?: Set<string>; used?: boolean; onOpen?: (id: string) => void; className?: string }) {
  const { t } = useTranslation();
  const g = gridOf(map);
  return (
    <>
      {map.foes.filter((f) => used || !f.combatantId).map((f) => (
        <button
          key={f.id}
          type="button"
          tabIndex={onOpen ? 0 : -1}
          onClick={() => onOpen?.(f.id)}
          aria-label={`${t('maps.foe.waiting')}: ${f.name}`}
          title={`${f.name}${f.hidden ? ` (${t('maps.foe.hidden')})` : ''}`}
          className={`absolute z-[4] -translate-x-1/2 -translate-y-1/2 ${onOpen ? 'cursor-pointer' : 'pointer-events-none'} ${f.combatantId ? 'opacity-40 grayscale' : ''} ${className}`}
          style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${g.cell * f.size * 88}%`, containerType: 'inline-size' }}
          data-testid="foe"
        >
          <span className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-full border-2 bg-red-900/75 font-bold text-white shadow ${f.hidden ? 'border-dashed' : ''} ${picked?.has(f.id) ? 'border-amber-300 ring-2 ring-amber-300' : 'border-red-200'}`} style={{ fontSize: '42cqw' }}>
            {faces[f.templateId] && <img src={withWidth(faces[f.templateId], 480)} alt="" draggable={false} className={`absolute inset-0 h-full w-full object-cover ${f.hidden ? 'opacity-50' : ''}`} />}
            {f.hidden ? <EyeOff className="relative h-1/2 w-1/2" /> : !faces[f.templateId] && f.name.slice(0, 2).toUpperCase()}
          </span>
          <span className="pointer-events-none absolute left-1/2 top-full z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-black/70 px-1 text-[10px] font-semibold text-white sm:block">{f.name}</span>
        </button>
      ))}
    </>
  );
}

/** Hebel selbst gebauter Karten; Spieler bekommen nur die, die sie umlegen dürfen */
export function LeversLayer({ map, active, onPull }: { map: StoryMapDto; active: boolean; onPull: (l: MapLeverDto) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {map.levers.map((l) => {
        const label = `${t('maps.lever.pull')}: ${l.name || t(`maps.builder.things.${l.type}`)}`;
        return (
          <button
            key={l.id}
            type="button"
            className={`absolute z-[7] flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-sky-800 text-white shadow ${active ? '' : 'pointer-events-none'}`}
            style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onPull(l)}
            title={label}
            aria-label={label}
            data-testid="lever"
          >
            <Joystick className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </>
  );
}

export function TrapDialog({ trap, onClose, onSave, onDelete }: { trap: MapTrap; onClose: () => void; onSave: (t: MapTrap) => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState(trap);
  const set = (p: Partial<MapTrap>) => setV((x) => ({ ...x, ...p }));
  return (
    <Modal open onClose={onClose} title={t('maps.trap.trap')} size="max-w-md">
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), onSave(v))}>
        <label className="block">
          <span className="label">{t('maps.trap.label')}</span>
          <input className="input" value={v.label} maxLength={60} placeholder={t('maps.trap.labelPlaceholder')} onChange={(e) => set({ label: e.target.value })} autoFocus />
        </label>
        <label className="block">
          <span className="label">{t('maps.trap.note')}</span>
          <textarea className="input" rows={2} value={v.note} maxLength={500} placeholder={t('maps.trap.notePlaceholder')} onChange={(e) => set({ note: e.target.value })} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="label">{t('maps.trap.radius')}</span>
            <select className="input" value={v.radius} onChange={(e) => set({ radius: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t('maps.trap.oneCell') : t('maps.trap.cells', { n: n * 2 + 1 })}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">{t('maps.trap.save')}</span>
            <select className="input" value={v.ability ?? ''} onChange={(e) => set({ ability: (e.target.value || null) as MapTrap['ability'], dc: e.target.value ? (v.dc ?? 13) : null })}>
              <option value="">{t('maps.trap.noSave')}</option>
              {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((a) => (
                <option key={a} value={a}>
                  {t(`sheet.ability.${a}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">{t('saves.dc')}</span>
            <input className="input text-center" type="number" min={1} max={40} disabled={!v.ability} value={v.dc ?? ''} onChange={(e) => set({ dc: Math.max(1, Math.min(40, Number(e.target.value) || 1)) })} />
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={v.armed} onChange={(e) => set({ armed: e.target.checked })} />
            {t('maps.trap.armed')}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={v.once} onChange={(e) => set({ once: e.target.checked })} />
            {t('maps.trap.once')}
          </label>
        </div>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.trap.dialogHint')}</p>
        <div className="flex justify-between gap-2">
          <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onDelete}>
            <Trash2 className="h-4 w-4" />
            {t('common.delete')}
          </button>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Raumnotizen (nur DM): Nadel, Klick zeigt Titel und Text */
export function NotesLayer({ map, editing, onEdit }: { map: Pick<StoryMapDto, 'notes'>; editing: boolean; onEdit: (n: MapNote) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {map.notes.map((n) => (
        <button
          key={n.id}
          type="button"
          className="absolute z-[7] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border-2 border-white bg-teal-700 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow"
          style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%` }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onEdit(n)}
          title={n.title || t('maps.mapNote.note')}
          aria-label={`${t('maps.mapNote.note')}: ${n.title || t('maps.mapNote.note')}`}
          data-testid="map-note"
          data-editing={editing ? '' : undefined}
        >
          <StickyNote className="h-3 w-3" />
          {n.title && <span className="max-w-[8rem] truncate">{n.title}</span>}
        </button>
      ))}
    </>
  );
}

export function NoteDialog({ note, editing, onClose, onSave, onDelete }: { note: MapNote; editing: boolean; onClose: () => void; onSave: (n: MapNote) => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState(note);
  const [edit, setEdit] = useState(editing || (!note.title && !note.text));
  if (!edit)
    return (
      <Modal open onClose={onClose} title={note.title || t('maps.mapNote.note')} size="max-w-lg">
        <div className="space-y-3">
          <p className="whitespace-pre-wrap text-sm leading-relaxed" data-testid="map-note-text">
            {note.text || <span className="italic">{t('maps.mapNote.empty')}</span>}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setEdit(true)}>
              {t('common.edit')}
            </button>
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal open onClose={onClose} title={t('maps.mapNote.note')} size="max-w-lg">
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), onSave(v))}>
        <label className="block">
          <span className="label">{t('maps.mapNote.title')}</span>
          <input className="input" value={v.title} maxLength={80} placeholder={t('maps.mapNote.titlePlaceholder')} onChange={(e) => setV({ ...v, title: e.target.value })} autoFocus />
        </label>
        <label className="block">
          <span className="label">{t('maps.mapNote.text')}</span>
          <textarea className="input" rows={6} value={v.text} maxLength={3000} placeholder={t('maps.mapNote.textPlaceholder')} onChange={(e) => setV({ ...v, text: e.target.value })} />
        </label>
        <div className="flex justify-between gap-2">
          <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onDelete}>
            <Trash2 className="h-4 w-4" />
            {t('common.delete')}
          </button>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

const PIN_BG: Record<MapPinDto['color'], string> = {
  red: 'bg-red-600',
  blue: 'bg-blue-600',
  green: 'bg-green-600',
  amber: 'bg-amber-500',
  purple: 'bg-purple-600',
  black: 'bg-neutral-800',
};
export type PinDraft = Omit<MapPinDto, 'userId' | 'username' | 'mine'> & { userId?: string; username?: string; mine?: boolean };

/** Notiz-Nadeln der Spieler: Stecknadel mit Beschriftung; Klick öffnet Ansicht/Bearbeitung */
export function PinsLayer({ map, onOpen }: { map: StoryMapDto; onOpen: (p: MapPinDto) => void }) {
  const { t } = useTranslation();
  return (
    <>
      {map.pins.map((p) => (
        <button
          key={p.id}
          type="button"
          className="absolute z-[8] flex -translate-x-1/2 -translate-y-full flex-col items-center"
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onOpen(p)}
          title={`${p.label} – ${p.username}`}
          aria-label={`${t('maps.pins.pin')}: ${p.label}`}
          data-testid="map-pin"
        >
          <span className="mb-0.5 flex max-w-[9rem] items-center gap-0.5 truncate rounded bg-white/90 px-1 text-[10px] font-semibold text-neutral-900 shadow">
            {!p.shared && <Lock className="h-2.5 w-2.5 shrink-0" aria-label={t('maps.pins.private')} />}
            <span className="truncate">{p.label}</span>
          </span>
          <Pin className={`h-5 w-5 rounded-full p-0.5 text-white shadow ${PIN_BG[p.color]} ${p.mine ? 'ring-2 ring-yellow-300' : ''}`} />
        </button>
      ))}
    </>
  );
}

export function PinDialog({ pin, canDelete, onClose, onSave, onDelete }: { pin: PinDraft; canDelete: boolean; onClose: () => void; onSave: (p: PinDraft) => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState(pin);
  const isNew = !pin.userId;
  const own = isNew || !!pin.mine;
  if (!own)
    return (
      <Modal open onClose={onClose} title={pin.label} size="max-w-sm">
        <div className="space-y-3">
          <p className="text-sm">{t('maps.pins.by', { name: pin.username })}</p>
          <div className="flex justify-end gap-2">
            {canDelete && (
              <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onDelete}>
                <Trash2 className="h-4 w-4" />
                {t('common.delete')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal open onClose={onClose} title={isNew ? t('maps.pins.new') : t('maps.pins.pin')} size="max-w-sm">
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), v.label.trim() && onSave(v))}>
        <label className="block">
          <span className="label">{t('maps.pins.label')}</span>
          <input className="input" value={v.label} maxLength={80} required placeholder={t('maps.pins.placeholder')} onChange={(e) => setV({ ...v, label: e.target.value })} autoFocus />
        </label>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('maps.color')}>
          {MAP_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={v.color === c} aria-label={t(`maps.colors.${c}`)} onClick={() => setV({ ...v, color: c })} className={`h-6 w-6 rounded-full border-2 ${PIN_BG[c]} ${v.color === c ? 'border-yellow-300 ring-2 ring-yellow-300' : 'border-white'}`} />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.shared} onChange={(e) => setV({ ...v, shared: e.target.checked })} />
          {t('maps.pins.shared')}
        </label>
        <div className="flex justify-between gap-2">
          {!isNew ? (
            <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
