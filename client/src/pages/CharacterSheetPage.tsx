import { ConcentrationWatch } from '../components/sheet/Casting';
import { CharacterVersions } from '../components/sheet/CharacterVersions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, Check, CloudOff, Eye, History, MessageCircle, Printer } from 'lucide-react';
import { useChat } from '../components/chat/Chat';
import { printPage, useLiveEventRaw } from '../hooks/useLiveEvents';
import { DEFAULT_LANGUAGES, DEFAULT_LIFESTYLES, DEFAULT_TOOLS, applySheetPatch, characterSheetSchema, deepEqual, fillRowIds, mergeSheets, sheetPatch, type CharacterDto, type CharacterItemsDto, type CharacterSheet, type CatalogItemDto } from '@zauberbuch/shared';
import { api, ApiError, saveCharacterKeepalive } from '../lib/api';
import { getPendingSheet, isNetworkError, pendingPatch, storePendingSheet, syncPendingSheets } from '../lib/offlineSheets';
import { errorMessage } from '../lib/errors';
import { Alert, PageSpinner, Spinner } from '../components/ui';
import { SheetContext, setIn, type Path, type SheetCtx } from '../components/sheet/SheetContext';
import { IdentityHeader, InspirationControl, MainTab, MilestoneControl } from '../components/sheet/MainTab';
import { FeaturesTab } from '../components/sheet/FeaturesTab';
import { BackgroundTab, PhysicalHeader } from '../components/sheet/BackgroundTab';
import { SpellsTab } from '../components/sheet/SpellsTab';
import { SettingsTab } from '../components/sheet/SettingsTab';
import { NotesTab } from '../components/sheet/NotesTab';
import { ItemsTab } from '../components/sheet/ItemsTab';
import { CompanionsTab } from '../components/sheet/CompanionsTab';

const TABS = ['main', 'features', 'background', 'spells', 'items', 'companions'] as const;
/** „Einstellungen“ nur für Besitzer, DM und Admin; nicht im Druck */
type Tab = (typeof TABS)[number] | 'notes' | 'settings';
type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'offline';

/** Kennung für neue Zeilen; zufällig, damit zwei gleichzeitig angelegte nicht verwechselt werden */
const newRowId = () => Math.random().toString(36).slice(2, 12);

