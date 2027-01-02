import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DisplayPanelDialog, ShowOnDisplayButton } from '../components/display/DisplayControls';
import { DropdownMenu, MENU_ITEM } from '../components/DropdownMenu';
import { LootDialog } from '../components/party/LootDialog';
import { SaveRequestDialog, SaveRequestPanel } from '../components/combat/SaveRequest';
import { GroupRollDialog } from '../components/rolls/RollRequest';
import { RollOrEnter, ownMonsterRolls, setOwnMonsterRolls } from '../components/rolls/OwnRoll';
import { RandomEncounterDialog } from '../components/combat/RandomEncounter';
import { CombatEventBox, CombatEventsDialog, CombatEventStrip } from '../components/combat/CombatEvents';
import { EncounterTemplatesDialog } from '../components/combat/EncounterTemplates';
import { useStoredFlag } from '../hooks/useStoredFlag';
import { CalendarClock, Send, Users, ArrowDownAZ, ArrowDownWideNarrow, ArrowLeft, BookMarked, BookCopy, ChevronLeft, Award, ChevronRight, Dices, Flag, Coins, Gauge, Handshake, Keyboard, Map as MapIcon, Pencil, Play, Plus, RotateCcw, Settings2, ShieldAlert, Skull, Trash2, Tv, Undo2, UserPlus, VenetianMask, X } from 'lucide-react';
import {
  compareByInitiative,
  gridOf,
  templateCells,
  tokenCells,
  compareByName,
  monsterInitiativeBonus,
  encounterDifficulty,
  crToXp,
  type EncounterRating,
  type CharacterSummaryDto,
  type CombatantDto,
  type CombatantUpdate,
  type EncounterDto,
  type MonsterTemplateDto,
  type CombatNotice,
  type StoryMapDto,
} from '@zauberbuch/shared';
import { PartyLevelUpDialog } from '../components/sheet/PartyLevelUp';
import { useLiveEvent, useLiveEventRaw } from '../hooks/useLiveEvents';
import { CombatLog, undoText } from '../components/combat/CombatLog';
import { HotkeyBuffer, HotkeyHelp, useCombatHotkeys } from '../components/combat/CombatHotkeys';
import { splitRolls, parseRollHref, rollMonster } from '../lib/monsterRolls';
import { RollResults, type RollCard, type RollTarget } from '../components/combat/RollResults';
import { useActiveStory } from '../hooks/useActiveStory';
import { useFollowStory } from '../hooks/useFollowStory';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { refreshCombatActive } from '../hooks/useCombatActive';
import { Alert, PageSpinner, Spinner } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { TurnPlanBox } from '../components/combat/TurnPlan';
import { CombatantCard } from '../components/combat/CombatantCard';
import { CombatRow } from '../components/combat/CombatRow';
import { MapViewer, type TokenCombatInfo } from '../components/maps/MapViewer';
import { HazardBox } from '../components/maps/HazardBox';
import { ClockStrip } from '../components/clocks/ClockStrip';
import { useCombatNotices } from '../components/combat/useCombatNotices';
import { useStoryNpcs } from '../components/npcs/useStoryNpcs';
import { StatBlock } from '../components/bestiary/StatBlock';
import { DamageInput, checkDamage, type DamageState } from '../components/DamageInput';

/** Sicherheitsnetz; normalerweise kommen Änderungen sofort per Live-Ereignis */
const POLL_MS = 30_000;
/** D&D 5e: 1 Runde = 6 Sekunden (10 Runden = 1 Minute) */
const SECONDS_PER_ROUND = 6;

