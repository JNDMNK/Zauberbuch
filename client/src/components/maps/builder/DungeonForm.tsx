import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices } from 'lucide-react';
import { DUNGEON_STYLES, generateDungeon, type DungeonStyle, type MapPlan, type RoomTemplateDto } from '@zauberbuch/shared';
import { api } from '../../../lib/api';
import { Chips } from './controls';
import { renderPlan } from './paint';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** „Dungeon auswürfeln“: Größe und Stil wählen, so oft würfeln, bis er gefällt, dann im Editor weiterbauen */
export function DungeonForm({ storyId, sizes, onBuild }: { storyId: string; sizes: readonly (readonly [string, number, number])[]; onBuild: (name: string, plan: MapPlan) => void }) {
  const { t } = useTranslation();
  const d = (k: string, o?: Record<string, unknown>) => t(`maps.builder.dungeon.${k}`, o);
  const [name, setName] = useState('');
  const [size, setSize] = useState(1);
  const [style, setStyle] = useState<DungeonStyle>('dungeon');
  const [seed, setSeed] = useState(newSeed);
  const [rooms, setRooms] = useState<RoomTemplateDto[]>([]);
  const [mine, setMine] = useState(false);
  useEffect(() => {
    let on = true;
    // ohne Vorlagen geht es auch, dann fehlt nur der Schalter
    api.mapRooms(storyId).then((r) => on && setRooms(r.rooms)).catch(() => undefined);
    return () => void (on = false);
  }, [storyId]);
  const [, cols, rows] = sizes[size];
  const plan = useMemo(() => generateDungeon({ cols, rows, style, seed, rooms: mine ? rooms.map((r) => r.plan) : [] }), [cols, rows, style, seed, mine, rooms]);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => void renderPlan(plan, 1100 / plan.cols, canvas.current!), [plan]);
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), onBuild(name.trim() || d(`styles.${style}`), plan))}>
      <label className="block">
        <span className="label">{t('maps.builder.name')}</span>
        <input className="input" value={name} maxLength={100} placeholder={d(`styles.${style}`)} onChange={(e) => setName(e.target.value)} />
      </label>
      <div>
        <span className="label">{t('maps.builder.size')}</span>
        <Chips label={t('maps.builder.size')} items={sizes.map(([k, w, h], n) => [n, `${t(`maps.builder.sizes.${k}`)}, ${w} × ${h}`] as const)} value={size} onPick={setSize} />
      </div>
      <div>
        <span className="label">{d('style')}</span>
        <Chips label={d('style')} items={DUNGEON_STYLES.map((k) => [k, d(`styles.${k}`)] as const)} value={style} onPick={setStyle} />
      </div>
      {rooms.length > 0 && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          {d('useRooms')}
        </label>
      )}
      <canvas ref={canvas} className="block w-full rounded-lg" style={{ aspectRatio: `${cols} / ${rows}` }} role="img" aria-label={d('preview')} data-testid="dungeon-preview" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary min-h-11 flex-1" onClick={() => setSeed(newSeed())}>
          <Dices className="h-4 w-4" />
          {d('again')}
        </button>
        <button type="submit" className="btn-primary min-h-11 flex-1">
          {d('take')}
        </button>
      </div>
    </form>
  );
}
