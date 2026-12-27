import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices } from 'lucide-react';
import { DUNGEON_STYLES, GROWTH, VILLAGE_STYLES, WILD_STYLES, generateDungeon, generateVillage, generateWild, type DungeonStyle, type Growth, type MapPlan, type RoomTemplateDto, type VillageStyle, type WildStyle } from '@zauberbuch/shared';
import { api } from '../../../lib/api';
import { Chips } from './controls';
import { renderPlan } from './paint';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const KINDS = ['dungeon', 'wild', 'village'] as const;

/** „Karte auswürfeln“: Dungeon, Wildnis oder Dorf, dazu Größe und Stil; so oft würfeln, bis sie gefällt, dann im Editor weiterbauen */
export function RollMapForm({ storyId, sizes, onBuild }: { storyId: string; sizes: readonly (readonly [string, number, number])[]; onBuild: (name: string, plan: MapPlan) => void }) {
  const { t } = useTranslation();
  const d = (k: string, o?: Record<string, unknown>) => t(`maps.builder.roll.${k}`, o);
  const [name, setName] = useState('');
  const [size, setSize] = useState(1);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('dungeon');
  const [dungeon, setDungeon] = useState<DungeonStyle>('dungeon');
  const [wild, setWild] = useState<WildStyle>('forest');
  const [village, setVillage] = useState<VillageStyle>('farm');
  const [growth, setGrowth] = useState<Growth>('normal');
  const [trail, setTrail] = useState(true);
  const [river, setRiver] = useState(false);
  const [palisade, setPalisade] = useState(false);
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
  const plan = useMemo(() => {
    const base = { cols, rows, seed };
    if (kind === 'wild') return generateWild({ ...base, style: wild, growth, trail, river });
    if (kind === 'village') return generateVillage({ ...base, style: village, palisade });
    return generateDungeon({ ...base, style: dungeon, rooms: mine ? rooms.map((r) => r.plan) : [] });
  }, [cols, rows, seed, kind, dungeon, wild, village, growth, trail, river, palisade, mine, rooms]);
  const fallback = d(`styles.${kind}.${{ dungeon, wild, village }[kind]}`);
  const check = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className="h-5 w-5" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => void renderPlan(plan, 1100 / plan.cols, canvas.current!), [plan]);
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), onBuild(name.trim() || fallback, plan))}>
      <Chips label={d('kind')} items={KINDS.map((k) => [k, d(`kinds.${k}`)] as const)} value={kind} onPick={setKind} />
      <label className="block">
        <span className="label">{t('maps.builder.name')}</span>
        <input className="input" value={name} maxLength={100} placeholder={fallback} onChange={(e) => setName(e.target.value)} />
      </label>
      <div>
        <span className="label">{t('maps.builder.size')}</span>
        <Chips label={t('maps.builder.size')} items={sizes.map(([k, w, h], n) => [n, `${t(`maps.builder.sizes.${k}`)}, ${w} × ${h}`] as const)} value={size} onPick={setSize} />
      </div>
      <div>
        <span className="label">{d('style')}</span>
        {kind === 'dungeon' && <Chips label={d('style')} items={DUNGEON_STYLES.map((k) => [k, d(`styles.dungeon.${k}`)] as const)} value={dungeon} onPick={setDungeon} />}
        {kind === 'wild' && <Chips label={d('style')} items={WILD_STYLES.map((k) => [k, d(`styles.wild.${k}`)] as const)} value={wild} onPick={setWild} />}
        {kind === 'village' && <Chips label={d('style')} items={VILLAGE_STYLES.map((k) => [k, d(`styles.village.${k}`)] as const)} value={village} onPick={setVillage} />}
      </div>
      {kind === 'wild' && (
        <div>
          <span className="label">{t('maps.builder.scatter.density')}</span>
          <Chips label={t('maps.builder.scatter.density')} items={GROWTH.map((k) => [k, t(`maps.builder.scatter.densities.${k}`)] as const)} value={growth} onPick={setGrowth} />
        </div>
      )}
      {kind === 'wild' && <div className="flex flex-wrap gap-x-6">{check(d('trail'), trail, setTrail)}{check(d('river'), river, setRiver)}</div>}
      {kind === 'village' && check(d('palisade'), palisade, setPalisade)}
      {kind === 'dungeon' && rooms.length > 0 && check(d('useRooms'), mine, setMine)}
      <canvas ref={canvas} className="block w-full rounded-lg" style={{ aspectRatio: `${cols} / ${rows}` }} role="img" aria-label={d('preview')} data-testid="roll-preview" />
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