/** Kampfzeit als „m:ss“, ab einer Stunde „h:mm:ss“ */
function formatCombatTime(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const sec = String(totalSeconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
const SORT_KEY = 'zauberbuch.combat.sort';
type SortMode = 'initiative' | 'alpha';

function storedSort(): SortMode {
  try {
    return localStorage.getItem(SORT_KEY) === 'alpha' ? 'alpha' : 'initiative';
  } catch {
    return 'initiative';
  }
}

export function EncounterPage() {
  const { id = '', storyId: hubStory } = useParams();
  // im DM-Bereich geöffnet: Liste und Rückwege bleiben dort
  const listPath = hubStory ? `/dm/${hubStory}/combat` : '/combat';
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [enc, setEnc] = useState<EncounterDto | null>(null);
  useFollowStory(enc?.storyId);
  const { stories: myStories } = useActiveStory();
  const location = useLocation();
  const [error, setError] = useState<unknown>(null);
  const [sort, setSort] = useState<SortMode>(storedSort);
  const [dialog, setDialog] = useState<'players' | 'monster' | 'ally' | 'rename' | 'xp' | 'loot' | 'display' | 'save' | 'group' | 'random' | 'templates' | 'events' | null>(null);
  /** Mitlaufende Zug-Leiste: erscheint, sobald Runde/Zug oben aus dem Bild gescrollt sind */
  const roundBox = useRef<HTMLDivElement>(null);
  /** im laufenden Kampf hat der DM einen anderen Kopf, dann neu beobachten */
  const inTurns = !!enc?.canManage && !enc.ended && !!enc.turnCombatantId;
  const [stuck, setStuck] = useState(false);
  const [headerH, setHeaderH] = useState(0);
  useEffect(() => {
    const el = roundBox.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let io: IntersectionObserver | undefined;
    // neu messen beim Drehen des Handys: die Statusleiste zählt nur im Hochformat zur Kopfzeile
    const measure = () => {
      const h = (document.querySelector('header') as HTMLElement | null)?.offsetHeight ?? 0;
      setHeaderH(h);
      io?.disconnect();
      io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < h), { rootMargin: `-${h}px 0px 0px 0px` });
      io.observe(el);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      io?.disconnect();
    };
  }, [!enc, inTurns]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Hinweis nach „Kampf beenden“: Beute und EP nicht vergessen */
  const [wrapUp, setWrapUp] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'encounter' } | { kind: 'place' } | { kind: 'combatant'; c: CombatantDto } | null>(null);
  // Werteblock einer Vorlage aus der DM-Datenbank (nur DM)
  const [card, setCard] = useState<{ name: string; template: MonsterTemplateDto | null; error: unknown } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) =>
      api
        .encounter(id, signal)
        .then((r) => (setEnc(r.encounter), setError(null)))
        .catch((err) => (err as Error).name !== 'AbortError' && setError(err)),
    [id],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  // Live-Aktualisierung (LP aus Charakterbögen, Zugwechsel des DM)
  useEffect(() => {
    const tick = () => document.visibilityState === 'visible' && void load();
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [load]);

  useLiveEvent((e) => e.type === 'combat' && e.storyId === enc?.storyId, () => document.visibilityState === 'visible' && void load());

  const changeSort = (m: SortMode) => {
    setSort(m);
    try {
      localStorage.setItem(SORT_KEY, m);
    } catch {
      /* egal */
    }
  };

  // Monsterwürfe: verdeckt (nur DM) oder offen; Umschalt = Vorteil, Alt = Nachteil, Strg/⌘ beim Schaden = kritisch
  const [rollsPublic, setRollsPublic] = useState(() => {
    try {
      return localStorage.getItem('zb-monster-rolls-public') === '1';
    } catch {
      return false;
    }
  });
  const [rollResults, setRollResults] = useState<RollCard[]>([]);
  /** gewähltes Ziel (Karte, Kampfkarte, Pfeiltasten) für Treffer gegen RK und „Schaden anwenden“ */
  const rollTargetRef = useRef<RollTarget>(null);
  /** der DM würfelt selbst: Würfe warten, bis er das Ergebnis einträgt */
  const [ownRolls, setOwnRolls] = useState(ownMonsterRolls);
  const [asked, setAsked] = useState<{ id: string; monster: string; label: string; attack: boolean; finish: (own?: number) => Promise<void> }[]>([]);
  const monsterRoll = (monster: string) => async (href: string, label: string, e: React.MouseEvent) => {
    const mode = e.shiftKey ? 'advantage' : e.altKey ? 'disadvantage' : 'normal';
    const roll = parseRollHref(href, e.ctrlKey || e.metaKey);
    if (!roll || !enc) return;
    const target = rollTargetRef.current;
    const kind = roll.kind === 'atk' ? `${t('monsterRoll.attack')}${mode !== 'normal' ? `, ${t(`cast.modes.${mode}`)}` : ''}` : `${t('monsterRoll.damage')}${e.ctrlKey || e.metaKey ? `, ${t('monsterRoll.crit')}` : ''}`;
    const kindLabel = label ? `${label} (${kind})` : kind;
    const finish = async (own?: number) => {
      try {
        const r = await rollMonster(enc.storyId, roll, mode, kindLabel, monster, rollsPublic ? 'public' : 'dm', own);
        setRollResults((list) => [{ id: `${Date.now()}-${Math.random()}`, monster, label: kindLabel, result: r, attack: roll.kind === 'atk', public: rollsPublic, target }, ...list].slice(0, 6));
      } catch (err) {
        toast.error(errorMessage(t, err));
      }
    };
    if (ownRolls) setAsked((list) => [...list, { id: `${Date.now()}-${Math.random()}`, monster, label: `${kindLabel}: ${Object.entries(roll.pool).map(([d, n]) => `${n}${t('dice.prefix')}${d}`).join(' + ')}${roll.modifier ? ` ${roll.modifier > 0 ? '+' : '−'} ${Math.abs(roll.modifier)}` : ''}`, attack: roll.kind === 'atk', finish }]);
    else await finish();
  };

  const sorted = useMemo(() => (enc ? [...enc.combatants].sort(sort === 'alpha' ? compareByName : compareByInitiative) : []), [enc, sort]);

  /** laufender Kampf aus Sicht des DM: wer am Zug ist steht oben, alle anderen als schmale Zeilen */
  const running = enc?.canManage && !enc.ended ? (enc.combatants.find((c) => c.id === enc.turnCombatantId) ?? null) : null;
  /** Zeilen des DM: alle außer dem am Zug, ab dem Nächsten in der Reihenfolge (oder alphabetisch), besiegte Monster zuletzt */
  const others = useMemo(() => {
    if (!running) return sorted;
    const at = sorted.indexOf(running);
    const list = sort === 'alpha' ? sorted.filter((c) => c !== running) : [...sorted.slice(at + 1), ...sorted.slice(0, at)];
    const defeated = (c: CombatantDto) => c.kind !== 'character' && c.status === 'down';
    return [...list.filter((c) => !defeated(c)), ...list.filter(defeated)];
  }, [running, sorted, sort]);
  /** aufgeklappte Zeilen */
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const toggleRow = (id: string, open: boolean) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  // Zugwechsel: ist die Karte oben aus dem Bild gescrollt, wieder zu ihr zurück
  const activeBox = useRef<HTMLDivElement>(null);
  const lastTurn = useRef<string | null>(null);
  useEffect(() => {
    const id = running?.id ?? null;
    const changed = !!lastTurn.current && !!id && lastTurn.current !== id;
    lastTurn.current = id;
    const el = activeBox.current;
    if (changed && el && el.getBoundingClientRect().top < headerH) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.id]);

  const showNotices = useCombatNotices();

  /** Aktion ausführen und die zurückgelieferte Ansicht übernehmen */
  const act = async (fn: () => Promise<{ encounter: EncounterDto; notices?: CombatNotice[] }>) => {
    try {
      const r = await fn();
      setEnc(r.encounter);
      showNotices(r.notices);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  const [undoing, setUndoing] = useState(false);
  /** letzte Aktion zurücknehmen; war inzwischen etwas anderes die letzte, nur neu laden */
  const undoLast = async () => {
    const u = enc?.undo;
    if (!u || undoing) return;
    setUndoing(true);
    try {
      setEnc((await api.undoCombat(enc.id, u.id)).encounter);
      refreshCombatActive();
      toast.success(t('undo.done', { what: undoText(t, u) }));
    } catch (err) {
      toast.error(errorMessage(t, err));
      void load();
    } finally {
      setUndoing(false);
    }
  };

  // Verknüpfte Karte (Figuren der Teilnehmer, Zug und TP auf der Karte)
  const [linkedMap, setLinkedMap] = useState<StoryMapDto | null>(null);
  const [storyMaps, setStoryMaps] = useState<StoryMapDto[]>([]);
  const [mapState, setMapState] = useState<'none' | 'loading' | 'hidden' | 'ok'>('none');
  const [view, setView] = useState<'split' | 'map' | 'cards'>(() => {
    try {
      const v = localStorage.getItem('zb-combat-view');
      return v === 'map' || v === 'cards' ? v : 'split';
    } catch {
      return 'split';
    }
  });
  const changeView = (v: 'split' | 'map' | 'cards') => {
    setView(v);
    try {
      localStorage.setItem('zb-combat-view', v);
    } catch {
      /* egal */
    }
  };
  const loadMap = useCallback(() => {
    if (!enc) return;
    api.maps(enc.storyId).then(
      (r) => {
        setStoryMaps(r.maps);
        const m = enc.mapId ? r.maps.find((x) => x.id === enc.mapId) : undefined;
        setLinkedMap(m ?? null);
        setMapState(!enc.mapId ? 'none' : m ? 'ok' : 'hidden');
      },
      () => setMapState(enc.mapId ? 'hidden' : 'none'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enc?.storyId, enc?.mapId]);
  useEffect(loadMap, [loadMap]);
  useLiveEvent((e) => e.type === 'maps' && !!enc && e.storyId === enc.storyId, loadMap);
  /** Teilnehmer in den geteilten Schablonen der Kampfkarte (für „Rettungswurf anfordern“) */
  const templateHits = useMemo(() => {
    if (!linkedMap?.templates.length) return [];
    const g = gridOf(linkedMap);
    const cells = new Set<number>();
    for (const tp of linkedMap.templates) templateCells(g, tp.shape, { x: tp.ox, y: tp.oy }, { x: tp.tx, y: tp.ty }, tp.size).forEach((i) => cells.add(i));
    return linkedMap.tokens.filter((tk) => tk.combatantId && tokenCells(g, tk).some((i) => cells.has(i))).map((tk) => tk.combatantId!);
  }, [linkedMap]);
  const combatInfo = useMemo(() => {
    const out: Record<string, TokenCombatInfo> = {};
    for (const c of enc?.combatants ?? []) out[c.id] = { active: c.id === enc?.turnCombatantId, status: c.status, hpPct: c.hpCurrent !== null && c.hpMax ? Math.max(0, Math.min(100, Math.round((c.hpCurrent / c.hpMax) * 100))) : null, conditions: c.conditions.map((x) => t(`combat.conditions.${x}`)), conditionKeys: c.conditions, speed: c.speed, moved: c.turnState.moved };
    return out;
  }, [enc, t]);

  // Tastenkürzel (DM): Leertaste = nächster Zug, Zahl + Enter/− = Schaden, Zahl + + = Heilung, Pfeile = Ziel wählen
  const [targetId, setTargetId] = useState<string | null>(null);
  const targetC = targetId ? enc?.combatants.find((c) => c.id === targetId) : undefined;
  const rollTarget: RollTarget = targetC ? { id: targetC.id, name: targetC.name, ac: targetC.ac ? Number(/\d+/.exec(targetC.ac)?.[0] ?? NaN) || null : null } : null;
  rollTargetRef.current = rollTarget;
  /** Monster-Taktik (X7): Hinweis, wenn das Monster am Zug ist oder auf halbe LP fällt */
  const halfSeen = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!enc || !enc.canManage) return;
    const cur = enc.combatants.find((c) => c.id === enc.turnCombatantId);
    if (cur?.tactics && cur.kind !== 'character') toast.show(t('tactics.turn', { name: cur.name, tactics: cur.tactics }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enc?.turnCombatantId]);
  useEffect(() => {
    if (!enc || !enc.canManage) return;
    for (const c of enc.combatants) {
      if (!c.tactics || !c.hpMax || c.hpCurrent === null) continue;
      const half = c.hpCurrent > 0 && c.hpCurrent <= c.hpMax / 2;
      if (half && !halfSeen.current.has(c.id)) toast.error(t('tactics.half', { name: c.name, tactics: c.tactics }));
      if (half) halfSeen.current.add(c.id);
      else halfSeen.current.delete(c.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enc]);
  /** Gelegenheitsangriff (X6): Gegner, deren Reichweite gerade verlassen wurde */
  const [opportunity, setOpportunity] = useState<{ moverId: string | null; mover: string; attackers: { id: string; name: string; kind: string; href: string | null; dmgHref: string | null }[] } | null>(null);
  useLiveEventRaw((e) => {
    if (e.type !== 'opportunity' || !enc || !enc.canManage || !linkedMap || e.mapId !== linkedMap.id) return;
    const byToken = (id: string) => linkedMap.tokens.find((tk) => tk.id === id)?.combatantId ?? null;
    const attackers = e.attackers.flatMap((a) => {
      const c = enc.combatants.find((x) => x.id === byToken(a.tokenId));
      if (!c) return [];
      const parts = splitRolls(c.attack ?? '').filter((p): p is { label: string; href: string } => typeof p !== 'string');
      return [{ id: c.id, name: c.name, kind: c.kind, href: parts.find((p) => p.href.startsWith('#roll:atk'))?.href ?? null, dmgHref: parts.find((p) => p.href.startsWith('#roll:dmg'))?.href ?? null }];
    });
    if (attackers.length) setOpportunity({ moverId: byToken(e.tokenId), mover: e.mover, attackers });
  });
  const opportunityAttack = async (a: { id: string; name: string; href: string | null; dmgHref: string | null }) => {
    if (!enc || !opportunity) return;
    const mover = enc.combatants.find((c) => c.id === opportunity.moverId);
    if (mover) rollTargetRef.current = { id: mover.id, name: mover.name, ac: mover.ac ? Number(/\d+/.exec(mover.ac)?.[0] ?? NaN) || null : null };
    const fake = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false } as React.MouseEvent;
    if (a.href) await monsterRoll(a.name)(a.href, t('opportunity.label'), fake);
    if (a.dmgHref) await monsterRoll(a.name)(a.dmgHref, t('opportunity.label'), fake);
    await act(() => api.turnState(a.id, { reaction: true }));
    setOpportunity((o) => (o ? { ...o, attackers: o.attackers.filter((x) => x.id !== a.id) } : o));
  };
  const [condSignal, setCondSignal] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => setTargetId(null), [enc?.turnCombatantId]);
  const hkTarget = (targetId && enc?.combatants.find((c) => c.id === targetId)) || enc?.combatants.find((c) => c.id === enc.turnCombatantId) || null;
  const hkCurrent = hkTarget;
  const hotkeys = useCombatHotkeys({
    enabled: !!enc?.canManage && !enc.ended && enc.combatants.length > 0,
    target: hkTarget?.name ?? null,
    onMoveTarget: (dir) => {
      const list = running ? [running, ...others] : sorted;
      if (!list.length) return;
      const idx = hkTarget ? list.findIndex((c) => c.id === hkTarget.id) : -1;
      const next = list[(idx + dir + list.length) % list.length];
      setTargetId(next.id);
    },
    onResetTarget: () => setTargetId(null),
    onConcentration: () => {
      if (!hkTarget) return;
      const has = hkTarget.conditionDetails.some((d) => d.condition === 'concentrating');
      const conditions = has ? hkTarget.conditionDetails.filter((d) => d.condition !== 'concentrating') : [...hkTarget.conditionDetails, { condition: 'concentrating' as const, rounds: null, note: '' }];
      toast.show(t(has ? 'hotkeys.concentrationOff' : 'hotkeys.concentrationOn', { name: hkTarget.name }));
      void act(() => api.updateCombatant(hkTarget.id, { conditions }));
    },
    onConditions: () => {
      if (!hkTarget) return;
      toggleRow(hkTarget.id, true);
      setCondSignal((s) => ({ id: hkTarget.id, n: (s?.n ?? 0) + 1 }));
    },
    onUndo: () => void undoLast(),
    onNext: () => enc && void act(() => api.encounterTurn(enc.id, 1)),
    onPrev: () => enc && hkCurrent && void act(() => api.encounterTurn(enc.id, -1)),
    onHp: (delta) => {
      if (!hkCurrent) return;
      toast.show(t(delta < 0 ? 'hotkeys.damageDone' : 'hotkeys.healDone', { name: hkCurrent.name, amount: Math.abs(delta) }));
      void act(() => api.combatantHp(hkCurrent.id, delta));
    },
  });

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!enc) return <PageSpinner />;
  // geleitete Geschichte: im DM-Bereich öffnen (Verweise auf /combat/… gelten weiter)
  if (!hubStory && myStories?.some((x) => x.id === enc.storyId && x.role === 'dm')) return <Navigate to={`/dm/${enc.storyId}/combat/${enc.id}`} state={location.state} replace />;

  const manage = enc.canManage;
  const current = enc.combatants.find((c) => c.id === enc.turnCombatantId) ?? null;
  const missingInitiative = enc.combatants.filter((c) => c.initiative === null).length;
  const pcsMissing = enc.combatants.filter((c) => (c.kind === 'character' || c.companion) && c.initiative === null).length;
  const requestInitiative = () => act(() => api.initiativeRequest(enc.id)).then(() => toast.success(t('initiativeRequest.sent', { count: pcsMissing })));
  const npcs = enc.combatants.filter((c) => c.kind !== 'character' && !c.companion);
  const npcsMissing = npcs.filter((c) => c.initiative === null).length;

  const hiddenCount = npcs.filter((c) => c.hidden).length;
  const place = () => act(() => api.placeOnStarts(enc.id).then((r) => (toast.success(t('combatMap.placed')), r)));

  const toggleEnded = async () => {
    const ending = !enc.ended;
    await act(() => api.updateEncounter(enc.id, { ended: ending }));
    refreshCombatActive();
    setWrapUp(ending);
  };

  const removeConfirmed = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'place') {
        await place();
        return setConfirm(null);
      }
      if (confirm.kind === 'encounter') {
        await api.deleteEncounter(enc.id);
        refreshCombatActive();
        navigate(listPath);
        return;
      }
      setEnc((await api.removeCombatant(confirm.c.id)).encounter);
      setConfirm(null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const rowsTitle = t(!running ? 'combat.row.all' : sort === 'alpha' ? 'combat.row.others' : 'combat.row.next');
  const fullCard = (c: CombatantDto, onCollapse?: () => void) => (
    <CombatantCard
      key={c.id}
      onCollapse={onCollapse}
      c={c}
      active={c.id === enc.turnCombatantId}
      targeted={manage && !!targetId && c.id === targetId}
      onDeathSave={(input) => act(() => api.deathSave(c.id, input))}
      openConditions={condSignal?.id === c.id ? condSignal.n : 0}
      manage={manage}
      onUpdate={(data: CombatantUpdate) => act(() => api.updateCombatant(c.id, data))}
      onHp={(delta) => act(() => api.combatantHp(c.id, delta))}
      onTrack={c.canTrack ? (input) => void act(() => api.turnState(c.id, input)) : undefined}
      planBox={!enc.ended && (c.canPlan || c.plan) ? <TurnPlanBox enc={enc} c={c} onChange={setEnc} /> : undefined}
      onRemove={() => setConfirm({ kind: 'combatant', c })}
      storyId={enc.storyId}
      onCompanion={enc.ended ? undefined : (rid, joined) => void act(() => api.combatCompanion(c.id, rid, joined))}
      onRoll={manage && c.kind !== 'character' ? monsterRoll(c.name) : undefined}
      onInspire={
        manage && c.kind === 'character' && c.characterId
          ? async (value) => {
              const reason = value ? window.prompt(t('inspiration.reasonPrompt')) : '';
              if (reason === null) return;
              try {
                await api.setInspiration(c.characterId!, value, reason.trim());
                toast.success(t(value ? 'inspiration.granted' : 'inspiration.removed'));
              } catch (err) {
                toast.error(errorMessage(t, err));
              }
            }
          : undefined
      }
      onOpenCard={
        manage && c.templateId
          ? () => {
              setCard({ name: c.name, template: null, error: null });
              api
                .monsterTemplate(enc.storyId, c.templateId!)
                .then((r) => setCard((x) => (x ? { ...x, template: r.template } : x)))
                .catch((error) => setCard((x) => (x ? { ...x, error } : x)));
            }
          : undefined
      }
    />
  );

  return (
    <div className={running ? 'space-y-4' : 'space-y-5'}>
      {!running && (
        <div className="flex flex-wrap items-center gap-3">
          <Link to={listPath} className="btn-ghost mr-auto !px-2">
            <ArrowLeft className="h-4 w-4" />
            {t('combat.backToList')}
          </Link>
        </div>
      )}
      {/* der DM hat die Leiste schon über dem Kampf */}
      {!manage && <ClockStrip storyId={enc.storyId} />}

      {stuck &&
        createPortal(
        // direkt am <body>, sonst verschiebt ein Eltern-Element mit Transformation die feste Position (Spalt unter dem Kopf)
        <div className={`turn-bar-in fixed inset-x-0 z-[39] ${running ? 'hidden md:block' : ''} border-b border-parchment-400/60 bg-parchment-100/90 shadow-sm backdrop-blur dark:border-night-700 dark:bg-night-900/90`} style={{ top: headerH }} data-screen-edge="top" data-testid="turn-bar">
          <div className="mx-auto flex max-w-[2200px] flex-wrap items-center gap-x-4 gap-y-1 py-1.5 pl-[calc(1rem+var(--sal))] pr-[calc(1rem+var(--sar))] text-sm">
            <span className="hidden truncate font-display font-bold sm:inline">{enc.name}</span>
            <span className="inline-flex items-center gap-2 rounded-full border border-parchment-400/70 bg-parchment-50/80 px-3 py-0.5 dark:border-night-700 dark:bg-night-800/80">
              <span>
                {t('combat.round')} <strong className="tabular-nums">{enc.round}</strong>
              </span>
              <span className="h-3 border-l border-parchment-400 dark:border-night-700" />
              <span className="tabular-nums">{formatCombatTime(enc.round * SECONDS_PER_ROUND)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
              {t('combat.currentTurn')}: <strong>{current?.name ?? '—'}</strong>
            </span>
            {manage && (
              <div className="ml-auto flex gap-2">
                {enc.undo && (
                  <button type="button" className="btn-ghost !px-2 !py-1" onClick={() => void undoLast()} disabled={undoing} aria-label={t('undo.button')} title={t('undo.title', { what: undoText(t, enc.undo) })}>
                    <Undo2 className="h-4 w-4" />
                  </button>
                )}
                <button type="button" className="btn-secondary !py-1" onClick={() => act(() => api.encounterTurn(enc.id, -1))} disabled={!current} aria-label={t('combat.prevTurn')}>
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('combat.prevTurn')}</span>
                </button>
                <button type="button" className="btn-primary !py-1" onClick={() => act(() => api.encounterTurn(enc.id, 1))} disabled={enc.combatants.length === 0}>
                  {current ? t('combat.nextTurn') : t('combat.startTurns')}
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      {!running && (
        <>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <h1 className="flex items-center gap-2 break-words text-3xl font-bold">
                {enc.name}
                {manage && (
                  <button type="button" className="btn-icon" onClick={() => setDialog('rename')} title={t('combat.rename')} aria-label={t('combat.rename')}>
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
              </h1>
              <p className="text-parchment-700 dark:text-parchment-400">
                {enc.storyName}
                {enc.ended && <span className="badge ml-2 bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{t('combat.endedBadge')}</span>}
              </p>
            </div>
            <div ref={roundBox} className="parchment flex items-center gap-3 px-4 py-2">
              <div className="text-center">
                <p className="sheet-label">{t('combat.round')}</p>
                <p className="font-display text-2xl font-bold tabular-nums">{enc.round}</p>
              </div>
              <div className="border-l border-parchment-300 pl-3 text-center dark:border-night-700" title={t('combat.timeHint')}>
                <p className="sheet-label">{t('combat.time')}</p>
                <p className="font-display text-2xl font-bold tabular-nums">{formatCombatTime(enc.round * SECONDS_PER_ROUND)}</p>
              </div>
              <div className="min-w-[8rem] border-l border-parchment-300 pl-3 dark:border-night-700">
                <p className="sheet-label">{t('combat.currentTurn')}</p>
                <p className="font-display font-bold">{current?.name ?? '—'}</p>
              </div>
            </div>
          </div>

          <p className="-mt-2 hidden text-right text-xs text-parchment-700 sm:block dark:text-parchment-400">{t('combat.timeScale', { time: formatCombatTime(enc.round * SECONDS_PER_ROUND), round: enc.round })}</p>
        </>
      )}

      {manage && (
        <div className={`flex flex-wrap items-center gap-2 ${running ? '[&_.btn-primary]:!px-3 [&_.btn-primary]:!py-1.5 [&_.btn-secondary]:!px-3 [&_.btn-secondary]:!py-1.5' : ''}`} data-testid="combat-toolbar">
          {running && (
            <div ref={roundBox} className="flex w-full min-w-0 items-center gap-2 lg:w-auto lg:max-w-[23rem]">
              <Link to={listPath} className="btn-icon shrink-0" title={t('combat.backToList')} aria-label={t('combat.backToList')}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <h1 className="min-w-0 truncate text-xl font-bold" title={enc.name}>
                {enc.name}
              </h1>
              <span className="badge ml-auto shrink-0 whitespace-nowrap bg-parchment-200 text-sm tabular-nums text-parchment-900 lg:ml-0 dark:bg-night-700 dark:text-parchment-200" title={t('combat.timeHint')}>
                {t('combat.round')} {enc.round} · {formatCombatTime(enc.round * SECONDS_PER_ROUND)}
              </span>
            </div>
          )}
          {/* im laufenden Kampf stehen Zugwechsel und Rückgängig am Handy in der Leiste unten */}
          {current ? (
            <>
              <button type="button" className={`btn-secondary ${running ? 'hidden md:inline-flex' : ''}`} onClick={() => act(() => api.encounterTurn(enc.id, -1))} disabled={enc.combatants.length === 0}>
                <ChevronLeft className="h-4 w-4" />
                {t('combat.prevTurn')}
              </button>
              <button type="button" className={`btn-primary ${running ? 'hidden md:inline-flex' : ''}`} onClick={() => act(() => api.encounterTurn(enc.id, 1))} disabled={enc.combatants.length === 0}>
                {t('combat.nextTurn')}
                <ChevronRight className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={() => act(() => api.encounterTurn(enc.id, 1))} disabled={enc.combatants.length === 0}>
              <Play className="h-4 w-4" />
              {t('combat.startTurns')}
            </button>
          )}
          {enc.undo && (
            <button type="button" className={`btn-secondary max-w-full ${running ? 'hidden md:inline-flex' : ''}`} onClick={() => void undoLast()} disabled={undoing} title={t('undo.title', { what: undoText(t, enc.undo) })} data-testid="undo">
              <Undo2 className="h-4 w-4 shrink-0" />
              <span className={running ? 'sr-only 2xl:not-sr-only' : 'shrink-0'}>{t('undo.button')}</span>
              {!running && <span className="hidden max-w-[16rem] truncate text-xs font-normal opacity-80 md:inline">{undoText(t, enc.undo)}</span>}
            </button>
          )}
          <DropdownMenu label={t('combat.menuRound')} icon={<RotateCcw className="h-4 w-4" />} labelClass="hidden sm:inline" buttonClass="btn-secondary" align="left">
            {(close) => (
              <>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('events'))}>
                  <CalendarClock className="h-4 w-4" />
                  {enc.events.length ? t('combatEvents.buttonCount', { count: enc.events.length }) : t('combatEvents.button')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), void act(() => api.updateEncounter(enc.id, { round: 1, turnCombatantId: null })))}>
                  <RotateCcw className="h-4 w-4" />
                  {t('combat.resetTurns')}
                </button>
                {pcsMissing > 0 && (
                  <button type="button" role="menuitem" className={MENU_ITEM} title={t('initiativeRequest.hint')} onClick={() => (close(), void requestInitiative())}>
                    <Send className="h-4 w-4" />
                    {t('initiativeRequest.button', { count: pcsMissing })}
                  </button>
                )}
                {npcs.length > 0 && (
                  <button type="button" role="menuitem" className={MENU_ITEM} title={t(npcsMissing > 0 ? 'combat.rollInitiativeHint' : 'combat.rerollInitiativeHint')} onClick={() => (close(), void act(() => api.rollInitiative(enc.id, npcsMissing > 0 ? 'missing' : 'all')))}>
                    <Dices className="h-4 w-4" />
                    {npcsMissing > 0 ? t('combat.rollInitiative', { count: npcsMissing }) : t('combat.rerollInitiative')}
                  </button>
                )}
              </>
            )}
          </DropdownMenu>
          <button type="button" className="btn-icon hidden sm:inline-flex" onClick={hotkeys.openHelp} title={t('hotkeys.title')} aria-label={t('hotkeys.title')}>
            <Keyboard className="h-4 w-4" />
          </button>
          <DropdownMenu label={t('combat.menuAdd')} icon={<Plus className="h-4 w-4" />} labelClass="hidden sm:inline" buttonClass="btn-secondary" align="left">
            {(close) => (
              <>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('players'))}>
                  <UserPlus className="h-4 w-4" />
                  {t('combat.addPlayers')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('monster'))}>
                  <Skull className="h-4 w-4" />
                  {t('combat.addMonster')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('random'))}>
                  <Dices className="h-4 w-4" />
                  {t('random.menu')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('templates'))}>
                  <BookCopy className="h-4 w-4" />
                  {t('encTemplates.menu')}
                </button>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('ally'))}>
                  <Handshake className="h-4 w-4" />
                  {t('combat.addAlly')}
                </button>
              </>
            )}
          </DropdownMenu>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {/* mit verknüpfter Karte steckt „Auf Tisch-Anzeige“ im „Zeigen“-Menü der Karte */}
            {!(linkedMap && mapState === 'ok' && view !== 'cards') && <ShowOnDisplayButton storyId={enc.storyId} state={{ kind: 'combat', id: enc.id }} className="btn-secondary" labelClass={running ? 'hidden 2xl:inline' : undefined} />}
            <DropdownMenu label={t('combat.menuCombat')} icon={<Flag className="h-4 w-4" />} labelClass="hidden sm:inline" buttonClass="btn-secondary">
              {(close) => (
                <>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('loot'))}>
                    <Coins className="h-4 w-4" />
                    {t('loot.button')}
                  </button>
                  {enc.combatants.some((c) => c.kind === 'character') && (
                    <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('xp'))}>
                      <Award className="h-4 w-4" />
                      {enc.advancement === 'milestone' ? t('milestone.button') : t('xp.button')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), void toggleEnded())}>
                    <Flag className="h-4 w-4" />
                    {enc.ended ? t('combat.resume') : t('combat.end')}
                  </button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('save'))}>
                    <ShieldAlert className="h-4 w-4" />
                    {t('saves.request')}
                  </button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('group'))}>
                    <Users className="h-4 w-4" />
                    {t('rolls.button')}
                  </button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('display'))}>
                    <Tv className="h-4 w-4" />
                    {t('display.panel')}
                  </button>
                  {running && (
                    <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('rename'))}>
                      <Pencil className="h-4 w-4" />
                      {t('combat.rename')}
                    </button>
                  )}
                  <hr className="my-1 border-parchment-400/50 dark:border-night-700" />
                  <button type="button" role="menuitem" className={`${MENU_ITEM} text-red-700 dark:text-red-400`} onClick={() => (close(), setConfirm({ kind: 'encounter' }))}>
                    <Trash2 className="h-4 w-4" />
                    {t('combat.delete')}
                  </button>
                </>
              )}
            </DropdownMenu>
          </div>
        </div>
      )}

      {manage && wrapUp && enc.ended && (
        <div className="parchment flex flex-wrap items-center gap-2 border-l-4 border-emerald-600 px-4 py-3" role="status">
          <Flag className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
          <p className="flex-1 font-semibold">{t('combat.wrapUp')}</p>
          <button type="button" className="btn-secondary !py-1" onClick={() => setDialog('loot')}>
            <Coins className="h-4 w-4" />
            {t('loot.button')}
          </button>
          {enc.combatants.some((c) => c.kind === 'character') && (
            <button type="button" className="btn-secondary !py-1" onClick={() => setDialog('xp')}>
              <Award className="h-4 w-4" />
              {enc.advancement === 'milestone' ? t('milestone.button') : t('xp.button')}
            </button>
          )}
          <button type="button" className="btn-icon" onClick={() => setWrapUp(false)} aria-label={t('common.close')} title={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {manage && !enc.ended && <CombatEventBox enc={enc} act={act} />}
      {enc.saveRequest && <SaveRequestPanel enc={enc} manage={manage} onEnc={setEnc} />}

      {/* zum Planen: im laufenden Kampf braucht die Karte den Platz */}
      {manage && !running && enc.combatants.length > 0 && <DifficultyPanel combatants={enc.combatants} />}
      {manage && !running && !enc.ended && <CombatEventStrip enc={enc} onOpen={() => setDialog('events')} />}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(manage || enc.mapId) && (
          <>
          <MapIcon className="hidden h-4 w-4 sm:block" />
            {manage ? (
              <label className="flex min-w-0 max-w-full items-center gap-1.5">
                {t('combatMap.map')}
                <select
                  className="input min-w-0 !w-auto max-w-full !py-1"
                  value={enc.mapId ?? ''}
                  onChange={(e) => void act(() => api.updateEncounter(enc.id, { mapId: e.target.value || null }))}
                  aria-label={t('combatMap.map')}
                >
                  <option value="">{t('combatMap.noMap')}</option>
                  {storyMaps.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="font-semibold">{linkedMap?.name ?? t('combatMap.map')}</span>
            )}
            {enc.mapId && mapState === 'ok' && (
              <div role="radiogroup" aria-label={t('combatMap.view')} className="flex overflow-hidden rounded-full border border-parchment-500/60 dark:border-night-700">
                {(['split', 'map', 'cards'] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => changeView(v)} className={`px-3 py-1 ${view === v ? 'bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-ink' : 'hover:bg-parchment-200 dark:hover:bg-night-700'}`}>
                    {t(`combatMap.views.${v}`)}
                  </button>
                ))}
              </div>
            )}
            {manage && enc.mapId && !!linkedMap && (linkedMap.starts.length > 0 || linkedMap.foes.some((f) => enc.combatants.some((c) => c.id === f.combatantId))) && enc.combatants.length > 0 && (
              <button type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => (current ? setConfirm({ kind: 'place' }) : void place())} data-testid="place-on-starts">
                <Flag className="h-3.5 w-3.5" />
                {t('combatMap.place')}
              </button>
            )}
            {enc.mapId && mapState === 'hidden' && <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('combatMap.hiddenForPlayers')}</span>}
            {manage && enc.mapId && linkedMap && !linkedMap.shown && <span className="text-xs text-amber-800 dark:text-amber-300">{t('combatMap.notShown')}</span>}
            {manage && storyMaps.length === 0 && <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('combatMap.noMaps')}</span>}
          </>
        )}
        {manage && opportunity && opportunity.attackers.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5 rounded-md border border-orange-500 bg-orange-50 px-2 py-0.5 text-xs dark:bg-orange-950/40" data-testid="opportunity-bar">
            {t('opportunity.bar', { mover: opportunity.mover })}
            {opportunity.attackers.map((a) => (
              <button key={a.id} type="button" className="btn-secondary !px-2 !py-0.5 text-xs" onClick={() => void opportunityAttack(a)} title={a.href ? t('opportunity.rollHint') : t('opportunity.markHint')}>
                {a.href ? <Dices className="h-3.5 w-3.5" /> : null}
                {a.href ? t('opportunity.roll', { name: a.name }) : t('opportunity.mark', { name: a.name })}
              </button>
            ))}
            <button type="button" className="btn-icon h-6 w-6" onClick={() => setOpportunity(null)} aria-label={t('common.close')}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
        {manage && templateHits.length > 0 && !enc.saveRequest && (
          <button type="button" className="btn-secondary !px-2 !py-0.5 text-xs" onClick={() => setDialog('save')} title={t('saves.templateHint')} data-testid="template-hits">
            <ShieldAlert className="h-3.5 w-3.5" />
            {t('saves.templateHits', { names: enc.combatants.filter((c) => templateHits.includes(c.id)).map((c) => c.name).join(', ') })}
          </button>
        )}
        {manage && hiddenCount > 0 && (
          <button type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => void act(() => api.revealAll(enc.id))} data-testid="reveal-all">
            <VenetianMask className="h-3.5 w-3.5" />
            {t('combat.hidden.revealAll', { count: hiddenCount })}
          </button>
        )}
        {manage && missingInitiative > 0 && <span className="text-amber-800 dark:text-amber-300">{t('combat.missingInitiative', { count: missingInitiative })}</span>}
        {manage && pcsMissing > 0 && (
          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void requestInitiative()} title={t('initiativeRequest.hint')}>
            <Send className="h-3.5 w-3.5" />
            {t('initiativeRequest.short')}
          </button>
        )}
        <span className="ml-auto hidden text-xs text-parchment-700 sm:inline dark:text-parchment-400">{t('combat.liveHint')}</span>
        <DropdownMenu label={t('combat.settings')} icon={<Settings2 className="h-4 w-4" />} iconOnly buttonClass="btn-icon h-8 w-8" panel>
          {() => (
            <div className="w-64 space-y-2 p-3 text-sm">
              <p className="sheet-label">{t('combat.sort')}</p>
              <div className="flex flex-col gap-1.5">
                {(
                  [
                    ['initiative', ArrowDownWideNarrow, t('combat.sortInitiative')],
                    ['alpha', ArrowDownAZ, t('combat.sortAlpha')],
                  ] as const
                ).map(([m, Icon, label]) => (
                  <label key={m} className="flex items-center gap-2">
                    <input type="radio" name="combat-sort" checked={sort === m} onChange={() => changeSort(m)} />
                    <Icon className="h-4 w-4" />
                    {label}
                  </label>
                ))}
              </div>
              {manage && enc.combatants.some((c) => c.kind !== 'character') && (
                <label className="flex items-center gap-2 border-t border-parchment-400/50 pt-2 dark:border-night-700" title={t('monsterRoll.publicHint')}>
                  <input
                    type="checkbox"
                    checked={rollsPublic}
                    onChange={(e) => {
                      setRollsPublic(e.target.checked);
                      try {
                        localStorage.setItem('zb-monster-rolls-public', e.target.checked ? '1' : '0');
                      } catch {
                        /* egal */
                      }
                    }}
                  />
                  {t('monsterRoll.public')}
                </label>
              )}
              {manage && enc.combatants.some((c) => c.kind !== 'character') && (
                <label className="flex items-center gap-2" title={t('monsterRoll.ownHint')}>
                  <input type="checkbox" checked={ownRolls} onChange={(e) => (setOwnRolls(e.target.checked), setOwnMonsterRolls(e.target.checked))} />
                  {t('monsterRoll.own')}
                </label>
              )}
            </div>
          )}
        </DropdownMenu>
      </div>

      {/* ohne Karte im Bild stehen die Schadensvorschläge über den Kampfkarten */}
      {manage && linkedMap && mapState === 'ok' && view === 'cards' && <HazardBox map={linkedMap} onChange={setLinkedMap} />}
      <div className={linkedMap && mapState === 'ok' && view === 'split' ? 'grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}>
      {linkedMap && mapState === 'ok' && view !== 'cards' && (
        <div className="xl:sticky xl:top-2">
          <MapViewer
            map={linkedMap}
            manage={manage}
            storyId={enc.storyId}
            displayState={{ kind: 'combat', id: enc.id }}
            maps={storyMaps}
            encounterId={enc.id}
            initiative={[...enc.combatants].sort(compareByInitiative).filter((c) => c.initiative !== null).map((c) => ({ id: c.id, name: c.name, active: c.id === enc.turnCombatantId, down: c.status === 'down', kind: c.kind, hidden: c.hidden }))}
            onTraveled={() => loadMap()}
            compact
            tall={view === 'map'}
            onChange={setLinkedMap}
            combat={combatInfo}
            selectedCombatantId={targetId}
            onSelectCombatant={(id) => {
              if (!manage) return;
              setTargetId(id);
              toggleRow(id, true);
            }}
          />
        </div>
      )}
      {linkedMap && mapState === 'ok' && view === 'map' ? null : sorted.length === 0 ? (
        <p className="parchment p-8 text-center text-parchment-700 dark:text-parchment-400">{manage ? t('combat.emptyEditor') : t('combat.emptyUser')}</p>
      ) : manage ? (
        <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 pt-2 ${!running || (linkedMap && mapState === 'ok' && view === 'split') ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'}`}>
          {running && (
            <div ref={activeBox} className="min-w-0 scroll-mt-[calc(8rem+var(--sat))]" data-testid="active-combatant">
              {fullCard(running)}
            </div>
          )}
          {others.length > 0 && (
            <section className="min-w-0 space-y-1.5" aria-label={rowsTitle}>
              <h2 className={running ? 'sheet-label' : 'sr-only'}>{rowsTitle}</h2>
              {/* vor dem Start und nach dem Ende ohne Karte zweispaltig */}
              <ol className={running || (linkedMap && mapState === 'ok' && view === 'split') ? 'space-y-1.5' : 'grid grid-cols-[minmax(0,1fr)] items-start gap-1.5 lg:grid-cols-2 lg:gap-x-4'} data-testid="combat-rows">
                {others.map((c) => (
                  <li key={c.id}>{openRows.has(c.id) ? fullCard(c, () => toggleRow(c.id, false)) : <CombatRow c={c} targeted={c.id === targetId} onOpen={() => toggleRow(c.id, true)} onInitiative={!enc.ended && (!running || c.initiative === null) ? (initiative) => void act(() => api.updateCombatant(c.id, { initiative })) : undefined} />}</li>
                ))}
              </ol>
            </section>
          )}
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-5 pt-2 sm:grid-cols-2 ${linkedMap && mapState === 'ok' && view === 'split' ? 'xl:grid-cols-1 3xl:grid-cols-2' : 'lg:grid-cols-3 2xl:grid-cols-4 4xl:grid-cols-5'}`}>
          {sorted.map((c) => fullCard(c))}
        </div>
      )}
      </div>

      <RollResults
        list={rollResults}
        onClose={(id) => setRollResults((l) => l.filter((x) => x.id !== id))}
        onCloseAll={() => setRollResults([])}
        target={rollTarget}
        onApply={async (card, tg, amount) => {
          await act(() => api.combatantHp(tg.id, -amount));
          setRollResults((l) => l.map((x) => (x.id === card.id ? { ...x, applied: t('monsterRoll.applied', { amount, name: tg.name }) } : x)));
        }}
      />
      {asked[0] && (
        <Modal key={asked[0].id} open onClose={() => setAsked((l) => l.slice(1))} title={asked[0].monster} size="max-w-sm">
          <div className="space-y-3" data-testid="own-monster-roll">
            <p>{asked[0].label}</p>
            <RollOrEnter
              size="md"
              busy={false}
              min={asked[0].attack ? -20 : 0}
              max={999}
              onRoll={(own) => {
                void asked[0].finish(own);
                setAsked((l) => l.slice(1));
              }}
            />
          </div>
        </Modal>
      )}
      <HotkeyBuffer buffer={hotkeys.buffer} target={hkCurrent?.name ?? null} />
      <HotkeyHelp open={hotkeys.help} onClose={hotkeys.closeHelp} />

      {running &&
        createPortal(
          <div className="fixed inset-x-0 bottom-[calc(3.6rem+var(--sab))] z-[37] flex items-center gap-1.5 border-t border-parchment-400/60 bg-parchment-100/95 py-2 pl-[calc(0.75rem+var(--sal))] pr-[calc(0.75rem+var(--sar))] backdrop-blur md:hidden print:hidden dark:border-night-700 dark:bg-night-900/95" data-screen-edge="bottom" data-turn-bar data-testid="turn-bar-bottom">
            <p className="min-w-0 flex-1 leading-tight">
              <span className="sheet-label block truncate">
                {t('combat.round')} {enc.round} · {t('combat.currentTurn')}
              </span>
              <strong className="block truncate font-display">{running.name}</strong>
            </p>
            {enc.undo && (
              <button type="button" className="btn-icon shrink-0" onClick={() => void undoLast()} disabled={undoing} aria-label={t('undo.button')} title={t('undo.title', { what: undoText(t, enc.undo) })}>
                <Undo2 className="h-5 w-5" />
              </button>
            )}
            <button type="button" className="btn-icon shrink-0" onClick={() => act(() => api.encounterTurn(enc.id, -1))} aria-label={t('combat.prevTurn')} title={t('combat.prevTurn')}>
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" className="btn-primary shrink-0 !px-3" onClick={() => act(() => api.encounterTurn(enc.id, 1))}>
              {t('combat.nextTurn')}
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>,
          document.body,
        )}

      <CombatLog encounterId={enc.id} storyId={enc.storyId} name={enc.name} manage={manage} />

      <Modal open={!!card} title={card?.template?.name ?? card?.name ?? ''} onClose={() => setCard(null)} size="max-w-5xl">
        {card?.error ? <Alert>{errorMessage(t, card.error)}</Alert> : card?.template ? (
          <>
            <p className="mb-2 text-xs text-parchment-700 dark:text-parchment-400">{t('monsterRoll.hint')}</p>
            <StatBlock entry={card.template} onRoll={monsterRoll(card.name)} />
          </>
        ) : (
          <PageSpinner />
        )}
      </Modal>

      {manage && (
        <>
          <AddPlayersDialog open={dialog === 'players'} enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />
          <AddMonsterDialog open={dialog === 'monster'} encId={enc.id} storyId={enc.storyId} onClose={() => setDialog(null)} onDone={(e, n) => (setEnc(e), setDialog(null), showNotices(n))} />
          <AddMonsterDialog allied open={dialog === 'ally'} encId={enc.id} storyId={enc.storyId} onClose={() => setDialog(null)} onDone={(e, n) => (setEnc(e), setDialog(null), showNotices(n))} />
          {dialog === 'xp' && enc.advancement === 'milestone' && <PartyLevelUpDialog storyId={enc.storyId} onClose={() => setDialog(null)} />}
          {dialog === 'xp' && enc.advancement !== 'milestone' && (
            <XpDialog
              enc={enc}
              onClose={() => setDialog(null)}
              onDone={(e) => {
                setEnc(e);
                setDialog(null);
                refreshCombatActive();
              }}
            />
          )}
          {dialog === 'loot' && (
            <LootDialog
              storyId={enc.storyId}
              title={t('loot.title', { name: enc.name })}
              chars={enc.combatants.filter((c) => c.kind === 'character' && c.characterId).map((c) => ({ id: c.characterId!, name: c.name }))}
              onClose={() => setDialog(null)}
              onSubmit={async (loot) => {
                if (!loot) return;
                setEnc((await api.encounterLoot(enc.id, loot)).encounter);
                setDialog(null);
                toast.success(t('loot.done'));
              }}
            />
          )}
          <DisplayPanelDialog storyId={enc.storyId} open={dialog === 'display'} onClose={() => setDialog(null)} />
          {dialog === 'events' && <CombatEventsDialog enc={enc} act={act} onClose={() => setDialog(null)} />}
          {dialog === 'templates' && <EncounterTemplatesDialog enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />}
          {dialog === 'random' && <RandomEncounterDialog enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />}
          {dialog === 'group' && <GroupRollDialog storyId={enc.storyId} preselect={enc.combatants.flatMap((c) => (c.characterId ? [c.characterId] : []))} onClose={() => setDialog(null)} />}
          {dialog === 'save' && <SaveRequestDialog enc={enc} preselect={templateHits} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />}
          <RenameDialog open={dialog === 'rename'} enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />
        </>
      )}
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'place' ? t('combatMap.placeTitle') : confirm?.kind === 'encounter' ? t('combat.deleteTitle') : t('combat.removeTitle')}
        message={confirm?.kind === 'place' ? t('combatMap.placeText') : confirm?.kind === 'encounter' ? t('combat.deleteText') : t('combat.removeText', { name: confirm?.kind === 'combatant' ? confirm.c.name : '' })}
        confirmLabel={confirm?.kind === 'place' ? t('combatMap.place') : undefined}
        danger={confirm?.kind !== 'place'}
        busy={busy}
        onConfirm={removeConfirmed}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

function AddPlayersDialog({ open, enc, onClose, onDone }: { open: boolean; enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [chars, setChars] = useState<CharacterSummaryDto[] | null>(null);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setShowAll(false);
    Promise.all([api.combatCandidates(enc.id), api.stories(true)])
      .then(([c, s]) => {
        setChars(c.characters);
        setMembers(new Set(s.stories.find((x) => x.id === enc.storyId)?.members.map((m) => m.id) ?? []));
      })
      .catch((err) => toast.error(errorMessage(t, err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const present = new Set(enc.combatants.map((c) => c.characterId).filter(Boolean));
  // Standard: nur Bögen, die dieser Geschichte zugeordnet sind (Einstellungen im Bogen); umschaltbar auf alle
  const inStory = (chars ?? []).filter((c) => c.story?.id === enc.storyId);
  const pool = showAll || inStory.length === 0 ? chars ?? [] : inStory;
  // Charaktere der Mitspieler dieser Geschichte zuerst
  const sorted = [...pool].sort(
    (a, b) => Number(members.has(b.owner?.id ?? '')) - Number(members.has(a.owner?.id ?? '')) || (a.owner?.username ?? '').localeCompare(b.owner?.username ?? '') || a.name.localeCompare(b.name),
  );

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.addCombatCharacters(enc.id, [...selected]);
      onDone(r.encounter);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={t('combat.addPlayers')} onClose={onClose}>
      {!chars ? (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      ) : chars.length === 0 ? (
        <p>{t('combat.noCharacters')}</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('combat.addPlayersHint')}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {inStory.length > 0 ? (
              <>
                <span>{showAll ? t('combat.showingAll', { count: chars.length }) : t('combat.showingStory', { count: inStory.length, story: enc.storyName })}</span>
                <button type="button" className="underline" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? t('combat.onlyStory') : t('combat.showAllCharacters')}
                </button>
              </>
            ) : (
              <span className="text-parchment-700 dark:text-parchment-400">{t('combat.noneAssigned', { story: enc.storyName })}</span>
            )}
          </div>
          <ul className="max-h-[50vh] divide-y divide-parchment-300/70 overflow-y-auto dark:divide-night-700">
            {sorted.map((c) => {
              const already = present.has(c.id);
              return (
                <li key={c.id}>
                  <label className="chip-check chip-check-block my-1 !items-center">
                    <input
                      type="checkbox"
                      disabled={already}
                      checked={already || selected.has(c.id)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(c.id);
                          else next.delete(c.id);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{c.name || t('characters.unnamed')}</span>
                      <span className="block text-xs text-parchment-700 dark:text-parchment-400">
                        {[c.classLevel, c.race].filter(Boolean).join(' · ')} {c.owner && `· ${c.owner.username}`}
                      </span>
                    </span>
                    {c.story?.id === enc.storyId ? (
                      <span className="badge bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{t('combat.assigned')}</span>
                    ) : (
                      members.has(c.owner?.id ?? '') && <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{t('combat.member')}</span>
                    )}
                    {already && <span className="text-xs">{t('combat.alreadyAdded')}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" onClick={submit} disabled={busy || selected.size === 0}>
              {busy ? <Spinner className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              {t('combat.addSelected', { count: selected.size })}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function AddMonsterDialog({ open, encId, storyId, allied = false, onClose, onDone }: { open: boolean; encId: string; storyId: string; allied?: boolean; onClose: () => void; onDone: (e: EncounterDto, notices?: CombatNotice[]) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [templates, setTemplates] = useState<MonsterTemplateDto[] | null>(null);
  const [filter, setFilter] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const npcs = useStoryNpcs(storyId, open);
  const [npcId, setNpcId] = useState('');
  const [name, setName] = useState('');
  const [count, setCount] = useState('1');
  const [ac, setAc] = useState('');
  const [hp, setHp] = useState('');
  const [ini, setIni] = useState('');
  const [iniBonus, setIniBonus] = useState('0');
  const [cr, setCr] = useState('');
  const [rollMode, setRollMode] = useState<'each' | 'group' | 'none'>('each');
  const [attack, setAttack] = useState('');
  const [description, setDescription] = useState('');
  const [damage, setDamage] = useState<DamageState>({ dice: '', type: '' });
  const [hide, setHide] = useState(true);
  const [concealed, setConcealed] = useState(false);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setFilter('');
    setTemplateId(null);
    setNpcId('');
    setName('');
    setCount('1');
    setAc('');
    setHp('');
    setIni('');
    setIniBonus('0');
    setCr('');
    setRollMode('each');
    setAttack('');
    setDescription('');
    setDamage({ dice: '', type: '' });
    setSave(false);
    // Verbündete sind standardmäßig offen sichtbar, Monster verdeckt
    setHide(!allied);
    setConcealed(false);
    api
      .monsterTemplates(storyId)
      .then((r) => setTemplates(r.templates))
      .catch(() => setTemplates([]));
  }, [open, allied, storyId]);
  const num = (v: string, allowMinus = false) => v.replace(allowMinus ? /[^\d-]/g : /\D/g, '').slice(0, 4);

  const applyTemplate = (tpl: MonsterTemplateDto) => {
    setTemplateId(tpl.id);
    // ein gewählter NPC behält seinen Namen, die Werte kommen aus der Vorlage
    if (!npcId) setName(tpl.name);
    setAc(tpl.ac === null ? '' : String(tpl.ac));
    setHp(String(tpl.hp));
    setIniBonus(String(monsterInitiativeBonus(tpl.stats)));
    setCr(tpl.stats.cr ?? '');
    setAttack(tpl.attack);
    setDescription(tpl.description);
    setDamage({ dice: tpl.damageDice ?? '', type: tpl.damageType ?? '' });
    setSave(false);
  };
  const dmg = checkDamage(damage);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || hp === '' || dmg.error) return;
    setBusy(true);
    try {
      const r = await api.addMonster(encId, {
        name: name.trim(),
        count: Math.max(1, Math.min(20, Number(count) || 1)),
        ac: ac === '' ? null : Math.min(50, Number(ac)),
        hpMax: Math.min(9999, Number(hp)),
        initiative: ini === '' || ini === '-' ? null : Math.max(-20, Math.min(99, Number(ini))),
        initiativeBonus: Math.max(-10, Math.min(20, Number(iniBonus) || 0)),
        cr: cr.trim(),
        rollInitiative: rollMode,
        hideStats: hide,
        hidden: concealed,
        allied,
        attack: attack.trim(),
        description: description.trim(),
        damageDice: dmg.value?.dice ?? null,
        damageType: dmg.value?.type ?? null,
        templateId,
        npcId: npcId || null,
        saveAsTemplate: save && !templateId,
      });
      if (save && !templateId) toast.success(t('bestiary.savedAsTemplate'));
      onDone(r.encounter, r.notices);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const needle = filter.trim().toLocaleLowerCase('de');
  const shown = (templates ?? []).filter((tpl) => !needle || tpl.name.toLocaleLowerCase('de').includes(needle));

  return (
    <Modal open={open} title={allied ? t('combat.addAlly') : t('combat.addMonster')} onClose={onClose} size="max-w-2xl">
      <form onSubmit={submit} className="space-y-4">
        {/* Vorlage aus der DM-Datenbank */}
        <section className="rounded-lg border border-parchment-400/60 p-3 dark:border-night-700">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex flex-1 items-center gap-1.5 font-display text-sm font-bold">
              <BookMarked className="h-4 w-4" />
              {t('bestiary.fromDatabase')}
            </h3>
            {templates && templates.length > 0 && (
              <input className="input !w-48 !py-1 text-sm" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('common.search')} aria-label={t('bestiary.searchTemplates')} />
            )}
          </div>
          {!templates ? (
            <div className="flex justify-center py-3">
              <Spinner className="h-4 w-4" />
            </div>
          ) : templates.length === 0 ? (
            <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">
              {t('bestiary.noTemplatesYet')}{' '}
              <Link to="/combat/bestiary" className="underline">
                {t('bestiary.toDatabase')}
              </Link>
            </p>
          ) : (
            <ul className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {shown.map((tpl) => (
                <li key={tpl.id}>
                  <button
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    aria-pressed={templateId === tpl.id}
                    className={`rounded-full border px-3 py-1 text-sm transition ${
                      templateId === tpl.id ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-400/70 hover:bg-parchment-200/80 dark:border-night-700 dark:hover:bg-night-700'
                    }`}
                  >
                    {tpl.name}
                    <span className="ml-1.5 text-xs opacity-75">
                      {t('combat.acShort')} {tpl.ac ?? '–'} · {tpl.hp} {t('bestiary.hpShort')}
                    </span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="text-xs text-parchment-700 dark:text-parchment-400">{t('bestiary.noMatch')}</li>}
            </ul>
          )}
        </section>

        {npcs.length > 0 && (
          <div>
            <label htmlFor="m-npc" className="label">
              {t('combat.npc')} <span className="font-normal text-parchment-700 dark:text-parchment-400">({t('board.optional')})</span>
            </label>
            <select
              id="m-npc"
              className="input"
              value={npcId}
              onChange={(e) => {
                const n = npcs.find((x) => x.id === e.target.value);
                setNpcId(n?.id ?? '');
                if (n) setName(n.name.slice(0, 80));
              }}
            >
              <option value="">{t('combat.npcNone')}</option>
              {npcs.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('combat.npcHint')}</p>
          </div>
        )}
        <div>
          <label htmlFor="m-name" className="label">
            {t('combat.monsterName')}
          </label>
          <input id="m-name" className="input" value={name} maxLength={80} required autoFocus onChange={(e) => setName(e.target.value)} placeholder={allied ? t('combat.allyPlaceholder') : t('combat.monsterPlaceholder')} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="m-count" className="label">
              {t('combat.count')}
            </label>
            <input id="m-count" className="input text-center" inputMode="numeric" value={count} onChange={(e) => setCount(num(e.target.value).slice(0, 2))} />
          </div>
          <div>
            <label htmlFor="m-ac" className="label">
              {t('combat.acShort')}
            </label>
            <input id="m-ac" className="input text-center" inputMode="numeric" value={ac} onChange={(e) => setAc(num(e.target.value).slice(0, 2))} />
          </div>
          <div>
            <label htmlFor="m-hp" className="label">
              {t('combat.hpMax')}
            </label>
            <input id="m-hp" className="input text-center" inputMode="numeric" required value={hp} onChange={(e) => setHp(num(e.target.value))} />
          </div>
          <div>
            <label htmlFor="m-ini" className="label">
              {t('combat.initiative')}
            </label>
            <input id="m-ini" className="input text-center" inputMode="numeric" value={ini} onChange={(e) => setIni(num(e.target.value, true).slice(0, 3))} />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="m-inibonus" className="label">
              {t('combat.initiativeBonus')}
            </label>
            <input id="m-inibonus" className="input !w-20 text-center" inputMode="numeric" value={iniBonus} onChange={(e) => setIniBonus(num(e.target.value, true).slice(0, 3))} />
          </div>
          <div>
            <label htmlFor="m-cr" className="label">
              {t('combat.cr')}
            </label>
            <input id="m-cr" className="input !w-20 text-center" value={cr} maxLength={10} onChange={(e) => setCr(e.target.value)} placeholder="1/4" />
          </div>
          {ini === '' && (
            <div>
              <label htmlFor="m-roll" className="label">
                {t('combat.rollMode')}
              </label>
              <select id="m-roll" className="input !w-auto" value={rollMode} onChange={(e) => setRollMode(e.target.value as typeof rollMode)}>
                <option value="each">{t(Number(count) > 1 ? 'combat.rollEach' : 'combat.rollOne')}</option>
                {Number(count) > 1 && <option value="group">{t('combat.rollGroup')}</option>}
                <option value="none">{t('combat.rollNone')}</option>
              </select>
            </div>
          )}
          <p className="flex-1 text-xs text-parchment-700 dark:text-parchment-400">{t('combat.initiativeBonusHint')}</p>
        </div>
        {Number(count) > 1 && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('combat.countHint', { name: name || (allied ? t('combat.allyPlaceholderShort') : 'Goblin') })}</p>}
        <div>
          <label htmlFor="m-attack" className="label">
            {t('bestiary.attack')} <span className="font-normal text-parchment-700 dark:text-parchment-400">({t('board.optional')})</span>
          </label>
          <textarea id="m-attack" className="input min-h-[2.5rem]" rows={2} value={attack} maxLength={1000} onChange={(e) => setAttack(e.target.value)} placeholder={t('bestiary.attackPlaceholder')} />
        </div>
        <DamageInput value={damage} onChange={setDamage} />
        <div>
          <label htmlFor="m-desc" className="label">
            {t('bestiary.description')} <span className="font-normal text-parchment-700 dark:text-parchment-400">({t('board.optional')})</span>
          </label>
          <textarea id="m-desc" className="input min-h-[3rem]" rows={3} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
          <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('bestiary.dmOnlyHint')}</p>
        </div>
        <label className="chip-check chip-check-block">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
          <span>
            {t('combat.hideStatsLabel')}
            <span className="block text-xs opacity-75">{t('combat.hideStatsHint')}</span>
          </span>
        </label>
        <label className="chip-check chip-check-block">
          <input type="checkbox" checked={concealed} onChange={(e) => setConcealed(e.target.checked)} />
          <span>
            {t('combat.hidden.label')}
            <span className="block text-xs opacity-75">{t('combat.hidden.labelHint')}</span>
          </span>
        </label>
        {!templateId && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
            <span>{t('bestiary.saveAsTemplate')}</span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim() || hp === '' || dmg.error !== null}>
            {busy ? <Spinner className="h-4 w-4" /> : allied ? <Handshake className="h-4 w-4" /> : <Skull className="h-4 w-4" />}
            {t('combat.addMonsterButton')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RenameDialog({ open, enc, onClose, onDone }: { open: boolean; enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState(enc.name);
  useEffect(() => {
    if (open) setName(enc.name);
  }, [open, enc.name]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      onDone((await api.updateEncounter(enc.id, { name: name.trim() })).encounter);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  return (
    <Modal open={open} title={t('combat.rename')} onClose={onClose} size="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <input className="input" value={name} maxLength={100} autoFocus onChange={(e) => setName(e.target.value)} aria-label={t('combat.name')} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={!name.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const RATING_CLS: Record<EncounterRating, string> = {
  none: 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200',
  trivial: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  low: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  moderate: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  high: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
  beyond: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
};

/** Schwierigkeit der Begegnung (nur DM): Monster-EP gegen das EP-Budget der Spielercharaktere (SRD 5.2) */
function DifficultyPanel({ combatants }: { combatants: CombatantDto[] }) {
  const { t, i18n } = useTranslation();
  const levels = combatants.filter((c) => c.kind === 'character').map((c) => c.level ?? 0).filter((l) => l > 0);
  const monsters = combatants.filter((c) => c.kind === 'monster');
  const d = encounterDifficulty(levels, monsters.map((m) => m.cr));
  const num = (n: number) => n.toLocaleString(i18n.language);
  const scale = Math.max(d.budget.high * 1.25, d.totalXp, 1);
  const [open, setOpen] = useStoredFlag('zb-difficulty-open', false);
  return (
    <section className={`parchment px-4 ${open ? 'space-y-2 py-3' : 'py-2'}`} aria-label={t('combat.difficulty.title')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" className="flex items-center gap-2" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
          <Gauge className="h-5 w-5" />
          <h2 className="font-display font-bold">{t('combat.difficulty.title')}</h2>
        </button>
        <span className={`badge ${RATING_CLS[d.rating]}`}>{t(`combat.difficulty.rating.${d.rating}`)}</span>
        <span className="text-sm">
          {t('combat.difficulty.xp', { xp: num(d.totalXp), count: monsters.length - d.unknown })}
          {levels.length > 0 && d.totalXp > 0 && ` · ${t('combat.difficulty.perCharacter', { xp: num(d.xpPerCharacter) })}`}
        </span>
        <span className="ml-auto text-xs text-parchment-700 dark:text-parchment-400">{levels.length ? t('combat.difficulty.party', { count: levels.length, levels: levels.join(', ') }) : t('combat.difficulty.noParty')}</span>
      </div>
      {open && levels.length > 0 && (
        <div className="relative h-3 overflow-hidden rounded-full bg-parchment-200 dark:bg-night-700" aria-hidden="true">
          {(['low', 'moderate', 'high'] as const).map((k) => (
            <span key={k} className="absolute top-0 h-full w-px bg-parchment-700/60 dark:bg-parchment-300/60" style={{ left: `${(d.budget[k] / scale) * 100}%` }} />
          ))}
          <div className={`h-full rounded-full ${d.rating === 'beyond' ? 'bg-red-700' : d.rating === 'high' ? 'bg-orange-600' : d.rating === 'moderate' ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${Math.min(100, (d.totalXp / scale) * 100)}%` }} />
        </div>
      )}
      {open && levels.length > 0 && (
        <p className="text-xs text-parchment-700 dark:text-parchment-400">
          {t('combat.difficulty.budget', { low: num(d.budget.low), moderate: num(d.budget.moderate), high: num(d.budget.high) })}
          {d.unknown > 0 && ` · ${t('combat.difficulty.unknown', { count: d.unknown })}`}
        </p>
      )}
    </section>
  );
}

/** EP verteilen: Vorschlag aus den Monstern, gleichmäßig geteilt; der DM kann Gesamtbetrag und jeden Anteil ändern */
function XpDialog({ enc, onClose, onDone }: { enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const monsters = enc.combatants.filter((c) => c.kind === 'monster');
  const sum = (list: CombatantDto[]) => list.reduce((n, m) => n + (crToXp(m.cr) ?? 0), 0);
  const defeatedXp = sum(monsters.filter((m) => m.status === 'down'));
  const allXp = sum(monsters);
  const chars = enc.combatants.filter((c) => c.kind === 'character' && c.characterId);
  const [source, setSource] = useState<'defeated' | 'all' | 'custom'>(defeatedXp > 0 ? 'defeated' : allXp > 0 ? 'all' : 'custom');
  const [custom, setCustom] = useState('');
  const [chosen, setChosen] = useState(new Set(chars.map((c) => c.characterId!)));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [end, setEnd] = useState(!enc.ended);
  const [busy, setBusy] = useState(false);
  const total = source === 'defeated' ? defeatedXp : source === 'all' ? allXp : Number.parseInt(custom, 10) || 0;
  const share = chosen.size ? Math.floor(total / chosen.size) : 0;
  // Gesamtbetrag oder Auswahl geändert → Anteile neu verteilen (eigene Werte gehen dabei verloren)
  useEffect(() => setAmounts(Object.fromEntries([...chosen].map((id) => [id, String(share)]))), [share, chosen]);
  const num = (n: number) => n.toLocaleString(i18n.language);
  const awards = [...chosen].map((id) => ({ characterId: id, xp: Math.max(0, Number.parseInt(amounts[id] ?? '0', 10) || 0) }));
  const given = awards.reduce((n, a) => n + a.xp, 0);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.awardXp(enc.id, awards.filter((a) => a.xp > 0), end);
      toast.success(t('xp.done', { xp: num(given), count: awards.filter((a) => a.xp > 0).length }));
      onDone(r.encounter);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={t('xp.title')} onClose={onClose} size="max-w-lg">
      <div className="space-y-4">
        <fieldset className="space-y-1.5">
          <legend className="label">{t('xp.total')}</legend>
          <label className="chip-check chip-check-block">
            <input type="radio" name="xp-src" checked={source === 'defeated'} onChange={() => setSource('defeated')} />
            {t('xp.defeated', { xp: num(defeatedXp), count: monsters.filter((m) => m.status === 'down').length })}
          </label>
          <label className="chip-check chip-check-block">
            <input type="radio" name="xp-src" checked={source === 'all'} onChange={() => setSource('all')} />
            {t('xp.all', { xp: num(allXp), count: monsters.length })}
          </label>
          <label className="chip-check chip-check-block">
            <input type="radio" name="xp-src" checked={source === 'custom'} onChange={() => setSource('custom')} />
            <span className="flex flex-wrap items-center gap-2">
              {t('xp.custom')}
              <input className="input !w-32 !py-1 text-center" inputMode="numeric" value={custom} onFocus={() => setSource('custom')} onChange={(e) => (setSource('custom'), setCustom(e.target.value.replace(/\D/g, '').slice(0, 7)))} aria-label={t('xp.custom')} />
            </span>
          </label>
          {monsters.some((m) => !crToXp(m.cr)) && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('xp.noCr')}</p>}
        </fieldset>
        <div>
          <span className="label">{t('xp.perCharacter')}</span>
          <ul className="space-y-1.5">
            {chars.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2">
                  <input type="checkbox" checked={chosen.has(c.characterId!)} onChange={() => setChosen((s) => (s.has(c.characterId!) ? new Set([...s].filter((x) => x !== c.characterId)) : new Set([...s, c.characterId!])))} />
                  <span className="font-semibold">{c.name}</span>
                  {c.owner && <span className="text-xs opacity-70">({c.owner})</span>}
                </label>
                <input
                  className="input !w-28 !py-1 text-center"
                  inputMode="numeric"
                  disabled={!chosen.has(c.characterId!)}
                  value={chosen.has(c.characterId!) ? (amounts[c.characterId!] ?? '') : ''}
                  onChange={(e) => setAmounts((a) => ({ ...a, [c.characterId!]: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                  aria-label={t('xp.amountFor', { name: c.name })}
                />
                <span className="w-8 text-sm">{t('xp.unit')}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('xp.sum', { xp: num(given), total: num(total) })}</p>
        </div>
        {!enc.ended && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={end} onChange={(e) => setEnd(e.target.checked)} />
            {t('xp.endFight')}
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || given <= 0} onClick={() => void submit()}>
            {busy ? <Spinner className="h-4 w-4" /> : <Award className="h-4 w-4" />}
            {t('xp.submit', { xp: num(given) })}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Beute nach dem Kampf: Münzen und Gegenstände in die Gruppenkasse oder direkt an Charaktere */
