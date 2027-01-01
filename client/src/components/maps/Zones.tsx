import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudFog, Footprints, Hourglass, Moon, Trash2, X } from 'lucide-react';
import { MAX_ZONE_ROUNDS, ZONE_SIGHTS, gridOf, templatePath, type MapTemplateDto, type MapTemplateEdit, type StoryMapDto, type ZoneSight } from '@zauberbuch/shared';
import { MapPopover } from './MapPopover';
import { gridBoxStyle } from './gridStyle';

/** Was eine geteilte Schablone zu einer bleibenden Zauberfläche macht */
export type ZoneOptions = Required<MapTemplateEdit>;
export const PLAIN_ZONE: ZoneOptions = { label: '', rounds: null, follow: null, sight: 'clear' };

/** Name, Dauer, Figur und Sicht – beim Teilen in der Leiste und später im Fenster an der Fläche */
export function ZoneFields({ value, tokens, autoFog, stacked = false, onChange }: { value: ZoneOptions; tokens: StoryMapDto['tokens']; autoFog: boolean; stacked?: boolean; onChange: (v: Partial<ZoneOptions>) => void }) {
  const { t } = useTranslation();
  const line = stacked ? 'flex items-center justify-between gap-2 text-xs' : 'flex items-center gap-1 text-xs';
  const wide = `input !py-0.5 text-xs ${stacked ? '!w-36' : '!w-24 sm:!w-36'}`;
  // Text und Zahl erst übernehmen, wenn die Eingabe fertig ist: im Fenster geht jede Änderung an den Server
  const [label, setLabel] = useState(value.label);
  const [rounds, setRounds] = useState(String(value.rounds ?? ''));
  useEffect(() => setLabel(value.label), [value.label]);
  useEffect(() => setRounds(String(value.rounds ?? '')), [value.rounds]);
  const typed = (raw: string) => (Number(raw) >= 1 ? Math.min(MAX_ZONE_ROUNDS, Math.round(Number(raw))) : null);
  const saveLabel = () => label.trim() !== value.label && onChange({ label: label.trim() });
  const saveRounds = () => (typed(rounds) !== value.rounds ? onChange({ rounds: typed(rounds) }) : setRounds(String(value.rounds ?? '')));
  return (
    <div className={stacked ? 'space-y-1.5' : 'flex flex-wrap items-center gap-x-2 gap-y-1'} data-testid="zone-fields">
      <label className={line}>
        {t('maps.zone.name')}
        <input className={wide} value={label} maxLength={60} onChange={(e) => (setLabel(e.target.value), !stacked && onChange({ label: e.target.value }))} onBlur={saveLabel} onKeyDown={(e) => e.key === 'Enter' && saveLabel()} placeholder={t('maps.zone.namePlaceholder')} />
      </label>
      <label className={line} title={t('maps.zone.roundsHint')}>
        {t('maps.zone.rounds')}
        <input className="input !w-16 !py-0.5 text-xs" type="number" min={1} max={MAX_ZONE_ROUNDS} value={rounds} onChange={(e) => (setRounds(e.target.value), !stacked && onChange({ rounds: typed(e.target.value) }))} onBlur={saveRounds} onKeyDown={(e) => e.key === 'Enter' && saveRounds()} placeholder="∞" />
      </label>
      <label className={line} title={t('maps.zone.followHint')}>
        {t('maps.zone.follow')}
        <select className={wide} value={value.follow ?? ''} onChange={(e) => onChange({ follow: e.target.value || null })}>
          <option value="">{t('maps.zone.stays')}</option>
          {[...tokens].sort((a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label)).map((tk) => (
            <option key={tk.id} value={tk.id}>
              {tk.label}
            </option>
          ))}
        </select>
      </label>
      <label className={line} title={t('maps.zone.sightHint')}>
        {t('maps.zone.sight')}
        <select className={wide} value={value.sight} onChange={(e) => onChange({ sight: e.target.value as ZoneSight })}>
          {ZONE_SIGHTS.map((s) => (
            <option key={s} value={s}>
              {t(`maps.zone.sights.${s}`)}
            </option>
          ))}
        </select>
      </label>
      {value.sight !== 'clear' && !autoFog && <p className="text-xs text-amber-800 dark:text-amber-300">{t('maps.zone.needsAutoFog')}</p>}
    </div>
  );
}

const LOOK: Record<ZoneSight, { shape: string; manage: string; tag: string }> = {
  clear: { shape: 'fill-fuchsia-500/35 stroke-fuchsia-600', manage: 'fill-fuchsia-500/35 stroke-fuchsia-600', tag: 'bg-fuchsia-900/85' },
  fog: { shape: 'fill-slate-300/85 stroke-slate-100', manage: 'fill-slate-300/55 stroke-slate-100', tag: 'bg-slate-700/90' },
  dark: { shape: 'fill-black/90 stroke-violet-950', manage: 'fill-black/60 stroke-violet-950', tag: 'bg-black/90' },
};
const SIGHT_ICON = { clear: null, fog: CloudFog, dark: Moon } as const;
type Pt = { x: number; y: number };

