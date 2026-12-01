import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DisplayPanelDialog, ShowOnDisplayButton } from '../components/display/DisplayControls';
import { DropdownMenu, MENU_ITEM } from '../components/DropdownMenu';
import { useStoredFlag } from '../hooks/useStoredFlag';
import { ArrowDownAZ, ArrowDownWideNarrow, ArrowLeft, BookMarked, ChevronLeft, Award, ChevronRight, Dices, Flag, Coins, Gauge, Handshake, Keyboard, Map as MapIcon, Pencil, Play, Plus, RotateCcw, Settings2, Skull, Trash2, Tv, UserPlus, X } from 'lucide-react';
import {
  compareByInitiative,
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
import { useLiveEvent } from '../hooks/useLiveEvents';
import { CombatLog } from '../components/combat/CombatLog';
import { HotkeyBuffer, HotkeyHelp, useCombatHotkeys } from '../components/combat/CombatHotkeys';
import { parseRollHref, rollMonster } from '../lib/monsterRolls';
import { RollResults, type RollCard } from '../components/combat/RollResults';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { refreshCombatActive } from '../hooks/useCombatActive';
import { Alert, PageSpinner, Spinner } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { CombatantCard } from '../components/combat/CombatantCard';
import { MapViewer, type TokenCombatInfo } from '../components/maps/MapViewer';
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
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [enc, setEnc] = useState<EncounterDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sort, setSort] = useState<SortMode>(storedSort);
  const [dialog, setDialog] = useState<'players' | 'monster' | 'ally' | 'rename' | 'xp' | 'loot' | 'display' | null>(null);
  /** Mitlaufende Zug-Leiste: erscheint, sobald Runde/Zug oben aus dem Bild gescrollt sind */
  const roundBox = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const [headerH, setHeaderH] = useState(0);
  useEffect(() => {
    const el = roundBox.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const h = (document.querySelector('header') as HTMLElement | null)?.offsetHeight ?? 0;
    setHeaderH(h);
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < h), { rootMargin: `-${h}px 0px 0px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [!enc]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Hinweis nach „Kampf beenden“: Beute und EP nicht vergessen */
  const [wrapUp, setWrapUp] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'encounter' } | { kind: 'combatant'; c: CombatantDto } | null>(null);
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
  const monsterRoll = (monster: string) => async (href: string, label: string, e: React.MouseEvent) => {
    const mode = e.shiftKey ? 'advantage' : e.altKey ? 'disadvantage' : 'normal';
    const roll = parseRollHref(href, e.ctrlKey || e.metaKey);
    if (!roll || !enc) return;
    try {
      const kind = roll.kind === 'atk' ? `${t('monsterRoll.attack')}${mode !== 'normal' ? `, ${t(`cast.modes.${mode}`)}` : ''}` : `${t('monsterRoll.damage')}${e.ctrlKey || e.metaKey ? `, ${t('monsterRoll.crit')}` : ''}`;
      const kindLabel = label ? `${label} (${kind})` : kind;
      const r = await rollMonster(enc.storyId, roll, mode, kindLabel, monster, rollsPublic ? 'public' : 'dm');
      setRollResults((list) => [{ id: `${Date.now()}-${Math.random()}`, monster, label: kindLabel, result: r, attack: roll.kind === 'atk', public: rollsPublic }, ...list].slice(0, 6));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  const sorted = useMemo(() => (enc ? [...enc.combatants].sort(sort === 'alpha' ? compareByName : compareByInitiative) : []), [enc, sort]);

  /** Meldungen des Servers (Initiative, abgelaufene Zustände, Konzentration) anzeigen */
  const showNotices = (notices?: CombatNotice[]) => {
    for (const n of notices ?? []) {
      const spell = 'note' in n && n.note ? ` (${n.note})` : '';
      if (n.type === 'expired') toast.success(t('combat.notice.expired', { name: n.name, condition: t(`combat.conditions.${n.condition}`) + spell }));
      else if (n.type === 'initiative') {
        if (n.rolls.length === 0) toast.show(t('combat.initiativeNone'));
        else toast.show(`${t('combat.initiativeRolled')}: ${n.rolls.map((r) => `${r.name} ${r.total} (${r.roll}${r.bonus ? (r.bonus > 0 ? `+${r.bonus}` : r.bonus) : ''})`).join(', ')}`);
      } else if (n.type === 'concentrationCheck') toast.show(t('combat.notice.concentrationCheck', { name: n.name, dc: n.dc, spell }));
      else if (n.type === 'concentrationLost') toast.show(t('combat.notice.concentrationLost', { name: n.name, spell }));
      else if (n.type === 'deathSave') {
        const text = t(`deathSaves.results.${n.result}`, { name: n.name, roll: n.roll, successes: n.successes, failures: n.failures });
        if (n.result === 'revived' || n.result === 'stable' || n.result === 'success') toast.success(text);
        else if (n.result === 'dead' || n.result === 'critFailure') toast.error(text);
        else toast.show(text);
      }
    }
  };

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

  // Verknüpfte Karte (Figuren der Teilnehmer, Zug und TP auf der Karte)
  const [linkedMap, setLinkedMap] = useState<StoryMapDto | null>(null);
  const [storyMaps, setStoryMaps] = useState<{ id: string; name: string }[]>([]);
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
        setStoryMaps(r.maps.map((m) => ({ id: m.id, name: m.name })));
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
  const combatInfo = useMemo(() => {
    const out: Record<string, TokenCombatInfo> = {};
    for (const c of enc?.combatants ?? []) out[c.id] = { active: c.id === enc?.turnCombatantId, status: c.status, hpPct: c.hpCurrent !== null && c.hpMax ? Math.max(0, Math.min(100, Math.round((c.hpCurrent / c.hpMax) * 100))) : null, conditions: c.conditions.map((x) => t(`combat.conditions.${x}`)), speed: c.speed };
    return out;
  }, [enc, t]);

  // Tastenkürzel (DM): Leertaste = nächster Zug, Zahl + Enter/− = Schaden, Zahl + + = Heilung, Pfeile = Ziel wählen
  const [targetId, setTargetId] = useState<string | null>(null);
  const [condSignal, setCondSignal] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => setTargetId(null), [enc?.turnCombatantId]);
  const hkTarget = (targetId && enc?.combatants.find((c) => c.id === targetId)) || enc?.combatants.find((c) => c.id === enc.turnCombatantId) || null;
  const hkCurrent = hkTarget;
  const hotkeys = useCombatHotkeys({
    enabled: !!enc?.canManage && !enc.ended && enc.combatants.length > 0,
    target: hkTarget?.name ?? null,
    onMoveTarget: (dir) => {
      if (!sorted.length) return;
      const idx = hkTarget ? sorted.findIndex((c) => c.id === hkTarget.id) : -1;
      const next = sorted[(idx + dir + sorted.length) % sorted.length];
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
    onConditions: () => hkTarget && setCondSignal((s) => ({ id: hkTarget.id, n: (s?.n ?? 0) + 1 })),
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

  const manage = enc.canManage;
  const current = enc.combatants.find((c) => c.id === enc.turnCombatantId) ?? null;
  const missingInitiative = enc.combatants.filter((c) => c.initiative === null).length;
  const npcs = enc.combatants.filter((c) => c.kind !== 'character');
  const npcsMissing = npcs.filter((c) => c.initiative === null).length;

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
      if (confirm.kind === 'encounter') {
        await api.deleteEncounter(enc.id);
        refreshCombatActive();
        navigate('/combat');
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/combat" className="btn-ghost mr-auto !px-2">
          <ArrowLeft className="h-4 w-4" />
          {t('combat.backToList')}
        </Link>
      </div>

      {stuck &&
        createPortal(
        // direkt am <body>, sonst verschiebt ein Eltern-Element mit Transformation die feste Position (Spalt unter dem Kopf)
        <div className="turn-bar-in fixed inset-x-0 z-[39] border-b border-parchment-400/60 bg-parchment-100/90 shadow-sm backdrop-blur dark:border-night-700 dark:bg-night-900/90" style={{ top: headerH }} data-testid="turn-bar">
          <div className="mx-auto flex max-w-[2200px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-sm">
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

      {manage && (
        <div className="flex flex-wrap items-center gap-2">
          {current ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => act(() => api.encounterTurn(enc.id, -1))} disabled={enc.combatants.length === 0}>
                <ChevronLeft className="h-4 w-4" />
                {t('combat.prevTurn')}
              </button>
              <button type="button" className="btn-primary" onClick={() => act(() => api.encounterTurn(enc.id, 1))} disabled={enc.combatants.length === 0}>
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
          <DropdownMenu label={t('combat.menuRound')} icon={<RotateCcw className="h-4 w-4" />} labelClass="hidden sm:inline" buttonClass="btn-secondary" align="left">
            {(close) => (
              <>
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), void act(() => api.updateEncounter(enc.id, { round: 1, turnCombatantId: null })))}>
                  <RotateCcw className="h-4 w-4" />
                  {t('combat.resetTurns')}
                </button>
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
                <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('ally'))}>
                  <Handshake className="h-4 w-4" />
                  {t('combat.addAlly')}
                </button>
              </>
            )}
          </DropdownMenu>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {/* mit verknüpfter Karte steckt „Auf Tisch-Anzeige“ im „Zeigen“-Menü der Karte */}
            {!(linkedMap && mapState === 'ok' && view !== 'cards') && <ShowOnDisplayButton storyId={enc.storyId} state={{ kind: 'combat', id: enc.id }} className="btn-secondary" />}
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
                      {t('xp.button')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), void toggleEnded())}>
                    <Flag className="h-4 w-4" />
                    {enc.ended ? t('combat.resume') : t('combat.end')}
                  </button>
                  <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => (close(), setDialog('display'))}>
                    <Tv className="h-4 w-4" />
                    {t('display.panel')}
                  </button>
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
              {t('xp.button')}
            </button>
          )}
          <button type="button" className="btn-icon" onClick={() => setWrapUp(false)} aria-label={t('common.close')} title={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {manage && enc.combatants.length > 0 && <DifficultyPanel combatants={enc.combatants} />}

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
            {enc.mapId && mapState === 'hidden' && <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('combatMap.hiddenForPlayers')}</span>}
            {manage && enc.mapId && linkedMap && !linkedMap.shown && <span className="text-xs text-amber-800 dark:text-amber-300">{t('combatMap.notShown')}</span>}
            {manage && storyMaps.length === 0 && <span className="text-xs italic text-parchment-700 dark:text-parchment-400">{t('combatMap.noMaps')}</span>}
          </>
        )}
        {manage && missingInitiative > 0 && <span className="text-amber-800 dark:text-amber-300">{t('combat.missingInitiative', { count: missingInitiative })}</span>}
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
            </div>
          )}
        </DropdownMenu>
      </div>

      <div className={linkedMap && mapState === 'ok' && view === 'split' ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}>
      {linkedMap && mapState === 'ok' && view !== 'cards' && (
        <div className="xl:sticky xl:top-2">
          <MapViewer
            map={linkedMap}
            manage={manage}
            storyId={enc.storyId}
            displayState={{ kind: 'combat', id: enc.id }}
            compact
            tall={view === 'map'}
            onChange={setLinkedMap}
            combat={combatInfo}
            selectedCombatantId={targetId}
            onSelectCombatant={(id) => (manage ? setTargetId(id) : undefined)}
          />
        </div>
      )}
      {linkedMap && mapState === 'ok' && view === 'map' ? null : sorted.length === 0 ? (
        <p className="parchment p-8 text-center text-parchment-700 dark:text-parchment-400">{manage ? t('combat.emptyEditor') : t('combat.emptyUser')}</p>
      ) : (
        <div className={`grid grid-cols-1 gap-5 pt-2 sm:grid-cols-2 ${linkedMap && mapState === 'ok' && view === 'split' ? 'xl:grid-cols-1 3xl:grid-cols-2' : 'lg:grid-cols-3 2xl:grid-cols-4 4xl:grid-cols-5'}`}>
          {sorted.map((c) => (
            <CombatantCard
              key={c.id}
              c={c}
              active={c.id === enc.turnCombatantId}
              targeted={manage && !!targetId && c.id === targetId}
              onDeathSave={(input) => act(() => api.deathSave(c.id, input))}
              openConditions={condSignal?.id === c.id ? condSignal.n : 0}
              manage={manage}
              onUpdate={(data: CombatantUpdate) => act(() => api.updateCombatant(c.id, data))}
              onHp={(delta) => act(() => api.combatantHp(c.id, delta))}
              onRemove={() => setConfirm({ kind: 'combatant', c })}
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
          ))}
        </div>
      )}
      </div>

      <RollResults list={rollResults} onClose={(id) => setRollResults((l) => l.filter((x) => x.id !== id))} onCloseAll={() => setRollResults([])} />
      <HotkeyBuffer buffer={hotkeys.buffer} target={hkCurrent?.name ?? null} />
      <HotkeyHelp open={hotkeys.help} onClose={hotkeys.closeHelp} />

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
          {dialog === 'xp' && (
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
          {dialog === 'loot' && <LootDialog enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null), toast.success(t('loot.done')))} />}
          <DisplayPanelDialog storyId={enc.storyId} open={dialog === 'display'} onClose={() => setDialog(null)} />
          <RenameDialog open={dialog === 'rename'} enc={enc} onClose={() => setDialog(null)} onDone={(e) => (setEnc(e), setDialog(null))} />
        </>
      )}
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'encounter' ? t('combat.deleteTitle') : t('combat.removeTitle')}
        message={confirm?.kind === 'encounter' ? t('combat.deleteText') : t('combat.removeText', { name: confirm?.kind === 'combatant' ? confirm.c.name : '' })}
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
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setFilter('');
    setTemplateId(null);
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
    api
      .monsterTemplates(storyId)
      .then((r) => setTemplates(r.templates))
      .catch(() => setTemplates([]));
  }, [open, allied, storyId]);
  const num = (v: string, allowMinus = false) => v.replace(allowMinus ? /[^\d-]/g : /\D/g, '').slice(0, 4);

  const applyTemplate = (tpl: MonsterTemplateDto) => {
    setTemplateId(tpl.id);
    setName(tpl.name);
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
        allied,
        attack: attack.trim(),
        description: description.trim(),
        damageDice: dmg.value?.dice ?? null,
        damageType: dmg.value?.type ?? null,
        templateId,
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
type LootRow = { name: string; qty: number; target: string; magicItemId: string | null; catalogId: string | null };
type LootSuggestion = { kind: 'magic' | 'catalog'; id: string; name: string; hint: string };
function LootDialog({ enc, onClose, onDone }: { enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const chars = enc.combatants.filter((c) => c.kind === 'character' && c.characterId).map((c) => ({ id: c.characterId!, name: c.name }));
  const [coins, setCoins] = useState<Record<'pp' | 'gp' | 'ep' | 'sp' | 'cp', number>>({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
  const [coinsTarget, setCoinsTarget] = useState('party');
  const [items, setItems] = useState<LootRow[]>([{ name: '', qty: 1, target: 'party', magicItemId: null, catalogId: null }]);
  const [suggest, setSuggest] = useState<LootSuggestion[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const en = i18n.language === 'en';
    void Promise.all([api.items(enc.storyId).catch(() => ({ items: [] })), api.catalog(enc.storyId).catch(() => ({ items: [] }))]).then(([m, c]) => {
      setSuggest([
        ...m.items.map((x) => ({ kind: 'magic' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t('loot.magic') })),
        ...c.items.map((x) => ({ kind: 'catalog' as const, id: x.id, name: (en && x.nameEn) || x.name, hint: t(`catalog.categories.${x.category}`) })),
      ]);
    });
  }, [enc.storyId, i18n.language, t]);
  const filled = items.filter((i) => i.name.trim());
  const empty = filled.length === 0 && Object.values(coins).every((n) => n <= 0);
  const setRow = (i: number, patch: Partial<LootRow>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const matches = (q: string) => {
    const n = q.trim().toLocaleLowerCase();
    return n.length < 2 ? [] : suggest.filter((x) => x.name.toLocaleLowerCase().includes(n)).slice(0, 8);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (empty) return;
    setBusy(true);
    try {
      onDone((await api.encounterLoot(enc.id, { coins, coinsTarget, items: filled.map((i) => ({ ...i, name: i.name.trim() })) })).encounter);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const TargetSelect = ({ value, onChange, coinsMode }: { value: string; onChange: (v: string) => void; coinsMode?: boolean }) => (
    <select className="input !w-auto" value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('loot.target')}>
      <option value="party">{t('loot.toParty')}</option>
      {coinsMode && chars.length > 1 && <option value="split">{t('loot.split', { count: chars.length })}</option>}
      {chars.map((c) => (
        <option key={c.id} value={c.id}>
          → {c.name}
        </option>
      ))}
    </select>
  );
  return (
    <Modal open onClose={onClose} title={t('loot.title', { name: enc.name })} size="max-w-2xl">
      <form className="space-y-4" onSubmit={submit}>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('loot.hint')}</p>
        <fieldset>
          <legend className="label flex items-center gap-2">
            {t('loot.coins')}
            <TargetSelect value={coinsTarget} onChange={setCoinsTarget} coinsMode />
          </legend>
          <div className="grid grid-cols-5 gap-2">
            {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((k) => (
              <label key={k} className="text-center text-xs font-semibold">
                {t(`party.coinShort.${k}`)}
                <input type="number" min={0} max={1000000} className="input mt-1 text-center" value={coins[k] || ''} placeholder="0" onChange={(e) => setCoins({ ...coins, [k]: Math.max(0, Math.min(1_000_000, Math.floor(Number(e.target.value) || 0))) })} aria-label={t(`party.coin.${k}`)} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="label">{t('loot.items')}</legend>
          {items.map((it, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2">
              <input className="input !w-20 text-center" type="number" min={1} max={100000} value={it.qty} onChange={(e) => setRow(i, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} aria-label={t('loot.qty')} />
              <div className="relative min-w-[12rem] flex-1">
                <input
                  className="input"
                  value={it.name}
                  maxLength={150}
                  placeholder={t('loot.itemPlaceholder')}
                  onFocus={() => setFocus(i)}
                  onBlur={() => window.setTimeout(() => setFocus((f) => (f === i ? null : f)), 150)}
                  onChange={(e) => setRow(i, { name: e.target.value, magicItemId: null, catalogId: null })}
                  aria-label={t('loot.itemName')}
                />
                {(it.magicItemId || it.catalogId) && <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">{it.magicItemId ? t('loot.magic') : t('loot.linked')}</span>}
                {focus === i && !it.magicItemId && !it.catalogId && matches(it.name).length > 0 && (
                  <ul className="parchment absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto p-1 text-sm shadow-xl" role="listbox">
                    {matches(it.name).map((m) => (
                      <li key={m.kind + m.id}>
                        <button type="button" role="option" aria-selected={false} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-parchment-200 dark:hover:bg-night-700" onMouseDown={(e) => e.preventDefault()} onClick={() => (setRow(i, { name: m.name, magicItemId: m.kind === 'magic' ? m.id : null, catalogId: m.kind === 'catalog' ? m.id : null }), setFocus(null))}>
                          <span className="flex-1">{m.name}</span>
                          <span className="text-xs text-parchment-700 dark:text-parchment-400">{m.hint}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <TargetSelect value={it.target} onChange={(v) => setRow(i, { target: v })} />
              {items.length > 1 && (
                <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t('common.delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {items.length < 30 && (
            <button type="button" className="btn-ghost !px-2 text-sm" onClick={() => setItems([...items, { name: '', qty: 1, target: items[items.length - 1]?.target ?? 'party', magicItemId: null, catalogId: null }])}>
              + {t('loot.addItem')}
            </button>
          )}
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || empty}>
            {busy ? <Spinner className="h-4 w-4" /> : <Coins className="h-4 w-4" />}
            {t('loot.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
