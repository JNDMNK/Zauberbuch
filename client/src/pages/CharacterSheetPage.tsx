import { ConcentrationWatch } from '../components/sheet/Casting';
import { CharacterVersions } from '../components/sheet/CharacterVersions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, Check, CloudOff, Eye, History, MessageCircle, Printer } from 'lucide-react';
import { useChat } from '../components/chat/Chat';
import { printPage, useLiveEventRaw } from '../hooks/useLiveEvents';
import { DEFAULT_LANGUAGES, DEFAULT_LIFESTYLES, DEFAULT_TOOLS, characterSheetSchema, type CharacterDto, type CharacterItemsDto, type CharacterSheet, type CatalogItemDto } from '@zauberbuch/shared';
import { api, ApiError, saveCharacterKeepalive } from '../lib/api';
import { getPendingSheet, isNetworkError, storePendingSheet, syncPendingSheets } from '../lib/offlineSheets';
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
  const pending = useRef<CharacterSheet | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** Server-Stand (updatedAt), auf dem die Änderungen beruhen – für Offline-Abgleich */
  const baseRef = useRef<string | null>(null);
  useEffect(() => {
    if (character && !baseRef.current) baseRef.current = character.updatedAt;
  }, [character]);

  useEffect(() => {
    if (!id) return;
    api
      .character(id)
      .then(({ character: c }) => {
        setCharacter(c);
        // Offline geänderter Stand auf diesem Gerät ist neuer als der geladene
        const local = getPendingSheet(id);
        setSheet(local ? local.data : characterSheetSchema.parse(c.data));
        if (local) {
          setSaveState('offline');
          if (navigator.onLine) void syncNow();
        }
      })
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /** Offline gespeicherte Änderungen hochladen */
  const syncNow = useCallback(async () => {
    if (!id || !getPendingSheet(id)) return;
    setSaveState('saving');
    await syncPendingSheets();
    if (getPendingSheet(id)) return void setSaveState('offline');
    setSaveState(pending.current ? 'dirty' : 'saved');
    api.character(id).then(({ character: c }) => {
      setCharacter(c);
      if (!pending.current) setSheet(characterSheetSchema.parse(c.data));
    }, () => undefined);
  }, [id]);
  useEffect(() => {
    const on = () => void syncNow();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [syncNow]);

  // Vom Server geändert (Gruppenkasse, EP vom DM): Münzen, Inventar und EP neu laden, eigene ungespeicherte Änderungen bleiben
  useLiveEventRaw((e) => {
    if ((e.type !== 'character' && e.type !== 'level_up') || e.characterId !== id) return;
    const levelUp = e.type === 'level_up';
    const rest = e.type === 'character' && e.rest;
    api.character(e.characterId).then(({ character: c }) => {
      setCharacter((prev) => (prev ? { ...prev, milestoneLevel: c.milestoneLevel, advancement: c.advancement } : prev));
      if (levelUp) {
        // Stufe vom DM: der Aufstieg öffnet sich direkt
        setSearchParams((p) => (p.set('levelup', '1'), p), { replace: true });
        return;
      }
      const server = characterSheetSchema.parse(c.data);
      const merge = (s: CharacterSheet): CharacterSheet => ({
        ...s,
        coins: server.coins,
        inventory: server.inventory,
        inspiration: server.inspiration,
        identity: { ...s.identity, xp: server.identity.xp },
        // Todesrettungswürfe aus der Kampfhilfe (bei natürlicher 20 auch 1 TP)
        combat: { ...s.combat, deathSuccesses: server.combat.deathSuccesses, deathFailures: server.combat.deathFailures, hpCurrent: server.combat.hpCurrent > 0 && s.combat.hpCurrent <= 0 ? server.combat.hpCurrent : s.combat.hpCurrent, ...(rest && { hpCurrent: server.combat.hpCurrent, hpTemp: server.combat.hpTemp, hitDiceCurrent: server.combat.hitDiceCurrent }) },
        // lange Rast der Gruppe
        ...(rest && { resources: server.resources, spellcasting: { ...s.spellcasting, slots: server.spellcasting.slots, concentration: server.spellcasting.concentration } }),
      });
      if (pending.current) pending.current = merge(pending.current);
      setSheet((prev) => (prev ? merge(prev) : server));
    }, () => undefined);
  });

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const data = pending.current;
    if (!id || !data) return;
    pending.current = null;
    setSaveState('saving');
    try {
      if (getPendingSheet(id)) throw new ApiError(0, 'network', 'pending offline changes');
      const r = await api.saveCharacter(id, data);
      baseRef.current = r.character.updatedAt;
      setSaveState(pending.current ? 'dirty' : 'saved');
    } catch (err) {
      if (isNetworkError(err)) {
        // ohne Netz: auf dem Gerät ablegen, später hochladen
        storePendingSheet(id, { data: pending.current ?? data, name: data.identity.name, baseUpdatedAt: baseRef.current });
        pending.current = null;
        setSaveState('offline');
        return;
      }
      pending.current = pending.current ?? data;
      setSaveState('error');
    }
  }, [id]);

  // Beim Verlassen der Seite / Schließen des Tabs ungespeicherte Änderungen sichern
  useEffect(() => {
    const onHide = () => {
      if (id && pending.current) {
        if (!navigator.onLine || getPendingSheet(id)) storePendingSheet(id, { data: pending.current, name: pending.current.identity.name, baseUpdatedAt: baseRef.current });
        else saveCharacterKeepalive(id, pending.current);
        pending.current = null;
      }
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
      if (!canEdit) return;
      setSheet((prev) => {
        if (!prev) return prev;
        const next = setIn(prev, path, value);
        pending.current = next;
        return next;
      });
      setSaveState('dirty');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 800);
    },
    [canEdit, flush],
  );

  const lifestyles = character?.lifestyles;
  const languages = character?.languages;
  const tools = character?.tools;
  const gods = character?.gods;
  // Magische Gegenstände des Bogens (Reiter und Einstimmung)
  const [itemData, setItemData] = useState<CharacterItemsDto | null>(null);
  const reloadItems = useCallback(() => {
    if (!id) return;
    api
      .characterItems(id)
      .then(setItemData)
      .catch(() => setItemData({ items: [], canTransfer: false, targets: [] }));
  }, [id]);
  useEffect(reloadItems, [reloadItems]);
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
        setSheet((s) => (s ? { ...s, inspiration: r.character.data.inspiration } : s));
      },
    }),
    [character?.advancement, character?.milestoneLevel, character?.isStoryDm, characterId],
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
            pending.current = null;
            setCharacter(c);
            setSheet(characterSheetSchema.parse(c.data));
            setSaveState('saved');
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
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          {TABS.map((k, i) => (
            <div key={k} className={`${tab === k ? '' : 'hidden print:block'} ${i > 0 ? 'print-page' : ''} space-y-4`}>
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
            </div>
          ))}
        </fieldset>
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
