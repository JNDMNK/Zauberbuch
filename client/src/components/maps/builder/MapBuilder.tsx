import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, BrickWall, Check, ChevronDown, ChevronUp, CircleHelp, SquareRoundCorner, Crown, DoorClosed, DoorOpen, Eraser, Fence, Joystick, Lightbulb, Lock, Maximize, Minus, Moon, MousePointer2, Paintbrush, Pencil, Play, Plus, Redo2, RotateCw, Save, Scaling, Search, Sofa, SquareDashed, Sun, Trash2, Undo2, X } from 'lucide-react';
import { SCATTER, SCATTER_DENSITY, SCATTER_KINDS, growsOn, scatter, unscatter, type ScatterDensity, type ScatterKind, MAX_FOES, foeSpot, sizeToCells, type MapFoe, type MonsterTemplateDto, closeOpening, openingNear, paintRoom, restyleRoom, restyleWall, roomNear, wallNear, MAX_SKIES, keepSkies, planRooms, roofTarget, roomArea, toggleRoof, containerEmpty, planContainers, planDoors, setLoot, tidyLocks, setLock, toggleLock, MAX_MAP_LETTERS, MAX_STARTS, type StartSide, dragThing, type MapLetter, planBoards, setBoard, type QuestBoardDto, MAX_LINKS, arrivesAt, planPassages, setLink, wayPassage, type PlanWay, type StoryMapDto, PIECE_MAX_LINES, PIECE_MAX_NOTES, PIECE_MAX_THINGS, PIECE_MAX_TRAPS, clampPiece, clearPiece, cutPiece, movePiece, pastePiece, pieceFits, rotatePiece, type PlanRect, type RoomTemplateDto, FLOORS, MAX_HEIGHT, RAMP_KINDS, cliffNear, heightAt, levelOf, leverTargets, planLevers, planRelief, pullLever, setLever, toggleTarget, type MapNote, type MapTrap, setHeight, setRamp, type RampKind, WALL_STYLE_KEYS, seeThrough, addThing, addWall, addRoom, changeThing, addExplored, computeDaylight, roomShade, computeSightArea, computeVisibility, derivePlan, edgeNear, floorAt, lineLength, lineNear, onLine, ownIdOf, ownType, paintAt, paintFloor, parseEdge, planGrid, removeLine, removeThing, setEdges, setOwn, sizeOf, splitMarks, swapOwn, thingAt, thingInfo, tidyPlan, OPENING_WIDTHS, MAX_ROUND, arcEdges, arcNear, arcPoints, cornerNear, setRound, tidyRounds, eraseEdge, holeWidth, openingAt, openingKeys, openingPreview, openings, placeOpening, targetDistance, type WallSpot, type EdgeKind, type Floor, type MapPlan, type MapWall, type WallStyle, type OwnThing, type OwnThingDto, type FogDetail, hazardDice, hazardOfFloor, setHazardDice } from '@zauberbuch/shared';
import { PlaceLetterDialog, useLetters } from '../../letters/LetterForms';
import { PlanLetters } from '../../letters/LettersLayer';
import { LinkDialog, LinksLayer, NoteDialog, NotesLayer, FoesLayer, StartsLayer, TrapDialog, TrapsLayer } from '../MapLayers';
import { cutSight, paintShade, paintVeil } from '../SightFog';
import { errorMessage } from '../../../lib/errors';
import { useToast } from '../../../context/ToastContext';
import { Modal } from '../../Modal';
import { Spinner } from '../../ui';
import { HazardDamage } from './HazardDamage';
import { floorSwatch, planImage, renderPlan, wallSwatch } from './paint';
import { S } from './sketch';
import { Chips, PickTiles, SearchBox, StarButton, Swatch, ThingPalette, ThingSwatch, useThingName } from './controls';
import { FindResults, type Found } from './FindResults';
import { MarkPick, OpeningPick, PickFrame, RoomPick, WallPick } from './PickPanel';
import { FoePalette, FoePick } from './FoePanel';
import { useQuick } from './quick';
import { KeysDialog, LockFields } from '../Locks';
import { MapPopover } from '../MapPopover';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { LeverPanel } from './LeverPanel';
import { LinkPanel } from './LinkPanel';
import { BoardPanel } from './BoardPanel';
import { useLiveEvent } from '../../../hooks/useLiveEvents';
import { ObjectBuilder, blankObject } from './ObjectBuilder';
import { AreaPanel } from './AreaPanel';
import { LootDialog, LootPanel, emptyLoot } from './LootPanel';
import { ResizeDialog } from './ResizeDialog';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { dropDraft, storeDraft } from '../../../lib/mapDrafts';
import { api } from '../../../lib/api';

type Tool = 'pick' | 'select' | 'room' | 'roof' | 'edge' | 'floor' | 'height' | 'thing' | 'scatter' | 'mark' | 'place' | 'erase';
/** Leiste: sechs Gruppen (Tasten 1 bis 6), der erste Eintrag gilt beim Antippen; der Radierer steht neben „Rückgängig“ */
const GROUPS = [
  ['pick', MousePointer2, ['pick', 'select']],
  ['room', SquareDashed, ['room', 'roof']],
  ['edge', BrickWall, ['edge']],
  ['ground', Paintbrush, ['floor', 'height']],
  ['thing', Sofa, ['thing', 'scatter']],
  ['dm', Crown, ['mark', 'place']],
] as const satisfies readonly (readonly [string, typeof Crown, readonly Tool[]])[];
const groupOf = (tool: Tool) => GROUPS.find(([, , l]) => (l as readonly Tool[]).includes(tool));
/** mit „Auswählen“ angetippt; Objekte stehen daneben in sel. q = Punkt, an dem das Teil gesucht wird */
type Pick = { what: 'mark'; id: string } | { what: 'opening' | 'wall' | 'room'; q: Pt };
type Candidate = { key: string } & (Pick | { what: 'thing'; id: string });
/** lock = Türen abschließen und wieder aufschließen */
type EdgeTool = EdgeKind | 'round' | 'lock';
const FLOOR_KEYS = (Object.keys(FLOORS) as Floor[]).filter((f) => f !== '.');
const EDGES: EdgeTool[] = ['wall', 'round', 'door', 'gate', 'secret', 'window', 'lock'];
const RADII = Array.from({ length: MAX_ROUND }, (_, n) => [n + 1, String(n + 1)] as const);
type Pt = { x: number; y: number };
/** schwebendes Kartenstück: liegt schon sichtbar auf der Karte (base), ist aber noch nicht eingesetzt; from = verschobener Bereich, sonst eine Kopie */
type Float = PlanAt & { piece: MapPlan; base: MapPlan; from: PlanRect | null; room: string | null };
type PlanAt = { i: number; j: number };
type View = { k: number; x: number; y: number };
type Erased = 'mark' | 'thing' | 'edge' | 'ramp' | 'floor' | null;
type Gesture =
  | { kind: 'room'; a: Pt; b: Pt }
  | { kind: 'floor' | 'height'; base: MapPlan; last: Pt }
  | { kind: 'scatter'; base: MapPlan; last: Pt; /** schon bestreute Felder dieses Strichs */ done: Set<number> }
  | { kind: 'ramp'; base: MapPlan; set: RampKind | null }
  | { kind: 'round'; base: MapPlan; set: number | null }
  | { kind: 'wall'; a: Pt; b: Pt; from: Pt }
  | { kind: 'erase'; base: MapPlan; what: Erased }
  | { kind: 'mark'; base: MapPlan; id: string; from: Pt; dx: number; dy: number }
  | { kind: 'move'; base: MapPlan; id: string; dx: number; dy: number }
  | { kind: 'pan'; sx: number; sy: number; v: View; /** erst ab einer Fingerbreite ziehen, sonst war es ein Tipp */ tap?: boolean }
  | { kind: 'hero' }
  | { kind: 'area'; a: Pt; b: Pt }
  | { kind: 'carry'; dx: number; dy: number; /** gewählter Bereich: beim Loslassen gleich einsetzen */ drop: boolean };

/** lange, fast gerade Züge meinen eine gerade Mauer (ein Feld daneben ist am Handy schnell passiert) */
const straighten = (a: Pt, b: Pt): Pt => {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  return dy === 1 && dx >= 6 ? { x: b.x, y: a.y } : dx === 1 && dy >= 6 ? { x: a.x, y: b.y } : b;
};