export function CharacterSheetPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  // Herkunft (Kampf, DM-Bildschirm) merken: der Wechsel des Reiters verwirft den Zustand der Adresse
  const location = useLocation();
  const [from] = useState(() => (location.state as { from?: { to: string; label: string } } | null)?.from ?? null);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') ?? '';
  const [character, setCharacter] = useState<CharacterDto | null>(null);
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [versionsOpen, setVersionsOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** angezeigter Stand (sofort, auch zwischen zwei Renderdurchläufen) */
  const local = useRef<CharacterSheet | null>(null);
  /** letzter bekannter Stand des Servers und sein Zeitpunkt: Unterschiede dazu sind eigene, ungespeicherte Änderungen */
  const base = useRef<CharacterSheet | null>(null);
  const baseAt = useRef<string | null>(null);
  /** eigene Änderungen noch nicht gespeichert */
  const dirty = useRef(false);
  /** Speichern oder Offline-Abgleich läuft; solange wird nichts nachgeladen */
  const busy = useRef(false);
  const refreshWanted = useRef(false);

  const show = useCallback((s: CharacterSheet) => {
    local.current = s;
    setSheet(s);
  }, []);

  /** Stand des Servers übernehmen; eigene Änderungen seit `since` (gesendeter bzw. letzter bekannter Stand) bleiben */
  const adopt = useCallback(
    (c: CharacterDto, since: CharacterSheet | null = base.current) => {
      const server = characterSheetSchema.parse(c.data);
      const next = since && local.current ? mergeSheets(since, local.current, server) : server;
      base.current = server;
      baseAt.current = c.updatedAt;
      dirty.current = !deepEqual(next, server);
      show(next);
      if (dirty.current) {
        setSaveState((x) => (x === 'error' ? x : 'dirty'));
        // ein schon geplantes Speichern nicht verschieben, sonst käme es nie dran, während andere laufend ändern
        timer.current ??= window.setTimeout(() => void flushRef.current(), 800);
      }
    },
    [show],
  );

  const refresh = useCallback(() => {
    if (!id || !base.current) return;
    if (busy.current) return void (refreshWanted.current = true);
    api.character(id).then(({ character: c }) => {
      setCharacter((prev) => (prev ? { ...prev, milestoneLevel: c.milestoneLevel, advancement: c.advancement } : prev));
      // inzwischen läuft ein Speichern: danach noch einmal
      if (busy.current) return void (refreshWanted.current = true);
      if (getPendingSheet(id) || (baseAt.current && c.updatedAt < baseAt.current)) return;
      adopt(c);
    }, () => undefined);
  }, [id, adopt]);
  const release = useCallback(() => {
    busy.current = false;
    if (refreshWanted.current) {
      refreshWanted.current = false;
      refresh();
    }
  }, [refresh]);

  useEffect(() => {
    if (!id) return;
    api
      .character(id)
      .then(({ character: c }) => {
        setCharacter(c);
        const server = characterSheetSchema.parse(c.data);
        base.current = server;
        baseAt.current = c.updatedAt;
        // Offline geänderter Stand auf diesem Gerät: seine Änderungen gelten zusätzlich
        const stored = getPendingSheet(id);
        const patch = stored && pendingPatch(stored);
        show(patch ? applySheetPatch(server, patch) : stored ? stored.data : server);
        if (stored) {
          setSaveState('offline');
          if (navigator.onLine) void syncNow();
        }
      })
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /** Offline gespeicherte Änderungen hochladen */
  const syncNow = useCallback(async () => {
    if (!id || busy.current || !getPendingSheet(id)) return;
    busy.current = true;
    setSaveState('saving');
    try {
      // was bis hier angezeigt wird, liegt im Offline-Stand
      if (dirty.current && local.current) {
        storePendingSheet(id, { data: local.current, base: base.current, name: local.current.identity.name, baseUpdatedAt: baseAt.current });
        dirty.current = false;
      }
      const sent = local.current;
      await syncPendingSheets();
      if (getPendingSheet(id)) return setSaveState('offline');
      const { character: c } = await api.character(id);
      setCharacter(c);
      setSaveState('saved');
      adopt(c, sent);
    } catch {
      // hochgeladen, aber nicht neu geladen: holt das nächste Signal nach
      refreshWanted.current = true;
      setSaveState('saved');
    } finally {
      release();
    }
  }, [id, adopt, release]);
  useEffect(() => {
    const on = () => void syncNow();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [syncNow]);

  // Magische Gegenstände des Bogens (Reiter und Einstimmung)
  const [itemData, setItemData] = useState<CharacterItemsDto | null>(null);
  const reloadItems = useCallback(() => {
    if (!id) return;
    api
      .characterItems(id)
      .then(setItemData)
      .catch(() => setItemData((d) => d ?? { items: [], potions: [], canTransfer: false, revealStoryId: null, targets: [] }));
  }, [id]);
  useEffect(reloadItems, [reloadItems]);

  // Andere haben den Bogen geändert (Mitbearbeiter, DM im Kampf, Gruppenkasse …) oder die Verbindung war weg
  useLiveEventRaw((e) => {
    if (e.type === 'resync') return (reloadItems(), refresh());
    if ((e.type !== 'character' && e.type !== 'level_up') || e.characterId !== id) return;
    // Stufe vom DM: der Aufstieg öffnet sich direkt
    if (e.type === 'level_up') setSearchParams((p) => (p.set('levelup', '1'), p), { replace: true });
    // eigenes Speichern: dieser Stand ist schon bekannt
    else if (e.updatedAt && baseAt.current && e.updatedAt <= baseAt.current) return;
    // Beute, Weitergabe oder vom DM aufgedeckt
    else if (!e.updatedAt) reloadItems();
    refresh();
  });

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const data = local.current;
    // läuft schon ein Speichern, geht es danach weiter
    if (!id || !data || !base.current || !dirty.current || busy.current) return;
    const patch = sheetPatch(base.current, data);
    dirty.current = false;
    if (!patch) return setSaveState('saved');
    busy.current = true;
    setSaveState('saving');
    try {
      if (getPendingSheet(id)) throw new ApiError(0, 'network', 'pending offline changes');
      const r = await api.patchCharacter(id, patch);
      setCharacter((prev) => (prev ? { ...prev, milestoneLevel: r.character.milestoneLevel } : prev));
      setSaveState('saved');
      adopt(r.character, data);
    } catch (err) {
      if (isNetworkError(err)) {
        // ohne Netz: auf dem Gerät ablegen, später hochladen
        storePendingSheet(id, { data: local.current ?? data, base: base.current, name: data.identity.name, baseUpdatedAt: baseAt.current });
        dirty.current = false;
        setSaveState('offline');
      } else {
        dirty.current = true;
        setSaveState('error');
      }
    } finally {
      release();
    }
  }, [id, adopt, release]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // Beim Verlassen der Seite / Schließen des Tabs ungespeicherte Änderungen sichern
  useEffect(() => {
    const onHide = () => {
      const data = local.current;
      const patch = dirty.current && data && base.current && sheetPatch(base.current, data);
      if (!id || !data || !patch) return;
      if (!navigator.onLine || getPendingSheet(id)) storePendingSheet(id, { data, base: base.current, name: data.identity.name, baseUpdatedAt: baseAt.current });
      else saveCharacterKeepalive(id, patch);
      dirty.current = false;
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      onHide();
    };
  }, [id]);

  // Gedruckt wird immer im hellen Design (dunkler Modus würde dunkle Kästen aufs Papier bringen)
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    const before = () => {
      wasDark = root.classList.contains('dark');
      if (wasDark) root.classList.remove('dark');
    };
    const after = () => {
      if (wasDark) root.classList.add('dark');
      wasDark = false;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const canEdit = Boolean(character?.canEdit);
  const chat = useChat();
  const navTabs: readonly Tab[] = character?.canManageSettings ? [...TABS, 'notes', 'settings'] : [...TABS, 'notes'];
  const tab: Tab = (navTabs as readonly string[]).includes(requestedTab) ? (requestedTab as Tab) : 'main';

  const set = useCallback(
    (path: Path, value: unknown) => {
      if (!canEdit || !local.current) return;
      const next = setIn(local.current, path, value);
      fillRowIds(next, newRowId);
      dirty.current = true;
      show(next);
      setSaveState('dirty');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flushRef.current(), 800);
    },
    [canEdit, show],
  );

  const lifestyles = character?.lifestyles;
  const languages = character?.languages;
  const tools = character?.tools;
  const gods = character?.gods;
  const items = useMemo(() => ({ data: itemData, reload: reloadItems }), [itemData, reloadItems]);

  // Gegenstands-Datenbank der Geschichte (bzw. Standard) für das Inventar
  const [catalog, setCatalog] = useState<CatalogItemDto[]>([]);
  const catalogStoryId = character?.story?.id ?? null;
  // Erlaubte Quellen der Geschichte des Bogens (null = alle)
  const storySources = character?.sources ?? null;
  // Meilenstein-Aufstieg (DM gibt frei, Besitzer steigt auf)
  const characterId = character?.id;
  const milestone = useMemo(
    () => ({
      active: character?.advancement === 'milestone',
      level: character?.milestoneLevel ?? null,
      isStoryDm: character?.isStoryDm ?? false,
      grant: async (level: number | null) => {
        if (!characterId) return;
        const r = await api.grantMilestone(characterId, level);
        setCharacter((c) => (c ? { ...c, milestoneLevel: r.character.milestoneLevel } : c));
      },
      inspire: async (value: boolean, reason: string) => {
        if (!characterId) return;
        const r = await api.setInspiration(characterId, value, reason);
        adopt(r.character);
      },
    }),
    [character?.advancement, character?.milestoneLevel, character?.isStoryDm, characterId, adopt],
  );
  useEffect(() => {
    if (!character) return;
    api
      .catalog(catalogStoryId)
      .then((r) => setCatalog(r.items))
      .catch(() => setCatalog([]));
  }, [catalogStoryId, character?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo<SheetCtx | null>(
    () =>
      sheet
        ? {
            sheet,
            set,
            readOnly: !canEdit,
            lifestyles: lifestyles ?? DEFAULT_LIFESTYLES,
            languages: languages ?? DEFAULT_LANGUAGES,
            tools: tools ?? DEFAULT_TOOLS,
            gods: gods ?? [],
            items,
            catalog,
            storyId: catalogStoryId,
            characterId: id ?? null,
            sources: storySources,
            milestone,
          }
        : null,
    [sheet, set, canEdit, lifestyles, languages, tools, gods, items, catalog, catalogStoryId, storySources, milestone],
  );

  useEffect(() => {
    const name = sheet?.identity.name;
    document.title = `${name || t('characters.unnamed')} · ${t('app.title')}`;
    return () => {
      document.title = t('app.title');
    };
  }, [sheet?.identity.name, t]);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!character || !sheet || !ctx) return <PageSpinner />;

  const backTo = from?.to ?? '/characters';
  const status = {
    saved: { icon: <Check className="h-4 w-4" />, text: t('characters.saved'), cls: 'text-emerald-700 dark:text-emerald-400' },
    dirty: { icon: <span className="h-2 w-2 rounded-full bg-amber-500" />, text: t('characters.unsaved'), cls: 'text-amber-700 dark:text-amber-400' },
    saving: { icon: <Spinner className="h-4 w-4" />, text: t('characters.saving'), cls: 'text-parchment-700 dark:text-parchment-300' },
    error: { icon: <AlertTriangle className="h-4 w-4" />, text: t('characters.saveError'), cls: 'text-red-700 dark:text-red-400' },
    offline: { icon: <CloudOff className="h-4 w-4" />, text: t('offline.sheetPending'), cls: 'text-amber-700 dark:text-amber-400' },
  }[saveState];

  return (
    <SheetContext.Provider value={ctx}>
      <ConcentrationWatch />
      {versionsOpen && sheet && character && (
        <CharacterVersions
          characterId={character.id}
          current={sheet}
          onClose={() => setVersionsOpen(false)}
          onRestored={(c) => {
            // ungespeicherte Änderungen verwerfen, wiederhergestellten Stand übernehmen
            window.clearTimeout(timer.current);
            setCharacter(c);
            setSaveState('saved');
            adopt(c, null);
            setVersionsOpen(false);
          }}
        />
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <Link to={backTo} className="btn-ghost !px-2">
          <ArrowLeft className="h-4 w-4" />
          {from ? t('characters.backFrom', { name: from.label }) : canEdit ? t('characters.back') : t('characters.backAdmin')}
        </Link>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {canEdit && !character.isOwner && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
              {t('characters.coEditing', { owner: character.owner?.username ?? '' })}
            </span>
          )}
          {canEdit ? (
            <span className={`inline-flex items-center gap-1.5 text-sm ${status.cls}`} role="status" aria-live="polite">
              {status.icon}
              {status.text}
              {saveState === 'error' && (
                <button type="button" className="underline" onClick={() => void flush()}>
                  {t('common.retry')}
                </button>
              )}
              {saveState === 'offline' && (
                <button type="button" className="underline" onClick={() => void syncNow()}>
                  {t('offline.syncNow')}
                </button>
              )}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-200">
              <Eye className="h-4 w-4" />
              {t('characters.readOnly', { owner: character.owner?.username ?? '' })}
            </span>
          )}
          {!canEdit && <InspirationControl />}
          {!canEdit && <MilestoneControl />}
          {chat && character.story && (
            <button type="button" className="btn-icon" onClick={() => chat.openChat({ storyId: character.story!.id, characterId: character.isOwner ? character.id : null })} title={t('chat.openFromSheet')} aria-label={t('chat.openFromSheet')}>
              <MessageCircle className="h-5 w-5" />
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-icon" onClick={() => setVersionsOpen(true)} title={t('versions.title')} aria-label={t('versions.title')}>
              <History className="h-5 w-5" />
            </button>
          )}
          <button type="button" className="btn-icon" onClick={printPage} title={t('characters.print')} aria-label={t('characters.print')}>
            <Printer className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="character-sheet min-w-0 space-y-4">
        <fieldset disabled={!canEdit} className="sheet-box grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div>
            <input
              className="sheet-input font-display !text-2xl font-bold sm:!text-3xl"
              value={sheet.identity.name}
              maxLength={100}
              onChange={(e) => set(['identity', 'name'], e.target.value)}
              aria-label={t('sheet.characterName')}
              placeholder={t('characters.unnamed')}
            />
            <span className="sheet-label">{t('sheet.characterName')}</span>
          </div>
          {tab === 'background' ? (
            <>
              <div className="print:hidden">
                <PhysicalHeader />
              </div>
              <div className="hidden print:block">
                <IdentityHeader />
              </div>
            </>
          ) : (
            <IdentityHeader />
          )}
        </fieldset>

        <nav role="tablist" className="flex gap-1 overflow-x-auto border-b border-parchment-400/60 print:hidden dark:border-night-700">
          {navTabs.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setSearchParams(k === 'main' ? {} : { tab: k }, { replace: true })}
              className={`whitespace-nowrap border-b-2 px-4 py-2 font-display text-sm font-semibold ${
                tab === k
                  ? 'border-parchment-800 text-ink dark:border-parchment-300 dark:text-parchment-50'
                  : 'border-transparent text-parchment-700 hover:text-ink dark:text-parchment-400 dark:hover:text-parchment-100'
              }`}
            >
              {t(`sheet.tabs.${k}`)}
            </button>
          ))}
        </nav>

        {/* Reiterleiste liegt außerhalb, damit sie auch im Nur-Lesen-Modus bedienbar bleibt */}
        {/* Beim Drucken werden alle Seiten des Bogens ausgegeben, jede auf einer neuen Seite */}
        {/* Magische Gegenstände bleiben auch nur lesend anklickbar: Karte ansehen, als DM aufdecken */}
        <div className="min-w-0 space-y-4">
          {TABS.map((k, i) => (
            <fieldset key={k} disabled={!canEdit && k !== 'items'} className={`min-w-0 ${tab === k ? '' : 'hidden print:block'} ${i > 0 ? 'print-page' : ''} space-y-4`}>
              {k === 'main' && <MainTab />}
              {k === 'features' && <FeaturesTab />}
              {k === 'background' && (
                <>
                  <div className="sheet-box hidden print:block">
                    <PhysicalHeader />
                  </div>
                  <BackgroundTab />
                </>
              )}
              {k === 'spells' && <SpellsTab />}
              {k === 'items' && <ItemsTab characterId={character.id} />}
              {k === 'companions' && <CompanionsTab />}
            </fieldset>
          ))}
        </div>
        {/* Persönliche Notizen außerhalb des Bogens (eigene Rechte, nicht gedruckt) */}
        {tab === 'notes' && (
          <div className="print:hidden">
            <NotesTab characterId={character.id} />
          </div>
        )}
        {/* Einstellungen außerhalb des Bogens: auch DM/Admin (nur lesend im Bogen) dürfen sie ändern */}
        {tab === 'settings' && character.canManageSettings && (
          <SettingsTab
            characterId={character.id}
            ownerName={character.owner?.username ?? ''}
            onStoryChange={(story) => {
              setCharacter((c) => (c ? { ...c, story } : c));
              // Lebensstil-Tabelle der (neuen) Geschichte übernehmen
              api
                .character(character.id)
                .then((r) =>
                  setCharacter((c) =>
                    c
                      ? {
                          ...c,
                          lifestyles: r.character.lifestyles,
                          languages: r.character.languages,
                          tools: r.character.tools,
                          gods: r.character.gods,
                          sources: r.character.sources,
                          advancement: r.character.advancement,
                          isStoryDm: r.character.isStoryDm,
                          milestoneLevel: r.character.milestoneLevel,
                          story: r.character.story,
                        }
                      : c,
                  ),
                )
                .catch(() => undefined);
            }}
          />
        )}
      </div>
    </SheetContext.Provider>
  );
}
