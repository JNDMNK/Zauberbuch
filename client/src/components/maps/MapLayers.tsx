import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Flame, FlameKindling, Signpost, Trash2, X } from 'lucide-react';
import { gridOf, templateCells, type MapLight, type MapLink, type StoryMapDto } from '@zauberbuch/shared';
import { Modal } from '../Modal';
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
  map: StoryMapDto;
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
            <div className="parchment absolute left-1/2 top-full z-30 mt-5 w-64 -translate-x-1/2 space-y-1 p-2 text-sm shadow-xl" onPointerDown={(e) => e.stopPropagation()}>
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
            </div>
          )}
        </div>
        );
      })}
    </>
  );
}

/** DM: Übergang anlegen/bearbeiten – Zielkarte und Ankunftspunkt (Klick ins Vorschaubild), optional Rückweg */
export function LinkDialog({
  map,
  maps,
  link,
  onClose,
  onSave,
  onDelete,
}: {
  map: StoryMapDto;
  maps: StoryMapDto[];
  link: MapLink;
  onClose: () => void;
  onSave: (l: MapLink, back: boolean) => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const others = maps.filter((m) => m.id !== map.id);
  const isNew = !map.links.some((x) => x.id === link.id);
  const [l, setL] = useState<MapLink>({ ...link, targetMapId: link.targetMapId || others[0]?.id || '' });
  const [back, setBack] = useState(isNew);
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
            onSave(l, isNew && back);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">{t('maps.link.label')}</span>
              <input className="input" value={l.label} maxLength={60} autoFocus placeholder={t('maps.link.labelPlaceholder')} onChange={(e) => setL({ ...l, label: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">{t('maps.link.target')}</span>
              <select className="input" value={l.targetMapId} onChange={(e) => setL({ ...l, targetMapId: e.target.value, tx: 0.5, ty: 0.5 })}>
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
              <div
                className="relative cursor-crosshair overflow-hidden rounded border border-parchment-400/60 dark:border-night-700"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setL({ ...l, tx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), ty: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
                }}
                data-testid="arrival-picker"
              >
                <img src={withWidth(target.imageUrl, 960)} alt={target.name} className="block max-h-72 w-full object-contain" draggable={false} />
                <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-indigo-700 shadow" style={{ left: `${l.tx * 100}%`, top: `${l.ty * 100}%` }} />
              </div>
              <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('maps.link.arrivalHint')}</p>
            </div>
          )}
          {isNew && (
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
export function TerrainOverlay({ map, cells }: { map: StoryMapDto; cells: boolean[] }) {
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
  const g = gridOf(map);
  return (
    <>
      {map.lights.map((l) => {
        const r = ((l.bright * 2) / 1.5) * g.cell; // Radius (hell + dämmrig) in Bildbreiten
        return (
          <div key={l.id}>
            {l.on && <span className="pointer-events-none absolute z-[2] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${r * 200}%`, aspectRatio: '1', background: 'radial-gradient(circle, rgba(255,196,64,0.32) 0%, rgba(255,170,40,0.16) 50%, transparent 72%)' }} aria-hidden="true" />}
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
        );
      })}
    </>
  );
}

/** für alle geteilte Schablonen: Felder und Namensschild mit Entfernen */
export function SharedTemplates({ map, userId, manage, onRemove }: { map: StoryMapDto; userId: string | null; manage: boolean; onRemove: (id: string) => void }) {
  const { t } = useTranslation();
  if (!map.templates.length) return null;
  const g = gridOf(map);
  const hit = new Set<number>();
  for (const tp of map.templates) templateCells(g, tp.shape, { x: tp.ox, y: tp.oy }, { x: tp.tx, y: tp.ty }, tp.size).forEach((i) => hit.add(i));
  return (
    <>
      <div className="pointer-events-none absolute z-[4] grid" style={gridBoxStyle(g)} aria-hidden="true">
        {Array.from({ length: map.cols * map.rows }, (_, i) => (
          <div key={i} className={hit.has(i) ? 'bg-fuchsia-500/35 outline outline-1 outline-fuchsia-600/50' : ''} data-shared-tpl={hit.has(i) ? '' : undefined} />
        ))}
      </div>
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