/** Karten-Editor (nur DM), bildschirmfüllend. onSave bekommt den gespeicherten Stand, den Bauplan und das daraus gezeichnete Bild und liefert den neuen Stand; now weicht davon ab, wenn etwas nicht gespeichert werden konnte. */
export function MapBuilder({ storyId, initial, base, draftKey, name, indoor, mapId, maps, onClose, onSave, userId }: { userId: string; storyId: string; initial: MapPlan; /** gespeicherter Stand; null = noch nichts davon gespeichert */ base: MapPlan | null; /** Platz des Entwurfs auf dem Gerät */ draftKey: string; name: string; /** Räume sind überdacht (Karten-Einstellung) */ indoor: boolean; /** null = neue Karte */ mapId: string | null; /** Karten der Geschichte, mögliche Ziele für Treppen */ maps: StoryMapDto[]; onClose: () => void; onSave: (saved: MapPlan | null, plan: MapPlan, image: string) => Promise<{ saved: MapPlan; now: MapPlan }> }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [hist, setHist] = useState<{ past: MapPlan[]; now: MapPlan; next: MapPlan[] }>({ past: [], now: initial, next: [] });
  const [saved, setSaved] = useState(base);
  const [live, setLive] = useState<MapPlan | null>(null);
  const [area, setArea] = useState<PlanRect | null>(null);
  const [float, setFloat] = useState<Float | null>(null);
  const floated = useMemo(() => float && (float.from ? movePiece(float.base, float.from, float) : pastePiece(float.base, float.piece, float.i, float.j)), [float]);
  const plan = live ?? floated ?? hist.now;
  // auf einer leeren Karte gibt es noch nichts auszuwählen
  const [tool, setTool] = useState<Tool>(() => initial.things.length || initial.lines.length || Object.keys(initial.edges).length ? 'pick' : 'room');
  const [pick, setPick] = useState<Pick | null>(null);
  const quick = useQuick(userId);
  /** Laptop: Einstellungen stehen fest neben der Karte. Handy: Sie liegen über der Karte und klappen beim Zeichnen weg */
  const wide = useMediaQuery('(min-width: 1024px)');
  const [sheet, setSheet] = useState(false);
  const [help, setHelp] = useState(false);
  /** Suche über alles; finding = am Handy geöffnet */
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);
  /** Werkzeug vor dem Radierer */
  const before = useRef<Tool>('pick');
  /** Stelle, an der der Zeiger aufsetzte (Bildschirm) */
  const downAt = useRef<Pt>({ x: 0, y: 0 });
  const [floor, setFloor] = useState<Floor>('s');
  const [brush, setBrush] = useState(1);
  const [level, setLevel] = useState(1);
  const [rise, setRise] = useState<'paint' | 'round' | RampKind>('paint');
  const [corner, setCorner] = useState<'square' | 'bevel' | 'round'>('square');
  /** Radius neuer runder Ecken in Feldern */
  const [radius, setRadius] = useState(2);
  const [edge, setEdge] = useState<EdgeTool>('wall');
  /** Breite neuer Türen, Tore und Fenster in Feldern */
  const [width, setWidth] = useState(1);
  const [style, setStyle] = useState<WallStyle>('stone');
  const [roomPart, setRoomPart] = useState<'floor' | 'wall'>('floor');
  const [thing, setThing] = useState<string>('table');
  /** Streupinsel: was er streut, wie dicht und wie breit; clean = nimmt Verstreutes weg */
  const [kinds, setKinds] = useState<ScatterKind[]>(['leafy', 'bushes', 'rocks']);
  const [density, setDensity] = useState<ScatterDensity>('normal');
  const [spread, setSpread] = useState(5);
  const [clean, setClean] = useState(false);
  const [rot, setRot] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  /** Hebel, dessen Ziele gerade gewählt werden */
  const [wire, setWire] = useState<string | null>(null);
  const [mark, setMark] = useState<'trap' | 'note' | 'letter'>('trap');
  /** Dach: Tipp gilt dem ganzen Gebäude oder nur dem Raum */
  const [whole, setWhole] = useState(true);
  const [spot, setSpot] = useState<'way' | 'monster' | StartSide>('way');
  /** Monster-Datenbank (null = noch nicht geladen), was der nächste Tipp aufstellt und ob es verborgen startet */
  const [monsters, setMonsters] = useState<MonsterTemplateDto[] | null>(null);
  const [monster, setMonster] = useState<string | null>(null);
  const [ambush, setAmbush] = useState(false);
  // auch für die Bilder schon aufgestellter Monster
  const hasFoes = !!plan.foes?.length;
  useEffect(() => {
    if (((tool !== 'place' || spot !== 'monster') && !hasFoes) || monsters) return;
    let on = true;
    api.monsterTemplates(storyId).then((r) => on && (setMonsters(r.templates), setMonster((m) => m ?? r.templates[0]?.id ?? null)), (err) => on && (setMonsters([]), toast.error(errorMessage(t, err))));
    return () => void (on = false);
  }, [storyId, tool, spot, hasFoes, monsters]);
  /** offener Dialog einer (neuen) Falle, Notiz oder eines Briefs */
  const [trapEdit, setTrapEdit] = useState<MapTrap | null>(null);
  const [noteEdit, setNoteEdit] = useState<MapNote | null>(null);
  const [letterEdit, setLetterEdit] = useState<MapLetter | null>(null);
  const { data: post } = useLetters(storyId);
  /** Dialog für das Ziel einer Treppe (Kennung des Objekts) oder eines freien Übergangs */
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [wayEdit, setWayEdit] = useState<PlanWay | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [done, setDone] = useState(false);
  const [resizing, setResizing] = useState(false);
  /** Fenster zum Befüllen der gewählten Truhe */
  const [lootOpen, setLootOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [leave, setLeave] = useState(false);
  const [saving, setSaving] = useState(false);
  // eigene Objekte: Sammlung des Servers, dazu Kopien, die nur noch auf dieser Karte stehen
  const [library, setLibrary] = useState<OwnThingDto[]>([]);
  const [object, setObject] = useState<{ id: string | null; def: OwnThing } | null>(null);
  useEffect(() => {
    let on = true;
    api.mapObjects(storyId).then((r) => on && setLibrary(r.objects)).catch((err) => on && toast.error(errorMessage(t, err)));
    return () => void (on = false);
  }, [storyId]);
  /** schwarze Bretter der Geschichte, null = noch nicht geladen */
  const [boards, setBoards] = useState<QuestBoardDto[] | null>(null);
  const loadBoards = useCallback(() => void api.quests(storyId).then((r) => setBoards(r.boards), (err) => toast.error(errorMessage(t, err))), [storyId, t, toast]);
  useEffect(loadBoards, [storyId]);
  useLiveEvent((e) => e.type === 'quests' && e.storyId === storyId, loadBoards);
  const now = hist.now;
  const own = useMemo<MapPlan['own']>(() => ({ ...now.own, ...Object.fromEntries(library.map(({ id, ...def }) => [id, def])) }), [now.own, library]);
  const ownTypes = useMemo(() => Object.keys(own).sort((a, b) => own[a].name.localeCompare(own[b].name)).map(ownType), [own]);
  const thingName = useThingName(own);
  // Probespiel
  const [play, setPlay] = useState(false);
  const [hero, setHero] = useState<Pt>({ x: 0, y: 0 });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [dark, setDark] = useState(false);
  const [seen, setSeen] = useState<{ cells: boolean[]; detail: FogDetail }>({ cells: [], detail: new Map() });
  const veil = useRef<{ fog: HTMLCanvasElement; layer: HTMLCanvasElement; shade: HTMLCanvasElement } | null>(null);

  const box = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const baked = useRef<HTMLCanvasElement | null>(null);
  const bakedFor = useRef<MapPlan | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; m: Pt; v: View } | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);

  const commit = useCallback((next: MapPlan) => setHist((h) => {
    const p = keepSkies(h.now, tidyRounds(tidyLocks(next)));
    return p === h.now ? h : { past: [...h.past.slice(-79), h.now], now: p, next: [] };
  }), []);
  // ein schwebendes Stück ist noch kein Schritt, Rückgängig nimmt es einfach weg
  const undo = () => float ? setFloat(null) : (setSel(null), setArea(null), setPick(null), setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next] } : h)));
  const redo = () => (setSel(null), setPick(null), setArea(null), setFloat(null), setHist((h) => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1) } : h)));
  const dirty = hist.now !== saved || !!float;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  // ---- Entwurf: liegt kurz nach jeder Änderung auf dem Gerät, bis gespeichert oder verworfen wird
  const over = useRef(false);
  const full = useRef(false);
  const keep = useRef(() => {});
  keep.current = () => {
    if (over.current) return;
    if (!dirty) return dropDraft(draftKey);
    if (storeDraft({ key: draftKey, at: Date.now(), mapId, name, indoor, base: saved, plan: floated ?? hist.now })) return;
    if (!full.current) toast.error(t('maps.builder.draft.full'));
    full.current = true;
  };
  useEffect(() => {
    const id = window.setTimeout(() => keep.current(), 600);
    return () => window.clearTimeout(id);
  }, [hist.now, saved, float]);
  useEffect(() => {
    const flush = () => keep.current();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      flush();
    };
  }, []);
  // „Zurück“ im Browser: erst das Probespiel, dann der Editor, bei Ungespeichertem mit Rückfrage
  const closeWith = useLeaveGuard(() => {
    if (play) setPlay(false);
    else if (saving) return false;
    else if (dirty) setLeave(true);
    else return onClose(), true;
    return false;
  });
  const discard = () => {
    over.current = true;
    dropDraft(draftKey);
    closeWith(onClose);
  };
  const save = async (close: boolean) => {
    if (saving || !settle()) return;
    setSaving(true);
    // erst die Anzeige, dann das Zeichnen des Kartenbilds
    await new Promise((ok) => setTimeout(ok, 30));
    try {
      const final = tidyPlan(floated ?? hist.now);
      const r = await onSave(saved, final, planImage(final));
      setSaved(r.saved);
      setHist((h) => ({ ...h, now: r.now, next: [] }));
      // bis zum nächsten Zeichnen kennt keep noch den alten Stand und legte den Entwurf sonst wieder an
      keep.current = () => {};
      if (r.now !== r.saved) return setLeave(false), setDone(false);
      dropDraft(draftKey);
      if (close) return (over.current = true), closeWith(onClose);
      toast.success(t('maps.builder.saved'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setSaving(false);
    }
  };

  const saveObject = async (def: OwnThing) => {
    const old = object?.id ?? null;
    const known = !!old && library.some((o) => o.id === old);
    const { object: o } = known ? await api.updateMapObject(storyId, old, def) : await api.createMapObject(storyId, def);
    const { id, ...saved } = o;
    setLibrary((l) => [...l.filter((x) => x.id !== id), o]);
    // schon aufgestellte Exemplare auf dieser Karte ändern sich mit
    if (old && hist.now.own[old]) commit(old === id ? setOwn(hist.now, id, saved) : swapOwn(hist.now, old, id, saved));
    setThing(ownType(id));
    setSel(null);
    setObject(null);
    toast.success(t('maps.builder.object.saved', { name: saved.name }));
  };
  const deleteObject = async () => {
    const id = object!.id!;
    await api.deleteMapObject(storyId, id);
    setLibrary((l) => l.filter((x) => x.id !== id));
    if (!hist.now.own[id]) setThing('table');
    setObject(null);
  };
  const editObject = (type: string) => {
    const id = ownIdOf(type);
    if (id) setObject({ id, def: own[id] });
    else setObject({ id: null, def: blankObject(thingName(type), type) });
  };

  // ---- Bereich: auswählen, verschieben, kopieren, Raumvorlagen
  const [rooms, setRooms] = useState<RoomTemplateDto[] | null>(null);
  const clip = useRef<MapPlan | null>(null);
  useEffect(() => {
    if ((tool !== 'select' && !find && !finding) || rooms) return;
    let on = true;
    api.mapRooms(storyId).then((r) => on && setRooms(r.rooms)).catch((err) => on && toast.error(errorMessage(t, err)));
    return () => void (on = false);
  }, [storyId, tool, rooms, find, finding]);
  const pickTool = (k: Tool, open = k !== 'pick' && k !== 'erase') => (setTool(k), setSel(null), setPick(null), setHover(null), setArea(null), setFloat(null), setFind(''), setFinding(false), setHelp(false), setSheet(open));
  const pickGroup = ([, , tools]: (typeof GROUPS)[number]) => ((tools as readonly Tool[]).includes(tool) && tool !== 'pick' ? (setFind(''), setSheet((v) => !v)) : pickTool(tools[0]));
  const toggleErase = () => (tool === 'erase' ? pickTool(before.current, false) : ((before.current = tool), pickTool('erase')));
  /** schwebendes Stück einsetzen; falsch, wenn die Karte dafür zu voll ist */
  const settle = () => {
    if (!float || !floated) return true;
    if (floated.things.length > PIECE_MAX_THINGS || floated.lines.length > PIECE_MAX_LINES || (floated.traps?.length ?? 0) > PIECE_MAX_TRAPS || (floated.notes?.length ?? 0) > PIECE_MAX_NOTES || (floated.letters?.length ?? 0) > MAX_MAP_LETTERS || (floated.starts?.length ?? 0) > MAX_STARTS || (floated.foes?.length ?? 0) > MAX_FOES) {
      toast.error(t('maps.builder.area.tooMuch'));
      return false;
    }
    commit(floated);
    setArea({ i: float.i, j: float.j, w: float.piece.cols, h: float.piece.rows });
    setFloat(null);
    return true;
  };
  const lift = (piece: MapPlan, at: PlanAt, room: string | null = null) => {
    if (!pieceFits(hist.now, piece)) return void toast.error(t('maps.builder.area.tooBig'));
    setArea(null);
    setFloat({ piece, base: hist.now, from: null, room, ...clampPiece(hist.now, piece, at) });
  };
  /** in die Mitte des sichtbaren Ausschnitts */
  const liftCentre = (piece: MapPlan, room: string | null = null) => {
    const c = view ? { x: (size.w / 2 - view.x) / view.k, y: (size.h / 2 - view.y) / view.k } : { x: 0, y: 0 };
    lift(piece, { i: Math.round(c.x - piece.cols / 2), j: Math.round(c.y - piece.rows / 2) }, room);
  };
  const copyArea = () => {
    if (!area) return;
    clip.current = cutPiece(hist.now, area);
    lift(clip.current, { i: area.i + 1, j: area.j + 1 });
  };
  const rotateArea = () => {
    const from = float ?? (area && { piece: cutPiece(hist.now, area), i: area.i, j: area.j });
    if (!from) return;
    const piece = rotatePiece(from.piece);
    if (!pieceFits(hist.now, piece)) return void toast.error(t('maps.builder.area.tooBig'));
    // um die Mitte drehen
    const at = clampPiece(hist.now, piece, { i: from.i + Math.floor((from.piece.cols - piece.cols) / 2), j: from.j + Math.floor((from.piece.rows - piece.rows) / 2) });
    if (float) return setFloat({ ...float, piece, ...at });
    commit(movePiece(hist.now, area!, at, true));
    setArea({ ...at, w: piece.cols, h: piece.rows });
  };
  const deleteArea = () => (area && commit(clearPiece(hist.now, area)), setArea(null));
  const roomCall = async (go: () => Promise<void>) => {
    try {
      await go();
      return true;
    } catch (err) {
      toast.error(errorMessage(t, err));
      return false;
    }
  };
  const putRoom = (r: RoomTemplateDto) => setRooms((l) => [...(l ?? []).filter((x) => x.id !== r.id), r].sort((a, b) => a.name.localeCompare(b.name)));
  const saveRoom = (roomName: string) =>
    roomCall(async () => {
      const { room } = await api.createMapRoom(storyId, { name: roomName, plan: cutPiece(hist.now, area!) });
      putRoom(room);
      toast.success(t('maps.builder.area.saved', { name: room.name }));
      setArea(null);
    });
  const renameRoom = (r: RoomTemplateDto, roomName: string) => roomCall(async () => putRoom((await api.renameMapRoom(storyId, r.id, roomName)).room));
  const deleteRoom = async (r: RoomTemplateDto) => {
    await roomCall(async () => {
      await api.deleteMapRoom(storyId, r.id);
      setRooms((l) => l?.filter((x) => x.id !== r.id) ?? null);
      setFloat(null);
    });
  };

  // ---- Größe und Ausschnitt
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fitTo = useCallback((s: { w: number; h: number }): View => {
    const k = Math.max(4, Math.min((s.w - 24) / plan.cols, (s.h - 24) / plan.rows));
    return { k, x: (s.w - plan.cols * k) / 2, y: (s.h - plan.rows * k) / 2 };
  }, [plan.cols, plan.rows]);
  const lastSize = useRef<{ w: number; h: number } | null>(null);
  const lastFit = useRef(fitTo);
  useEffect(() => {
    if (!size.w || !size.h) return;
    const old = lastSize.current;
    lastSize.current = size;
    const resized = lastFit.current !== fitTo;
    lastFit.current = fitTo;
    setView((v) => {
      // ganze Karte im Bild: neu einpassen; sonst den gewählten Ausschnitt behalten (z. B. wenn die Leiste höher wird)
      if (!v || !old || resized || Math.abs(v.k - fitTo(old).k) < 0.01) return fitTo(size);
      return { ...v, x: v.x + (size.w - old.w) / 2, y: v.y + (size.h - old.h) / 2 };
    });
  }, [size, fitTo]);
  const zoomAt = useCallback((f: number, p: Pt) => setView((v) => {
    if (!v) return v;
    const k = Math.max(8, Math.min(120, v.k * f));
    return { k, x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k };
  }), []);
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || !e.shiftKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), { x: e.clientX - r.left, y: e.clientY - r.top });
      else setView((v) => v && { ...v, x: v.x - e.deltaY - e.deltaX });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomAt]);

  // ---- Probespiel: dieselbe Sichtberechnung wie auf den fertigen Karten
  const made = useMemo(() => derivePlan(plan), [plan]);
  const walls = useMemo<MapWall[]>(() => made.walls.map((w) => (open.has(w.id) ? { ...w, open: true } : w)), [made, open]);
  const lamps = useMemo(() => made.lights.filter((l) => !off.has(l.id)), [made, off]);
  const levers = useMemo(() => planLevers(plan), [plan]);
  const visible = useMemo(() => {
    if (!play) return null;
    const relief = planRelief(plan);
    const day = indoor && !dark ? computeDaylight(planGrid(plan), walls, 'bright', splitMarks(plan).skies ?? []) : null;
    const args: Parameters<typeof computeVisibility> = [planGrid(plan), walls, dark ? 'dark' : 'bright', [{ x: hero.x / plan.cols, y: hero.y / plan.rows, darkvision: 0 }], lamps, day, relief];
    return { shade: day ? roomShade(planGrid(plan), walls, day, lamps, relief) : [], cells: computeVisibility(...args), area: computeSightArea(...args) };
  }, [play, plan, walls, dark, hero, lamps, indoor]);
  useEffect(() => {
    if (visible)
      setSeen((s) => {
        const next = { cells: [...s.cells], detail: new Map(s.detail) };
        return addExplored(planGrid(plan), next.cells, next.detail, visible.area, visible.cells) ? next : s;
      });
  }, [visible]);
  const startPlay = () => {
    // Figur auf ein freies Feld: erste Treppe, sonst Boden möglichst in der Mitte
    const st = plan.things.find((t) => t.type === 'stairs');
    let best: Pt = { x: plan.cols / 2, y: plan.rows / 2 }, score = Infinity;
    if (st) best = { x: st.i + 0.5, y: st.j + 0.5 };
    else
      for (let j = 0; j < plan.rows; j++)
        for (let i = 0; i < plan.cols; i++) {
          const d = Math.hypot(i - plan.cols / 2, j - plan.rows / 2);
          if (floorAt(plan, i, j) !== '.' && !thingAt(plan, i + 0.5, j + 0.5) && d < score) ((score = d), (best = { x: i + 0.5, y: j + 0.5 }));
        }
    setHero(best);
    setOpen(new Set());
    setOff(new Set());
    setSeen({ cells: [], detail: new Map() });
    setSel(null);
    // am Handy näher heran, sonst ist die Figur kaum zu greifen
    if (view && view.k < 30) setView({ k: 32, x: size.w / 2 - best.x * 32, y: size.h / 2 - best.y * 32 });
    setPlay(true);
  };

  useEffect(() => (setWire(null), setLootOpen(false)), [sel]);
  /** Objekte lassen sich mit „Objekte“ und mit „Auswählen“ einstellen */
  const onThing = tool === 'thing' || tool === 'pick';
  const picked = hist.now.things.find((t) => t.id === sel);
  const lever = onThing && picked && thingInfo(plan, picked.type).lever ? plan.things.find((x) => x.id === picked.id) : undefined;
  const chest = onThing && picked && thingInfo(plan, picked.type).container && (plan.loot || !mapId) ? (plan.loot?.find((l) => l.id === picked.id) ?? emptyLoot(picked.id, thingName(picked.type).slice(0, 60))) : undefined;
  const passage = onThing && picked ? planPassages(plan).find((q) => q.id === picked.id) : undefined;
  const link = passage && plan.links?.find((l) => l.id === passage.id);
  const linksFull = (plan.links?.length ?? 0) + (plan.ways?.length ?? 0) >= MAX_LINKS;
  /** Ziel einer Treppe festlegen oder ändern */
  const openLink = (id: string) => (linksFull && !plan.links?.some((l) => l.id === id) ? void toast.error(t('maps.builder.marksFull')) : setLinkFor(id));
  const linked = linkFor ? planPassages(plan).find((q) => q.id === linkFor) : undefined;
  const linkedTo = linked && plan.links?.find((l) => l.id === linked.id);
  const mapName = (id: string) => maps.find((m) => m.id === id)?.name ?? '?';
  /** führt von der Karte schon ein Weg zu dieser Treppe oder diesem Übergang? verglichen wird mit dem gespeicherten Stand, dort liegen auch die Ankunftspunkte */
  const stored = maps.find((m) => m.id === mapId);
  const hasBack = (target: string) => {
    const way = wayEdit && stored?.links.find((l) => l.id === wayEdit.id);
    const q = way ? wayPassage(way) : stored?.plan && planPassages(stored.plan).find((x) => x.id === linkFor);
    return !!stored?.plan && !!q && !!maps.find((m) => m.id === target)?.links.some((k) => k.targetMapId === mapId && arrivesAt(stored.plan!, q, k));
  };
  const notice = onThing && picked && thingInfo(plan, picked.type).board ? picked : undefined;
  const wiring = !!lever && wire === lever.id;
  const targets = useMemo(() => (lever ? leverTargets(plan) : []), [plan, lever]);

  // hängt nur an den Mauern: beim Schieben von Objekten nicht neu berechnen
  const wantRooms = (tool === 'roof' || tool === 'pick') && !play;
  const houses = useMemo(() => (wantRooms ? planRooms(plan, made.walls) : null), [wantRooms, plan.cols, plan.rows, plan.edges, plan.lines, plan.cuts, plan.rounds, plan.styles, plan.skies]);

  // ---- Auswählen: was unter einem Punkt liegt, das Oberste zuerst
  const allMarks = (p: MapPlan) => [...(p.traps ?? []), ...(p.notes ?? []), ...(p.letters ?? []), ...(p.ways ?? []), ...(p.foes ?? []), ...(p.starts ?? [])];
  const wallKey = (w: NonNullable<ReturnType<typeof wallNear>>) => `wall:${w.line ? [w.line.x1, w.line.y1, w.line.x2, w.line.y2].join() : w.keys.join()}`;
  const candidates = (p: Pt): Candidate[] => {
    const out: Candidate[] = [], b = hist.now, k = view!.k;
    const m = markAt(b, p) ?? wayAt(b, p) ?? foeAt(b, p) ?? startAt(b, p);
    if (m) out.push({ key: `mark:${m.id}`, what: 'mark', id: m.id });
    const thing = thingAt(b, p.x, p.y), solid = !!thing && !thingInfo(b, thing.type).flat;
    // am Handy mindestens eine halbe Fingerbreite; auf einem Objekt zählt die Mauer daneben nur knapp
    const door = openingNear(b, p, solid ? 0.2 : Math.min(0.6, Math.max(0.35, 12 / k)));
    if (door) out.push({ key: `opening:${door.id}`, what: 'opening', q: door.mid });
    const object: Candidate[] = thing ? [{ key: `thing:${thing.id}`, what: 'thing', id: thing.id }] : [];
    const wall = door ? null : wallNear(b, p, solid ? 0.12 : Math.min(0.45, Math.max(0.25, 8 / k)));
    const strip: Candidate[] = wall ? [{ key: wallKey(wall), what: 'wall', q: p }] : [];
    out.push(...(solid ? [...object, ...strip] : [...strip, ...object]));
    const room = houses?.rooms.at(p);
    if (room) out.push({ key: `room:${room}`, what: 'room', q: p });
    return out;
  };
  /** das ausgewählte Teil im jetzigen Bauplan; ist es weg, ist nichts mehr ausgewählt */
  const target = useMemo(() => {
    if (!pick || tool !== 'pick' || play) return null;
    if (pick.what === 'mark') {
      const m = allMarks(plan).find((x) => x.id === pick.id);
      const r = m && 'size' in m ? m.size / 2 : 0.5;
      return m ? { what: 'mark' as const, key: `mark:${m.id}`, id: m.id, m, r, segs: [], box: [m.x - r + 0.1, m.y - r + 0.1, m.x + r - 0.1, m.y + r - 0.1] } : null;
    }
    const { q } = pick, at = [q.x, q.y, q.x, q.y];
    if (pick.what === 'opening') {
      const o = openingNear(plan, q, 0.3);
      if (!o) return null;
      const [a, b] = o.seg;
      return { what: 'opening' as const, key: `opening:${o.id}`, o, segs: [o.seg], box: [Math.min(a.x, b.x) - 0.2, Math.min(a.y, b.y) - 0.2, Math.max(a.x, b.x) + 0.2, Math.max(a.y, b.y) + 0.2] };
    }
    if (pick.what === 'wall') {
      const wall = wallNear(plan, q, 0.45);
      return wall ? { what: 'wall' as const, key: wallKey(wall), wall, segs: wall.segs, box: at } : null;
    }
    const room = houses && roomNear(plan, houses.rooms, q);
    return room ? { what: 'room' as const, key: `room:${room.id}`, room, q, segs: [], box: [room.rect.i, room.rect.j, room.rect.i + room.rect.w, room.rect.j + room.rect.h] } : null;
  }, [pick, tool, play, plan, houses]);
  const choose = (c: Candidate | null) => (setSel(c?.what === 'thing' ? c.id : null), setPick(c && c.what !== 'thing' ? c : null));
  /** Tipp: das Oberste auswählen, ein weiterer Tipp nimmt das Nächste darunter */
  const pickAt = (p: Pt) => {
    const list = inside(p) ? candidates(p) : [], key = sel ? `thing:${sel}` : target?.key;
    const n = list.findIndex((c) => c.key === key);
    choose(list.length === 1 && n === 0 ? null : (list[(n + 1) % list.length] ?? null));
  };
  const roofAt = (q: Pt, all: boolean) => {
    const next = houses && toggleRoof(hist.now, houses, q, all);
    if (!next) toast.error(t('maps.builder.noRoof'));
    else if (next.skies!.length > MAX_SKIES) toast.error(t('maps.builder.marksFull'));
    else commit(next);
  };
  const setOpening = (o: NonNullable<ReturnType<typeof openingNear>>, kind: typeof o.kind, n: number) => {
    if (kind === o.kind && n === o.n) return;
    const next = placeOpening(hist.now, o.spot, o.mid, kind, n), now = openingNear(next, o.mid, 0.3);
    // zwischen zwei Ecken ist kein Platz mehr: nichts ändern
    if (!now || (n > o.n && now.n <= o.n)) return void toast.error(t('maps.builder.pickPanel.noWider'));
    commit(next);
    setPick({ what: 'opening', q: now.mid });
  };
  const setFoe = (id: string, v: Partial<MapFoe>): MapPlan => ({ ...hist.now, foes: hist.now.foes?.map((f) => (f.id === id ? { ...f, ...v } : f)) });
  const editMark = (id: string) => {
    setWayEdit(hist.now.ways?.find((m) => m.id === id) ?? null);
    setTrapEdit(hist.now.traps?.find((m) => m.id === id) ?? null);
    setNoteEdit(hist.now.notes?.find((m) => m.id === id) ?? null);
    setLetterEdit(hist.now.letters?.find((m) => m.id === id) ?? null);
  };
  const removeTarget = () => {
    if (!target || target.what === 'room') return;
    if (target.what === 'mark') commit(dropMark(hist.now, target.id));
    else if (target.what === 'opening') commit(closeOpening(hist.now, target.o));
    else commit(target.wall.line ? removeLine(hist.now, target.wall.line) : tidyRounds(setEdges(hist.now, target.wall.keys, null)));
    setPick(null);
  };

  // ---- Zeichnen
  const rounding = tool === 'edge' && edge === 'round' ? ('wall' as const) : tool === 'height' && rise === 'round' ? ('cliff' as const) : null;
  useEffect(() => {
    const cv = screen.current;
    if (!cv || !view || !size.w) return;
    const id = requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) ((cv.width = Math.round(size.w * dpr)), (cv.height = Math.round(size.h * dpr)));
      if (bakedFor.current !== plan) ((baked.current = renderPlan(plan, Math.min(S, 3600 / Math.max(plan.cols, plan.rows)), baked.current ?? undefined)), (bakedFor.current = plan));
      const c = cv.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size.w, size.h);
      c.imageSmoothingQuality = 'high';
      c.drawImage(baked.current!, view.x, view.y, plan.cols * view.k, plan.rows * view.k);
      c.translate(view.x, view.y);
      c.scale(view.k, view.k);
      const px = 1 / view.k;
      if (!play) {
        // Raster auch über leeren Feldern
        c.strokeStyle = 'rgba(255,240,210,.16)';
        c.lineWidth = px;
        c.beginPath();
        for (let i = 0; i <= plan.cols; i++) (c.moveTo(i, 0), c.lineTo(i, plan.rows));
        for (let j = 0; j <= plan.rows; j++) (c.moveTo(0, j), c.lineTo(plan.cols, j));
        c.stroke();
        for (const { key, n, kind } of openings(plan)) {
          if (kind !== 'secret') continue;
          const e = parseEdge(key);
          c.strokeStyle = '#c084fc';
          c.lineWidth = 0.13;
          c.setLineDash([0.18, 0.1]);
          c.beginPath(), c.moveTo(e.i, e.j), c.lineTo(e.i + (e.dir === 'h' ? n : 0), e.j + (e.dir === 'v' ? n : 0)), c.stroke();
          c.setLineDash([]);
        }
        for (const l of plan.lines)
          for (const h of l.holes) {
            if (h.kind !== 'secret') continue;
            const a = onLine(l, h.at - holeWidth(h) / 2), b = onLine(l, h.at + holeWidth(h) / 2);
            c.strokeStyle = '#c084fc';
            c.lineWidth = 0.13;
            c.setLineDash([0.18, 0.1]);
            c.beginPath(), c.moveTo(a.x, a.y), c.lineTo(b.x, b.y), c.stroke();
            c.setLineDash([]);
          }
        if (tool === 'height') {
          // Stufen als Zahlen, damit man sieht, was wie hoch ist
          const relief = planRelief(plan);
          c.font = '700 .4px Georgia, serif';
          c.textAlign = 'center';
          c.lineWidth = 0.1;
          c.lineJoin = 'round';
          c.strokeStyle = 'rgba(20,14,8,.8)';
          c.fillStyle = '#ffe9b0';
          for (let j = 0; j < plan.rows; j++)
            for (let i = 0; i < plan.cols; i++) {
              // an runden Ecken gilt, was an der Feldmitte liegt
              const h = plan.rounds ? heightAt(planGrid(plan), relief, { x: i + 0.5, y: j + 0.5 }) : levelOf(plan, i, j);
              if (h) (c.strokeText(String(h), i + 0.5, j + 0.64), c.fillText(String(h), i + 0.5, j + 0.64));
            }
          c.textAlign = 'left';
        }
        const hot = '#ffd65a';
        const roomPath = (want: (n: number) => boolean) => {
          const d = new Path2D();
          for (const [[x0, y0], , [x1, y1]] of roomArea(planGrid(plan), houses!.rooms, want, 0)) d.rect(x0, y0, x1 - x0, y1 - y0);
          return d;
        };
        if (houses && tool === 'roof') {
          // mit Dach: Ziegelrot mit Reihen, ohne: heller Himmel mit Sonne
          const { rooms, open } = houses, area = roomPath;
          const target = hover ? roofTarget(plan, houses, hover, whole) : new Set<number>();
          const roofed = area((n) => n > 0 && !open.has(n));
          c.fillStyle = 'rgba(150,62,38,.62)';
          c.fill(roofed);
          c.save();
          c.clip(roofed);
          c.strokeStyle = 'rgba(40,14,8,.55)';
          c.lineWidth = Math.max(0.05, px);
          c.beginPath();
          for (let y = 0.25; y < plan.rows; y += 0.5) (c.moveTo(0, y), c.lineTo(plan.cols, y));
          c.stroke();
          c.restore();
          c.fillStyle = 'rgba(150,215,255,.3)';
          c.fill(area((n) => open.has(n)));
          if (target.size) (c.fillStyle = 'rgba(255,214,90,.38)', c.fill(area((n) => target.has(n))));
          for (const s of plan.skies ?? []) {
            if (!open.has(rooms.at(s))) continue;
            const r = Math.max(0.2, 7 * px);
            c.fillStyle = hot;
            c.strokeStyle = '#1b130b';
            c.lineWidth = r * 0.9;
            const rays = () => { for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; c.beginPath(), c.moveTo(s.x + Math.cos(a) * r * 1.4, s.y + Math.sin(a) * r * 1.4), c.lineTo(s.x + Math.cos(a) * r * 1.95, s.y + Math.sin(a) * r * 1.95), c.stroke(); } };
            c.lineCap = 'round';
            rays();
            c.beginPath(), c.arc(s.x, s.y, r * 1.2, 0, 7), c.stroke();
            c.strokeStyle = hot;
            c.lineWidth = r * 0.4;
            rays();
            c.beginPath(), c.arc(s.x, s.y, r, 0, 7), c.fill();
            c.lineCap = 'butt';
          }
        }
        const badge = (x: number, y: number, r: number, col: string) => {
          c.fillStyle = col;
          c.strokeStyle = '#fff';
          c.lineWidth = r / 5;
          c.beginPath(), c.arc(x, y, r, 0, 7), c.fill(), c.stroke();
        };
        // abgeschlossene Türen: Vorhängeschloss
        for (const id of plan.locked ?? []) {
          const w = made.walls.find((x) => x.id === id);
          if (!w) continue;
          const x = ((w.x1 + w.x2) / 2) * plan.cols, y = ((w.y1 + w.y2) / 2) * plan.rows, r = Math.max(0.24, 9 * px);
          badge(x, y, r, '#7f1d1d');
          c.fillStyle = '#fff';
          c.fillRect(x - r * 0.42, y - r * 0.1, r * 0.84, r * 0.6);
          c.strokeStyle = '#fff';
          c.lineWidth = r * 0.17;
          c.beginPath(), c.arc(x, y - r * 0.1, r * 0.28, Math.PI, 0), c.stroke();
        }
        // befüllte Behälter: goldener Punkt
        for (const l of plan.loot ?? []) {
          const x = plan.things.find((q) => q.id === l.id);
          if (x && !containerEmpty(l)) badge(x.i + sizeOf(plan, x).w - 0.14, x.j + 0.14, Math.max(0.15, 5 * px), '#d97706');
        }
        const frame = (x: number, y: number, w: number, h: number, fill = true) => {
          c.fillStyle = 'rgba(255,214,90,.22)';
          if (fill) c.fillRect(x, y, w, h);
          c.strokeStyle = '#1b130b';
          c.lineWidth = 4.5 * px;
          c.strokeRect(x, y, w, h);
          c.strokeStyle = hot;
          c.lineWidth = 2.5 * px;
          c.strokeRect(x, y, w, h);
        };
        const line = (a: Pt, b: Pt) => {
          for (const [w, col] of [[8, '#1b130b'], [5, hot]] as const) {
            c.strokeStyle = col;
            c.lineWidth = w * px;
            c.beginPath(), c.moveTo(a.x, a.y), c.lineTo(b.x, b.y), c.stroke();
          }
        };
        if (tool === 'pick') {
          // ausgewählt: kräftig, unter der Maus: dezent
          if (target?.what === 'room' && houses) (c.fillStyle = 'rgba(255,214,90,.3)', c.fill(roomPath((n) => n === target.room.id)));
          const top = !gesture && hover ? candidates(hover)[0] : undefined;
          if (top && top.key !== target?.key && !(top.what === 'thing' && top.id === sel)) {
            c.save();
            c.globalAlpha = 0.55;
            if (top.what === 'opening') line(...openingNear(plan, top.q, 0.3)!.seg);
            else if (top.what === 'wall') wallNear(plan, top.q, 0.45)?.segs.forEach((x) => line(...x));
            else if (top.what === 'room') (c.fillStyle = 'rgba(255,214,90,.22)', c.fill(roomPath((n) => n === houses!.rooms.at(top.q))));
            else {
              const x = top.what === 'thing' ? plan.things.find((y) => y.id === top.id) : undefined, m = top.what === 'mark' ? allMarks(plan).find((y) => y.id === top.id) : undefined;
              if (x) frame(x.i, x.j, sizeOf(plan, x).w, sizeOf(plan, x).h, false);
              else if (m) ((r) => frame(m.x - r, m.y - r, 2 * r, 2 * r, false))('size' in m ? m.size / 2 : 0.5);
            }
            c.restore();
          }
          target?.segs.forEach((x) => line(...x));
          if (target?.what === 'mark') frame(target.m.x - target.r, target.m.y - target.r, 2 * target.r, 2 * target.r, false);
        }
        const chosen = gesture?.kind === 'area' ? rectOf(gesture.a, gesture.b) : float ? { i: float.i, j: float.j, w: float.piece.cols, h: float.piece.rows } : area;
        if (tool === 'select' && chosen) frame(chosen.i, chosen.j, chosen.w, chosen.h, gesture?.kind === 'area');
        if (gesture?.kind === 'room' || gesture?.kind === 'area') {
          const r = rectOf(gesture.a, gesture.b);
          if (gesture.kind === 'room') frame(r.i, r.j, r.w, r.h);
          const s = `${r.w} × ${r.h} · ${(r.w * 1.5).toLocaleString(i18n.language)} × ${(r.h * 1.5).toLocaleString(i18n.language)} m`;
          c.font = `600 ${15 * px}px Georgia, serif`;
          const w = c.measureText(s).width + 14 * px, y = r.j * view.k + view.y > 32 ? r.j - 28 * px : r.j + 6 * px;
          c.fillStyle = '#1b130b';
          c.fillRect(r.i, y, w, 23 * px);
          c.fillStyle = '#ffe9b0';
          c.fillText(s, r.i + 7 * px, y + 16.5 * px);
        } else if (gesture?.kind === 'wall') line(gesture.a, straighten(gesture.a, gesture.b));
        else if (!gesture && hover && rounding) {
          for (const a of cornerNear(plan, hover, rounding, radius)?.arcs ?? []) arcPoints(a).reduce((p, q) => (line(p, q), q));
        } else if (!gesture && hover) {
          if (tool === 'room' || (tool === 'select' && !chosen)) frame(Math.floor(hover.x), Math.floor(hover.y), 1, 1);
          else if (tool === 'height' && rise !== 'paint') {
            const k = cliffNear(plan, hover.x, hover.y);
            const e = k && parseEdge(k);
            if (e) line({ x: e.i, y: e.j }, { x: e.i + (e.dir === 'h' ? 1 : 0), y: e.j + (e.dir === 'v' ? 1 : 0) });
          } else if (tool === 'floor' || tool === 'height') {
            const o = Math.floor((brush - 1) / 2);
            frame(Math.floor(hover.x) - o, Math.floor(hover.y) - o, brush, brush);
          } else if (tool === 'scatter') {
            const o = (spread - 1) / 2;
            frame(Math.floor(hover.x) - o, Math.floor(hover.y) - o, spread, spread);
          } else if (tool === 'edge' && edge !== 'wall') {
            const w = edge === 'lock' ? null : wallSpot(plan, hover), door = edge === 'lock' ? doorNear(plan, hover, view.k) : null;
            if (door) (c.strokeStyle = hot, c.lineWidth = 3 * px, c.beginPath(), c.arc(door.x, door.y, Math.max(0.4, 14 * px), 0, 7), c.stroke());
            else {
              const at = w && openingPreview(plan, w, hover, width);
              if (at) line(...at);
            }
          } else if (tool === 'edge') {
            c.fillStyle = hot;
            c.beginPath(), c.arc(Math.round(hover.x), Math.round(hover.y), 6 * px, 0, 7), c.fill();
          } else if (tool === 'thing' && !thingAt(plan, hover.x, hover.y)) {
            const s = sizeOf({ own }, { type: thing, rot });
            frame(Math.min(plan.cols - s.w, Math.floor(hover.x)), Math.min(plan.rows - s.h, Math.floor(hover.y)), s.w, s.h);
          }
        }
        const t = sel && plan.things.find((x) => x.id === sel);
        if (t) {
          const s = sizeOf(plan, t);
          frame(t.i, t.j, s.w, s.h);
          // Hebel: Linien zu allem, was er schaltet; beim Verbinden auch alles, was noch wählbar ist
          if (lever) {
            const from = { x: t.i + s.w / 2, y: t.j + s.h / 2 };
            const on = targets.filter((x) => lever.lever?.targets.includes(x.id));
            for (const x of on) line(from, x);
            for (const x of wiring ? targets : on) {
              c.beginPath(), c.arc(x.x, x.y, Math.max(0.3, 11 * px), 0, 7);
              c.fillStyle = on.includes(x) ? hot : 'rgba(255,248,230,.6)';
              c.fill();
              c.strokeStyle = '#1b130b';
              c.lineWidth = 2.5 * px;
              c.stroke();
            }
          }
        }
      } else if (visible) {
        for (const w of walls) {
          if (w.kind !== 'door' || !w.open) continue;
          c.strokeStyle = '#4ade80';
          c.lineWidth = 0.14;
          c.setLineDash([0.12, 0.14]);
          c.beginPath(), c.moveTo(w.x1 * plan.cols, w.y1 * plan.rows), c.lineTo(w.x2 * plan.cols, w.y2 * plan.rows), c.stroke();
          c.setLineDash([]);
        }
        // Nebel wie auf der fertigen Karte: Erkundetes abgedunkelt, der Sichtbereich mit geraden Kanten frei
        veil.current ??= { fog: document.createElement('canvas'), layer: document.createElement('canvas'), shade: document.createElement('canvas') };
        const { fog, layer, shade } = veil.current;
        paintShade(c, visible.shade, shade);
        paintVeil(fog, planGrid(plan), seen.cells, seen.detail, 1, 0.62);
        layer.width = cv.width;
        layer.height = cv.height;
        const f = layer.getContext('2d')!;
        f.setTransform(c.getTransform());
        f.drawImage(fog, 0, 0, plan.cols, plan.rows);
        cutSight(f, visible.area);
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(layer, 0, 0);
        c.restore();
        c.fillStyle = '#1d4ed8';
        c.strokeStyle = '#fff';
        c.lineWidth = 0.09;
        c.beginPath(), c.arc(hero.x, hero.y, 0.4, 0, 7), c.fill(), c.stroke();
        c.fillStyle = '#fff';
        c.font = '700 .46px Georgia, serif';
        c.textAlign = 'center';
        c.fillText('V', hero.x, hero.y + 0.16);
        c.textAlign = 'left';
      }
    });
    return () => cancelAnimationFrame(id);
  }, [houses, target, whole, plan, made, view, size, gesture, hover, tool, brush, spread, rise, edge, width, radius, thing, own, rot, sel, lever, targets, wiring, play, visible, seen, hero, walls, area, float, i18n.language]);

  // ---- Zeiger
  /** Ecke unter dem Zeiger runden (set = Radius) oder wieder eckig machen (null) */
  const roundAt = (base: MapPlan, p: Pt, set: number | null) => {
    const c = rounding && cornerNear(base, p, rounding, radius);
    return c ? setRound(base, c.key, set) : base;
  };
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toMap = (p: Pt): Pt => ({ x: (p.x - view!.x) / view!.k, y: (p.y - view!.y) / view!.k });
  const inside = (p: Pt) => p.x >= 0 && p.y >= 0 && p.x < plan.cols && p.y < plan.rows;
  const clampCell = (p: Pt): Pt => ({ x: Math.max(0, Math.min(plan.cols - 1, Math.floor(p.x))), y: Math.max(0, Math.min(plan.rows - 1, Math.floor(p.y))) });
  const clampNode = (p: Pt): Pt => ({ x: Math.max(0, Math.min(plan.cols, Math.round(p.x))), y: Math.max(0, Math.min(plan.rows, Math.round(p.y))) });
  const dab = (base: MapPlan, p: Pt, what: 'floor' | 'height') => {
    const o = Math.floor((brush - 1) / 2);
    if (what === 'height') return setHeight(base, Math.floor(p.x) - o, Math.floor(p.y) - o, brush, brush, level);
    if (brush === 1) return paintAt(base, p.x, p.y, floor);
    return paintFloor(base, Math.floor(p.x) - o, Math.floor(p.y) - o, brush, brush, floor);
  };
  /** aufgestelltes Monster unter dem Zeiger, wartende vor denen, die schon im Kampf waren */
  const foeAt = (base: MapPlan, p: Pt) => [...(base.foes ?? [])].reverse().sort((a, b) => Number(!!a.combatantId) - Number(!!b.combatantId)).find((m) => Math.max(Math.abs(m.x - p.x), Math.abs(m.y - p.y)) <= m.size / 2);
  /** Streupinsel: Jedes Feld würfelt je Strich nur einmal, sonst wüchse der Wald beim langsamen Malen zu */
  const strew = (base: MapPlan, p: Pt, done: Set<number>) => {
    const o = (spread - 1) / 2, cells: number[] = [];
    for (let j = Math.max(0, Math.floor(p.y) - o); j <= Math.min(plan.rows - 1, Math.floor(p.y) + o); j++)
      for (let i = Math.max(0, Math.floor(p.x) - o); i <= Math.min(plan.cols - 1, Math.floor(p.x) + o); i++) {
        const n = j * plan.cols + i;
        if (!done.has(n)) (done.add(n), cells.push(n));
      }
    if (!cells.length) return base;
    return clean ? unscatter(base, cells) : scatter(base, cells, kinds, { density: SCATTER_DENSITY[density], r: Math.random });
  };
  const startAt = (base: MapPlan, p: Pt) => base.starts?.find((m) => Math.floor(m.x) === Math.floor(p.x) && Math.floor(m.y) === Math.floor(p.y));
  /** Falle, Notiz oder Brief unter dem Zeiger, die oberste zuerst */
  const markAt = (base: MapPlan, p: Pt, max = Math.max(0.45, 16 / view!.k)) => [...(base.traps ?? []), ...(base.notes ?? []), ...(base.letters ?? [])].reverse().find((m) => Math.hypot(m.x - p.x, m.y - p.y) <= max);
  /** freier Übergang unter dem Zeiger */
  const wayAt = (base: MapPlan, p: Pt, max = Math.max(0.45, 16 / view!.k)) => [...(base.ways ?? [])].reverse().find((m) => Math.hypot(m.x - p.x, m.y - p.y) <= max);
  const dropMark = (base: MapPlan, id: string): MapPlan => ({ ...base, traps: base.traps?.filter((m) => m.id !== id), notes: base.notes?.filter((m) => m.id !== id), letters: base.letters?.filter((m) => m.id !== id), starts: base.starts?.filter((m) => m.id !== id), foes: base.foes?.filter((m) => m.id !== id), ways: base.ways?.filter((m) => m.id !== id) });
  const shiftMark = (base: MapPlan, id: string, p: Pt): MapPlan => {
    const x = Math.max(0, Math.min(plan.cols, p.x)), y = Math.max(0, Math.min(plan.rows, p.y));
    const cell = clampCell(p);
    return { ...base, traps: base.traps?.map((m) => (m.id === id ? { ...m, x: cell.x + 0.5, y: cell.y + 0.5 } : m)), starts: base.starts?.map((m) => (m.id === id ? { ...m, x: cell.x + 0.5, y: cell.y + 0.5 } : m)), foes: base.foes?.map((m) => (m.id === id ? { ...m, ...foeSpot(p, m.size, plan.cols, plan.rows) } : m)), ways: base.ways?.map((m) => (m.id === id ? { ...m, x: cell.x + 0.5, y: cell.y + 0.5 } : m)), notes: base.notes?.map((m) => (m.id === id ? { ...m, x, y } : m)), letters: base.letters?.map((m) => (m.id === id ? { ...m, x, y } : m)) };
  };
  const eraseAt = (base: MapPlan, p: Pt, what: Erased): [MapPlan, Erased] => {
    if (!inside(p)) return [base, what];
    const m = what === null || what === 'mark' ? (markAt(base, p, 0.45) ?? wayAt(base, p, 0.45) ?? foeAt(base, p) ?? startAt(base, p)) : undefined;
    if (m) return [dropMark(base, m.id), 'mark'];
    // runde Mauerecke: der Bogen verschwindet samt den Kanten, die er ersetzt
    const bend = (what === null || what === 'edge') && arcNear(base, p, 0.2);
    if (bend && !(what === null && thingAt(base, p.x, p.y))) return [tidyRounds(setEdges(base, arcEdges(bend), null)), 'edge'];
    const k = edgeNear(base, p.x, p.y, 0.2, true);
    const slant = k ? null : lineNear(base, p.x, p.y, 0.2);
    if (slant && (what === null || what === 'edge') && !(what === null && thingAt(base, p.x, p.y))) return [removeLine(base, slant.line), 'edge'];
    if (k && (what === null || what === 'edge') && !(what === null && thingAt(base, p.x, p.y))) return [eraseEdge(base, k), 'edge'];
    const t = thingAt(base, p.x, p.y);
    if (t && (what === null || what === 'thing')) return [removeThing(base, t.id), 'thing'];
    const r = cliffNear(base, p.x, p.y, 0.45);
    if (r && base.ramps[r] && (what === null || what === 'ramp')) return [setRamp(base, r, null), 'ramp'];
    if (what === null || what === 'floor') return [setHeight(paintAt(base, p.x, p.y, '.'), Math.floor(p.x), Math.floor(p.y), 1, 1, 0), 'floor'];
    return [base, what];
  };

  const down = (e: RPointerEvent) => {
    if (!view) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = local(e);
    pointers.current.set(e.pointerId, s);
    if (e.pointerType !== 'mouse') setHover(null);
    if (pointers.current.size === 2) {
      // zweiter Finger: angefangene Zeichnung verwerfen, stattdessen zoomen
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: view };
      setLive(null);
      if (gesture?.kind === 'carry' && gesture.drop) setFloat(null);
      setGesture(null);
      return;
    }
    if (pointers.current.size > 2) return;
    downAt.current = s;
    const p = toMap(s);
    if (e.button === 1 || e.button === 2) return setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view });
    if (play) {
      if (Math.hypot(p.x - hero.x, p.y - hero.y) < Math.max(0.7, 24 / view.k)) return setGesture({ kind: 'hero' });
      return setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view });
    }
    if (tool === 'pick' && !wiring) {
      // nur Ausgewähltes lässt sich ziehen, alles andere verschiebt die Karte
      const near = picked && thingAt({ ...hist.now, things: [picked] }, p.x, p.y);
      if (near) return setGesture({ kind: 'move', base: hist.now, id: near.id, dx: p.x - near.i, dy: p.y - near.j });
      if (target?.what === 'mark' && Math.hypot(target.m.x - p.x, target.m.y - p.y) <= Math.max(target.r, 16 / view.k)) return setGesture({ kind: 'mark', base: hist.now, id: target.id, from: s, dx: p.x - target.m.x, dy: p.y - target.m.y });
      return setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view, tap: true });
    }
    if (!inside(p)) return;
    if (!(tool === 'select' && (area || float))) setSheet(false);
    const base = hist.now;
    if (rounding) {
      const c = cornerNear(base, p, rounding, radius);
      if (!c) return void toast.error(t(rounding === 'wall' ? 'maps.builder.noCorner' : 'maps.builder.noCliffCorner'));
      // derselbe Radius noch einmal macht die Ecke wieder eckig, Ziehen erfasst mehrere
      const set = base.rounds?.[c.key] === radius ? null : radius;
      setLive(setRound(base, c.key, set));
      setGesture({ kind: 'round', base, set });
    } else if (tool === 'roof') roofAt(p, whole);
    else if (tool === 'room') setGesture({ kind: 'room', a: clampCell(p), b: clampCell(p) });
    else if (tool === 'floor') (setGesture({ kind: 'floor', base, last: p }), setLive(dab(base, p, 'floor')));
    else if (tool === 'scatter') {
      if (!clean && !kinds.length) return void toast.error(t('maps.builder.scatter.pick'));
      const done = new Set<number>();
      setLive(strew(base, p, done));
      setGesture({ kind: 'scatter', base, last: p, done });
    } else if (tool === 'height' && rise === 'paint') (setGesture({ kind: 'height', base, last: p }), setLive(dab(base, p, 'height')));
    else if (tool === 'height') {
      // derselbe Aufgang noch einmal entfernt ihn, Ziehen setzt mehrere nebeneinander
      const k = cliffNear(base, p.x, p.y);
      if (!k) return void toast.error(t('maps.builder.noCliff'));
      const set = base.ramps[k] === rise ? null : (rise as RampKind);
      setLive(setRamp(base, k, set));
      setGesture({ kind: 'ramp', base, set });
    }
    else if (tool === 'edge') {
      if (edge === 'lock') {
        const door = doorNear(base, p, view.k);
        if (door) commit(toggleLock(base, door.id));
        else toast.error(t('maps.builder.noDoor'));
      } else if (edge === 'wall' || edge === 'round') setGesture({ kind: 'wall', a: clampNode(p), b: clampNode(p), from: p });
      else {
        const w = wallSpot(base, p);
        if (w) commit(placeOpening(base, w, p, edge, width, style));
      }
    } else if (tool === 'select') {
      const c = clampCell(p);
      const within = (r: PlanRect) => c.x >= r.i && c.y >= r.j && c.x < r.i + r.w && c.y < r.j + r.h;
      if (float) {
        // daneben getippt: das Stück kommt dorthin
        const at = within({ i: float.i, j: float.j, w: float.piece.cols, h: float.piece.rows }) ? float : { ...float, ...clampPiece(base, float.piece, { i: c.x - Math.floor(float.piece.cols / 2), j: c.y - Math.floor(float.piece.rows / 2) }) };
        setFloat(at);
        setGesture({ kind: 'carry', dx: p.x - at.i, dy: p.y - at.j, drop: false });
      } else if (area && within(area)) setGesture({ kind: 'carry', dx: p.x - area.i, dy: p.y - area.j, drop: true });
      else (setArea(null), setGesture({ kind: 'area', a: c, b: c }));
    } else if (tool === 'erase') {
      const [n, what] = eraseAt(base, p, null);
      setLive(n);
      setGesture({ kind: 'erase', base, what });
    } else if (tool === 'mark') {
      const m = markAt(base, p);
      if (m) return setGesture({ kind: 'mark', base, id: m.id, from: s, dx: p.x - m.x, dy: p.y - m.y });
      const id = Date.now().toString(36), cell = clampCell(p);
      if (mark === 'note') return (base.notes?.length ?? 0) >= 200 ? void toast.error(t('maps.builder.marksFull')) : setNoteEdit({ id: `no${id}`, x: p.x, y: p.y, title: '', text: '' });
      if (mark === 'letter') return (base.letters?.length ?? 0) >= MAX_MAP_LETTERS ? void toast.error(t('maps.builder.marksFull')) : setLetterEdit({ id: `lt${id}`, x: p.x, y: p.y, letterId: '' });
      if ((base.traps?.length ?? 0) >= 100) return void toast.error(t('maps.builder.marksFull'));
      setTrapEdit({ id: `tr${id}`, x: cell.x + 0.5, y: cell.y + 0.5, radius: 0, label: '', note: '', armed: true, once: true, ability: null, dc: null });
    } else if (tool === 'place') {
      // was auf demselben Feld liegt, bleibt mit der passenden Auswahl erreichbar
      const m = spot === 'way' ? wayAt(base, p) : spot === 'monster' ? foeAt(base, p) : startAt(base, p);
      if (m) return setGesture({ kind: 'mark', base, id: m.id, from: s, dx: p.x - m.x, dy: p.y - m.y });
      const id = Date.now().toString(36), cell = clampCell(p), at = { x: cell.x + 0.5, y: cell.y + 0.5 };
      if (spot === 'monster') {
        const tpl = monsters?.find((x) => x.id === monster);
        if (!tpl) return setSheet(true);
        if ((base.foes?.length ?? 0) >= MAX_FOES) return void toast.error(t('maps.builder.marksFull'));
        const size = sizeToCells(tpl.stats.size);
        // auch wenn ein kleines Feld frei ist: große Figuren stehen nicht auf anderen
        const c = foeSpot(size % 2 ? p : { x: cell.x + 1, y: cell.y + 1 }, size, base.cols, base.rows);
        if (base.foes?.some((f) => !f.combatantId && Math.max(Math.abs(f.x - c.x), Math.abs(f.y - c.y)) < (f.size + size) / 2 - 1e-6)) return void toast.error(t('maps.foe.occupied'));
        return commit({ ...base, foes: [...(base.foes ?? []), { id: `f${id}`, ...c, templateId: tpl.id, name: tpl.name, size, hidden: ambush, combatantId: null }] });
      }
      if (spot !== 'way') return (base.starts?.length ?? 0) >= MAX_STARTS ? void toast.error(t('maps.start.full')) : commit({ ...base, starts: [...(base.starts ?? []), { id: `s${id}`, ...at, side: spot }] });
      // auf einer Treppe gehört der Übergang ihr
      const stair = planPassages(base).find((q) => q.id === thingAt(base, p.x, p.y)?.id);
      if (stair) openLink(stair.id);
      else if (linksFull) toast.error(t('maps.builder.marksFull'));
      else setWayEdit({ id: `l${id}`, ...at, label: '', targetMapId: '', tx: 0.5, ty: 0.5 });
    } else if (lever && wiring) {
      const near = targets.map((x) => ({ x, d: targetDistance(x, p) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d <= Math.max(0.6, 20 / view.k)) commit(toggleTarget(base, lever.id, near.x.id));
      else setGesture({ kind: 'pan', sx: s.x, sy: s.y, v: view });
    } else if (tool === 'thing') {
      const t = thingAt(base, p.x, p.y);
      // Teppiche sind Unterlage: darauf lässt sich weiter aufstellen, solange sie nicht gewählt sind; Treppen wählt ein Tipp immer aus
      if (t && (thingInfo(base, t.type).passage || !(thingInfo(base, t.type).flat && t.id !== sel && !thingInfo({ own }, thing).flat))) (setSel(t.id), setGesture({ kind: 'move', base, id: t.id, dx: p.x - t.i, dy: p.y - t.j }));
      else if (sel) setSel(null);
      else {
        const id = ownIdOf(thing);
        const next = addThing(id ? setOwn(base, id, own[id]) : base, thing, Math.floor(p.x), Math.floor(p.y), rot);
        commit(next);
        quick.used('thing', thing);
        // Treppen, Leitern und schwarze Bretter gleich auswählen, damit sich ihr Ziel festlegen lässt
        if (thingInfo(next, thing).passage || thingInfo(next, thing).board) setSel(next.things[next.things.length - 1].id);
      }
    }
  };
  const move = (e: RPointerEvent) => {
    if (!view) return;
    const s = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, s);
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const g = pinch.current;
      const k = Math.max(8, Math.min(120, (g.v.k * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(10, g.d)));
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return setView({ k, x: m.x - ((g.m.x - g.v.x) * k) / g.v.k, y: m.y - ((g.m.y - g.v.y) * k) / g.v.k });
    }
    const p = toMap(s);
    if (!gesture) return setHover(e.pointerType === 'mouse' && inside(p) ? p : null);
    if (gesture.kind === 'pan' && gesture.tap && Math.hypot(s.x - gesture.sx, s.y - gesture.sy) <= 6) return;
    if (gesture.kind === 'pan' && gesture.tap) setGesture({ ...gesture, tap: false });
    if (gesture.kind === 'pan') setView({ ...gesture.v, x: gesture.v.x + s.x - gesture.sx, y: gesture.v.y + s.y - gesture.sy });
    else if (gesture.kind === 'hero') {
      const c = clampCell(p);
      if (c.x + 0.5 !== hero.x || c.y + 0.5 !== hero.y) setHero({ x: c.x + 0.5, y: c.y + 0.5 });
    } else if (gesture.kind === 'room' || gesture.kind === 'area') setGesture({ ...gesture, b: clampCell(p) });
    else if (gesture.kind === 'carry') {
      // erst wenn wirklich gezogen wird, löst sich der Bereich von der Karte
      const f = float ?? { piece: cutPiece(hist.now, area!), base: hist.now, from: area!, room: null, i: area!.i, j: area!.j };
      const at = clampPiece(hist.now, f.piece, { i: Math.round(p.x - gesture.dx), j: Math.round(p.y - gesture.dy) });
      if (at.i !== f.i || at.j !== f.j) setFloat({ ...f, ...at });
    }
    else if (gesture.kind === 'wall') setGesture({ ...gesture, b: clampNode(p) });
    else if (gesture.kind === 'round') setLive(roundAt(live ?? gesture.base, p, gesture.set));
    else if (gesture.kind === 'ramp') {
      const k = cliffNear(live ?? gesture.base, p.x, p.y);
      if (k) setLive(setRamp(live ?? gesture.base, k, gesture.set));
    } else if (gesture.kind === 'floor' || gesture.kind === 'height') {
      // auch bei schnellen Bewegungen keine Lücken
      let q = live ?? gesture.base;
      const n = Math.ceil(Math.hypot(p.x - gesture.last.x, p.y - gesture.last.y) * 2) || 1;
      for (let k = 1; k <= n; k++) q = dab(q, { x: gesture.last.x + ((p.x - gesture.last.x) * k) / n, y: gesture.last.y + ((p.y - gesture.last.y) * k) / n }, gesture.kind);
      setLive(q);
      setGesture({ ...gesture, last: p });
    } else if (gesture.kind === 'scatter') {
      let q = live ?? gesture.base;
      const n = Math.ceil(Math.hypot(p.x - gesture.last.x, p.y - gesture.last.y)) || 1;
      for (let k = 1; k <= n; k++) q = strew(q, { x: gesture.last.x + ((p.x - gesture.last.x) * k) / n, y: gesture.last.y + ((p.y - gesture.last.y) * k) / n }, gesture.done);
      if (q !== live) setLive(q);
      setGesture({ ...gesture, last: p });
    } else if (gesture.kind === 'erase') {
      const [n, what] = eraseAt(live ?? gesture.base, p, gesture.what);
      if (n !== live) setLive(n);
      if (what !== gesture.what) setGesture({ ...gesture, what });
    } else if (gesture.kind === 'mark') {
      if (live || Math.hypot(s.x - gesture.from.x, s.y - gesture.from.y) > 5) setLive(shiftMark(gesture.base, gesture.id, { x: p.x - gesture.dx, y: p.y - gesture.dy }));
    } else if (gesture.kind === 'move') {
      const i = Math.round(p.x - gesture.dx), j = Math.round(p.y - gesture.dy);
      const t = plan.things.find((x) => x.id === gesture.id);
      if (t && (t.i !== i || t.j !== j)) setLive(dragThing(gesture.base, gesture.id, { i, j }));
    }
  };
  const up = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null;
      return;
    }
    if (!gesture) return;
    if (e.type === 'pointercancel') {
      if (gesture.kind === 'carry' && gesture.drop) setFloat(null);
      return setLive(null), setGesture(null);
    }
    const still = Math.hypot(local(e).x - downAt.current.x, local(e).y - downAt.current.y) <= 6;
    if (tool === 'pick' && !wiring && !live && still && (gesture.kind === 'pan' ? gesture.tap : gesture.kind === 'move' || gesture.kind === 'mark')) {
      setGesture(null);
      return pickAt(toMap(downAt.current));
    }
    if (gesture.kind === 'area') (setArea(rectOf(gesture.a, gesture.b)), setSheet(true));
    else if (gesture.kind === 'carry') {
      if (gesture.drop) settle();
    } else if (gesture.kind === 'room') {
      const r = rectOf(gesture.a, gesture.b);
      // ein Tipp ist noch kein Raum, sonst mauert jedes Versehen ein Feld zu
      if (still) return setGesture(null), void toast.show(t('maps.builder.dragRoom'));
      quick.used('floor', floor);
      quick.used('wall', style);
      commit(addRoom(hist.now, r.i, r.j, r.w, r.h, floor, corner === 'round' ? radius : corner === 'bevel', style));
    } else if (gesture.kind === 'wall') {
      const b = straighten(gesture.a, gesture.b);
      quick.used('wall', style);
      // nur getippt: die Mauer an dieser Stelle bekommt die gewählte Art
      commit(gesture.a.x === b.x && gesture.a.y === b.y ? restyleAt(hist.now, gesture.from, style) : addWall(hist.now, gesture.a, b, style));
    } else if (gesture.kind === 'scatter') {
      const next = live ?? gesture.base;
      commit(next);
      if (!clean && next.things.length >= PIECE_MAX_THINGS) toast.error(t('maps.builder.marksFull'));
      else if (!clean && ![...gesture.done].some((n) => growsOn(next, n, kinds))) toast.show(t('maps.builder.scatter.nothing'));
    } else if (live) {
      if (gesture.kind === 'floor') quick.used('floor', floor);
      commit(live);
    } else if (gesture.kind === 'mark') {
      const start = hist.now.starts?.find((m) => m.id === gesture.id);
      // nur getippt: Startplatz entfernen oder der anderen Seite geben, alles andere bearbeiten
      const foe = hist.now.foes?.find((m) => m.id === gesture.id);
      // Monster ebenso: noch ein Tipp nimmt es weg, mit einem anderen in der Hand tauscht es (nur in derselben Größe)
      if (foe) {
        const tpl = monsters?.find((x) => x.id === monster), size = tpl && sizeToCells(tpl.stats.size);
        if (tpl && foe.templateId !== tpl.id && size !== foe.size) toast.error(t('maps.foe.occupied'));
        else commit(!tpl || foe.templateId === tpl.id ? dropMark(hist.now, foe.id) : setFoe(foe.id, { templateId: tpl.id, name: tpl.name, hidden: ambush, combatantId: null }));
      }
      if (start && (spot === 'party' || spot === 'foe')) commit(start.side === spot ? dropMark(hist.now, start.id) : { ...hist.now, starts: hist.now.starts!.map((m) => (m === start ? { ...m, side: spot } : m)) });
      editMark(gesture.id);
    }
    setLive(null);
    setGesture(null);
  };

  /** ein Fenster liegt über dem Editor */
  const busy = done || leave || resizing || lootOpen || keysOpen || !!(object || trapEdit || noteEdit || letterEdit || linkFor || wayEdit);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea,[role=dialog]:not([data-sticky]),[role=alertdialog]') || busy) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') return e.preventDefault(), void (dirty && !play && save(false));
      if (mod && e.key.toLowerCase() === 'z') (e.preventDefault(), e.shiftKey ? redo() : undo());
      else if (mod && e.key.toLowerCase() === 'y') (e.preventDefault(), redo());
      else if (mod && !play && e.key.toLowerCase() === 'c' && area) clip.current = cutPiece(hist.now, area);
      else if (mod && !play && e.key.toLowerCase() === 'v' && clip.current) (e.preventDefault(), pickTool('select'), liftCentre(clip.current));
      else if (mod || play) return;
      else if (tool === 'select' && e.key.toLowerCase() === 'r') rotateArea();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && area) deleteArea();
      else if (float && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
        setFloat({ ...float, ...clampPiece(hist.now, float.piece, { i: float.i + d[0], j: float.j + d[1] }) });
      }
      else if (e.key.toLowerCase() === 'r') picked ? commit(changeThing(hist.now, picked.id, { rot: (picked.rot + 1) % 4 })) : setRot((r) => (r + 1) % 4);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picked) (commit(removeThing(hist.now, picked.id)), setSel(null));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && target) removeTarget();
      else if (e.key === 'Escape') wiring ? setWire(null) : (setSel(null), setPick(null), float ? setFloat(null) : setArea(null));
      else if (/^[1-6]$/.test(e.key)) pickTool(GROUPS[Number(e.key) - 1][2][0]);
      else if (e.key.toLowerCase() === 'e') toggleErase();
      else if (e.key === '/' || e.key.toLowerCase() === 'f') (e.preventDefault(), wide ? findBox.current?.focus() : setFinding(true));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const shown = useMemo(() => splitMarks(plan), [plan]);
  const signs = [...(shown.links ?? []), ...(shown.ways ?? [])];
  const floorName = (f: Floor) => t(`maps.builder.floors.${FLOORS[f].key}`);
  const styleName = (k: WallStyle) => t(`maps.builder.wallStyles.${k}`);
  const floorsRow = <PickTiles kind="floor" label={t('maps.builder.tools.floor')} all={FLOOR_KEYS} value={floor} quick={quick} name={floorName} draw={floorSwatch} onPick={setFloor} />;
  // Besonderheit der gewählten Boden- oder Mauerart steht anstelle der Bedienhilfe, das spart am Handy Platz
  const onFloor = tool === 'floor' || (tool === 'room' && roomPart === 'floor');
  const onWall = (tool === 'edge' && edge === 'wall') || (tool === 'room' && roomPart === 'wall');
  const hint = rounding ? `roundHints.${rounding}` : onFloor && hazardOfFloor(floor) ? 'hazardFloor' : onFloor && 'hard' in FLOORS[floor] ? 'hardFloor' : onWall && seeThrough(style) ? 'seeThrough' : tool === 'height' && rise !== 'paint' ? `rampHints.${rise}` : tool === 'mark' ? `markHints.${mark}` : tool === 'place' ? `markHints.${spot}` : tool === 'edge' && edge === 'lock' ? 'lockHint' : tool === 'edge' && edge !== 'wall' ? 'openingHint' : tool === 'scatter' && clean ? 'hints.unscatter' : tool === 'roof' && !indoor ? 'roofOff' : tool === 'select' && (float || area) ? `area.${float ? 'floatHint' : 'areaHint'}` : `hints.${tool}`;
  const hazard = onFloor ? hazardOfFloor(floor) : null;
  const hazardRow = hazard && <HazardDamage key={`${hazard}:${hazardDice(hist.now, hazard)}`} kind={hazard} value={hazardDice(hist.now, hazard)} onSet={(d) => commit(setHazardDice(hist.now, hazard, d))} />;
  const radiusRow = <Chips row label={t('maps.builder.radius')} icon={<span className="flex shrink-0 items-center gap-1 text-sm font-semibold"><SquareRoundCorner className="h-4 w-4" />{t('maps.builder.radius')}</span>} items={RADII} value={radius} onPick={setRadius} />;
  const wallsRow = <PickTiles kind="wall" label={t('maps.builder.wallStyle')} all={WALL_STYLE_KEYS} value={style} quick={quick} name={styleName} draw={wallSwatch} onPick={setStyle} />;
  /** was gerade aufs Feld käme, mit Stern: am Laptop über der Auswahl, am Handy in der Zeile über den Werkzeugen */
  const current = tool === 'thing' ? ({ kind: 'thing', key: thing, name: thingName(thing) } as const) : onFloor ? ({ kind: 'floor', key: floor, name: floorName(floor) } as const) : onWall ? ({ kind: 'wall', key: style, name: styleName(style) } as const) : null;
  const starButton = current && <StarButton on={quick.isFav(current.kind, current.key)} name={current.name} onClick={() => quick.toggle(current.kind, current.key)} />;
  const nowRow = wide && current && tool !== 'thing' && (
    <div className="flex items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate font-semibold">{current.name}</span>
      {starButton}
    </div>
  );
  const turnButton = (
    <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" onClick={() => (picked ? commit(changeThing(hist.now, picked.id, { rot: (picked.rot + 1) % 4 })) : setRot((r) => (r + 1) % 4))} aria-label={t('maps.builder.rotate')} title={t('maps.builder.rotate')}>
      <RotateCw className="h-4 w-4" style={{ transform: `rotate(${(picked?.rot ?? rot) * 90}deg)` }} />
    </button>
  );
  const forkLabel = (type: string) => t(ownIdOf(type) ? 'maps.builder.editObject' : 'maps.builder.fromObject');
  const forkButton = (
    <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" onClick={() => editObject(thing)} aria-label={forkLabel(thing)} title={forkLabel(thing)}>
      <Pencil className="h-4 w-4" />
    </button>
  );
  const modeRow = (items: readonly Tool[]) => <Chips label={t('maps.builder.modeKind')} items={items.map((k) => [k, t(`maps.builder.modes.${k}`)] as const)} value={tool} onPick={(k) => pickTool(k)} />;
  const group = groupOf(tool);
  const modes: ReactNode =
    group?.[0] === 'dm' ? (
      <Chips
        label={t('maps.builder.toolGroups.dm')}
        items={[['trap', t('maps.trap.trap')], ['note', t('maps.mapNote.note')], ['letter', t('letters.letterOrNote')], ['way', t('maps.link.link')], ['party', t('maps.start.party')], ['foe', t('maps.start.foe')], ['monster', t('maps.foe.monster')]] as const}
        value={tool === 'mark' ? mark : spot}
        onPick={(k) => apply({ kind: 'mark', mark: k })}
      />
    ) : group && group[2].length > 1 ? modeRow(group[2]) : null;
  /** Treffer der Suche einstellen */
  const apply = (f: Found) => {
    if (f.kind === 'tool') {
      if (f.tool === 'resize') return setFind(''), setFinding(false), void (settle() && setResizing(true));
      if (f.tool === 'erase') before.current = tool === 'erase' ? before.current : tool;
      return pickTool(f.tool);
    }
    if (f.kind === 'opening') (pickTool('edge'), setEdge(f.edge));
    else if (f.kind === 'rise') (pickTool('height'), setRise(f.rise));
    else if (f.kind === 'mark') f.mark === 'trap' || f.mark === 'note' || f.mark === 'letter' ? (pickTool('mark'), setMark(f.mark)) : (pickTool('place'), setSpot(f.mark));
    else if (f.kind === 'floor') (pickTool('floor', false), setFloor(f.floor));
    else if (f.kind === 'wall') (pickTool('edge', false), setEdge('wall'), setStyle(f.style));
    else if (f.kind === 'thing') (pickTool('thing', false), setThing(f.type));
    else (pickTool('select'), liftCentre(f.make(), f.id));
  };
  const options: ReactNode =
    tool === 'room' ? (
      <>
        <div className="-mx-2 flex shrink-0 gap-4 overflow-x-auto px-2 lg:mx-0 lg:flex-col lg:gap-2 lg:px-0">
          <Chips label={t('maps.builder.roomPart')} items={[['floor', t('maps.builder.floorStyle')], ['wall', t('maps.builder.wallStyle')]]} value={roomPart} onPick={setRoomPart} />
          <Chips label={t('maps.builder.corners')} items={[['square', t('maps.builder.square')], ['bevel', t('maps.builder.bevel')], ['round', t('maps.builder.round')]]} value={corner} onPick={setCorner} />
        </div>
        {corner === 'round' && radiusRow}
        {nowRow}
        {roomPart === 'floor' ? floorsRow : wallsRow}
        {hazardRow}
      </>
    ) : tool === 'floor' ? (
      <>
        <Chips label={t('maps.brush')} items={[[1, '1 × 1'], [2, '2 × 2'], [3, '3 × 3'], [5, '5 × 5']]} value={brush} onPick={setBrush} />
        {nowRow}
        {floorsRow}
        {hazardRow}
      </>
    ) : tool === 'height' ? (
      <>
        <Chips label={t('maps.builder.heightMode')} items={(['paint', 'round', ...RAMP_KINDS] as const).map((k) => [k, t(`maps.builder.rises.${k}`)] as const)} value={rise} onPick={setRise} />
        {rise === 'round' && radiusRow}
        {rise === 'paint' && (
          <>
            <Chips row label={t('maps.builder.level')} items={Array.from({ length: MAX_HEIGHT + 1 }, (_, n) => [n, n ? String(n) : t('maps.builder.levelGround')] as const)} value={level} onPick={setLevel} />
            <Chips label={t('maps.brush')} items={[[1, '1 × 1'], [2, '2 × 2'], [3, '3 × 3'], [5, '5 × 5']]} value={brush} onPick={setBrush} />
          </>
        )}
      </>
    ) : tool === 'edge' ? (
      <>
        <Chips label={t('maps.wallMode')} items={EDGES.map((k) => [k, t(k === 'lock' ? 'maps.builder.lock' : k === 'round' ? 'maps.builder.roundCorner' : `maps.wallModes.${k}`)] as const)} value={edge} onPick={setEdge} />
        {edge === 'wall' && nowRow}
        {edge === 'wall' && wallsRow}
        {edge === 'round' && radiusRow}
        {edge !== 'wall' && edge !== 'round' && edge !== 'lock' && <Chips row label={t('maps.builder.openingWidth')} icon={<span className="shrink-0 text-sm font-semibold">{t('maps.builder.openingWidth')}</span>} items={OPENING_WIDTHS.map((n) => [n, String(n)] as const)} value={width} onPick={setWidth} />}
      </>
    ) : tool === 'thing' ? (
      <>
        <ThingPalette
          own={own}
          types={ownTypes}
          value={thing}
          quick={quick}
          onPick={(k) => (setThing(k), setSel(null))}
          onNew={() => setObject({ id: null, def: blankObject('') })}
          actions={
            wide ? <><span className="min-w-0 flex-1 truncate font-semibold">{thingName(thing)}</span>{turnButton}{starButton}{forkButton}</> : undefined
          }
        />
      </>
    ) : tool === 'place' && spot === 'monster' ? (
      <FoePalette list={monsters} value={monster} hidden={ambush} onPick={(m) => setMonster(m.id)} onHidden={setAmbush} />
    ) : tool === 'scatter' ? (
      <>
        <Chips label={t('maps.builder.scatter.action')} items={[[false, t('maps.builder.scatter.add')], [true, t('maps.builder.scatter.remove')]]} value={clean} onPick={setClean} />
        {!clean && (
          <div role="group" aria-label={t('maps.builder.scatter.what')} className="grid shrink-0 grid-cols-2 gap-1.5 pb-1 sm:grid-cols-4 lg:grid-cols-2">
            {SCATTER_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => setKinds((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]))} className={`flex min-h-11 items-center gap-2 rounded-lg p-1 text-left text-sm font-semibold leading-tight ${kinds.includes(k) ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'bg-parchment-200/70 hover:bg-parchment-200 dark:bg-night-800 dark:hover:bg-night-700'}`}>
                <span className="shrink-0 overflow-hidden rounded"><ThingSwatch own={own} type={SCATTER[k][0][0]} /></span>
                {t(`maps.builder.scatter.kinds.${k}`)}
              </button>
            ))}
          </div>
        )}
        <Chips label={t('maps.brush')} items={[1, 3, 5, 9].map((n) => [n, `${n} × ${n}`] as const)} value={spread} onPick={setSpread} />
        {!clean && <Chips label={t('maps.builder.scatter.density')} icon={<span className="shrink-0 text-sm font-semibold">{t('maps.builder.scatter.density')}</span>} items={(['loose', 'normal', 'dense'] as const).map((k) => [k, t(`maps.builder.scatter.densities.${k}`)] as const)} value={density} onPick={setDensity} />}
      </>
    ) : tool === 'roof' ? (
      <Chips label={t('maps.builder.roofScope')} items={[[true, t('maps.builder.wholeBuilding')], [false, t('maps.builder.oneRoom')]]} value={whole} onPick={setWhole} />
    ) : tool === 'select' ? (
      <AreaPanel
        size={`${plan.cols} × ${plan.rows}`}
        onResize={() => setResizing(true)}
        mode={float && !(gesture?.kind === 'carry' && gesture.drop) ? 'float' : area ? 'area' : 'idle'}
        rooms={rooms ?? []}
        current={rooms?.find((r) => r.id === float?.room) ?? null}
        onCopy={copyArea}
        onRotate={rotateArea}
        onDelete={deleteArea}
        onPlace={settle}
        onCancel={() => (setFloat(null), setArea(null))}
        onPick={(piece, id) => liftCentre(piece, id)}
        onSaveRoom={saveRoom}
        onRename={renameRoom}
        onDeleteRoom={deleteRoom}
      />
    ) : null;

  const edgeName = (k: EdgeTool) => t(k === 'lock' ? 'maps.builder.lock' : k === 'round' ? 'maps.builder.roundCorner' : `maps.wallModes.${k}`);
  /** Handy: was gerade eingestellt ist, in einer Zeile */
  const summary =
    tool === 'room' ? `${floorName(floor)} · ${styleName(style)}`
    : tool === 'floor' ? `${floorName(floor)} · ${brush} × ${brush}`
    : tool === 'height' ? (rise === 'paint' ? `${t('maps.builder.level')} ${level}` : t(`maps.builder.rises.${rise}`))
    : tool === 'edge' ? (edge === 'wall' ? `${edgeName(edge)} · ${styleName(style)}` : edge === 'round' ? `${edgeName(edge)} · ${radius}` : edge === 'lock' ? edgeName(edge) : `${edgeName(edge)} · ${t('maps.builder.pickPanel.width', { count: width })}`)
    : tool === 'thing' ? thingName(thing)
    : tool === 'scatter' ? `${t(`maps.builder.scatter.${clean ? 'remove' : 'add'}`)} · ${spread} × ${spread}`
    : tool === 'mark' ? t(mark === 'trap' ? 'maps.trap.trap' : mark === 'note' ? 'maps.mapNote.note' : 'letters.letterOrNote')
    : tool === 'place' ? spot === 'monster' ? `${t('maps.foe.monster')}${monster ? ` · ${monsters?.find((x) => x.id === monster)?.name ?? ''}` : ''}` : t(spot === 'way' ? 'maps.link.link' : `maps.start.${spot}`)
    : tool === 'roof' ? `${t('maps.builder.tools.roof')} · ${t(whole ? 'maps.builder.wholeBuilding' : 'maps.builder.oneRoom')}`
    : tool === 'erase' ? t('maps.builder.tools.erase')
    : t('maps.builder.modes.select');
  const hintText = <p className="text-sm leading-snug lg:mb-1">{t(`maps.builder.${hint}`)}</p>;

  // ---- Fenster am ausgewählten Teil
  const p = (k: string) => t(`maps.builder.pickPanel.${k}`);
  const popup = ((): { title: string; box: number[]; body: ReactNode } | null => {
    if (!view || play || busy || saving || gesture || wiring || float) return null;
    if (picked && onThing) {
      const z = sizeOf(plan, picked);
      return {
        title: thingName(picked.type),
        box: [picked.i, picked.j, picked.i + z.w, picked.j + z.h],
        body: (
          <>
            {lever && <LeverPanel plan={plan} lever={lever} wiring={false} onWire={(on) => setWire(on ? lever.id : null)} onPlayers={(players) => commit(setLever(hist.now, lever.id, { players }))} />}
            {passage && <LinkPanel target={link ? mapName(link.targetMapId) : null} onEdit={() => openLink(passage.id)} />}
            {notice && <BoardPanel boards={boards} link={notice.board} onChange={(b) => commit(setBoard(hist.now, notice.id, b))} />}
            {chest && <LootPanel loot={chest} onEdit={() => setLootOpen(true)} />}
            <div className="flex gap-1.5">
              <button type="button" className="btn-secondary min-h-11 flex-1 !px-3" onClick={() => commit(changeThing(hist.now, picked.id, { rot: (picked.rot + 1) % 4 }))}>
                <RotateCw className="h-4 w-4" style={{ transform: `rotate(${picked.rot * 90}deg)` }} />
                {t('maps.builder.rotate')}
              </button>
              <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0" onClick={() => editObject(picked.type)} aria-label={forkLabel(picked.type)} title={forkLabel(picked.type)}>
                <Pencil className="h-4 w-4" />
              </button>
              <button type="button" className="btn-secondary h-11 w-11 shrink-0 !p-0 text-red-800 dark:text-red-300" onClick={() => (commit(removeThing(hist.now, picked.id)), setSel(null))} aria-label={`${t('common.delete')}: ${thingName(picked.type)}`} title={`${t('common.delete')}: ${thingName(picked.type)}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </>
        ),
      };
    }
    if (!target) return null;
    const { box } = target;
    if (target.what === 'opening') {
      const { o } = target;
      return {
        title: t(`maps.wallModes.${o.kind}`),
        box,
        body: <OpeningPick opening={o} locked={!!plan.locked?.includes(o.id)} lock={<LockFields key={o.id} storyId={storyId} lock={plan.locks?.[o.id]} onChange={(l) => commit(setLock(hist.now, o.id, l))} onManage={() => setKeysOpen(true)} />} onKind={(k) => setOpening(o, k, o.n)} onWidth={(n) => setOpening(o, o.kind, n)} onLock={() => commit(toggleLock(hist.now, o.id))} onClose={removeTarget} />,
      };
    }
    if (target.what === 'wall') {
      const { wall } = target, at = pick as { q: Pt };
      return {
        title: `${p('wall')}: ${styleName(wall.style)}`,
        box,
        body: (
          <WallPick
            wall={wall}
            quick={quick}
            onStyle={(k) => (commit(restyleWall(hist.now, wall, k)), quick.used('wall', k))}
            onInsert={(k) => {
              const next = placeOpening(hist.now, wall.spot!, at.q, k, 1), now = openingNear(next, at.q, 1);
              commit(next);
              if (now) setPick({ what: 'opening', q: now.mid });
            }}
            onRemove={removeTarget}
          />
        ),
      };
    }
    if (target.what === 'room') {
      const { room, q } = target;
      return {
        title: p('room'),
        box,
        body: (
          <RoomPick
            room={room}
            open={houses!.open.has(room.id)}
            roofs={indoor}
            quick={quick}
            onFloor={(f) => (commit(paintRoom(hist.now, houses!.rooms, room.id, f)), quick.used('floor', f))}
            onStyle={(k) => (commit(restyleRoom(hist.now, room, k)), quick.used('wall', k))}
            onRoof={(all) => roofAt(q, all)}
            onArea={() => (pickTool('select'), setArea(room.rect))}
          />
        ),
      };
    }
    const foe = plan.foes?.find((m) => m.id === target.id);
    if (foe) return { title: foe.name, box, body: <FoePick foe={foe} onHidden={() => commit(setFoe(foe.id, { hidden: !foe.hidden }))} onAgain={() => commit(setFoe(foe.id, { combatantId: null }))} onRemove={removeTarget} /> };
    const { id } = target, side = plan.starts?.find((m) => m.id === id)?.side, is = (l?: { id: string }[]) => !!l?.some((m) => m.id === id);
    return {
      title: side ? p('start') : is(plan.traps) ? t('maps.trap.trap') : is(plan.notes) ? t('maps.mapNote.note') : is(plan.letters) ? t('letters.letterOrNote') : t('maps.link.link'),
      box,
      body: <MarkPick side={side} onSide={(to) => commit({ ...hist.now, starts: hist.now.starts!.map((m) => (m.id === id ? { ...m, side: to } : m)) })} onEdit={() => editMark(id)} onRemove={removeTarget} />,
    };
  })();

  const search = (auto: boolean) => <SearchBox value={find} onChange={setFind} label={t('maps.builder.find.label')} autoFocus={auto} inputRef={findBox} />;
  // beim Verbinden neben beziehungsweise unter der Karte, sonst verdeckt es Türen und Lichter
  const wirePanel = wiring && lever && <LeverPanel plan={plan} lever={lever} wiring onWire={(on) => setWire(on ? lever.id : null)} onPlayers={() => {}} />;
  const results = <FindResults q={find} own={own} types={ownTypes} rooms={rooms ?? []} onPick={apply} />;
  const toolbar = (
    <div role="radiogroup" aria-label={t('maps.tool')} className="grid shrink-0 grid-cols-6 gap-0.5 p-1 lg:grid-cols-3 lg:gap-1 lg:p-2">
      {GROUPS.map((g) => {
        const [k, I] = g, on = group?.[0] === k;
        return (
          <button key={k} type="button" role="radio" aria-checked={on} onClick={() => pickGroup(g)} className={`flex min-h-[3.25rem] min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1 text-center text-[11px] font-semibold leading-tight sm:text-[13px] ${on ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`}>
            <I className="h-5 w-5 shrink-0" />
            <span className="max-w-full">{t(`maps.builder.toolGroups.${k}`)}</span>
          </button>
        );
      })}
    </div>
  );

  return createPortal(
    <>
    <div data-popover-top="" inert={!!object || saving} className="safe-frame fixed inset-0 z-50 flex flex-col bg-parchment-100 dark:bg-night-900" data-testid="map-builder">
      <header className="flex items-center gap-1 border-b border-parchment-400/60 px-2 py-1.5 dark:border-night-700 sm:gap-2 sm:px-3">
        <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={() => (play ? setPlay(false) : dirty ? setLeave(true) : closeWith(onClose))} aria-label={t(play ? 'maps.builder.backToBuild' : 'maps.builder.close')}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        {!play && <span className="flex-1 sm:hidden" />}
        <h1 className={`min-w-0 flex-1 truncate font-display text-base font-bold sm:text-lg ${play ? '' : 'max-sm:sr-only'}`}>{play ? t('maps.builder.tryTitle') : name}</h1>
        {play ? (
          <button type="button" className="btn-primary min-h-11" onClick={() => setPlay(false)}>
            {t('maps.builder.backToBuild')}
          </button>
        ) : (
          <>
            <button type="button" className="btn-ghost hidden min-h-11 shrink-0 !px-2 md:inline-flex" onClick={() => settle() && setResizing(true)} title={t('maps.builder.resize.title')} aria-label={t('maps.builder.resize.title')}>
              <Scaling className="h-4 w-4" />
              {plan.cols} × {plan.rows}
            </button>
            <button type="button" className="btn-icon h-11 w-11 shrink-0 disabled:opacity-35" onClick={undo} disabled={!hist.past.length && !float} aria-label={t('maps.builder.undo')} title={t('maps.builder.undo')}>
              <Undo2 className="h-5 w-5" />
            </button>
            <button type="button" className="btn-icon h-11 w-11 shrink-0 disabled:opacity-35" onClick={redo} disabled={!hist.next.length} aria-label={t('maps.builder.redo')} title={t('maps.builder.redo')}>
              <Redo2 className="h-5 w-5" />
            </button>
            <button type="button" className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${tool === 'erase' ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200/80 dark:hover:bg-night-700'}`} aria-pressed={tool === 'erase'} onClick={toggleErase} aria-label={t('maps.builder.tools.erase')} title={t(tool === 'erase' ? 'maps.builder.eraseOff' : 'maps.builder.tools.erase')}>
              <Eraser className="h-5 w-5" />
            </button>
            <button type="button" className="btn-secondary min-h-11 !px-3" onClick={() => settle() && startPlay()} aria-label={t('maps.builder.try')}>
              <Play className="h-4 w-4" />
              <span className="hidden sm:inline">{t('maps.builder.try')}</span>
            </button>
            <button type="button" className="btn-secondary min-h-11 !px-3" disabled={!dirty || saving} onClick={() => void save(false)} aria-label={t('common.save')} title={t('maps.builder.saveHint')}>
              {saving && !done && !leave ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              <span className="hidden sm:inline">{t('common.save')}</span>
            </button>
            <button type="button" className="btn-primary min-h-11 !px-3" onClick={() => (setSel(null), settle() && setDone(true))} aria-label={t('maps.builder.done')}>
              <Check className="h-4 w-4" />
              <span className="hidden min-[430px]:inline">{t('maps.builder.done')}</span>
            </button>
          </>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        {play ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-parchment-400/60 p-3 dark:border-night-700 lg:w-80 lg:flex-col lg:items-stretch lg:border-r lg:border-t-0">
            <p className="w-full text-sm">{t('maps.builder.tryHint')}</p>
            <Chips label={t('maps.builder.brightness')} items={[[false, t('maps.builder.bright')], [true, t('maps.builder.dark')]]} value={dark} onPick={(v) => (setDark(v), setSeen({ cells: [], detail: new Map() }))} icon={dark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />} />
            {dark && <p className="flex w-full gap-2 text-sm"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />{t('maps.builder.darkHint')}</p>}
          </div>
        ) : (
          <aside className="relative z-10 flex shrink-0 flex-col border-t border-parchment-400/60 bg-parchment-100 dark:border-night-700 dark:bg-night-900 lg:w-80 lg:border-r lg:border-t-0">
            {wide ? (
              <>
                {toolbar}
                <div className="flex shrink-0 px-3 pb-2">{search(false)}</div>
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto border-t border-parchment-400/60 p-3 dark:border-night-700">
                  {wirePanel ? (
                    wirePanel
                  ) : find.trim() ? (
                    results
                  ) : (
                    <>
                      {modes}
                      {hintText}
                      {options}
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* liegt über der Karte, damit sie beim Auf- und Zuklappen nicht springt */}
                {sheet && !wiring && (
                  <div id="builder-sheet" className="absolute inset-x-0 bottom-full flex max-h-[46dvh] flex-col gap-2 overflow-y-auto border-t border-parchment-400/60 bg-parchment-100 px-2 pt-2 shadow-[0_-8px_20px_rgba(0,0,0,.35)] dark:border-night-700 dark:bg-night-900" data-testid="builder-sheet">
                    {help && hintText}
                    {tool !== 'pick' && tool !== 'select' && modes}
                    {options}
                  </div>
                )}
                <div className="flex items-center gap-1.5 border-b border-parchment-400/60 px-2 py-1 dark:border-night-700">
                  {tool === 'pick' || tool === 'select' ? (
                    <div className="min-w-0 flex-1 [&>div]:flex-nowrap [&>div]:!pb-0">{modes}</div>
                  ) : (
                    <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1 text-left font-semibold" aria-expanded={sheet} aria-controls="builder-sheet" disabled={tool === 'erase'} onClick={() => setSheet(!sheet)}>
                      {tool !== 'erase' && (sheet ? <ChevronDown className="h-5 w-5 shrink-0" /> : <ChevronUp className="h-5 w-5 shrink-0" />)}
                      <span className="sr-only">{t('maps.builder.options')}: </span>
                      <span className="min-w-0 truncate">{summary}</span>
                    </button>
                  )}
                  {tool === 'select' && (
                    <button type="button" className="btn-icon h-11 w-11 shrink-0" aria-expanded={sheet} aria-controls="builder-sheet" onClick={() => setSheet(!sheet)} aria-label={t('maps.builder.options')} title={t('maps.builder.options')}>
                      {sheet ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
                    </button>
                  )}
                  {tool === 'thing' && turnButton}
                  {tool === 'thing' && forkButton}
                  {starButton}
                  <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={() => setFinding(true)} aria-label={t('maps.builder.find.open')} title={t('maps.builder.find.open')}>
                    <Search className="h-5 w-5" />
                  </button>
                  <button type="button" className="btn-icon h-11 w-11 shrink-0" aria-pressed={help && sheet} onClick={() => (help && sheet ? (setHelp(false), (tool === 'pick' || tool === 'erase') && setSheet(false)) : (setHelp(true), setSheet(true)))} aria-label={t('maps.builder.help')} title={t('maps.builder.help')}>
                    <CircleHelp className="h-5 w-5" />
                  </button>
                </div>
                {toolbar}
                {wirePanel && <div className="absolute inset-0 overflow-y-auto bg-parchment-100 p-1 dark:bg-night-900">{wirePanel}</div>}
              </>
            )}
          </aside>
        )}
        {finding && !wide && !play && (
          // oben unter der Kopfzeile, damit die Bildschirmtastatur nichts verdeckt
          <div className="absolute inset-0 z-20 flex flex-col gap-2 overflow-y-auto bg-parchment-100 p-2 dark:bg-night-900">
            <div className="flex shrink-0 items-center gap-1.5">
              {search(true)}
              <button type="button" className="btn-icon h-11 w-11 shrink-0" onClick={() => (setFind(''), setFinding(false))} aria-label={t('common.close')} title={t('common.close')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {find.trim() && results}
          </div>
        )}
        <div data-map-scroll="" className="relative min-h-0 flex-1 overflow-hidden bg-[#15110f]">
          <div
            ref={box}
            className={`absolute inset-0 touch-none select-none overflow-hidden ${play || (tool === 'select' && float) ? 'cursor-grab' : tool === 'pick' ? '' : 'cursor-crosshair'}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="builder-stage"
            data-ready={view ? '1' : undefined}
          >
            <canvas ref={screen} className="block h-full w-full" role="img" aria-label={`${name}, ${plan.cols} × ${plan.rows}`} />
            {view && !play && signs.length > 0 && (
              <div inert className={`pointer-events-none absolute ${onThing || tool === 'place' || tool === 'erase' ? '' : 'opacity-60'}`} style={{ left: view.x, top: view.y, width: plan.cols * view.k, height: plan.rows * view.k }} data-testid="builder-links">
                <LinksLayer map={{ links: signs.map((l) => ({ ...l, label: l.label || mapName(l.targetMapId), targetName: mapName(l.targetMapId) })) }} manage editing inCombat={false} onEdit={() => {}} onTravel={() => {}} />
              </div>
            )}
            {view && !play && !!(plan.traps?.length || plan.notes?.length || plan.letters?.length || plan.starts?.length || plan.foes?.length) && (
              // nur Anzeige: getippt und gezogen wird auf der Zeichenfläche
              <div inert className={`pointer-events-none absolute ${tool === 'pick' || tool === 'mark' || tool === 'place' || tool === 'erase' ? '' : 'opacity-60'}`} style={{ left: view.x, top: view.y, width: plan.cols * view.k, height: plan.rows * view.k }}>
                <StartsLayer map={{ ...planGrid(plan), starts: shown.starts ?? [] }} />
                <FoesLayer used faces={Object.fromEntries((monsters ?? []).flatMap((m) => (m.imageUrl ? [[m.id, m.imageUrl]] : [])))} map={{ ...planGrid(plan), foes: shown.foes ?? [] }} />
                <TrapsLayer map={{ ...planGrid(plan), traps: shown.traps ?? [] }} editing onEdit={() => {}} />
                <NotesLayer map={{ notes: shown.notes ?? [] }} editing onEdit={() => {}} />
                <PlanLetters letters={shown.letters ?? []} about={(id) => post?.letters.find((l) => l.id === id)} />
              </div>
            )}
          </div>
          {view && popup && (
            <div className="pointer-events-none absolute" style={{ left: view.x + popup.box[0] * view.k, top: view.y + popup.box[1] * view.k, width: (popup.box[2] - popup.box[0]) * view.k, height: (popup.box[3] - popup.box[1]) * view.k }}>
              <MapPopover sticky beside={target?.what === 'room'} label={popup.title} gap={10} className="w-80" onClose={() => choose(null)}>
                <PickFrame title={popup.title} onClose={() => choose(null)}>
                  {popup.body}
                </PickFrame>
              </MapPopover>
            </div>
          )}
          {play &&
            view &&
            walls
              .filter((w) => w.kind === 'door')
              .map((w) => {
                const x = ((w.x1 + w.x2) / 2) * plan.cols, y = ((w.y1 + w.y2) / 2) * plan.rows;
                const near = [[-0.3, -0.3], [0.3, 0.3]].some(([a, b]) => seen.cells[Math.floor(y + b) * plan.cols + Math.floor(x + a)]);
                if (!near) return null;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setOpen((o) => { const n = new Set(o); if (!n.delete(w.id)) n.add(w.id); return n; })}
                    className={`absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-white shadow-lg ${w.open ? 'bg-emerald-700' : w.secret ? 'bg-purple-700' : w.gate ? 'bg-slate-600' : 'bg-amber-800'}`}
                    style={{ left: view.x + x * view.k, top: view.y + y * view.k }}
                    aria-label={`${t(w.secret ? 'maps.secretDoor' : w.gate ? 'maps.gate' : 'maps.door')}: ${t(w.open ? 'maps.doorOpen' : plan.locked?.includes(w.id) ? 'maps.doorLocked' : 'maps.doorClosed')}`}
                  >
                    {w.open ? <DoorOpen className="h-4 w-4" /> : plan.locked?.includes(w.id) ? <Lock className="h-4 w-4" /> : w.gate ? <Fence className="h-4 w-4" /> : <DoorClosed className="h-4 w-4" />}
                  </button>
                );
              })}
          {play &&
            view &&
            levers
              .filter((l) => seen.cells[Math.floor(l.y * plan.rows) * plan.cols + Math.floor(l.x * plan.cols)])
              .map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    const next = pullLever(l.targets, walls, made.lights.map((x) => ({ ...x, on: !off.has(x.id) })));
                    setOpen(new Set(next.walls.filter((w) => w.open).map((w) => w.id)));
                    setOff(new Set(next.lights.filter((x) => !x.on).map((x) => x.id)));
                  }}
                  className="absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-sky-800 text-white shadow-lg"
                  style={{ left: view.x + l.x * plan.cols * view.k, top: view.y + l.y * plan.rows * view.k }}
                  aria-label={`${t('maps.lever.pull')}: ${thingName(l.type)}`}
                >
                  <Joystick className="h-4 w-4" />
                </button>
              ))}
          <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg bg-parchment-50 text-ink shadow-lg dark:bg-night-800 dark:text-parchment-100">
            {([[Plus, t('maps.zoomIn'), () => zoomAt(1.3, { x: size.w / 2, y: size.h / 2 })], [Minus, t('maps.zoomOut'), () => zoomAt(1 / 1.3, { x: size.w / 2, y: size.h / 2 })], [Maximize, t('maps.builder.fit'), () => setView(fitTo(size))]] as const).map(([I, l, f]) => (
              <button key={l} type="button" className="grid h-11 w-11 place-items-center hover:bg-parchment-200 dark:hover:bg-night-700" onClick={f} aria-label={l} title={l}>
                <I className="h-5 w-5" />
              </button>
            ))}
          </div>
        </div>
      </div>
      {trapEdit && <TrapDialog trap={trapEdit} onClose={() => setTrapEdit(null)} onSave={(m) => (commit({ ...hist.now, traps: put(hist.now.traps, m) }), setTrapEdit(null))} onDelete={() => (commit(dropMark(hist.now, trapEdit.id)), setTrapEdit(null))} />}
      {noteEdit && <NoteDialog note={noteEdit} editing onClose={() => setNoteEdit(null)} onSave={(m) => (commit({ ...hist.now, notes: put(hist.now.notes, m) }), setNoteEdit(null))} onDelete={() => (commit(dropMark(hist.now, noteEdit.id)), setNoteEdit(null))} />}
      {letterEdit && <PlaceLetterDialog storyId={storyId} mark={letterEdit} onClose={() => setLetterEdit(null)} onSave={(letterId) => (commit({ ...hist.now, letters: put(hist.now.letters, { ...letterEdit, letterId }) }), setLetterEdit(null))} onRemove={() => (commit(dropMark(hist.now, letterEdit.id)), setLetterEdit(null))} />}
      {linked && (
        <LinkDialog
          map={{ id: mapId, name, links: linkedTo ? [linkedTo] : [] }}
          maps={maps}
          link={{ id: linked.id, x: linked.x, y: linked.y, label: linkedTo?.label ?? '', targetMapId: linkedTo?.targetMapId ?? '', tx: linkedTo?.tx ?? 0.5, ty: linkedTo?.ty ?? 0.5 }}
          wantsBack={linkedTo ? !!linkedTo.back : undefined}
          hasBack={hasBack}
          onClose={() => setLinkFor(null)}
          onSave={({ targetMapId, tx, ty, label }, back) => (commit(setLink(hist.now, linked.id, { targetMapId, tx, ty, label: label.trim(), ...(back && { back }) })), setLinkFor(null))}
          onDelete={() => (commit(setLink(hist.now, linked.id, null)), setLinkFor(null))}
        />
      )}
      {wayEdit && (
        <LinkDialog
          map={{ id: mapId, name, links: hist.now.ways ?? [] }}
          maps={maps}
          link={wayEdit}
          wantsBack={wayEdit.targetMapId ? !!wayEdit.back : undefined}
          hasBack={hasBack}
          onClose={() => setWayEdit(null)}
          onSave={({ targetMapId, tx, ty, label }, back) => (commit({ ...hist.now, ways: put(hist.now.ways, { id: wayEdit.id, x: wayEdit.x, y: wayEdit.y, targetMapId, tx, ty, label: label.trim(), ...(back && { back }) }) }), setWayEdit(null))}
          onDelete={() => (commit(dropMark(hist.now, wayEdit.id)), setWayEdit(null))}
        />
      )}
      {lootOpen && chest && <LootDialog storyId={storyId} loot={chest} onClose={() => setLootOpen(false)} onSave={(l) => (commit(setLoot(hist.now, l)), setLootOpen(false))} />}
      {keysOpen && <KeysDialog storyId={storyId} onClose={() => setKeysOpen(false)} />}
      {resizing && <ResizeDialog plan={hist.now} onClose={() => setResizing(false)} onApply={(p) => (commit(p), setSel(null), setArea(null), setResizing(false))} />}
      {done && <DoneDialog plan={hist.now} name={name} saving={saving} onSave={() => void save(true)} onClose={() => !saving && setDone(false)} />}
      {leave && (
        <Modal open title={t('maps.builder.leaveTitle')} onClose={() => !saving && setLeave(false)} size="max-w-md">
          <p>{t('maps.builder.leaveText')}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary mr-auto min-h-11 text-red-800 dark:text-red-300" disabled={saving} onClick={discard}>
              {t('maps.builder.discard')}
            </button>
            <button type="button" className="btn-secondary min-h-11" disabled={saving} onClick={() => setLeave(false)}>
              {t('maps.builder.backToBuild')}
            </button>
            <button type="button" className="btn-primary min-h-11" disabled={saving} onClick={() => void save(true)}>
              {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {t('common.save')}
            </button>
          </div>
        </Modal>
      )}
    </div>
    {object && <ObjectBuilder initial={object.def} onClose={() => setObject(null)} onSave={saveObject} onDelete={object.id && library.some((o) => o.id === object.id) ? deleteObject : undefined} />}
    </>,
    document.body,
  );
}

const put = <T extends { id: string }>(l: T[] = [], m: T): T[] => (l.some((x) => x.id === m.id) ? l.map((x) => (x.id === m.id ? m : x)) : [...l, m]);
const rectOf = (a: Pt, b: Pt) => ({ i: Math.min(a.x, b.x), j: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 });

/** Stelle für Tür oder Fenster: eine schräge Mauer in Reichweite, sonst die nächste Feldkante */
function restyleAt(p: MapPlan, q: Pt, style: WallStyle): MapPlan {
  const bend = arcNear(p, q, 0.35);
  if (bend) return setEdges(p, arcEdges(bend), 'wall', style);
  const w = wallSpot(p, q);
  if (w?.line) return { ...p, lines: p.lines.map((l) => (l === w.line ? { ...l, style } : l)) };
  if (!w?.key || !p.edges[w.key]) return p;
  const o = openingAt(p, w.key);
  return setEdges(p, o ? openingKeys(o) : [w.key], p.edges[w.key], style);
}
/** nächste Tür in Reichweite, am Handy mindestens eine Fingerbreite */
function doorNear(p: MapPlan, q: Pt, k: number) {
  const near = planDoors(p).map((d) => ({ ...d, far: targetDistance(d, q) })).sort((a, b) => a.far - b.far)[0];
  return near && near.far <= Math.max(0.6, 22 / k) ? near : null;
}
function wallSpot(p: MapPlan, q: Pt): WallSpot | null {
  const slant = lineNear(p, q.x, q.y, 0.35);
  const straight = edgeNear(p, q.x, q.y, 0.2, true);
  if (slant && !straight && lineLength(slant.line) > 1.3) return { line: slant.line, at: slant.at };
  const key = edgeNear(p, q.x, q.y);
  return key ? { key, at: 0 } : null;
}

function DoneDialog({ plan, name, saving, onSave, onClose }: { plan: MapPlan; name: string; saving: boolean; onSave: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useMemo(() => derivePlan(plan), [plan]);
  const doors = (secret: boolean) => d.walls.filter((w) => w.kind === 'door' && !w.gate && w.secret === secret).length;
  const rows = ([
    ['doors', doors(false)],
    ['gates', d.walls.filter((w) => w.gate).length],
    ['secrets', doors(true)],
    ['locked', plan.locked?.length ?? 0],
    ['windows', d.walls.filter((w) => w.kind === 'window').length],
    ['lights', d.lights.length],
    ['terrain', d.hardCells],
    ['levels', new Set(plan.heights.replace(/0/g, '')).size],
    ['ramps', Object.keys(plan.ramps).length],
    ['levers', planLevers(plan).length],
    ['loot', planContainers(plan).filter((b) => plan.loot?.some((l) => l.id === b.id && !containerEmpty(l))).length],
    ['boards', planBoards(plan).length],
    ['links', (splitMarks(plan).links?.length ?? 0) + (plan.ways?.length ?? 0)],
    ['traps', plan.traps?.length ?? 0],
    ['notes', plan.notes?.length ?? 0],
    ['letters', plan.letters?.length ?? 0],
    ['starts', plan.starts?.length ?? 0],
    ['foes', plan.foes?.length ?? 0],
  ] as const).filter(([, n]) => n > 0);
  return (
    <Modal open title={name} onClose={onClose} size="max-w-lg">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-lg">
          <Swatch w={440} h={Math.round((440 * plan.rows) / plan.cols)} draw={(c) => { renderPlan(plan, c.width / plan.cols, c); c.style.width = '100%'; c.style.height = 'auto'; }} />
        </div>
        <p className="text-sm">{t('maps.builder.doneText')}</p>
        {rows.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 font-semibold">
            {rows.map(([k, count]) => (
              <li key={k}>{t(`maps.builder.count.${k}`, { count })}</li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-11" disabled={saving} onClick={onClose}>
            {t('maps.builder.backToBuild')}
          </button>
          <button type="button" className="btn-primary min-h-11" disabled={saving} onClick={onSave}>
            {saving ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
