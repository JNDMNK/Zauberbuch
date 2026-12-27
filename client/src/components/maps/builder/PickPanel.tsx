import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BrickWall, Copy, House, Lock, LockOpen, Minus, Pencil, Plus, Sun, Trash2, X } from 'lucide-react';
import { FLOORS, MAX_OPENING, WALL_STYLE_KEYS, type Floor, type OpeningKind, type PickedOpening, type PickedRoom, type PickedWall, type StartSide, type WallStyle } from '@zauberbuch/shared';
import { Chips, PickTiles } from './controls';
import { floorSwatch, wallSwatch } from './paint';
import type { Quick } from './quick';

/** Fenster direkt am angetippten Teil der Karte („Auswählen“): was sich dort ändern lässt */
export function PickFrame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate pl-1 font-display text-base font-bold">{title}</p>
        <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
          <X className="h-5 w-5" />
        </button>
      </div>
      {children}
    </div>
  );
}
const KINDS: OpeningKind[] = ['door', 'gate', 'secret', 'window'];
const wide = 'btn-secondary min-h-11 w-full';

export function OpeningPick({ opening, locked, lock, onKind, onWidth, onLock, onClose }: { opening: PickedOpening; locked: boolean; /** Schlüssel und SG, nur bei verschlossenen Türen */ lock?: ReactNode; onKind: (k: OpeningKind) => void; onWidth: (n: number) => void; onLock: () => void; /** wieder Mauer daraus machen */ onClose: () => void }) {
  const { t } = useTranslation();
  const p = (k: string, o?: Record<string, unknown>) => t(`maps.builder.pickPanel.${k}`, o);
  return (
    <>
      <Chips label={t('maps.wallMode')} items={KINDS.map((k) => [k, t(`maps.wallModes.${k}`)] as const)} value={opening.kind} onPick={onKind} />
      <div className="flex items-center gap-2">
        <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" disabled={opening.n <= 1} onClick={() => onWidth(opening.n - 1)} aria-label={p('narrower')} title={p('narrower')}>
          <Minus className="h-4 w-4" />
        </button>
        <span className="flex-1 text-center font-semibold" role="status">{p('width', { count: opening.n })}</span>
        <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" disabled={opening.n >= MAX_OPENING} onClick={() => onWidth(opening.n + 1)} aria-label={p('wider')} title={p('wider')}>
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {opening.kind !== 'window' && (
        <button type="button" className={`${locked ? 'btn-primary' : 'btn-secondary'} min-h-11 w-full`} aria-pressed={locked} onClick={onLock}>
          {locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
          {locked ? p('locked') : t('maps.builder.lock')}
        </button>
      )}
      {opening.kind !== 'window' && locked && lock}
      <button type="button" className={wide} onClick={onClose}>
        <BrickWall className="h-4 w-4" />
        {p('close')}
      </button>
    </>
  );
}

function StyleTiles({ value, quick, onPick }: { value: WallStyle; quick: Quick; onPick: (s: WallStyle) => void }) {
  const { t } = useTranslation();
  return <PickTiles row kind="wall" label={t('maps.builder.wallStyle')} all={WALL_STYLE_KEYS} value={value} quick={quick} name={(k) => t(`maps.builder.wallStyles.${k}`)} draw={wallSwatch} onPick={onPick} />;
}
export function WallPick({ wall, quick, onStyle, onInsert, onRemove }: { wall: PickedWall; quick: Quick; onStyle: (s: WallStyle) => void; onInsert: (k: OpeningKind) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const p = (k: string) => t(`maps.builder.pickPanel.${k}`);
  return (
    <>
      {wall.spot && (
        <div role="group" aria-label={p('insert')} className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">{p('insert')}:</span>
          {KINDS.map((k) => (
            <button key={k} type="button" className="chip-off min-h-11" onClick={() => onInsert(k)}>
              {t(`maps.wallModes.${k}`)}
            </button>
          ))}
        </div>
      )}
      <StyleTiles value={wall.style} quick={quick} onPick={onStyle} />
      <button type="button" className={`${wide} text-red-800 dark:text-red-300`} onClick={onRemove}>
        <Trash2 className="h-4 w-4" />
        {p('removeWall')}
      </button>
    </>
  );
}

const FLOOR_KEYS = (Object.keys(FLOORS) as Floor[]).filter((f) => f !== '.');
export function RoomPick({ room, open, roofs, quick, onFloor, onStyle, onRoof, onArea }: { room: PickedRoom; /** ohne Dach */ open: boolean; /** Räume sind überdacht (Karten-Einstellung) */ roofs: boolean; quick: Quick; onFloor: (f: Floor) => void; onStyle: (s: WallStyle) => void; onRoof: (whole: boolean) => void; onArea: () => void }) {
  const { t } = useTranslation();
  const p = (k: string) => t(`maps.builder.pickPanel.${k}`);
  const [part, setPart] = useState<'floor' | 'wall'>('floor');
  return (
    <>
      <Chips label={t('maps.builder.roomPart')} items={[['floor', p('floor')], ['wall', p('style')]]} value={part} onPick={setPart} />
      {part === 'floor' ? (
        <PickTiles row kind="floor" label={t('maps.builder.floorStyle')} all={FLOOR_KEYS} value={room.floor} quick={quick} name={(f) => t(`maps.builder.floors.${FLOORS[f].key}`)} draw={floorSwatch} onPick={onFloor} />
      ) : (
        <StyleTiles value={room.style} quick={quick} onPick={onStyle} />
      )}
      {roofs ? (
        <div role="group" aria-label={t('maps.builder.tools.roof')} className="space-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold" role="status">
            {open ? <Sun className="h-4 w-4" /> : <House className="h-4 w-4" />}
            {p(open ? 'roofOff' : 'roofOn')}. {p(open ? 'putOn' : 'takeOff')}:
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className="chip-off min-h-11" onClick={() => onRoof(true)}>{p('roofAll')}</button>
            <button type="button" className="chip-off min-h-11" onClick={() => onRoof(false)}>{p('roofOne')}</button>
          </div>
        </div>
      ) : null}
      <button type="button" className={wide} onClick={onArea}>
        <Copy className="h-4 w-4" />
        {p('area')}
      </button>
    </>
  );
}

/** Falle, Notiz, Brief, Übergang oder Startplatz */
export function MarkPick({ side, onSide, onEdit, onRemove }: { /** nur Startplätze */ side?: StartSide; onSide: (s: StartSide) => void; onEdit: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      {side ? (
        <Chips label={t('maps.builder.pickPanel.start')} items={[['party', t('maps.start.party')], ['foe', t('maps.start.foe')]]} value={side} onPick={onSide} />
      ) : (
        <button type="button" className={wide} onClick={onEdit}>
          <Pencil className="h-4 w-4" />
          {t('maps.builder.pickPanel.edit')}
        </button>
      )}
      <button type="button" className={`${wide} text-red-800 dark:text-red-300`} onClick={onRemove}>
        <Trash2 className="h-4 w-4" />
        {t('common.delete')}
      </button>
    </>
  );
}
