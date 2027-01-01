import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Bomb, Flag, VenetianMask, Mail, Package, StickyNote, Sun, BrickWall, Brush, CircleUser, DoorClosed, DoorOpen, Eraser, Fence, Grid3x3, Lock, Ruler, Eye, EyeOff, Hand, Hammer, MapPin, Minus, ScanEye, Plus, Presentation, Pencil, PenLine, Radio, Signpost, Mountain, Flame, Pin, Users, Scan, Settings2, Shapes, Trash2, X } from 'lucide-react';
import { useLiveEvent, useLiveEventRaw } from '../../hooks/useLiveEvents';
import { type MapStrokeDto, spellRounds, spellSight, foeGroups, derivePlan, isPlanPart, MAX_MAP_LETTERS, MAX_STARTS, START_SIDES, type StartSide, type MapLetter, MAP_COLORS, METERS_PER_CELL, gridDistance, cellAt, cellRect, cellIndexAt, findRooms, toCell, decodeFog, encodeFog, gridOf, snapToGrid, reachableCells, reliefOf, templateCells, templateOrigin, templatePath, tokenCells, tokenDistanceM, TEMPLATE_SHAPES, TEMPLATE_DEFAULT_SIZE, spellArea, spellRangeMeters, type TemplateShape, type MapGrid, type MapMarker, type NpcAttitude, type MapToken, type MapWall, type MapBoardDto, type MapLeverDto, type MapLink, type MapTrap, type MapNote, type DisplaySettingsDto, type DisplayState, type Condition, type StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { ShowOnDisplayButton } from '../display/DisplayControls';
import { DropdownMenu as MapMenu, MENU_ITEM } from '../DropdownMenu';
import { IMAGE_WIDTHS, screenWidth, withWidth } from '../../lib/imageSize';
import { gridBoxStyle } from './gridStyle';
import { DmFog } from './SightFog';
import { useNavigate } from 'react-router-dom';
import { FoeStart } from './FoeStart';
import { HazardBox } from './HazardBox';
import { MapPopover } from './MapPopover';
import { DoorLockSettings, DoorTry, KeysDialog } from './Locks';
import { LiquidLayer } from './LiquidLayer';
import { MoodLayer } from './MoodLayer';
import { useStoredFlag } from '../../hooks/useStoredFlag';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { CONDITION_ICONS } from './conditionIcons';
import { useStoryNpcs } from '../npcs/useStoryNpcs';
import { PLAIN_ZONE, ZoneFields, ZonesLayer, type ZoneOptions } from './Zones';
import { LeversLayer, LightsLayer, LinkDialog, LinksLayer, NoteDialog, NotesLayer, PinDialog, PinsLayer, type PinDraft, FoesLayer, StartsLayer, TemplateShapes, TerrainOverlay, TrapDialog, TrapsLayer } from './MapLayers';
import { ContainerDialog, ContainersLayer, newContainer, showContainer, useContainers, type EditContainer } from './Containers';
import { LettersLayer } from '../letters/LettersLayer';
import { PlaceLetterDialog } from '../letters/LetterForms';
import { MapLetterDialog } from '../letters/LetterView';
import { BoardBar, BoardDialog, BoardsLayer } from './Boards';
import { RouteLayer } from '../travel/RouteLayer';
import { TvFrameLayer, TvViewMenu } from './TvFrame';
import { useTvLayout } from './useTvLayout';
import { SightLineLayer, SightPanel, useSight, type SightPick } from './SightLine';
import { DrawBar, DrawLayer, useDrawings, useDrawStyle, WipeButton } from './Drawing';
import { useAuth } from '../../context/AuthContext';
export { gridBoxStyle };

const PIN_CLS: Record<MapMarker['color'], string> = {
  red: 'bg-red-600',
  blue: 'bg-blue-600',
  green: 'bg-emerald-600',
  amber: 'bg-amber-500',
  purple: 'bg-purple-600',
  black: 'bg-neutral-900',
};

const TALL_PAD = '3.5rem';
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4];
type Tool = 'container' | 'view' | 'reveal' | 'hide' | 'marker' | 'token' | 'ping' | 'grid' | 'measure' | 'walls' | 'template' | 'link' | 'terrain' | 'light' | 'trap' | 'note' | 'letter' | 'pin' | 'sight' | 'start' | 'draw';
const LIGHT_SIZES = [1.5, 6, 9, 12];
const TEMPLATE_SIZES = [1.5, 3, 4.5, 6, 9, 12, 18, 30];
type WallMode = 'wall' | 'door' | 'secret' | 'window' | 'room' | 'erase' | 'sky';
type Pt = { x: number; y: number };
/** Kampfinfos je Teilnehmer (verknüpfter Kampf) */
export interface TokenCombatInfo {
  active: boolean;
  status: 'unharmed' | 'injured' | 'bloodied' | 'down';
  hpPct: number | null;
  conditions: string[];
  /** Zustände als Schlüssel (für Symbole) */
  conditionKeys?: Condition[];
  /** Bewegungsrate in Metern (null = unbekannt) */
  speed?: number | null;
  /** in diesem Zug schon zurückgelegte Meter */
  moved?: number;
}
type Ping = { id: string; x: number; y: number; by: string };

/**
 * Karte mit Nebel des Krieges und Markierungen. DM: aufdecken/verdecken mit Pinsel, Markierungen setzen, freigeben;
 * Spieler: nur ansehen (Nebel deckend, nur sichtbare Markierungen).
 */