/** Für alle geteilte Schablonen: Form und Namensschild; wandernde folgen ihrer Figur schon beim Ziehen */
export function ZonesLayer({ map, userId, manage, display, still, moving, onEdit, onRemove }: {
  map: StoryMapDto;
  userId: string | null;
  manage: boolean;
  display: boolean;
  still: boolean;
  /** Figur, die gerade gezogen wird oder eben abgesetzt wurde */
  moving: (Pt & { id: string }) | null;
  onEdit: (id: string, input: MapTemplateEdit) => void;
  onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  if (!map.templates.length) return null;
  const g = gridOf(map);
  const nameOf = (tp: MapTemplateDto) => tp.label || t(`maps.templateShapes.${tp.shape}`);
  /** Weg der Figur, den der Server noch nicht kennt */
  const ahead = (tp: MapTemplateDto): Pt => {
    const tk = moving && moving.id === tp.follow && map.tokens.find((x) => x.id === tp.follow);
    return tk ? { x: moving.x - tk.x, y: moving.y - tk.y } : { x: 0, y: 0 };
  };
  const glides = (tp: MapTemplateDto) => !!tp.follow && !still && moving?.id !== tp.follow;
  return (
    <>
      <svg className="pointer-events-none absolute z-[4]" style={gridBoxStyle(g)} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true" data-testid="shared-templates">
        {map.templates.map((tp) => {
          const cls = `${LOOK[tp.sight][manage ? 'manage' : 'shape']}`;
          const line = { strokeWidth: 2, strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke', 'data-sight': tp.sight } as const;
          if (!tp.follow) return <path key={tp.id} d={templatePath(g, tp.shape, { x: tp.ox, y: tp.oy }, { x: tp.tx, y: tp.ty }, tp.size)} className={cls} {...line} />;
          // wandernde: Form um den Nullpunkt, der Ort als Verschiebung, damit sie mit der Figur gleiten kann
          const a = ahead(tp);
          const at = { x: (tp.ox + a.x - g.gridX0) / g.cell, y: ((tp.oy + a.y) * g.aspect - g.gridY0) / g.cell };
          const zero = { x: g.gridX0, y: g.gridY0 / g.aspect };
          return (
            <g key={tp.id} style={{ transform: `translate(${at.x}px, ${at.y}px)`, transition: glides(tp) ? 'transform 500ms ease-in-out' : 'none' }}>
              <path d={templatePath(g, tp.shape, zero, { x: zero.x + tp.tx - tp.ox, y: zero.y + tp.ty - tp.oy }, tp.size)} className={cls} {...line} />
            </g>
          );
        })}
      </svg>
      {map.templates.map((tp) => {
        const mine = !display && (manage || tp.by === userId);
        const Icon = SIGHT_ICON[tp.sight];
        const a = ahead(tp);
        // an der Figur stünde das Schild auf ihrem Namen: dann an den oberen Rand der Kugel
        const up = tp.follow && tp.shape === 'sphere' ? ((tp.size / 1.5) * g.cell) / g.aspect : 0;
        const tag = (
          <>
            {Icon && <Icon className="h-3 w-3 shrink-0" aria-label={t(`maps.zone.sights.${tp.sight}`)} />}
            {tp.follow && <Footprints className="h-3 w-3 shrink-0" aria-label={t('maps.zone.follow')} />}
            {nameOf(tp)} · {tp.byName}
            {tp.rounds !== null && (
              <span className="flex items-center gap-0.5 rounded bg-white/20 px-1 tabular-nums" title={t('maps.zone.left', { count: tp.rounds })} data-testid="zone-rounds">
                <Hourglass className="h-2.5 w-2.5" aria-hidden="true" />
                {tp.rounds}
              </span>
            )}
          </>
        );
        return (
          <div key={tp.id} className="absolute z-[8] -translate-x-1/2 translate-y-1" style={{ left: `${Math.min(0.97, Math.max(0.03, tp.ox + a.x)) * 100}%`, top: `${Math.min(0.97, Math.max(0, tp.oy + a.y - up)) * 100}%`, transition: glides(tp) ? 'left 500ms ease-in-out, top 500ms ease-in-out' : 'none' }}>
            <span className={`flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold text-white shadow ${LOOK[tp.sight].tag}`}>
              {mine ? (
                <button type="button" className="flex items-center gap-1 rounded hover:bg-white/20" onPointerDown={(e) => e.stopPropagation()} onClick={() => setOpen((x) => (x === tp.id ? null : tp.id))} aria-expanded={open === tp.id} title={t('maps.zone.edit')}>
                  {tag}
                </button>
              ) : (
                tag
              )}
              {mine && (
                <button type="button" className="ml-0.5 rounded hover:bg-white/20" onPointerDown={(e) => e.stopPropagation()} onClick={() => onRemove(tp.id)} aria-label={`${t('maps.sharedTemplate.remove')}: ${nameOf(tp)}`}>
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
            {mine && open === tp.id && (
              <MapPopover label={nameOf(tp)} className="w-64" onClose={() => setOpen(null)}>
                <p className="mb-1.5 font-semibold">{nameOf(tp)}</p>
                <ZoneFields stacked value={tp} tokens={map.tokens} autoFog={map.autoFog && map.fogEnabled} onChange={(v) => onEdit(tp.id, v)} />
                <button type="button" className="btn-ghost mt-2 !px-2 !py-0.5 text-xs text-red-700 dark:text-red-400" onClick={() => (setOpen(null), onRemove(tp.id))}>
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('maps.sharedTemplate.remove')}
                </button>
              </MapPopover>
            )}
          </div>
        );
      })}
    </>
  );
}
