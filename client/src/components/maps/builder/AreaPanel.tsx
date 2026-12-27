import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, LayoutTemplate, Pencil, RotateCw, Scaling, Trash2, X } from 'lucide-react';
import { BUILT_IN_GROUPS, type BuiltInGroup, type MapPlan, type RoomTemplateDto } from '@zauberbuch/shared';
import { ConfirmDialog } from '../../ConfirmDialog';
import { Modal } from '../../Modal';
import { Chips, Swatch, Tile, Tiles } from './controls';
import { renderPlan } from './paint';

const GROUPS = Object.keys(BUILT_IN_GROUPS) as BuiltInGroup[];
/** ganzes Kartenstück mittig in ein Vorschaubild zeichnen */
function pieceSwatch(plan: MapPlan, cv: HTMLCanvasElement) {
  const px = Math.min(cv.width / plan.cols, cv.height / plan.rows);
  const img = renderPlan(plan, px);
  cv.getContext('2d')!.drawImage(img, (cv.width - img.width) / 2, (cv.height - img.height) / 2);
}

/** Optionen des Werkzeugs „Bereich“: Auswahl bearbeiten, schwebendes Stück einsetzen, Raumvorlagen */
export function AreaPanel({ size, onResize, mode, rooms, current, onCopy, onRotate, onDelete, onPlace, onCancel, onPick, onSaveRoom, onRename, onDeleteRoom }: {
  /** Größe der Karte, z. B. „24 × 17“ */
  size: string;
  onResize: () => void;
  mode: 'idle' | 'area' | 'float';
  rooms: RoomTemplateDto[];
  /** schwebende eigene Vorlage */
  current: RoomTemplateDto | null;
  onCopy: () => void;
  onRotate: () => void;
  onDelete: () => void;
  onPlace: () => void;
  onCancel: () => void;
  onPick: (plan: MapPlan, id: string | null) => void;
  /** wahr, wenn gespeichert */
  onSaveRoom: (name: string) => Promise<boolean>;
  onRename: (room: RoomTemplateDto, name: string) => Promise<boolean>;
  onDeleteRoom: (room: RoomTemplateDto) => Promise<void>;
}) {
  const { t } = useTranslation();
  const a = (k: string, o?: Record<string, unknown>) => t(`maps.builder.area.${k}`, o);
  const [naming, setNaming] = useState<{ room: RoomTemplateDto | null; name: string } | null>(null);
  const [remove, setRemove] = useState<RoomTemplateDto | null>(null);
  const [group, setGroup] = useState<BuiltInGroup>('rooms');
  const [busy, setBusy] = useState(false);
  const button = (I: typeof Copy, label: string, onClick: () => void, cls = 'btn-secondary') => (
    <button type="button" className={`${cls} min-h-11 shrink-0 !px-3`} onClick={onClick}>
      <I className="h-4 w-4" />
      {label}
    </button>
  );
  const save = async () => {
    if (!naming?.name.trim() || busy) return;
    setBusy(true);
    const ok = naming.room ? await onRename(naming.room, naming.name.trim()) : await onSaveRoom(naming.name.trim());
    setBusy(false);
    if (!ok) return;
    setNaming(null);
    setGroup('rooms');
  };
  return (
    <>
      {mode === 'idle' && <div className="flex shrink-0 pb-2">{button(Scaling, `${t('maps.builder.resize.title')} (${size})`, onResize)}</div>}
      {mode === 'area' && (
        <div className="flex shrink-0 flex-wrap gap-1.5 pb-2" role="group" aria-label={t('maps.builder.tools.select')}>
          {button(Copy, a('copy'), onCopy)}
          {button(RotateCw, t('maps.builder.rotate'), onRotate)}
          {button(LayoutTemplate, a('saveRoom'), () => setNaming({ room: null, name: '' }))}
          {button(Trash2, t('common.delete'), onDelete, 'btn-secondary text-red-800 dark:text-red-300')}
          {button(X, a('deselect'), onCancel)}
        </div>
      )}
      {mode === 'float' && (
        <div className="flex shrink-0 flex-wrap gap-1.5 pb-2" role="group" aria-label={a('floating')}>
          {button(Check, a('place'), onPlace, 'btn-primary')}
          {button(RotateCw, t('maps.builder.rotate'), onRotate)}
          {button(X, t('common.cancel'), onCancel)}
        </div>
      )}
      {mode === 'float' && current && (
        <div className="flex shrink-0 items-center gap-1.5 pb-2">
          <span className="min-w-0 flex-1 truncate font-semibold">{current.name}</span>
          <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={() => setNaming({ room: current, name: current.name })} aria-label={a('rename')} title={a('rename')}>
            <Pencil className="h-4 w-4" />
          </button>
          <button type="button" className="btn-icon h-11 w-11 shrink-0 text-red-800 dark:text-red-300" onClick={() => setRemove(current)} aria-label={a('deleteRoom')} title={a('deleteRoom')}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      {mode !== 'area' && (
        // am Handy läge die Liste sonst über dem Stück, das gerade seinen Platz sucht
        <div className={`flex-col gap-2 ${mode === 'float' ? 'hidden lg:flex' : 'flex'}`}>
          <p className="shrink-0 text-sm font-semibold">{a('rooms')}</p>
          <Chips row label={a('rooms')} items={GROUPS.map((g) => [g, a(`groups.${g}`)] as const)} value={group} onPick={setGroup} />
          <Tiles label={a('rooms')}>
            {/* eigene Vorlagen stehen vorn bei den Räumen */}
            {group === 'rooms' && rooms.map((r) => (
              <Tile key={r.id} on={current?.id === r.id} name={r.name} onClick={() => onPick(r.plan, r.id)}>
                <Swatch w={56} h={56} draw={(c) => pieceSwatch(r.plan, c)} />
              </Tile>
            ))}
            {Object.entries<() => MapPlan>(BUILT_IN_GROUPS[group]).map(([k, make]) => (
              <Tile key={k} on={false} name={a(`builtIn.${k}`)} onClick={() => onPick(make(), null)}>
                <Swatch w={56} h={56} draw={(c) => pieceSwatch(make(), c)} />
              </Tile>
            ))}
          </Tiles>
        </div>
      )}
      {naming && (
        <Modal open title={a(naming.room ? 'rename' : 'saveRoom')} onClose={() => !busy && setNaming(null)} size="max-w-md">
          <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void save())}>
            <label className="block">
              <span className="label">{t('maps.builder.name')}</span>
              <input className="input" autoFocus value={naming.name} maxLength={60} placeholder={a('namePlaceholder')} onChange={(e) => setNaming({ ...naming, name: e.target.value })} />
            </label>
            {!naming.room && <p className="text-sm">{a('shared')}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => setNaming(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn-primary min-h-11" disabled={busy || !naming.name.trim()}>
                {t('common.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      <ConfirmDialog
        open={!!remove}
        title={a('deleteTitle')}
        message={a('deleteText', { name: remove?.name ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setRemove(null)}
        onConfirm={() => {
          const r = remove!;
          setRemove(null);
          void onDeleteRoom(r);
        }}
      />
    </>
  );
}