export function MapViewer({
  map,
  onBuild,
  manage,
  onChange,
  characters = [],
  combat,
  selectedCombatantId,
  onSelectCombatant,
  compact = false,
  display = false,
  tall = false,
  fitHeight = '80vh',
  storyId,
  displayState,
  maps = [],
  initiative,
  onOpenMap,
  onTraveled,
  encounterId,
  loadDrawings,
  drawingsKey = 0,
}: {
  map: StoryMapDto;
  manage: boolean;
  onChange?: (m: StoryMapDto) => void;
  characters?: { id: string; name: string }[];
  /** verknüpfter Kampf: Zug, TP und Zustände auf den Figuren */
  combat?: Record<string, TokenCombatInfo>;
  selectedCombatantId?: string | null;
  onSelectCombatant?: (id: string) => void;
  /** kleinere Höhe (neben den Kampfkarten) */
  compact?: boolean;
  /** fast die ganze Fensterhöhe nutzen (Kampf: „Nur Karte“) */
  tall?: boolean;
  /** Tisch-Anzeige: ohne Bedienelemente, ganze Karte in der verfügbaren Höhe */
  display?: boolean;
  fitHeight?: string;
  /** Geschichte (DM: Knopf „Auf Tisch-Anzeige“) */
  storyId?: string;
  /** was „Auf Tisch-Anzeige“ schickt (Kampfhilfe: der ganze Kampf); sonst diese Karte */
  displayState?: DisplayState;
  /** Kampf: Zugreihenfolge für die Leiste über der Karte */
  initiative?: { id: string; name: string; active: boolean; down: boolean; kind: 'character' | 'monster' | 'ally'; hidden?: boolean }[];
  /** alle Karten der Geschichte (Ziele für Übergänge) */
  maps?: StoryMapDto[];
  /** Übergang: Zielkarte ansehen bzw. nach der Reise öffnen */
  onOpenMap?: (mapId: string) => void;
  onTraveled?: (m: StoryMapDto) => void;
  /** verknüpfter Kampf (Übergang: Kampf zieht mit) */
  encounterId?: string;
  /** Tisch-Anzeige: Zeichnungen über den geheimen Link laden; drawingsKey ändert sich nach einem Verbindungsabbruch */
  loadDrawings?: (mapId: string) => Promise<MapStrokeDto[]>;
  drawingsKey?: number;
  /** selbst gebaute Karte im Karten-Editor öffnen */
  onBuild?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const count = map.cols * map.rows;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(() => gridOf(map), [map.cols, map.rows, map.gridX0, map.gridY0, map.cell, map.aspect]);
  /** echtes Seitenverhältnis des Bildes (für die Kalibrierung) */
  const [imgAspect, setImgAspect] = useState(map.aspect);
  const [partyPreview, setPartyPreview] = useState(false);
  const [showGrid, setShowGrid] = useState(() => {
    try {
      return localStorage.getItem('zb-map-grid') !== '0';
    } catch {
      return true;
    }
  });
  const toggleGrid = (v: boolean) => {
    setShowGrid(v);
    try {
      localStorage.setItem('zb-map-grid', v ? '1' : '0');
    } catch {
      /* egal */
    }
  };
  const [cells, setCells] = useState(() => decodeFog(map.fog, count));
  const [terrainCells, setTerrainCells] = useState(() => decodeFog(map.terrain, count));
  useEffect(() => setTerrainCells(decodeFog(map.terrain, count)), [map.terrain, count]);
  const [tool, setTool] = useState<Tool>('view');
  /** Flammen, Wasser, Bäume, gleitende Figuren: pro Gerät abschaltbar, bei „Bewegung reduzieren“ immer aus */
  const [motion, setMotion] = useStoredFlag('zb-map-motion', true);
  const still = useReducedMotion() || !motion;
  const [brush, setBrush] = useState(1);
  const [zoom, setZoom] = useState(1);
  // Auflösung des Kartenbilds: nach Bildschirm und Zoom (nur aufwärts, damit beim Herauszoomen nichts neu lädt)
  const [hiWidth, setHiWidth] = useState(() => screenWidth());
  useEffect(() => setHiWidth((w) => Math.max(w, screenWidth(display ? 1 : zoom))), [zoom, display]);
  const [hiLoaded, setHiLoaded] = useState<string | null>(null);
  /** „Ganze Karte“: Karte vollständig in die verfügbare Höhe einpassen */
  const [fit, setFit] = useState(tall);
  useEffect(() => setFit(tall), [tall]);
  const maxH = tall ? 'calc(100vh - 7rem - var(--sat) - var(--sab))' : compact ? '70vh' : '75vh';
  const zoomBy = (dir: 1 | -1) => {
    setFit(false);
    setZoom((z) => {
      const i = ZOOM_STEPS.findIndex((x) => x >= z - 1e-6);
      return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, (i < 0 ? ZOOM_STEPS.length - 1 : i) + dir))];
    });
  };
  // Strg/⌘ + Mausrad zoomt (nicht passiv, sonst zoomt der Browser die ganze Seite)
  const scroller = useRef<HTMLDivElement>(null);
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  // Handy: mit zwei Fingern zoomen (der Browser zoomt dabei nicht die ganze Seite)
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = scroller.current;
    if (!el || display) return;
    let start: { dist: number; zoom: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) start = { dist: dist(e.touches), zoom: zoomRef.current };
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const z = Math.min(4, Math.max(0.25, start.zoom * (dist(e.touches) / start.dist)));
      setFit(false);
      setZoom(Math.round(z * 20) / 20);
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) start = null;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [display]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || display) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomByRef.current(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [display]);
  const [marker, setMarker] = useState<MapMarker | null>(null);
  const [openPin, setOpenPin] = useState<string | null>(null);
  const [tokenEdit, setTokenEdit] = useState<MapToken | null>(null);
  const drawings = useDrawings(map.id, `${map.cols}x${map.rows}:${drawingsKey}`, loadDrawings);
  const drawStyle = useDrawStyle();
  const [pings, setPings] = useState<Ping[]>([]);
  /** gerade gezogene Figur (Position lokal, gespeichert beim Loslassen) */
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  /** losgelassene Figur: bleibt am Ziel stehen, bis der Server geantwortet hat (sonst glitte sie kurz zurück) */
  const [dropped, setDropped] = useState<{ id: string; x: number; y: number } | null>(null);
  /** Figuren gleiten auf ihr neues Feld: je weiter, desto länger */
  const places = useRef(new Map<string, { x: number; y: number; ms: number }>());
  const glideMs = (id: string, p: Pt) => {
    const old = places.current.get(`${map.id}:${id}`);
    if (old && old.x === p.x && old.y === p.y) return old.ms;
    const ms = old ? Math.round(Math.min(900, 220 + gridDistance(g, old, p) * 90)) : 0;
    places.current.set(`${map.id}:${id}`, { x: p.x, y: p.y, ms });
    return ms;
  };
  const stage = useRef<HTMLDivElement>(null);
  /** Tisch-Anzeige: welcher Ausschnitt zu sehen ist; solange alles im Nebel liegt, steht der Hinweis in der Mitte der Karte */
  const tv = useTvLayout({ on: display, map, aspect: imgAspect, combat, /* unterwegs zählt der Weg, nicht wo auf der Karte Figuren stehen */ whole: (!combat && !!map.journey && map.tvView.mode === 'auto') || map.fogEnabled && !map.fogDetail && !cells.some(Boolean), still, pane: scroller, stage });
  const tvWidth = tv ? tv.width * (window.devicePixelRatio || 1) : 0;
  useEffect(() => setHiWidth((w) => Math.max(w, Math.round(tvWidth))), [tvWidth]);
  // stark vergrößert auf dem Fernseher: das Bild in voller Auflösung
  const hiUrl = display && hiWidth > IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1] ? map.imageUrl : withWidth(map.imageUrl, hiWidth);
  /** Tisch-Anzeige: Schrift und Symbole an den Figuren wachsen mit dem Ausschnitt */
  const tvText = (share: number, min: number, max: number) => (tv ? Math.round(Math.min(max, Math.max(min, g.cell * tv.width * share))) : undefined);
  /** Mauern zeichnen: Art, letzter Punkt der Linie, Vorschau, Raum-Rechteck, an Kanten einrasten */
  const [wallMode, setWallMode] = useState<WallMode>('wall');
  const [wallStart, setWallStart] = useState<Pt | null>(null);
  const [wallHover, setWallHover] = useState<Pt | null>(null);
  const [roomRect, setRoomRect] = useState<{ a: Pt; b: Pt } | null>(null);
  /** Einrasten beim Zeichnen: Rasterecken, Kanten im Bild oder frei (Alt-Taste: vorübergehend frei) */
  const [snapMode, setSnapMode] = useState<'grid' | 'edges' | 'free'>(() => (map.calibrated ? 'grid' : 'free'));
  const edgeSnap = snapMode === 'edges';
  /** Zauber-Schablone (nur lokal): Form, Größe, Ursprung und Zielpunkt */
  const [tplShape, setTplShape] = useState<TemplateShape>('sphere');
  const [tplSize, setTplSize] = useState(TEMPLATE_DEFAULT_SIZE.sphere);
  /** soll die Schablone nach dem Teilen bleiben: Name, Dauer, Figur, Sicht */
  const [zone, setZone] = useState<ZoneOptions>(PLAIN_ZONE);
  /** Zauber-Zielhilfe: Zauber der eigenen Charaktere, Reichweite als Ring um die eigene Figur */
  const [ownSpells, setOwnSpells] = useState<{ name: string; slug: string; level: number }[] | null>(null);
  const [rangeRing, setRangeRing] = useState<{ tokenId: string; meters: number; name: string } | null>(null);
  const ownTokens = map.tokens.filter((tk) => tk.mine && tk.characterId);
  const loadOwnSpells = async () => {
    if (ownSpells) return;
    const ids = [...new Set(ownTokens.map((tk) => tk.characterId!))];
    const lists = await Promise.all(ids.map((id) => api.character(id).then((r) => r.character.data.spellcasting.spells, () => [])));
    setOwnSpells(lists.flat().filter((sp) => sp.slug && sp.name.trim()).map((sp) => ({ name: sp.name, slug: sp.slug!, level: sp.level })).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)));
  };
  const aimSpell = async (slug: string) => {
    if (!slug) return (setRangeRing(null), setZone(PLAIN_ZONE));
    try {
      const { spell } = await api.spell(slug);
      const tr = spell.translations[i18n.language as 'de' | 'en'] ?? spell.translations.de ?? spell.translations.en;
      const area = spellArea([tr?.rangeText, spell.range, tr?.description]);
      if (area) (setTplShape(area.shape), setTplSize(area.size), setTpl(null));
      const { de, en } = spell.translations;
      setZone({ label: (tr?.name ?? '').slice(0, 60), rounds: spellRounds(tr?.durationText, spell.duration), follow: null, sight: spellSight([de?.name, en?.name], [de?.description, en?.description]) });
      const meters = spellRangeMeters(tr?.rangeText || spell.range);
      const tok = ownTokens[0];
      setRangeRing(tok && meters ? { tokenId: tok.id, meters, name: tr?.name ?? slug } : null);
      if (!area) toast.show(t('maps.aim.noArea', { name: tr?.name ?? slug }));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const [tpl, setTpl] = useState<{ origin: Pt; target: Pt } | null>(null);
  const tplCells = useMemo(() => (tpl ? templateCells(g, tplShape, tpl.origin, tpl.target, tplSize) : null), [g, tpl, tplShape, tplSize]);
  const tplHit = useMemo(() => (tplCells ? map.tokens.filter((tk) => tokenCells(g, tk).some((k) => tplCells.has(k))) : []), [g, map.tokens, tplCells]);
  /** Bewegung im Zug: Figur des aktiven Teilnehmers, erreichbare Felder */
  const [showMove, setShowMove] = useState(true);
  /** Figuren aus anderen Kämpfen (gleiche Karte), nur in der Kampfhilfe relevant */
  const foreign = combat ? map.tokens.filter((tk) => tk.combatantId && !combat[tk.combatantId]) : [];
  const activeTok = combat ? map.tokens.find((tk) => tk.combatantId && combat[tk.combatantId]?.active) : undefined;
  const activeInfo = activeTok?.combatantId ? combat?.[activeTok.combatantId] : undefined;
  // verbleibende Bewegung im Zug (Rate minus schon gezogene Meter)
  const activeSpeed = activeInfo?.speed != null ? Math.max(0, activeInfo.speed - (activeInfo.moved ?? 0)) : null;
  const moveFor = showMove && activeTok && activeSpeed && (manage || activeTok.mine || display) && !drag ? activeTok : null;
  const reach = useMemo(
    () => (moveFor && activeSpeed ? reachableCells(g, map.walls, moveFor, activeSpeed, !manage && map.fogEnabled ? (k) => !!cells[k] : undefined, terrainCells.some(Boolean) ? (k) => !!terrainCells[k] : undefined, reliefOf(map)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g, map.walls, moveFor?.x, moveFor?.y, moveFor?.size, activeSpeed, manage, map.fogEnabled, cells, terrainCells, map.heights, map.ramps, map.arcs],
  );
  const edges = useEdgeMap(manage && tool === 'walls' && edgeSnap ? map.imageUrl : null);
  /** Punkt einrasten: an Kanten im Bild (wenn gewählt), sonst an Rasterecken (wenn kalibriert) */
  const snapPoint = (p: Pt, free = false): Pt => {
    // Enden vorhandener Linien haben Vorrang, damit Mauern lückenlos anschließen
    let best: Pt | null = null;
    let bestD = 0.008;
    for (const w of map.walls)
      for (const q of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
        const d = Math.hypot(q.x - p.x, (q.y - p.y) * imgAspect);
        if (d < bestD) ((bestD = d), (best = q));
      }
    if (best) return best;
    if (free || snapMode === 'free') return p;
    if (edgeSnap && edges) return edges(p);
    if (!map.calibrated) return p;
    return { x: g.gridX0 + Math.round((p.x - g.gridX0) / g.cell) * g.cell, y: (g.gridY0 + Math.round((p.y * g.aspect - g.gridY0) / g.cell) * g.cell) / g.aspect };
  };
  const clamp01 = (p: Pt): Pt => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) });
  const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const addWalls = (segs: { a: Pt; b: Pt; kind: MapWall['kind']; secret?: boolean }[]) => {
    const add = segs.filter((sg) => Math.abs(sg.a.x - sg.b.x) + Math.abs(sg.a.y - sg.b.y) > 1e-4).map((sg) => ({ id: newId(), x1: sg.a.x, y1: sg.a.y, x2: sg.b.x, y2: sg.b.y, kind: sg.kind, open: false, locked: false, secret: !!sg.secret, gate: false }));
    if (add.length) void save({ walls: [...map.walls, ...add] });
  };
  const eraseNear = (p: Pt) => {
    let best = -1;
    let bestD = 0.012;
    map.walls.forEach((w, i) => {
      const d = segDist(p, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }, g.aspect);
      if (d < bestD) ((bestD = d), (best = i));
    });
    if (best >= 0) void save({ walls: map.walls.filter((_, i) => i !== best) });
  };
  useEffect(() => {
    if (tool !== 'walls') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (setWallStart(null), setRoomRect(null));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool]);
  /** verschlossene Tür, deren Fenster offen ist (Kennung) */
  const [lockedAt, setLockedAt] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const toggleDoor = async (w: MapWall, lock: boolean) => {
    // offen und abgeschlossen (ältere Karten): der DM macht sie wie bisher zu
    if (w.locked && !lock && !(manage && w.open)) return setLockedAt((id) => (id === w.id ? null : w.id));
    try {
      onChange?.((await api.toggleDoor(map.id, w.id, lock ? { open: w.open, locked: !w.locked } : { open: !w.open })).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const pullLever = async (l: MapLeverDto) => {
    try {
      onChange?.((await api.pullLever(map.id, l.id)).map);
      toast.show(t('maps.lever.pulled'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  /** Spieler: gerade gelesenes schwarzes Brett (Kennung des Objekts) */
  const [reading, setReading] = useState<string | null>(null);
  const openBoard = (b: MapBoardDto) => {
    if (!manage) return setReading(b.id);
    if (!storyId) return;
    const back = displayState?.kind === 'combat' ? displayState : { kind: 'map' as const, id: map.id };
    void api.setDisplay(storyId, { kind: 'board', id: b.boardId, back }).then((r) => (r.path ? toast.success(t('maps.board.shown', { name: b.name })) : toast.show(t('display.shownNoLink'))), (err) => toast.error(errorMessage(t, err)));
  };
  useLiveEventRaw((e) => {
    if (e.type !== 'door_tried' || e.mapId !== map.id || !manage || display) return;
    toast.show(t(e.how === 'key' ? 'locks.byKey' : e.success ? 'locks.byPick' : 'locks.byMiss', { name: e.name, total: e.total }));
  });
  useLiveEventRaw((e) => {
    if (e.type === 'lever_pulled' && e.mapId === map.id && manage && !display) toast.show(t('maps.lever.pulledBy', { token: e.token, name: e.name || t('maps.lever.lever') }));
  });
  /** Messen: Start und Ende (Anteile), nur lokal */
  const [measure, setMeasure] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  /** Sichtlinie: erst die blickende Figur, dann das Ziel anklicken */
  const [sightPick, setSightPick] = useState<SightPick | null>(null);
  const { sight, error: sightError } = useSight(map, tool === 'sight' && !display ? sightPick : null);
  const pickSight = (id: string) => setSightPick((p) => (!p || p.to || !map.tokens.some((x) => x.id === p.from) ? { from: id, to: null } : p.from === id ? null : { ...p, to: id }));
  /** Falle ausgelöst (nur DM): Meldung und Ping an der Stelle */
  useLiveEventRaw((e) => {
    if (e.type !== 'trap_triggered' || e.mapId !== map.id || !manage || display) return;
    toast.error(t('maps.trap.triggered', { name: e.label || t('maps.trap.trap'), token: e.token }) + (e.note ? ` – ${e.note}` : ''));
    const ping = { id: `${Date.now()}-${Math.random()}`, x: e.x, y: e.y, by: '⚠' };
    setPings((l) => [...l, ping]);
    window.setTimeout(() => setPings((l) => l.filter((p) => p.id !== ping.id)), 4000);
  });
  /** Gelegenheitsangriff: Gegner, deren Reichweite gerade verlassen wurde, kurz markieren */
  const [opportunity, setOpportunity] = useState<Set<string>>(new Set());
  useLiveEventRaw((e) => {
    if (e.type !== 'opportunity' || e.mapId !== map.id || display) return;
    const ids = e.attackers.map((a) => a.tokenId);
    setOpportunity((s) => new Set([...s, ...ids]));
    window.setTimeout(() => setOpportunity((s) => new Set([...s].filter((x) => !ids.includes(x)))), 7000);
    toast.show(t('maps.opportunity', { mover: e.mover, names: e.attackers.map((a) => a.name).join(', ') }));
  });
  useLiveEventRaw((e) => {
    if (e.type !== 'map_ping' || e.mapId !== map.id) return;
    const ping = { id: `${Date.now()}-${Math.random()}`, x: e.x, y: e.y, by: e.by };
    setPings((l) => [...l, ping]);
    window.setTimeout(() => setPings((l) => l.filter((p) => p.id !== ping.id)), 2600);
  });
  const painting = useRef(false);
  /** schwieriges Gelände (Pinsel: malen oder entfernen) */
  const [terrainMode, setTerrainMode] = useState<'add' | 'remove'>('add');
  const terrainTimer = useRef<number | undefined>(undefined);
  const terrainLatest = useRef(terrainCells);
  terrainLatest.current = terrainCells;
  const paintTerrain = (e: RPointerEvent<HTMLDivElement>) => {
    const p = relPos(e.clientX, e.clientY);
    const c = cellAt(g, p.x, p.y);
    if (!c) return;
    const value = terrainMode === 'add';
    setTerrainCells((prev) => {
      const next = [...prev];
      let changed = false;
      for (let dy = -(brush - 1); dy <= brush - 1; dy++)
        for (let dx = -(brush - 1); dx <= brush - 1; dx++) {
          const x = c.i + dx;
          const y = c.j + dy;
          if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
          const i = y * map.cols + x;
          if (next[i] !== value) ((next[i] = value), (changed = true));
        }
      return changed ? next : prev;
    });
    window.clearTimeout(terrainTimer.current);
    terrainTimer.current = window.setTimeout(() => void save({ terrain: encodeFog(terrainLatest.current) }), 500);
  };
  /** Übergänge und Lichtquellen bearbeiten */
  const [linkEdit, setLinkEdit] = useState<MapLink | null>(null);
  const [startSide, setStartSide] = useState<StartSide>('party');
  const [trapEdit, setTrapEdit] = useState<MapTrap | null>(null);
  const chests = useContainers(map, manage, !display);
  const [chestEdit, setChestEdit] = useState<EditContainer | null>(null);
  const [noteEdit, setNoteEdit] = useState<MapNote | null>(null);
  /** DM: Stelle bearbeiten; Spieler: Brief lesen */
  const [letterEdit, setLetterEdit] = useState<MapLetter | null>(null);
  const saveLetters = (letters: MapLetter[]) => (void save({ letters: letters.map(({ id, x, y, letterId }) => ({ id, x, y, letterId })) }), setLetterEdit(null));
  const [pinEdit, setPinEdit] = useState<PinDraft | null>(null);
  const savePin = async (p: PinDraft) => {
    const input = { x: p.x, y: p.y, label: p.label.trim(), color: p.color, shared: p.shared };
    try {
      onChange?.((p.userId ? await api.updateMapPin(map.id, p.id, input) : await api.addMapPin(map.id, input)).map);
      setPinEdit(null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const deletePin = async (p: PinDraft) => {
    try {
      onChange?.((await api.deleteMapPin(map.id, p.id)).map);
      setPinEdit(null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
  const [lightSize, setLightSize] = useState(6);
  const stripLinks = (list: StoryMapDto['links']): MapLink[] => list.map(({ targetName, ...l }) => (void targetName, l));
  const saveLink = async (l: MapLink, back: boolean) => {
    const own = stripLinks(map.links);
    await save({ links: own.some((x) => x.id === l.id) ? own.map((x) => (x.id === l.id ? l : x)) : [...own, l] });
    if (back) {
      const target = maps.find((m) => m.id === l.targetMapId);
      if (target)
        await api
          .updateMap(target.id, { links: [...stripLinks(target.links), { id: `l${Date.now().toString(36)}b`, x: l.tx, y: l.ty, label: map.name.slice(0, 60), targetMapId: map.id, tx: l.x, ty: l.y }] })
          .catch((err) => toast.error(errorMessage(t, err)));
    }
    setLinkEdit(null);
  };
  /** Übergang verschieben; ein Rückweg auf der Zielkarte, der hier ankam, kommt künftig am neuen Ort an */
  const moveLink = async (l: MapLink, x: number, y: number) => {
    const p = g.cell ? snapToGrid(g, x, y, 1) : { x, y };
    await save({ links: stripLinks(map.links).map((k) => (k.id === l.id ? { ...k, x: p.x, y: p.y } : k)) });
    const target = maps.find((m) => m.id === l.targetMapId);
    const back = target?.links.filter((k) => k.targetMapId === map.id && Math.hypot(k.tx - l.x, k.ty - l.y) < 0.02) ?? [];
    if (target && back.length)
      await api
        .updateMap(target.id, { links: stripLinks(target.links).map((k) => (back.some((b) => b.id === k.id) ? { ...k, tx: p.x, ty: p.y } : k)) })
        .catch((err) => toast.error(errorMessage(t, err)));
  };
  const travel = async (l: MapLink, withCombat: boolean) => {
    try {
      const r = await api.travelMap(map.id, l.id, { party: true, encounterId: withCombat ? (encounterId ?? null) : null });
      toast.success(t('maps.link.traveled', { count: r.moved, name: r.map.name }));
      onTraveled?.(r.map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const saveTimer = useRef<number | undefined>(undefined);
  const latest = useRef(cells);
  /** seit dem letzten Speichern mit dem Pinsel übermalte Felder */
  const painted = useRef(new Set<number>());
  latest.current = cells;
  // Änderungen von außen (live), solange nicht gerade gemalt wird
  useEffect(() => {
    if (!painting.current && saveTimer.current === undefined) setCells(decodeFog(map.fog, count));
  }, [map.fog, count]);

  const save = async (patch: Parameters<typeof api.updateMap>[1]) => {
    try {
      onChange?.((await api.updateMap(map.id, patch)).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  /** Innenhof: dem Raum unter dem Punkt das Dach nehmen oder wiedergeben */
  const toggleSky = (p: Pt) => {
    const rooms = findRooms(g, map.walls);
    const room = rooms.at(toCell(g, p.x, p.y));
    if (room === 0) return toast.show(t('maps.sky.outside'));
    const rest = map.skies.filter((s) => rooms.at(toCell(g, s.x, s.y)) !== room);
    void save({ skies: rest.length < map.skies.length ? rest : [...rest, p] });
  };
  const scheduleFogSave = () => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = undefined;
      void save({ fog: encodeFog(latest.current), fogPainted: encodeFog(Array.from({ length: count }, (_, i) => painted.current.has(i))) }).then(() => {
        if (saveTimer.current === undefined && !painting.current) painted.current = new Set();
      });
    }, 500);
  };
  const paint = (e: RPointerEvent<HTMLDivElement>) => {
    const p = relPos(e.clientX, e.clientY);
    const c = cellAt(g, p.x, p.y);
    if (!c) return;
    const cx = c.i;
    const cy = c.j;
    const value = tool === 'reveal';
    const touched: number[] = [];
    for (let y = Math.max(0, cy - brush + 1); y <= Math.min(map.rows - 1, cy + brush - 1); y++)
      for (let x = Math.max(0, cx - brush + 1); x <= Math.min(map.cols - 1, cx + brush - 1); x++) touched.push(y * map.cols + x);
    if (touched.every((i) => painted.current.has(i) && latest.current[i] === value)) return;
    painted.current = new Set([...painted.current, ...touched]);
    setCells((prev) => {
      const next = [...prev];
      for (const i of touched) next[i] = value;
      return next;
    });
    scheduleFogSave();
  };
  const relPos = (clientX: number, clientY: number) => {
    const rect = stage.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)) };
  };
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (tool === 'walls' && manage) {
      const raw = relPos(e.clientX, e.clientY);
      if (wallMode === 'erase') return eraseNear(raw);
      if (wallMode === 'sky') return toggleSky(raw);
      const p = clamp01(snapPoint(raw, e.altKey));
      if (wallMode === 'room') {
        e.currentTarget.setPointerCapture(e.pointerId);
        setRoomRect({ a: p, b: p });
        return;
      }
      if (e.button === 2 || e.detail >= 2) return setWallStart(null);
      if (wallStart) addWalls([{ a: wallStart, b: p, kind: wallMode === 'secret' ? 'door' : wallMode, secret: wallMode === 'secret' }]);
      // Türen und Fenster sind einzelne Strecken, Mauern werden als Linienzug fortgesetzt
      setWallStart(wallMode === 'wall' ? p : wallStart ? null : p);
      return;
    }
    if (tool === 'measure') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = snapToGrid(g, relPos(e.clientX, e.clientY).x, relPos(e.clientX, e.clientY).y, 1);
      setMeasure({ a: p, b: p });
      return;
    }
    if (manage && tool === 'link') {
      const p = relPos(e.clientX, e.clientY);
      setLinkEdit({ id: `l${Date.now().toString(36)}`, ...p, label: '', targetMapId: '', tx: 0.5, ty: 0.5 });
      return;
    }
    if (manage && tool === 'start') {
      const p = relPos(e.clientX, e.clientY);
      const c = cellAt(g, p.x, p.y);
      if (!c) return;
      // je Feld ein Platz: noch einmal tippen entfernt ihn, mit der anderen Seite wechselt er
      const here = map.starts.find((s) => { const at = cellAt(g, s.x, s.y); return at?.i === c.i && at.j === c.j; });
      const rest = map.starts.filter((s) => s !== here);
      if (rest.length >= MAX_STARTS) return void toast.error(t('maps.start.full'));
      void save({ starts: here?.side === startSide ? rest : [...rest, { id: `s${Date.now().toString(36)}`, ...snapToGrid(g, p.x, p.y, 1), side: startSide }] });
      return;
    }
    if (manage && tool === 'trap') {
      const p = relPos(e.clientX, e.clientY);
      setTrapEdit({ id: `tr${Date.now().toString(36)}`, ...(g.cell ? snapToGrid(g, p.x, p.y, 1) : p), radius: 0, label: '', note: '', armed: true, once: true, ability: null, dc: null });
      return;
    }
    if (manage && tool === 'note') {
      const p = relPos(e.clientX, e.clientY);
      setNoteEdit({ id: `no${Date.now().toString(36)}`, ...p, title: '', text: '' });
      return;
    }
    if (manage && tool === 'letter') {
      const p = relPos(e.clientX, e.clientY);
      if (map.letters.length >= MAX_MAP_LETTERS) return void toast.error(t('maps.builder.marksFull'));
      setLetterEdit({ id: `lt${Date.now().toString(36)}`, ...p, letterId: '' });
      return;
    }
    if (manage && tool === 'container') {
      const p = relPos(e.clientX, e.clientY);
      setChestEdit(newContainer(map, map.calibrated ? snapToGrid(g, p.x, p.y, 1) : p, t('maps.container.container')));
      return;
    }
    if (manage && tool === 'light') {
      const p = relPos(e.clientX, e.clientY);
      void save({ lights: [...map.lights, { id: `li${Date.now().toString(36)}`, ...p, bright: lightSize, on: true, label: '' }] });
      return;
    }
    if (manage && tool === 'terrain') {
      painting.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      paintTerrain(e);
      return;
    }
    if (tool === 'template') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = relPos(e.clientX, e.clientY);
      const origin = templateOrigin(g, tplShape, p.x, p.y);
      setTpl({ origin, target: tplShape === 'sphere' ? origin : p });
      return;
    }
    if (tool === 'pin') {
      const { x, y } = relPos(e.clientX, e.clientY);
      setPinEdit({ id: '', x, y, label: '', color: 'blue', shared: true });
      return;
    }
    if (tool === 'ping') {
      const { x, y } = relPos(e.clientX, e.clientY);
      void api.pingMap(map.id, x, y).catch((err) => toast.error(errorMessage(t, err)));
      return;
    }
    if (!manage) return;
    if (tool === 'token') {
      const { x, y } = relPos(e.clientX, e.clientY);
      setTokenEdit({ id: `t${Date.now().toString(36)}`, ...snapToGrid(g, x, y, 1), label: '', color: 'blue', characterId: null, visible: true, size: 1, combatantId: null, npcId: null, light: 0, darkvision: 0 });
      return;
    }
    if (tool === 'reveal' || tool === 'hide') {
      painting.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      paint(e);
    } else if (tool === 'marker') {
      const rect = e.currentTarget.getBoundingClientRect();
      setMarker({ id: `m${Date.now().toString(36)}`, x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, label: '', color: 'red', visible: true, note: '' });
    }
  };
  const all = (value: boolean) => {
    const next = Array.from({ length: count }, () => value);
    setCells(next);
    void save({ fog: encodeFog(next) });
  };
  const saveMarker = (m: MapMarker) => {
    const exists = map.markers.some((x) => x.id === m.id);
    void save({ markers: exists ? map.markers.map((x) => (x.id === m.id ? m : x)) : [...map.markers, m] });
    setMarker(null);
  };

  const saveToken = (input: MapToken) => {
    const tk = { ...input, ...snapToGrid(g, input.x, input.y, input.size) };
    const list = map.tokens.map(({ mine, ...rest }) => (void mine, rest));
    const exists = list.some((x) => x.id === tk.id);
    void save({ tokens: exists ? list.map((x) => (x.id === tk.id ? tk : x)) : [...list, tk] });
    setTokenEdit(null);
  };
  const removeToken = (id: string) => {
    void save({ tokens: map.tokens.filter((x) => x.id !== id).map(({ mine, ...rest }) => (void mine, rest)) });
    setTokenEdit(null);
  };
  const tokenDown = (e: RPointerEvent<HTMLButtonElement>, tk: StoryMapDto['tokens'][number]) => {
    if (tool === 'ping' || tool === 'measure' || tool === 'template') return;
    if (tool === 'sight') {
      e.stopPropagation();
      pickSight(tk.id);
      return;
    }
    if (!(manage || tk.mine)) {
      showName(tk.id);
      if (tk.combatantId && onSelectCombatant && combat?.[tk.combatantId]) onSelectCombatant(tk.combatantId);
      return;
    }
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: tk.id, x: tk.x, y: tk.y, moved: false });
  };
  // ---- beim Bauen aufgestellte Monster: Tipp auf den Raum öffnet das Fenster zum Starten
  const navigate = useNavigate();
  const foes = useMemo(() => (manage && !display ? foeGroups({ ...g, walls: map.walls, foes: map.foes, notes: map.notes }) : null), [manage, display, g, map.walls, map.foes, map.notes]);
  const [foeOpen, setFoeOpen] = useState<string | null>(null);
  const foeGroup = foeOpen ? foes?.groups.find((x) => x.foes.some((f) => f.id === foeOpen)) : undefined;
  const foeBox = useMemo(() => {
    if (!foeGroup || !foes?.rooms) return null;
    const cells: { i: number; j: number }[] = [];
    if (foeGroup.room !== null) foes.rooms.cells.forEach((r, n) => r === foeGroup.room && cells.push({ i: n % map.cols, j: Math.floor(n / map.cols) }));
    // im Freien: um die Figuren, große ganz
    else for (const f of foeGroup.foes) for (const s of [-1, 1]) cells.push(cellAt(g, f.x + (s * (f.size - 1) * g.cell) / 2, f.y + (s * (f.size - 1) * g.cell) / g.aspect / 2) ?? cellAt(g, f.x, f.y) ?? { i: 0, j: 0 });
    const is = cells.map((c) => c.i), js = cells.map((c) => c.j);
    const a = cellRect(g, Math.min(...is), Math.min(...js)), b = cellRect(g, Math.max(...is), Math.max(...js));
    return { x: a.x0, y: a.y0, w: b.x1 - a.x0, h: b.y1 - a.y0 };
  }, [foeGroup, foes, g, map.cols]);
  const roomTap = (e: { target: EventTarget; clientX: number; clientY: number }) => {
    if (tool !== 'view' || !foes?.rooms || (e.target as HTMLElement).closest('button,a,input,[role=dialog]')) return;
    const p = relPos(e.clientX, e.clientY), c = cellAt(g, p.x, p.y);
    const room = c && foes.rooms.cells[c.j * map.cols + c.i];
    const hit = foes.groups.find((x) => x.room !== null && x.room === room);
    if (hit) setFoeOpen(hit.foes[0].id);
  };
  /** Handy: Namen der Figuren nur beim Antippen (sonst überlappen die Schilder auf kleinen Karten) */
  const [peek, setPeek] = useState<string | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const showName = (id: string) => {
    setPeek(id);
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek(null), 3000);
  };
  const tokenMove = (e: RPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const p = relPos(e.clientX, e.clientY);
    setDrag((d) => (d ? { ...d, ...p, moved: d.moved || Math.abs(p.x - d.x) + Math.abs(p.y - d.y) > 0.004 } : d));
  };
  const tokenUp = async (tk: StoryMapDto['tokens'][number]) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (!d.moved) {
      showName(tk.id);
      // Klick ohne Ziehen: im Kampf Teilnehmer wählen, sonst bearbeitet der DM die Figur
      // nur Teilnehmer dieses Kampfs; Figuren anderer Kämpfe öffnen wie freie Figuren den Dialog (z. B. zum Entfernen)
      if (tk.combatantId && onSelectCombatant && combat?.[tk.combatantId]) return onSelectCombatant(tk.combatantId);
      if (manage) setTokenEdit(map.tokens.map(({ mine, ...rest }) => (void mine, rest)).find((x) => x.id === tk.id) ?? null);
      return;
    }
    try {
      const snapped = snapToGrid(g, d.x, d.y, tk.size ?? 1);
      setDropped({ id: tk.id, ...snapped });
      onChange?.((await api.moveMapToken(map.id, tk.id, snapped.x, snapped.y)).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setDropped((x) => (x?.id === tk.id ? null : x));
    }
  };

  /** Figurbreite in % der Bildbreite (fast ein Feld je Größenstufe; ohne Kalibrierung fest) */
  const tokenPct = (size: number) => (map.calibrated ? size * g.cell * 92 : 2.2 * Math.max(1, size));
  const fogOn = map.fogEnabled;
  /** Spieler und Tisch-Anzeige sähen nur Schwarz: Nebel an, aber noch nirgends aufgedeckt */
  const allDark = fogOn && !map.fogDetail && !cells.some(Boolean);
  /** Figuren von Spielercharakteren stehen da; ihre Sicht zählt nur beim automatischen Nebel */
  const hasParty = map.tokens.some((tk) => tk.characterId);
  const fogOnRef = useRef(fogOn);
  fogOnRef.current = fogOn;
  /** Werkzeuge: immer sichtbar Ansehen/Ping/Messen/Schablone; DM-Werkzeuge im Dropdown (im Kampf nur Nebel und Markierung) */
  type ToolDef = readonly [Tool, typeof Hand, string, string];
  const primaryTools: ToolDef[] = [
    ['view', Hand, t('maps.tools.view'), 'V'],
    ['ping', Radio, t('maps.tools.ping'), 'P'],
    ['draw', PenLine, t('maps.tools.draw'), 'D'],
    ['measure', Ruler, t('maps.tools.measure'), 'M'],
    ['template', Shapes, t('maps.tools.template'), 'T'],
    ['sight', ScanEye, t('maps.tools.sight'), 'S'],
    ['pin', Pin, t('maps.tools.pin'), 'J'],
  ];
  const battle = !!combat;
  const dmTools: ToolDef[] = !manage
    ? []
    : [
        ['reveal', Brush, t('maps.tools.reveal'), 'A'],
        ['hide', Eraser, t('maps.tools.hide'), 'H'],
        ['marker', MapPin, t('maps.tools.marker'), 'N'],
        ...(battle
          ? []
          : ([
              ['token', CircleUser, t('maps.tools.token'), 'F'],
              ['walls', BrickWall, t('maps.tools.walls'), 'W'],
              ['link', Signpost, t('maps.tools.link'), 'U'],
              ['terrain', Mountain, t('maps.tools.terrain'), 'G'],
              ['light', Flame, t('maps.tools.light'), 'L'],
              ['trap', Bomb, t('maps.tools.trap'), 'X'],
              ['note', StickyNote, t('maps.tools.note'), 'O'],
              ...(storyId ? [['letter', Mail, t('maps.tools.letter'), 'Q'] as const] : []),
              ['container', Package, t('maps.tools.container'), 'B'],
              ['start', Flag, t('maps.tools.start'), 'Y'],
              // selbst gebaute Karten bringen ihr Raster genau mit
              ...(map.plan ? [] : [['grid', Grid3x3, t('maps.tools.grid'), 'R'] as const]),
            ] as ToolDef[])),
      ];
  // Selbst gebaute Karten: Bauen geht nur im Karten-Editor. Was früher von Hand dazukam, kennt er nicht, dafür bleibt das Werkzeug hier.
  const byHand = useMemo(() => {
    if (!map.plan || !manage) return null;
    const made = decodeFog(derivePlan(map.plan).terrain, count), now = decodeFog(map.terrain, count);
    return { walls: map.walls.some((w) => !isPlanPart(w)), terrain: now.some((v, n) => v !== made[n]) };
  }, [map.plan, map.walls, map.terrain, manage, count]);
  const inBuilder = (k: Tool) => !!byHand && (k === 'link' || k === 'start' || (k === 'walls' && !byHand.walls) || (k === 'terrain' && !byHand.terrain));
  const moreTools = dmTools.filter(([k]) => !inBuilder(k));
  const toolDisabled = (k: Tool) => !fogOn && (k === 'reveal' || k === 'hide');
  // Werkzeug-Tastenkürzel (nicht in Eingabefeldern, nicht mit Strg/⌘/Alt; K und Z gehören der Kampfhilfe)
  const toolKeys = useRef<ToolDef[]>([]);
  toolKeys.current = [...primaryTools, ...moreTools];
  useEffect(() => {
    if (display) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      const def = toolKeys.current.find((d) => d[3] === e.key.toUpperCase());
      if (!def || (!fogOnRef.current && (def[0] === 'reveal' || def[0] === 'hide'))) return;
      e.preventDefault();
      setTool(def[0]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [display]);
  // Leiste schmal (z. B. Karte neben den Kampfkarten auf dem Laptop): kleinere Knöpfe, Beschriftung nur am aktiven Werkzeug
  const controlsRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  /** genug Platz für alle Beschriftungen in einer Zeile; sonst rücken die Werkzeuge zusammen und „Ganze Karte“ ist ein Symbol */
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    const el = controlsRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => (setNarrow(e.contentRect.width > 0 && e.contentRect.width < 900), setRoomy(e.contentRect.width >= 1180)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [tall]);
  const toolBtn = ([k, Icon, label, key]: ToolDef) => (
    <button key={k} type="button" aria-pressed={tool === k} disabled={toolDisabled(k)} onClick={() => setTool(k)} title={`${label} (${key})`} aria-label={label} className={`flex items-center gap-1 ${narrow ? 'px-2 py-0.5 text-xs' : roomy ? 'px-2.5 py-1' : 'px-2 py-1'} disabled:opacity-40 ${tool === k ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200 dark:hover:bg-night-700'}`}>
      <Icon className={narrow ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      <span className={narrow && tool !== k ? 'sr-only' : 'hidden sm:inline'}>{label}</span>
    </button>
  );
  const activeMore = moreTools.find((d) => d[0] === tool);
  const ActiveMoreIcon = activeMore?.[1] ?? (battle ? Brush : Pencil);
  const toolbar = (
    <div role="radiogroup" aria-label={t('maps.tool')} className="flex rounded-full border border-parchment-500/60 dark:border-night-700">
      <div className="flex overflow-hidden rounded-l-full">{primaryTools.map(toolBtn)}</div>
      {moreTools.length > 0 && (
        <MapMenu
          label={activeMore ? activeMore[2] : t(battle ? 'maps.moreTools' : 'maps.editTools')}
          icon={<ActiveMoreIcon className="h-4 w-4" />}
          active={!!activeMore}
          labelClass={narrow && !activeMore ? 'sr-only' : 'hidden sm:inline'}
          buttonClass={`rounded-r-full border-l border-parchment-500/60 ${narrow ? 'px-2 py-0.5 text-xs' : roomy ? 'px-2.5 py-1' : 'px-2 py-1'} dark:border-night-700 ${activeMore ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200 dark:hover:bg-night-700'}`}
        >
          {(close) => (
            <>
            {moreTools.map(([k, Icon, label, key]) => (
              <button key={k} type="button" role="menuitemradio" aria-checked={tool === k} disabled={toolDisabled(k)} onClick={() => (setTool(k), close())} className={`${MENU_ITEM} ${tool === k ? 'font-semibold' : ''}`}>
                <Icon className="h-4 w-4" />
                <span className="flex-1">{label}</span>
                <kbd className="rounded border border-parchment-400/70 px-1 text-[10px] text-parchment-700 dark:border-night-700 dark:text-parchment-400">{key}</kbd>
              </button>
            ))}
            {map.plan && !battle && onBuild && (
              <button type="button" role="menuitem" onClick={() => (close(), onBuild())} className={`${MENU_ITEM} mt-1 w-full border-t border-parchment-400/60 pt-2 dark:border-night-700`}>
                <Hammer className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">
                  {t('maps.editInBuilder')}
                  <span className="block text-xs text-parchment-700 dark:text-parchment-400">{t('maps.editInBuilderHint')}</span>
                </span>
              </button>
            )}
            </>
          )}
        </MapMenu>
      )}
    </div>
  );
  const showMoveOption = !!(activeTok && activeSpeed && (manage || activeTok.mine));
  const settings = (
    <MapMenu label={t('maps.settings')} icon={<Settings2 className="h-4 w-4" />} iconOnly buttonClass="btn-icon h-8 w-8" panel>
      {() => (
        <div className="w-72 space-y-2 p-3 text-sm">
          {manage && (
            <>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={map.shown} onChange={(e) => void save({ shown: e.target.checked })} />
                {t('maps.shown')}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={fogOn} onChange={(e) => void save({ fogEnabled: e.target.checked })} />
                {t('maps.fog')}
              </label>
              {fogOn && (
                <label className="flex items-center gap-2 pl-5" title={t('maps.autoFogHint')}>
                  <input type="checkbox" checked={map.autoFog} onChange={(e) => void save({ autoFog: e.target.checked })} />
                  {t('maps.autoFog')}
                </label>
              )}
              {map.autoFog && fogOn && (
                <label className="flex items-center gap-2 pl-5">
                  <input type="checkbox" checked={partyPreview} onChange={(e) => setPartyPreview(e.target.checked)} />
                  {t('maps.partyPreview')}
                </label>
              )}
              <label className="flex items-center justify-between gap-2">
                {t('maps.lighting')}
                <select className="input !w-auto !py-0.5" value={map.lighting} onChange={(e) => void save({ lighting: e.target.value as StoryMapDto['lighting'] })}>
                  {(['bright', 'dim', 'dark'] as const).map((l) => (
                    <option key={l} value={l}>
                      {t(`maps.lightings.${l}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-start gap-2" title={t('maps.indoorHint')}>
                <input type="checkbox" className="mt-1" checked={map.indoor} onChange={(e) => void save({ indoor: e.target.checked })} />
                <span>
                  {t('maps.indoor')}
                  <span className="block text-xs text-parchment-700 dark:text-parchment-400">{t('maps.indoorHint')}</span>
                </span>
              </label>
              {map.indoor && map.plan && (
                <label className="flex items-start gap-2 pl-5">
                  <input type="checkbox" className="mt-1" checked={map.roofs} onChange={(e) => void save({ roofs: e.target.checked })} />
                  <span>
                    {t('maps.roofs')}
                    <span className="block text-xs text-parchment-700 dark:text-parchment-400">{t(map.autoFog && fogOn ? 'maps.roofsHint' : 'maps.roofsNeedFog')}</span>
                  </span>
                </label>
              )}
              {storyId && <MapAmbienceControls storyId={storyId} map={map} onSave={(patch) => void save(patch)} />}
              {fogOn && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.dmFogHint')}</p>}
              <hr className="border-parchment-400/50 dark:border-night-700" />
            </>
          )}
          {map.calibrated && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={showGrid} onChange={(e) => toggleGrid(e.target.checked)} />
              {t('maps.showGrid')}
            </label>
          )}
          <label className="flex items-center gap-2" title={t('maps.motionHint')}>
            <input type="checkbox" checked={motion} onChange={(e) => setMotion(e.target.checked)} />
            {t('maps.motion')}
          </label>
          {showMoveOption && activeTok && activeSpeed && (
            <label className="flex items-center gap-2" title={t('maps.moveHint')}>
              <input type="checkbox" checked={showMove} onChange={(e) => setShowMove(e.target.checked)} />
              {t('maps.movement', { name: activeTok.label, m: activeSpeed.toLocaleString(), cells: Math.floor(activeSpeed / METERS_PER_CELL) })}
            </label>
          )}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('maps.shortcutsHint')}</p>
          {manage && foreign.length > 0 && (
            <button
              type="button"
              className="btn-ghost w-full justify-start !px-2 !py-1 text-red-700 dark:text-red-400"
              title={t('maps.removeForeignHint')}
              onClick={() => void save({ tokens: map.tokens.filter((x) => !foreign.includes(x)).map(({ mine, portraitUrl, ...rest }) => (void mine, void portraitUrl, rest)) })}
            >
              <Trash2 className="h-4 w-4" />
              {t('maps.removeForeign', { count: foreign.length })}
            </button>
          )}
        </div>
      )}
    </MapMenu>
  );
  const pickTvView = async (tvView: StoryMapDto['tvView'], close: () => void) => {
    close();
    if (tvView.mode === 'frame') setTool('view');
    await save({ tvView });
    // liegt der Rahmen gerade außerhalb des Fensters, dorthin rollen
    if (tvView.mode === 'frame') requestAnimationFrame(() => stage.current?.querySelector('[data-testid="tv-frame"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  const showMenu = manage && (
    <MapMenu label={t('maps.show')} icon={<Presentation className="h-4 w-4" />} labelClass={narrow ? 'sr-only' : 'hidden sm:inline'} buttonClass={`btn-secondary ${narrow ? '!px-2 !py-0.5 text-xs' : '!py-1'}`}>
      {(close) => (
        <>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), void api.presentMap(map.id).then((r) => (onChange?.(r.map), toast.success(t('maps.presented'))), (err) => toast.error(errorMessage(t, err))))}>
            <Presentation className="h-4 w-4" />
            {t('maps.present')}
          </button>
          {storyId && <ShowOnDisplayButton storyId={storyId} state={displayState ?? { kind: 'map', id: map.id }} dark={allDark} className={MENU_ITEM} />}
          {storyId && <TvViewMenu map={map} inCombat={!!combat} onPick={(tvView) => void pickTvView(tvView, close)} />}
        </>
      )}
    </MapMenu>
  );
  const hint = (text: string) => <span className="text-xs text-parchment-700 dark:text-parchment-400">{text}</span>;
  const subRow =
    tool === 'walls' && manage ? (
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={t('maps.wallMode')}>
        {(['wall', 'door', 'secret', 'window', 'room', 'erase', ...(map.indoor ? (['sky'] as const) : [])] as const).map((m) => (
          <button key={m} type="button" aria-pressed={wallMode === m} onClick={() => (setWallMode(m), setWallStart(null))} className={`rounded-full border px-2 py-0.5 text-xs ${wallMode === m ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`}>
            {t(`maps.wallModes.${m}`)}
          </button>
        ))}
        <label className="ml-1 flex items-center gap-1 text-xs" title={t('maps.snapHint')}>
          {t('maps.snap')}
          <select className="input !w-auto !py-0.5 text-xs" value={snapMode} onChange={(e) => setSnapMode(e.target.value as typeof snapMode)}>
            {map.calibrated && <option value="grid">{t('maps.snapModes.grid')}</option>}
            <option value="edges">{t('maps.snapModes.edges')}</option>
            <option value="free">{t('maps.snapModes.free')}</option>
          </select>
        </label>
        <span className="ml-1">{hint(t(`maps.wallHints.${wallMode}`))}</span>
      </div>
    ) : (tool === 'reveal' || tool === 'hide') && manage ? (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1 text-xs">
          {t('maps.brush')}
          <select className="input !w-auto !py-0.5" value={brush} onChange={(e) => setBrush(Number(e.target.value))}>
            <option value={1}>1</option>
            <option value={2}>3 × 3</option>
            <option value={3}>5 × 5</option>
          </select>
        </label>
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => all(true)}>
          {t('maps.revealAll')}
        </button>
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => all(false)}>
          {t('maps.hideAll')}
        </button>
      </div>
    ) : tool === 'template' ? (
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={t('maps.templateShape')}>
          {TEMPLATE_SHAPES.map((sh) => (
            <button key={sh} type="button" aria-pressed={tplShape === sh} onClick={() => (setTplShape(sh), setTplSize(TEMPLATE_DEFAULT_SIZE[sh]), setTpl(null))} className={`rounded-full border px-2 py-0.5 text-xs ${tplShape === sh ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`}>
              {t(`maps.templateShapes.${sh}`)}
            </button>
          ))}
        </div>
        <label className="ml-1 flex items-center gap-1 text-xs">
          {t(`maps.templateSize.${tplShape}`)}
          <select className="input !w-auto !py-0.5" value={tplSize} onChange={(e) => setTplSize(Number(e.target.value))}>
            {[...new Set([...TEMPLATE_SIZES, tplSize])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()} m
              </option>
            ))}
          </select>
        </label>
        {ownTokens.length > 0 && (
          <select className="input !w-auto !py-0.5 text-xs" defaultValue="" onFocus={() => void loadOwnSpells()} onMouseDown={() => void loadOwnSpells()} onChange={(e) => void aimSpell(e.target.value)} aria-label={t('maps.aim.label')} data-testid="aim-spell">
            <option value="">{t('maps.aim.pick')}</option>
            {ownSpells?.length === 0 && <option disabled>{t('maps.aim.none')}</option>}
            {ownSpells?.map((sp) => (
              <option key={sp.slug} value={sp.slug}>
                {sp.level === 0 ? t('maps.aim.cantrip') : `${sp.level}.`} {sp.name}
              </option>
            ))}
          </select>
        )}
        {rangeRing && <span className="text-xs text-indigo-800 dark:text-indigo-300">{t('maps.aim.range', { name: rangeRing.name, m: rangeRing.meters.toLocaleString() })}</span>}
        <span className="ml-2">{hint(tpl ? (tplHit.length ? t('maps.templateHit', { names: tplHit.map((x) => x.label).join(', '), n: tplHit.length }) : t('maps.templateNone')) : t(`maps.templateHints.${tplShape}`))}</span>
        {/* immer da, nicht erst nach dem Ablegen: sonst rutscht die Karte beim Aufziehen unter dem Zeiger weg */}
        {!display && (
          <ZoneFields
            value={zone}
            tokens={map.tokens}
            autoFog={map.autoFog && map.fogEnabled}
            onChange={(v) => {
              setZone((z) => ({ ...z, ...v }));
              // eine Kugel um eine Figur hat sie in der Mitte
              const tk = v.follow && tplShape === 'sphere' ? map.tokens.find((x) => x.id === v.follow) : undefined;
              if (tk) setTpl({ origin: { x: tk.x, y: tk.y }, target: { x: tk.x, y: tk.y } });
            }}
          />
        )}
        {!display && (
          <button
            type="button"
            disabled={!tpl}
            className="btn-secondary !px-2 !py-0.5 text-xs"
            onClick={() =>
              tpl && void api.shareTemplate(map.id, { shape: tplShape, size: tplSize, ox: tpl.origin.x, oy: tpl.origin.y, tx: tpl.target.x, ty: tpl.target.y, ...zone, label: zone.label.trim() }).then(
                (r) => (onChange?.(r.map), setTpl(null), setZone(PLAIN_ZONE), toast.success(t('maps.sharedTemplate.shared'))),
                (err) => toast.error(errorMessage(t, err)),
              )
            }
            title={t('maps.sharedTemplate.shareHint')}
          >
            <Users className="h-3.5 w-3.5" />
            {t('maps.sharedTemplate.share')}
          </button>
        )}
        {tpl && (
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => setTpl(null)}>
            <X className="h-3.5 w-3.5" />
            {t('maps.templateClear')}
          </button>
        )}
        {map.templates.length > 0 && manage && (
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs text-red-700 dark:text-red-400" onClick={() => void api.removeTemplate(map.id).then((r) => onChange?.(r.map), (err) => toast.error(errorMessage(t, err)))}>
            <Trash2 className="h-3.5 w-3.5" />
            {t('maps.sharedTemplate.removeAll', { count: map.templates.length })}
          </button>
        )}
      </div>
    ) : tool === 'terrain' && manage ? (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('maps.terrain.mode')}>
          {(['add', 'remove'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={terrainMode === m} onClick={() => setTerrainMode(m)} className={`rounded-full border px-2 py-0.5 text-xs ${terrainMode === m ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`}>
              {t(`maps.terrain.${m}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-xs">
          {t('maps.brush')}
          <select className="input !w-auto !py-0.5" value={brush} onChange={(e) => setBrush(Number(e.target.value))}>
            <option value={1}>1</option>
            <option value={2}>3 × 3</option>
            <option value={3}>5 × 5</option>
          </select>
        </label>
        {hint(t('maps.terrain.hint'))}
      </div>
    ) : tool === 'light' && manage ? (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1 text-xs">
          {t('maps.light.size')}
          <select className="input !w-auto !py-0.5" value={lightSize} onChange={(e) => setLightSize(Number(e.target.value))}>
            {LIGHT_SIZES.map((n) => (
              <option key={n} value={n}>
                {t(`maps.light.sizes.s${String(n).replace('.', '_')}`)}
              </option>
            ))}
          </select>
        </label>
        {hint(t('maps.light.hint'))}
      </div>
    ) : tool === 'start' && manage ? (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('maps.start.side')}>
          {START_SIDES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={startSide === s} onClick={() => setStartSide(s)} className={`rounded-full border px-2 py-0.5 text-xs ${startSide === s ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`}>
              {t(`maps.start.sides.${s}`)}
            </button>
          ))}
        </div>
        {hint(t('maps.start.hint'))}
      </div>
    ) : tool === 'trap' && manage ? (
      hint(t('maps.trap.hint'))
    ) : tool === 'note' && manage ? (
      hint(t('maps.mapNote.hint'))
    ) : tool === 'letter' && manage ? (
      hint(t('letters.mapHint'))
    ) : tool === 'container' && manage ? (
      hint(t('maps.container.hint'))
    ) : tool === 'link' && manage ? (
      hint(t('maps.link.hint'))
    ) : tool === 'pin' ? (
      hint(t('maps.pins.hint'))
    ) : tool === 'draw' ? (
      <DrawBar style={drawStyle} drawings={drawings} manage={manage} shown={map.shown} />
    ) : tool === 'ping' ? (
      hint(t('maps.pingHint'))
    ) : tool === 'measure' ? (
      hint(t('maps.measureHint'))
    ) : tool === 'sight' ? (
      <SightPanel map={map} pick={sightPick} sight={sight} error={sightError} onChange={setSightPick} />
    ) : tool === 'token' ? (
      hint(t('maps.tokenHint'))
    ) : null;
  const zb = narrow ? 'btn-icon h-7 w-7' : 'btn-icon h-8 w-8';
  const controls = (
    <div className="space-y-1.5" ref={controlsRef}>
      <div className={`flex flex-wrap items-center ${narrow ? 'gap-1.5 text-xs' : 'gap-2 text-sm'}`}>
        {toolbar}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <button type="button" className={zb} onClick={() => zoomBy(-1)} aria-label={t('maps.zoomOut')} disabled={!fit && zoom <= ZOOM_STEPS[0]}>
            <Minus className="h-4 w-4" />
          </button>
          <span className={`${narrow ? 'w-10' : 'w-12'} text-center tabular-nums`} title={t('maps.zoomHint')}>{fit ? t('maps.fitShort') : `${Math.round(zoom * 100)} %`}</span>
          <button type="button" className={zb} onClick={() => zoomBy(1)} aria-label={t('maps.zoomIn')} disabled={!fit && zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" aria-pressed={fit} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${fit ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 dark:border-night-700'}`} onClick={() => (setFit(!fit), setZoom(1))} title={t('maps.zoomHint')}>
            <Scan className="h-3.5 w-3.5" />
            <span className={roomy ? 'hidden sm:inline' : 'sr-only'}>{t('maps.fit')}</span>
          </button>
          {showMenu}
          {settings}
        </div>
      </div>
      {subRow && <div className="text-sm">{subRow}</div>}
      {manage && map.shown && allDark && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500 bg-amber-100 px-3 py-1.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" role="status" data-testid="map-dark-hint">
          <span className="min-w-[12rem] flex-1">{t(map.autoFog ? 'maps.allDarkAuto' : hasParty ? 'maps.allDarkParty' : 'maps.allDark')}</span>
          {!map.autoFog && hasParty && (
            <button type="button" className="btn-secondary !px-2 !py-0.5 text-xs" title={t('maps.autoFogHint')} onClick={() => void save({ autoFog: true })}>
              {t('maps.autoFogOn')}
            </button>
          )}
          {!map.autoFog && (
            <button type="button" className="btn-secondary !px-2 !py-0.5 text-xs" onClick={() => all(true)}>
              {t('maps.revealAll')}
            </button>
          )}
          <button type="button" className="btn-secondary !px-2 !py-0.5 text-xs" onClick={() => void save({ fogEnabled: false })}>
            {t('maps.fogOff')}
          </button>
        </div>
      )}
      {initiative && initiative.length > 0 && (
        <ol className="flex gap-1.5 overflow-x-auto pb-0.5 text-xs" aria-label={t('maps.initiative')} data-testid="initiative-strip">
          {initiative.map((c) => {
            const tk = map.tokens.find((x) => x.combatantId === c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onSelectCombatant?.(c.id)}
                  className={`flex items-center gap-1 whitespace-nowrap rounded-full border py-0.5 pl-0.5 pr-2 ${c.active ? 'border-red-600 bg-red-600 text-white' : selectedCombatantId === c.id ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'border-parchment-500/60 bg-parchment-50/80 dark:border-night-700 dark:bg-night-800/80'} ${c.down ? 'opacity-50 line-through' : ''} ${c.hidden ? 'border-dashed' : ''}`}
                  aria-current={c.active ? 'true' : undefined}
                >
                  <span className={`flex h-5 w-5 items-center justify-center overflow-hidden rounded-full text-[9px] font-bold text-white ${c.kind === 'character' ? 'bg-blue-600' : c.kind === 'ally' ? 'bg-emerald-600' : 'bg-red-700'}`}>
                    {tk?.portraitUrl ? <img src={tk.portraitUrl} alt="" className="h-full w-full object-cover" /> : c.name.slice(0, 2).toUpperCase()}
                  </span>
                  {c.name}
                  {c.hidden && <VenetianMask className="h-3.5 w-3.5" aria-label={t('combat.hidden.badge')} />}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
  return (
    <div className="space-y-2">
      {!display && !tall && controls}
      {/* „Nur Karte“: auf dem Handy über der Karte, ab Tablet-Breite schwebend auf der Karte */}
      {!display && tall && <div className="sm:hidden">{controls}</div>}
      {manage && !display && <HazardBox map={map} onChange={onChange} />}
      {manage && !display && storyId && map.boards.length > 0 && <BoardBar storyId={storyId} map={map} />}
      {reading && <BoardDialog mapId={map.id} thingId={reading} onClose={() => setReading(null)} />}
      <div className="relative">
        {manage && !display && <WipeButton drawings={drawings} className={`right-3 top-3 ${tall ? 'sm:hidden' : ''}`} />}
        {!display && tall && (
          <div className="absolute inset-x-2 top-2 z-30 hidden sm:block rounded-xl border border-parchment-400/60 bg-parchment-50/90 p-1.5 shadow-lg backdrop-blur-sm dark:border-night-700 dark:bg-night-900/90" data-testid="floating-toolbar">
            {controls}
            {manage && <WipeButton drawings={drawings} className="right-0 top-full mt-2" />}
          </div>
        )}
      <div ref={scroller} data-map-scroll="" className={display ? 'relative w-full overflow-hidden' : `overflow-auto rounded-lg border border-parchment-400/60 bg-black/5 dark:border-night-700 ${tall ? 'sm:pt-14' : ''}`} style={display ? { height: fitHeight } : { maxHeight: maxH }}>
        <div
          ref={stage}
          onClick={roomTap}
          className={`select-none ${display ? 'absolute origin-top-left' : `relative ${fit || zoom < 1 ? 'mx-auto' : ''}`}`}
          style={display ? { width: tv?.width ?? 0, /* steht schon fest, bevor das Bild da ist: das Wetter spart sofort die Räume aus */ height: (tv?.width ?? 0) * imgAspect, left: tv?.x ?? 0, top: tv?.y ?? 0 } : { width: fit ? `min(100%, calc((${maxH} - ${tall ? TALL_PAD : '0px'} - 2px) / ${imgAspect || 0.66}))` : `${zoom * 100}%` }}
        >
          {/* eigene Ebene, damit das Licht nur das Bild abdunkelt */}
          <div className="relative isolate" data-map-image="">
          {/* große Karten: erst eine kleine Vorschau, darüber die für dieses Gerät passende Auflösung */}
          <img src={withWidth(map.imageUrl, 480)} alt={map.name} className="block w-full" draggable={false} ref={(el) => {
              if (el?.complete && el.naturalWidth) setImgAspect((a) => (Math.abs(a - el.naturalHeight / el.naturalWidth) > 1e-6 ? el.naturalHeight / el.naturalWidth : a));
            }}
            onLoad={(e) => e.currentTarget.naturalWidth && setImgAspect(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)}
          />
          {hiLoaded && hiLoaded !== hiUrl && <img src={hiLoaded} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" draggable={false} />}
          <img src={hiUrl} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-300" style={{ opacity: hiLoaded === hiUrl ? 1 : 0 }} draggable={false} onLoad={() => setHiLoaded(hiUrl)} data-testid="map-image-hi" />
          {!still && (map.liquids || !!map.nature?.trees.length) && hiLoaded && <LiquidLayer liquids={map.liquids} trees={map.nature?.trees ?? []} cols={map.cols} rows={map.rows} src={hiLoaded} />}
          {/* beim Zeichnen und Ausrichten zählt das Bild, nicht die Stimmung */}
          {tool !== 'grid' && (tool !== 'walls' || wallMode === 'sky') && <MoodLayer map={map} still={still} />}
          </div>
          {/* Nebel: deckend für Spieler, halbdurchsichtig für den DM */}
          {fogOn && manage && <DmFog g={g} cells={cells} detail={map.fogDetail} painted={painted.current} sight={partyPreview ? map.sight : null} />}
          {fogOn && !manage && <FogOverlay map={map} />}
          {display && allDark && (
            <p className="absolute inset-0 z-10 flex items-center justify-center p-6 text-center font-display text-3xl text-parchment-300" data-testid="display-dark">
              {t('display.allDark')}
            </p>
          )}
          {display && map.dry && <div className="pointer-events-none absolute" style={gridBoxStyle(g)} data-dry-box="" />}
          {showGrid && map.calibrated && tool !== 'grid' && <GridLines g={g} />}
          <TerrainOverlay map={map} cells={terrainCells} all={tool === 'terrain'} />
          <ZonesLayer map={map} userId={user?.id ?? null} manage={manage} display={display} still={still} moving={drag ?? dropped} onEdit={(id, v) => void api.updateTemplate(map.id, id, v).then((r) => onChange?.(r.map), (err) => toast.error(errorMessage(t, err)))} onRemove={(id) => void api.removeTemplate(map.id, id).then((r) => onChange?.(r.map), (err) => toast.error(errorMessage(t, err)))} />
          {reach && (
            <div className="pointer-events-none absolute z-[4] grid" style={gridBoxStyle(g)} aria-hidden="true" data-testid="map-overlay">
              {Array.from({ length: count }, (_, i) => (
                <div key={i} className={reach.has(i) ? 'bg-emerald-400/25' : ''} data-reach={reach.has(i) ? '' : undefined} />
              ))}
            </div>
          )}
          {tool === 'template' && tpl && <TemplateShapes g={g} paths={[templatePath(g, tplShape, tpl.origin, tpl.target, tplSize)]} className="fill-orange-500/45 stroke-orange-600" testId="template-shape" />}
          {tool === 'template' && tpl && (
            <span className="pointer-events-none absolute z-[6] h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-orange-600" style={{ left: `${tpl.origin.x * 100}%`, top: `${tpl.origin.y * 100}%` }} aria-hidden="true" />
          )}
          {tool === 'grid' && manage && <GridCalibrator map={map} imgAspect={imgAspect} stage={stage} onDone={(m) => (onChange?.(m), setTool('view'))} onCancel={() => setTool('view')} />}
          <div
            className={`absolute inset-0 ${tool === 'measure' || tool === 'walls' || tool === 'template' ? 'cursor-crosshair' : ''} ${tool === 'ping' || tool === 'pin' || (manage && (tool === 'marker' || tool === 'token')) ? 'cursor-crosshair' : manage && tool !== 'view' ? 'cursor-cell' : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={(e) => {
              if (painting.current) (tool === 'terrain' ? paintTerrain(e) : paint(e));
              else if (tool === 'walls') {
                const p = clamp01(snapPoint(relPos(e.clientX, e.clientY), e.altKey));
                if (roomRect && e.buttons) setRoomRect({ ...roomRect, b: p });
                else setWallHover(p);
              } else if (tool === 'template' && tpl && e.buttons && tplShape !== 'sphere') {
                setTpl({ ...tpl, target: relPos(e.clientX, e.clientY) });
              } else if (tool === 'measure' && measure && e.buttons) {
                const p = relPos(e.clientX, e.clientY);
                setMeasure({ ...measure, b: snapToGrid(g, p.x, p.y, 1) });
              }
            }}
            onPointerUp={() => {
              painting.current = false;
              if (roomRect) {
                const { a, b } = roomRect;
                const c1 = { x: b.x, y: a.y };
                const c2 = { x: a.x, y: b.y };
                addWalls([
                  { a, b: c1, kind: 'wall' },
                  { a: c1, b, kind: 'wall' },
                  { a: b, b: c2, kind: 'wall' },
                  { a: c2, b: a, kind: 'wall' },
                ]);
                setRoomRect(null);
              }
            }}
            onContextMenu={(e) => tool === 'walls' && (e.preventDefault(), setWallStart(null))}
            onPointerCancel={() => (painting.current = false)}
            style={{ touchAction: tool !== 'view' ? 'none' : 'pan-x pan-y' }}
          />
          {manage && !display && storyId && map.tvView.mode === 'frame' && tool !== 'grid' && <TvFrameLayer map={map} aspect={imgAspect} stage={stage} active={tool === 'view'} onSave={(frame) => save({ tvView: { mode: 'frame', frame } })} onWhole={() => void save({ tvView: { ...map.tvView, mode: 'all' } })} />}
          {map.journey && !combat && tool !== 'grid' && <RouteLayer journey={map.journey} aspect={imgAspect} still={still} active={tool === 'view' && !display} manage={manage} tvWidth={tv?.width} />}
          {map.tokens.map((tk) => {
            const dragged = drag?.id === tk.id, pos = dragged ? drag : dropped?.id === tk.id ? dropped : tk;
            const glide = still || dragged ? 0 : glideMs(tk.id, pos);
            const movable = (manage || tk.mine) && tool !== 'ping' && tool !== 'measure' && tool !== 'template' && tool !== 'sight';
            const info = tk.combatantId ? combat?.[tk.combatantId] : undefined;
            const selected = !!tk.combatantId && tk.combatantId === selectedCombatantId;
            const hit = tool === 'template' && tplHit.includes(tk);
            const dist = activeTok && activeTok.id !== tk.id && !drag ? tokenDistanceM(g, activeTok, tk) : null;
            // auf dem Handy nur am Zug, Ziel, eigene Figur oder kurz nach dem Antippen
            const nameAlways = display || info?.active || selected || tk.mine || peek === tk.id || drag?.id === tk.id;
            const initials = tk.label
              .split(/\s+/)
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();
            return (
              <button
                key={tk.id}
                type="button"
                onPointerDown={(e) => tokenDown(e, tk)}
                onPointerMove={tokenMove}
                onPointerUp={() => void tokenUp(tk)}
                onPointerCancel={() => setDrag(null)}
                className={`group absolute z-[5] -translate-x-1/2 -translate-y-1/2 ${tool === 'template' || tool === 'measure' || display ? 'pointer-events-none' : tool === 'sight' ? 'cursor-pointer' : movable || onSelectCombatant ? 'cursor-grab active:cursor-grabbing' : tool === 'view' ? 'cursor-pointer' : 'pointer-events-none'} ${drag?.id === tk.id ? 'z-20 scale-110' : peek === tk.id ? 'z-20' : ''} ${info?.status === 'down' ? 'grayscale' : ''}`}
                style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, width: `${tokenPct(tk.size ?? 1)}%`, touchAction: 'none', transition: glide ? `left ${glide}ms ease-in-out, top ${glide}ms ease-in-out` : 'none' }}
                aria-label={`${t('maps.token')}: ${tk.label}`}
                title={foreign.includes(tk) ? `${tk.label} – ${t('maps.foreignToken')}` : tk.label}
              >
                <span style={{ fontSize: tv ? Math.min(72, Math.max(9, (tokenPct(tk.size ?? 1) / 100) * tv.width * 0.35)) : `clamp(9px, ${tokenPct(tk.size ?? 1) * 0.35}vw, 28px)` }} className={`flex aspect-square w-full min-w-[1.25rem] items-center justify-center rounded-full border-2 font-bold text-white shadow-lg ${PIN_CLS[tk.color]} ${tool === 'sight' && (sightPick?.from === tk.id || sightPick?.to === tk.id) ? 'border-sky-400 ring-4 ring-sky-400/80' : hit ? 'border-orange-500 ring-4 ring-orange-500/80' : info?.active ? 'border-red-600 ring-4 ring-red-600/70' : selected ? 'border-amber-400 ring-4 ring-amber-400/70' : tk.mine ? 'border-yellow-300 ring-2 ring-yellow-300/60' : 'border-white'} ${!tk.visible ? 'opacity-60 outline-dashed outline-2 outline-white' : ''} ${foreign.includes(tk) ? 'opacity-50 saturate-50' : ''} ${info?.status === 'down' ? 'opacity-60' : ''} ${tk.portraitUrl ? 'overflow-hidden' : ''}`}>
                  {info?.status === 'down' ? '💀' : tk.portraitUrl ? <img src={tk.portraitUrl} alt="" className="h-full w-full object-cover" draggable={false} /> : initials}
                </span>
                {opportunity.has(tk.id) && (
                  <span className="pointer-events-none absolute inset-[-25%] animate-ping rounded-full border-4 border-orange-500" aria-hidden="true" />
                )}
                {opportunity.has(tk.id) && (
                  <span style={{ fontSize: tvText(0.22, 10, 26) }} className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow" data-testid="opportunity">
                    {t('maps.reaction')}
                  </span>
                )}
                {info && info.status !== 'down' && (
                  <span style={{ height: tvText(0.1, 6, 12) }} className="pointer-events-none absolute -bottom-1 left-[10%] h-1.5 w-[80%] overflow-hidden rounded-full bg-black/60" aria-hidden="true">
                    <span className={`block h-full ${info.status === 'unharmed' ? 'bg-emerald-500' : info.status === 'injured' ? 'bg-amber-400' : 'bg-red-500'}`} style={{ width: `${info.hpPct ?? (info.status === 'unharmed' ? 100 : info.status === 'injured' ? 70 : 35)}%` }} />
                  </span>
                )}
                {info && info.conditions.length > 0 && (
                  <span className="pointer-events-none absolute -right-2 -top-2 flex items-center gap-px rounded-full bg-violet-800/90 px-0.5 py-px text-white shadow" title={info.conditions.join(', ')} aria-label={info.conditions.join(', ')} data-testid="token-conditions">
                    {(info.conditionKeys ?? []).slice(0, 3).map((k) => {
                      const Icon = CONDITION_ICONS[k];
                      return Icon ? <Icon key={k} className="h-3 w-3" style={{ width: tvText(0.22, 12, 28), height: tvText(0.22, 12, 28) }} /> : null;
                    })}
                    {(!info.conditionKeys || info.conditionKeys.length > 3) && <span className="px-0.5 text-[9px] font-bold">{info.conditionKeys ? `+${info.conditionKeys.length - 3}` : info.conditions.length}</span>}
                  </span>
                )}
                <span style={{ fontSize: tvText(0.22, 10, 26) }} className={`pointer-events-none absolute left-1/2 top-full z-10 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded bg-black/70 px-1 text-[10px] font-semibold text-white ${nameAlways ? '' : 'hidden sm:block'}`}>
                  {tk.label}
                  {dist !== null && (
                    <span className={`${selected ? '' : 'hidden group-hover:inline'} ml-1 text-amber-300`} data-testid="token-distance">
                      · {dist.toLocaleString()} m
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {!display && <ContainersLayer map={map} list={chests.list} manage={manage} active={tool === 'view' || tool === 'container'} editing={manage && tool === 'container'} onOpen={(c) => (manage ? setChestEdit(c) : showContainer(c.id))} onMoved={chests.reload} />}
          {/* im Kampf stehen dort schon die Figuren */}
          {manage && !display && !battle && <StartsLayer map={map} className={tool === 'start' ? '' : 'opacity-50'} />}
          {foes && map.foes.length > 0 && <FoesLayer map={map} faces={map.foeFaces} picked={foeGroup && new Set(foeGroup.foes.map((f) => f.id))} onOpen={tool === 'view' ? setFoeOpen : undefined} />}
          {foeGroup && foeBox && (
            <div className="pointer-events-none absolute z-[3] rounded border-2 border-dashed border-amber-300 bg-amber-300/15" style={{ left: `${foeBox.x * 100}%`, top: `${foeBox.y * 100}%`, width: `${foeBox.w * 100}%`, height: `${foeBox.h * 100}%` }}>
              <MapPopover beside label={foeGroup.title || t(foeGroup.room === null ? 'maps.foe.here' : 'maps.foe.inRoom')} gap={8} className="w-72" onClose={() => setFoeOpen(null)}>
                <FoeStart
                  key={foeOpen}
                  mapId={map.id}
                  group={foeGroup}
                  encounterId={encounterId}
                  onStarted={(r) => {
                    setFoeOpen(null);
                    if (r.encounterId !== encounterId) navigate(storyId ? `/dm/${storyId}/combat/${r.encounterId}` : `/combat/${r.encounterId}`);
                  }}
                />
              </MapPopover>
            </div>
          )}
          {manage && !display && <TrapsLayer map={map} editing={tool === 'trap'} onEdit={setTrapEdit} />}
          {manage && !display && <NotesLayer map={map} editing={tool === 'note'} onEdit={setNoteEdit} />}
          {manage && !display && <LightsLayer map={map} editing={tool === 'light'} onToggle={(l) => void save({ lights: map.lights.map((x) => (x.id === l.id ? { ...x, on: !x.on } : x)) })} onRemove={(l) => void save({ lights: map.lights.filter((x) => x.id !== l.id) })} />}
          {!display && <LeversLayer map={map} active={tool === 'view'} onPull={(l) => void pullLever(l)} />}
          <LettersLayer map={map} manage={manage} active={!display && (tool === 'view' || (manage && tool === 'letter'))} onOpen={display || (manage && !storyId) ? undefined : setLetterEdit} />
          {!display && <BoardsLayer map={map} manage={manage} active={tool === 'view'} onOpen={openBoard} />}
          {!display && <PinsLayer map={map} onOpen={setPinEdit} />}
          {!display && <LinksLayer map={map} manage={manage} editing={manage && tool === 'link'} inCombat={!!encounterId} onEdit={setLinkEdit} onTravel={(l, c) => void travel(l, c)} onOpenMap={onOpenMap} onMove={(l, x, y) => void moveLink(l, x, y)} />}
          {manage && map.indoor && tool === 'walls' &&
            map.skies.map((s, n) => (
              <span key={n} className="pointer-events-none absolute z-[6] flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-sky-600 text-white shadow" style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }} title={t('maps.wallModes.sky')} data-testid="sky-mark">
                <Sun className="h-3.5 w-3.5" />
              </span>
            ))}
          <WallsLayer walls={map.walls} manage={manage} editing={tool === 'walls'} preview={tool === 'walls' && wallStart && wallHover ? { a: wallStart, b: wallHover, kind: wallMode } : null} room={roomRect} onDoor={tool === 'view' || !manage ? toggleDoor : undefined} popover={(w) => {
            if (display || w.id !== lockedAt || !w.locked) return null;
            const props = { map, door: w, onChange: (m: StoryMapDto) => onChange?.(m), onClose: () => setLockedAt(null) };
            return manage ? <DoorLockSettings {...props} storyId={storyId ?? chests.storyId} onManage={() => (setLockedAt(null), setKeysOpen(true))} /> : <DoorTry {...props} />;
          }} />
          {tool === 'sight' && sightPick?.to && <SightLineLayer map={map} pick={sightPick} sight={sight} />}
          {measure && (measure.a.x !== measure.b.x || measure.a.y !== measure.b.y) && <MeasureLine g={g} a={measure.a} b={measure.b} />}
          {tool === 'template' && rangeRing && (() => {
            const tok = map.tokens.find((x) => x.id === rangeRing.tokenId);
            if (!tok) return null;
            const r = (rangeRing.meters / METERS_PER_CELL + (tok.size ?? 1) / 2) * g.cell;
            return <span className="pointer-events-none absolute z-[3] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-indigo-500 bg-indigo-500/10" style={{ left: `${tok.x * 100}%`, top: `${tok.y * 100}%`, width: `${r * 200}%`, aspectRatio: '1' }} aria-hidden="true" data-testid="range-ring" />;
          })()}
          <DrawLayer mapId={map.id} aspect={imgAspect} drawings={drawings} style={tool === 'draw' && !display ? drawStyle : null} />
          {pings.map((p) => (
            <div key={p.id} className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} aria-hidden="true">
              <span className="map-ping block h-16 w-16 rounded-full border-4 border-yellow-300" />
              <span className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap rounded bg-yellow-300 px-1.5 text-xs font-bold text-neutral-900 shadow">{p.by}</span>
            </div>
          ))}
          {map.markers.map((m) => {
            const cell = cellIndexAt(g, m.x, m.y);
            if (!manage && fogOn && (cell < 0 || !cells[cell])) return null;
            return (
              <div key={m.id} className="absolute -translate-x-1/2 -translate-y-full" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}>
                <button type="button" onClick={() => setOpenPin((p) => (p === m.id ? null : m.id))} className="group flex flex-col items-center" aria-label={m.label || t('maps.marker')}>
                  {m.label && <span className="mb-0.5 whitespace-nowrap rounded bg-white/90 px-1.5 text-xs font-semibold text-neutral-900 shadow">{m.label}</span>}
                  <span className={`h-4 w-4 rounded-full border-2 border-white shadow ${PIN_CLS[m.color]} ${!m.visible ? 'opacity-60 ring-2 ring-dashed ring-white' : ''}`} />
                </button>
                {openPin === m.id && (
                  <MapPopover label={m.label || t('maps.marker')} className="w-56" onClose={() => setOpenPin(null)}>
                    <p className="font-semibold">{m.label || t('maps.marker')}</p>
                    {manage && m.note && <p className="mt-1 whitespace-pre-wrap text-xs">{m.note}</p>}
                    {manage && (
                      <div className="mt-2 flex gap-1">
                        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => (setMarker(m), setOpenPin(null))}>
                          {t('common.edit')}
                        </button>
                        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void save({ markers: map.markers.map((x) => (x.id === m.id ? { ...x, visible: !x.visible } : x)) })}>
                          {m.visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          {m.visible ? t('maps.hideMarker') : t('maps.showMarker')}
                        </button>
                        <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" onClick={() => (void save({ markers: map.markers.filter((x) => x.id !== m.id) }), setOpenPin(null))} aria-label={t('common.delete')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </MapPopover>
                )}
              </div>
            );
          })}
        </div>
      </div>
      </div>
      {keysOpen && <KeysDialog storyId={storyId ?? chests.storyId} onClose={() => setKeysOpen(false)} />}
      {chestEdit && <ContainerDialog map={map} storyId={chests.storyId} container={chests.list.find((c) => (chestEdit.id ? c.id === chestEdit.id : chestEdit.thingId && c.thingId === chestEdit.thingId)) ?? chestEdit} characters={chests.characters} onSaved={(c) => (chests.reload(), setChestEdit(c))} onClose={() => (setChestEdit(null), chests.reload())} />}
      {trapEdit && <TrapDialog trap={trapEdit} onClose={() => setTrapEdit(null)} onSave={(tr) => (void save({ traps: upsert(map.traps, tr) }), setTrapEdit(null))} onDelete={() => (void save({ traps: map.traps.filter((x) => x.id !== trapEdit.id) }), setTrapEdit(null))} />}
      {pinEdit && <PinDialog pin={pinEdit} canDelete={manage} onClose={() => setPinEdit(null)} onSave={(p) => void savePin(p)} onDelete={() => void deletePin(pinEdit)} />}
      {noteEdit && <NoteDialog note={noteEdit} editing={tool === 'note'} onClose={() => setNoteEdit(null)} onSave={(n) => (void save({ notes: upsert(map.notes, n) }), setNoteEdit(null))} onDelete={() => (void save({ notes: map.notes.filter((x) => x.id !== noteEdit.id) }), setNoteEdit(null))} />}
      {letterEdit && (manage ? storyId && <PlaceLetterDialog storyId={storyId} mark={letterEdit} onClose={() => setLetterEdit(null)} onSave={(letterId) => saveLetters(upsert(map.letters as MapLetter[], { ...letterEdit, letterId }))} onRemove={() => saveLetters(map.letters.filter((x) => x.id !== letterEdit.id))} /> : <MapLetterDialog mapId={map.id} markId={letterEdit.id} onClose={() => setLetterEdit(null)} />)}
      {linkEdit && <LinkDialog map={map} maps={maps} link={linkEdit} onClose={() => setLinkEdit(null)} onSave={(l, back) => void saveLink(l, back)} onDelete={() => (void save({ links: stripLinks(map.links).filter((x) => x.id !== linkEdit.id) }), setLinkEdit(null))} />}
      {marker && <MarkerDialog marker={marker} onClose={() => setMarker(null)} onSave={saveMarker} />}
      {tokenEdit && <TokenDialog token={tokenEdit} isNew={!map.tokens.some((x) => x.id === tokenEdit.id)} characters={characters} storyId={storyId} onClose={() => setTokenEdit(null)} onSave={saveToken} onDelete={() => removeToken(tokenEdit.id)} />}
    </div>
  );
}

function MarkerDialog({ marker, onClose, onSave }: { marker: MapMarker; onClose: () => void; onSave: (m: MapMarker) => void }) {
  const { t } = useTranslation();
  const [m, setM] = useState(marker);
  return (
    <Modal open onClose={onClose} title={t('maps.marker')} size="max-w-md">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...m, label: m.label.trim() });
        }}
      >
        <input className="input" value={m.label} maxLength={80} autoFocus onChange={(e) => setM({ ...m, label: e.target.value })} placeholder={t('maps.labelPlaceholder')} aria-label={t('maps.label')} />
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('maps.color')}>
          {MAP_COLORS.map((c) => (
            <button key={c} type="button" aria-pressed={m.color === c} onClick={() => setM({ ...m, color: c })} className={`h-7 w-7 rounded-full border-2 ${PIN_CLS[c]} ${m.color === c ? 'border-parchment-900 ring-2 ring-offset-2 dark:border-white' : 'border-white'}`} aria-label={t(`maps.colors.${c}`)} />
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={m.visible} onChange={(e) => setM({ ...m, visible: e.target.checked })} />
          {t('maps.visibleToPlayers')}
        </label>
        <textarea className="input min-h-[4rem]" value={m.note} maxLength={1000} onChange={(e) => setM({ ...m, note: e.target.value })} placeholder={t('maps.notePlaceholder')} aria-label={t('maps.note')} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary">
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Deckender Nebel (Spieleransicht), z. B. für Vorschaubilder */
export function FogOverlay({ map }: { map: StoryMapDto }) {
  // automatischer Nebel hat gerade Sichtkanten, die schon im Bild eingebrannt sind
  if (map.autoFog || map.fogDetail) return null;
  const cells = decodeFog(map.fog, map.cols * map.rows);
  return (
    <div className="pointer-events-none absolute grid" style={gridBoxStyle(gridOf(map))} aria-hidden="true">
      {cells.map((open, i) => (
        <div key={i} className={open ? '' : 'bg-[#0b0806]'} />
      ))}
    </div>
  );
}

/** Farbe der Figur nach Haltung des NPCs */
const NPC_COLORS: Record<NpcAttitude, MapToken['color']> = { friendly: 'green', hostile: 'red', neutral: 'amber', unknown: 'amber' };

function TokenDialog({ token, isNew, characters, storyId, onClose, onSave, onDelete }: { token: MapToken; isNew: boolean; characters: { id: string; name: string }[]; storyId?: string; onClose: () => void; onSave: (t: MapToken) => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [tk, setTk] = useState(token);
  const npcs = useStoryNpcs(storyId);
  return (
    <Modal open onClose={onClose} title={t(isNew ? 'maps.tokenNew' : 'maps.tokenEdit')} size="max-w-md">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (tk.label.trim()) onSave({ ...tk, label: tk.label.trim() });
        }}
      >
        <label className="block">
          <span className="label">{t('maps.tokenCharacter')}</span>
          <select
            className="input"
            value={tk.characterId ? `c:${tk.characterId}` : tk.npcId ? `n:${tk.npcId}` : ''}
            onChange={(e) => {
              const c = characters.find((x) => `c:${x.id}` === e.target.value), n = npcs.find((x) => `n:${x.id}` === e.target.value);
              setTk({ ...tk, characterId: c?.id ?? null, npcId: n?.id ?? null, label: (c ?? n)?.name.slice(0, 40) || tk.label, color: c ? 'blue' : n ? NPC_COLORS[n.attitude] : tk.color });
            }}
          >
            <option value="">{t('maps.tokenFree')}</option>
            {characters.length > 0 && (
              <optgroup label={t('maps.tokenCharacters')}>
                {characters.map((c) => (
                  <option key={c.id} value={`c:${c.id}`}>
                    {c.name || '—'}
                  </option>
                ))}
              </optgroup>
            )}
            {npcs.length > 0 && (
              <optgroup label={t('maps.tokenNpcs')}>
                {npcs.map((n) => (
                  <option key={n.id} value={`n:${n.id}`}>
                    {n.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <span className="mt-1 block text-xs text-parchment-700 dark:text-parchment-400">{t(tk.npcId ? 'maps.tokenNpcHint' : 'maps.tokenCharacterHint')}</span>
        </label>
        <input className="input" value={tk.label} maxLength={40} autoFocus onChange={(e) => setTk({ ...tk, label: e.target.value })} placeholder={t('maps.tokenLabelPlaceholder')} aria-label={t('maps.label')} />
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('maps.color')}>
          {MAP_COLORS.map((c) => (
            <button key={c} type="button" aria-pressed={tk.color === c} onClick={() => setTk({ ...tk, color: c })} className={`h-7 w-7 rounded-full border-2 ${PIN_CLS[c]} ${tk.color === c ? 'border-parchment-900 ring-2 ring-offset-2 dark:border-white' : 'border-white'}`} aria-label={t(`maps.colors.${c}`)} />
          ))}
        </div>
        <label className="block">
          <span className="label">{t('maps.tokenSize')}</span>
          <select className="input" value={tk.size ?? 1} onChange={(e) => setTk({ ...tk, size: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {t(`maps.sizes.s${n}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">{t('maps.tokenLight')}</span>
            <select className="input" value={tk.light ?? 0} onChange={(e) => setTk({ ...tk, light: Number(e.target.value) })}>
              {[0, 1.5, 6, 9, 12].map((n) => (
                <option key={n} value={n}>
                  {t(`maps.lights.l${String(n).replace('.', '_')}`)}
                </option>
              ))}
            </select>
          </label>
          {!tk.characterId && (
            <label className="block">
              <span className="label">{t('maps.tokenDarkvision')}</span>
              <select className="input" value={tk.darkvision ?? 0} onChange={(e) => setTk({ ...tk, darkvision: Number(e.target.value) })}>
                {[0, 9, 18, 36].map((n) => (
                  <option key={n} value={n}>
                    {n ? `${n} m` : t('maps.none')}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={tk.visible} onChange={(e) => setTk({ ...tk, visible: e.target.checked })} />
          {t('maps.visibleToPlayers')}
        </label>
        <div className="flex justify-end gap-2">
          {!isNew && (
            <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={!tk.label.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Box des Rasters (Felder am Rand dürfen über das Bild hinausragen) */

/** Rasterlinien über der Karte */
function GridLines({ g }: { g: MapGrid }) {
  const w = g.cols * g.cell;
  const h = g.rows * g.cell;
  return (
    <svg className="pointer-events-none absolute" style={{ left: `${g.gridX0 * 100}%`, top: `${(g.gridY0 / g.aspect) * 100}%`, width: `${w * 100}%`, height: `${(h / g.aspect) * 100}%` }} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true">
      <g stroke="rgba(0,0,0,0.35)" strokeWidth="1" vectorEffect="non-scaling-stroke">
        {Array.from({ length: g.cols + 1 }, (_, i) => (
          <line key={`v${i}`} x1={i} y1={0} x2={i} y2={g.rows} vectorEffect="non-scaling-stroke" />
        ))}
        {Array.from({ length: g.rows + 1 }, (_, j) => (
          <line key={`h${j}`} x1={0} y1={j} x2={g.cols} y2={j} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  );
}

/**
 * Raster kalibrieren: Rahmen über N × N Felder der aufgedruckten Karte ziehen, dann mit Knöpfen bzw. Pfeiltasten
 * Feldgröße und Lage feinjustieren. Vorschau live, gespeichert wird erst mit „Übernehmen“.
 */
function GridCalibrator({ map, imgAspect, stage, onDone, onCancel }: { map: StoryMapDto; imgAspect: number; stage: React.RefObject<HTMLDivElement | null>; onDone: (m: StoryMapDto) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const start = gridOf(map);
  const [n, setN] = useState(3);
  const [cell, setCell] = useState(map.calibrated ? start.cell : 1 / 20);
  const [off, setOff] = useState({ x: map.calibrated ? start.gridX0 : 0, y: map.calibrated ? start.gridY0 : 0 });
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const pos = (e: RPointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    // in Bildbreiten (y mal Seitenverhältnis)
    return { x: (e.clientX - r.left) / r.width, y: ((e.clientY - r.top) / r.height) * imgAspect };
  };
  const finishRect = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    const w = Math.abs(r.x1 - r.x0);
    const h = Math.abs(r.y1 - r.y0);
    if (w < 0.01 || h < 0.01) return;
    setCell((w + h) / 2 / n);
    setOff({ x: Math.min(r.x0, r.x1), y: Math.min(r.y0, r.y1) });
  };
  const preview = computeGridLocal(cell, off.x, off.y, imgAspect);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
      const step = cell * (e.shiftKey ? 0.1 : 0.02);
      if (e.key === 'ArrowLeft') setOff((o) => ({ ...o, x: o.x - step }));
      else if (e.key === 'ArrowRight') setOff((o) => ({ ...o, x: o.x + step }));
      else if (e.key === 'ArrowUp') setOff((o) => ({ ...o, y: o.y - step }));
      else if (e.key === 'ArrowDown') setOff((o) => ({ ...o, y: o.y + step }));
      else if (e.key === '+' || e.key === '=') setCell((c) => c * 1.005);
      else if (e.key === '-') setCell((c) => c / 1.005);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cell]);
  const save = async () => {
    setBusy(true);
    try {
      onDone((await api.setMapGrid(map.id, { cell: Math.max(1 / 150, Math.min(0.5, cell)), offsetX: off.x, offsetY: off.y, aspect: imgAspect })).map);
      toast.success(t('maps.gridSaved'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <GridLinesColored g={preview} />
      <div
        className="absolute inset-0 z-20 cursor-crosshair"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = pos(e);
          setRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        }}
        onPointerMove={(e) => rect && setRect({ ...rect, x1: pos(e).x, y1: pos(e).y })}
        onPointerUp={(e) => {
          if (rect) {
            const p = pos(e);
            finishRect({ ...rect, x1: p.x, y1: p.y });
          }
          setRect(null);
        }}
      />
      {rect && (
        <div
          className="pointer-events-none absolute z-20 border-2 border-dashed border-fuchsia-500 bg-fuchsia-500/10"
          style={{ left: `${Math.min(rect.x0, rect.x1) * 100}%`, top: `${(Math.min(rect.y0, rect.y1) / imgAspect) * 100}%`, width: `${Math.abs(rect.x1 - rect.x0) * 100}%`, height: `${(Math.abs(rect.y1 - rect.y0) / imgAspect) * 100}%` }}
        />
      )}
      <div className="parchment absolute left-2 top-2 z-30 inline-flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 p-2 text-xs shadow-xl" onPointerDown={(e) => e.stopPropagation()}>
        <span className="font-semibold">{t('maps.gridTitle')}</span>
        <label className="flex items-center gap-1">
          {t('maps.gridSpan')}
          <select className="input !w-auto !py-0.5" value={n} onChange={(e) => setN(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((k) => (
              <option key={k} value={k}>
                {k} × {k}
              </option>
            ))}
          </select>
        </label>
        <span>{t('maps.gridCells', { cols: preview.cols, rows: preview.rows })}</span>
        <button type="button" className="btn-ghost !px-1.5 !py-0.5" onClick={() => setCell((c) => c / 1.01)} aria-label={t('maps.gridSmaller')}>
          −
        </button>
        <button type="button" className="btn-ghost !px-1.5 !py-0.5" onClick={() => setCell((c) => c * 1.01)} aria-label={t('maps.gridLarger')}>
          +
        </button>
        {(['←', '→', '↑', '↓'] as const).map((a) => (
          <button
            key={a}
            type="button"
            className="btn-ghost !px-1.5 !py-0.5"
            aria-label={t('maps.gridMove', { dir: a })}
            onClick={() => setOff((o) => ({ x: o.x + (a === '←' ? -1 : a === '→' ? 1 : 0) * cell * 0.05, y: o.y + (a === '↑' ? -1 : a === '↓' ? 1 : 0) * cell * 0.05 }))}
          >
            {a}
          </button>
        ))}
        <button type="button" className="btn-secondary !py-0.5" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn-primary !py-0.5" onClick={() => void save()} disabled={busy}>
          {t('maps.gridApply')}
        </button>
        <span className="basis-full text-parchment-700 dark:text-parchment-400">{t('maps.gridHint')}</span>
      </div>
    </>
  );
}

function computeGridLocal(cell: number, offsetX: number, offsetY: number, aspect: number): MapGrid {
  const c = Math.max(1 / 150, Math.min(0.5, cell));
  const st = (o: number) => {
    const r = ((o % c) + c) % c;
    return r > 1e-9 && c - r > 1e-9 ? r - c : 0;
  };
  const gridX0 = st(offsetX);
  const gridY0 = st(offsetY);
  return { cols: Math.min(200, Math.ceil((1 - gridX0) / c - 1e-9)), rows: Math.min(200, Math.ceil((aspect - gridY0) / c - 1e-9)), gridX0, gridY0, cell: c, aspect };
}

function GridLinesColored({ g }: { g: MapGrid }) {
  return (
    <svg className="pointer-events-none absolute z-10" style={{ left: `${g.gridX0 * 100}%`, top: `${(g.gridY0 / g.aspect) * 100}%`, width: `${g.cols * g.cell * 100}%`, height: `${((g.rows * g.cell) / g.aspect) * 100}%` }} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true">
      <g stroke="rgb(217,70,239)" strokeWidth="1.5">
        {Array.from({ length: g.cols + 1 }, (_, i) => (
          <line key={`v${i}`} x1={i} y1={0} x2={i} y2={g.rows} vectorEffect="non-scaling-stroke" />
        ))}
        {Array.from({ length: g.rows + 1 }, (_, j) => (
          <line key={`h${j}`} x1={0} y1={j} x2={g.cols} y2={j} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  );
}

/** Messlinie mit Entfernung in Metern (1 Feld = 1,5 m) */
function MeasureLine({ g, a, b }: { g: MapGrid; a: { x: number; y: number }; b: { x: number; y: number } }) {
  const { i18n } = useTranslation();
  const cells = gridDistance(g, a, b);
  const meters = (cells * METERS_PER_CELL).toLocaleString(i18n.language, { maximumFractionDigits: 1 });
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 z-30 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <line x1={a.x * 1000} y1={a.y * 1000} x2={b.x * 1000} y2={b.y * 1000} stroke="#facc15" strokeWidth="3" strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
        <circle cx={a.x * 1000} cy={a.y * 1000} r="4" fill="#facc15" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-[140%] whitespace-nowrap rounded bg-yellow-300 px-1.5 py-0.5 text-xs font-bold text-neutral-900 shadow" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }} role="status">
        {meters} m · {cells} {cells === 1 ? '▢' : '▢'}
      </span>
    </>
  );
}

/** Abstand Punkt–Strecke (in Bildbreiten) */
function segDist(p: Pt, a: Pt, b: Pt, aspect: number) {
  const ax = a.x;
  const ay = a.y * aspect;
  const bx = b.x;
  const by = b.y * aspect;
  const px = p.x;
  const py = p.y * aspect;
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1e-12;
  const tt = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + tt * dx), py - (ay + tt * dy));
}

/** Mauern (nur DM), Fenster und Türen; Türen sind anklickbar (öffnen, mit Umschalt ab-/aufschließen) */
function WallsLayer({ walls, manage, editing, preview, room, onDoor, popover }: { /** Fenster an einer Tür */ popover?: (w: MapWall) => ReactNode; walls: MapWall[]; manage: boolean; editing: boolean; preview: { a: Pt; b: Pt; kind: WallMode } | null; room: { a: Pt; b: Pt } | null; onDoor?: (w: MapWall, lock: boolean) => void }) {
  const { t } = useTranslation();
  const stroke = (w: Pick<MapWall, 'kind' | 'open'> & { secret?: boolean; gate?: boolean }) => (w.kind === 'window' ? '#38bdf8' : w.kind === 'door' ? (w.secret && !w.open ? '#a855f7' : w.open ? '#22c55e' : w.gate ? '#64748b' : '#b45309') : '#dc2626');
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 z-[4] h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        {walls
          .filter((w) => manage || w.kind === 'door')
          .map((w) => (
            <line key={w.id} x1={w.x1 * 1000} y1={w.y1 * 1000} x2={w.x2 * 1000} y2={w.y2 * 1000} stroke={stroke(w)} strokeOpacity={editing || w.kind === 'door' ? 0.95 : 0.55} strokeWidth={w.kind === 'door' ? 6 : editing ? 4 : 3} strokeDasharray={w.kind === 'window' ? '6 4' : w.kind === 'door' && w.open ? '3 5' : w.secret ? '10 4' : undefined} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
        {preview && preview.kind !== 'erase' && preview.kind !== 'room' && preview.kind !== 'sky' && <line x1={preview.a.x * 1000} y1={preview.a.y * 1000} x2={preview.b.x * 1000} y2={preview.b.y * 1000} stroke={stroke({ kind: preview.kind === 'secret' ? 'door' : preview.kind, open: false, secret: preview.kind === 'secret' })} strokeWidth="3" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        {room && <rect x={Math.min(room.a.x, room.b.x) * 1000} y={Math.min(room.a.y, room.b.y) * 1000} width={Math.abs(room.b.x - room.a.x) * 1000} height={Math.abs(room.b.y - room.a.y) * 1000} fill="rgba(220,38,38,0.08)" stroke="#dc2626" strokeWidth="3" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {onDoor &&
        walls
          .filter((w) => w.kind === 'door')
          .map((w) => (
            <span key={`b${w.id}`} className="absolute z-[6] h-6 w-6 -translate-x-1/2 -translate-y-1/2" style={{ left: `${((w.x1 + w.x2) / 2) * 100}%`, top: `${((w.y1 + w.y2) / 2) * 100}%` }}>
              <button
                type="button"
                className={`flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow ${w.secret && !w.open ? 'bg-purple-600' : w.open ? 'bg-emerald-600' : w.gate ? 'bg-slate-600' : 'bg-amber-700'} text-white`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => onDoor(w, manage && e.shiftKey)}
                title={`${w.secret ? `${t('maps.secretDoor')} · ` : w.gate ? `${t('maps.gate')} · ` : ''}${w.open ? t('maps.doorOpen') : t('maps.doorClosed')}${w.locked ? ` · ${t('maps.doorLocked')}` : ''}${manage ? ` – ${t(w.locked && !w.open ? 'maps.doorHintLocked' : 'maps.doorHintDm')}` : ''}`}
                aria-label={`${t(w.gate ? 'maps.gate' : 'maps.door')}: ${w.open ? t('maps.doorOpen') : t('maps.doorClosed')}${w.locked ? `, ${t('maps.doorLocked')}` : ''}`}
              >
                {w.locked ? <Lock className="h-3 w-3" /> : w.open ? <DoorOpen className="h-3.5 w-3.5" /> : w.gate ? <Fence className="h-3.5 w-3.5" /> : <DoorClosed className="h-3.5 w-3.5" />}
              </button>
              {popover?.(w)}
            </span>
          ))}
    </>
  );
}

/**
 * „An Kanten einrasten“: Bild verkleinert in ein Canvas laden, Kantenstärke (Sobel) berechnen und einen Punkt auf
 * die stärkste Kante in seiner Nähe ziehen. Hilft beim Nachzeichnen gedruckter Mauern; der DM setzt jeden Punkt selbst.
 */
function useEdgeMap(url: string | null) {
  const [fn, setFn] = useState<((p: Pt) => Pt) | null>(null);
  useEffect(() => {
    if (!url) return setFn(null);
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const W = Math.min(1600, img.naturalWidth);
      const H = Math.round((img.naturalHeight / img.naturalWidth) * W);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      const gray = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) gray[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
      const mag = (x: number, y: number) => {
        if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return 0;
        const at = (dx: number, dy: number) => gray[(y + dy) * W + x + dx];
        const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
        const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
        return gx * gx + gy * gy;
      };
      const R = Math.max(4, Math.round(W / 120));
      setFn(() => (p: Pt) => {
        const cx = Math.round(p.x * W);
        const cy = Math.round(p.y * H);
        let best = { x: cx, y: cy, m: mag(cx, cy) * 1.2 };
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            if (dx * dx + dy * dy > R * R) continue;
            const m = mag(cx + dx, cy + dy);
            if (m > best.m) best = { x: cx + dx, y: cy + dy, m };
          }
        return { x: best.x / W, y: best.y / H };
      });
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  return fn;
}


/** DM: Geräuschkulisse und Wetter der Karte – wirken sofort, wenn die Tisch-Anzeige die Karte zeigt, sonst sobald sie dort erscheint */
function MapAmbienceControls({ storyId, map, onSave }: { storyId: string; map: StoryMapDto; onSave: (patch: { soundId?: string | null; weather?: StoryMapDto['weather'] }) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [sounds, setSounds] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api.sounds(storyId).then((r) => setSounds(r.sounds.filter((x) => x.kind === 'music').map((x) => ({ id: x.id, name: x.name }))), () => undefined);
  }, [storyId]);
  const [display, setDisplay] = useState<DisplaySettingsDto | null>(null);
  const load = useCallback(() => void api.displaySettings(storyId).then(setDisplay, () => undefined), [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'display' || e.type === 'combat') && e.storyId === storyId, load);
  const live = !!display?.path && display.mapId === map.id;
  const amb = display?.ambience;
  // im Dialog der Tisch-Anzeige von Hand umgestellt: anbieten, zur Einstellung der Karte zurückzukehren
  const differs = live && !!amb && ((map.weather !== 'keep' && amb.weather !== map.weather) || (!!map.soundId && sounds.some((x) => x.id === map.soundId) && (amb.soundId !== map.soundId || !amb.playing)));
  const playing = amb?.playing ? sounds.find((x) => x.id === amb.soundId)?.name : undefined;
  const apply = () =>
    void api
      .setAmbience(storyId, { ...(map.weather !== 'keep' ? { weather: map.weather } : {}), ...(map.soundId ? { soundId: map.soundId, playing: true } : {}) })
      .then(setDisplay, (err) => toast.error(errorMessage(t, err)));
  return (
    <>
      <label className="flex items-center justify-between gap-2" title={t('maps.ambienceHint')}>
        {t('maps.sound')}
        <select className="input !w-auto max-w-[10rem] !py-0.5" value={map.soundId ?? ''} onChange={(e) => onSave({ soundId: e.target.value || null })} data-testid="map-sound">
          <option value="">{t('maps.soundNone')}</option>
          {sounds.map((x) => (
            <option key={x.id} value={x.id}>
              ♪ {x.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2" title={t('maps.ambienceHint')}>
        {t('maps.weather')}
        <select className="input !w-auto !py-0.5" value={map.weather} onChange={(e) => onSave({ weather: e.target.value as StoryMapDto['weather'] })} data-testid="map-weather">
          <option value="keep">{t('plan.scene.weatherKeep')}</option>
          {(['none', 'rain', 'storm', 'snow', 'fog', 'flicker', 'embers'] as const).map((w) => (
            <option key={w} value={w}>
              {t(`ambience.weathers.${w}`)}
            </option>
          ))}
        </select>
      </label>
      {display && (
        <div className="text-xs text-parchment-700 dark:text-parchment-400" data-testid="map-ambience-status">
          {!live ? t('maps.ambienceLater') : !differs ? t('maps.ambienceLive') : t('maps.ambienceDiffers', { now: `${t(`ambience.weathers.${display.ambience.weather}`)}, ${playing ? `♪ ${playing}` : t('maps.ambienceSilent')}` })}
          {differs && (
            <button type="button" className="btn-secondary mt-1 !py-0.5 text-xs" onClick={apply}>
              {t('maps.ambienceApply')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
