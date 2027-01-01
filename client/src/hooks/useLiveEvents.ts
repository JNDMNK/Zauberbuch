import { useEffect, useRef } from 'react';
import type { DisplayRollDto, EffectName, MapStrokeDto } from '@zauberbuch/shared';
import { useAuth } from '../context/AuthContext';

/**
 * Live-Aktualisierung per Server-Sent Events (`/api/events`).
 * Der Server meldet nur, *was* sich geändert hat; die Bereiche laden dann selbst nach. Nach einem Verbindungsabbruch
 * verbindet sich der Browser neu und alle Bereiche laden einmal nach (`resync`), damit nichts verpasst wird.
 * Die bisherigen Abfragen bleiben als seltenes Sicherheitsnetz bestehen.
 */
export type LiveEvent =
  | { type: 'board'; storyId: string }
  | { type: 'chat'; storyId: string }
  | { type: 'notifications' }
  | { type: 'combat'; storyId: string }
  | { type: 'turn'; storyId: string; encounterId: string; round: number; name: string; userId: string | null; nextName: string | null; nextUserId: string | null }
  | { type: 'dice'; storyId: string }
  | { type: 'polls'; storyId: string }
  | { type: 'handout'; storyId: string; handoutId: string; by: string }
  | { type: 'party'; storyId: string }
  | { type: 'shop'; storyId: string }
  | { type: 'travel'; storyId: string }
  | { type: 'calendar'; storyId: string }
  | { type: 'maps'; storyId: string }
  | { type: 'containers'; storyId: string; mapId: string; containerId: string; open?: boolean }
  /** nur DM: Brief geändert, mitgenommen oder übergeben */
  | { type: 'letters'; storyId: string }
  /** nur DM: Schlüssel angelegt, geändert oder gegeben */
  | { type: 'keys'; storyId: string }
  /** nur DM: ein Spieler war an einem Schloss (total = Wurf beim Knacken) */
  | { type: 'door_tried'; storyId: string; mapId: string; name: string; how: 'key' | 'pick'; success: boolean; total: number | null }
  /** Brief an einen Charakter übergeben (öffnet sich groß) */
  | { type: 'letter_given'; storyId: string; letterId: string; from: string }
  | { type: 'npcs'; storyId: string }
  | { type: 'relations'; storyId: string }
  | { type: 'quests'; storyId: string }
  | { type: 'map_ping'; storyId: string; mapId: string; x: number; y: number; by: string; userId: string }
  /** Zeichnung auf einer Karte: live = entsteht gerade, add = fertiger Strich, remove = weggewischte Striche */
  | { type: 'map_draw'; storyId: string; mapId: string; live?: MapStrokeDto; add?: MapStrokeDto; remove?: string[] }
  | { type: 'map_show'; storyId: string; mapId: string; by: string }
  | { type: 'character'; characterId: string; updatedAt?: string }
  | { type: 'character_notes'; characterId: string }
  /** Meilenstein freigegeben: der Stufenaufstieg öffnet sich beim Besitzer */
  | { type: 'level_up'; storyId: string; characterId: string }
  | { type: 'display'; storyId: string }
  | { type: 'quest_offer'; storyId: string; questId: string }
  | { type: 'quest_board'; storyId: string; boardId: string }
  | { type: 'save_request'; storyId: string; encounterId: string }
  | { type: 'factions'; storyId: string }
  | { type: 'clocks'; storyId: string }
  | { type: 'plans'; storyId: string }
  /** laufende Effekte eines Charakters (Besitzer und DM) */
  | { type: 'effects'; storyId: string | null; characterId: string }
  /** Spielabend gestartet, geändert oder beendet */
  | { type: 'game_night'; storyId: string }
  | { type: 'display_roll'; storyId: string; roll: DisplayRollDto }
  | { type: 'display_sound'; storyId: string; volume: number; effect?: EffectName; soundId?: string; stop?: boolean }
  | { type: 'roll_request'; storyId: string; requestId: string }
  | { type: 'initiative_request'; storyId: string; encounterId: string }
  | { type: 'trap_triggered'; storyId: string; mapId: string; trapId: string; label: string; note: string; token: string; x: number; y: number }
  | { type: 'lever_pulled'; storyId: string; mapId: string; name: string; token: string; x: number; y: number }
  | { type: 'opportunity'; storyId: string; mapId: string; tokenId: string; mover: string; attackers: { tokenId: string; name: string }[] }
  | { type: 'resync' };

type Handler = (e: LiveEvent) => void;
const handlers = new Set<Handler>();
const emit = (e: LiveEvent) => handlers.forEach((h) => h(e));
/** Ereignisse aus einer eigenen Verbindung einspeisen (Tisch-Anzeige ohne Anmeldung) */
export const emitLiveEvent = emit;

interface Connection {
  close: () => void;
}
let conn: Connection | null = null;
let wasReady = false;
let retry: number | null = null;
let wanted = false;
let paused = false;
let waitingForLoad = false;

function onReady() {
  // nach einem Abbruch alles einmal nachladen
  if (wasReady) emit({ type: 'resync' });
  wasReady = true;
}
function onChange(data: string) {
  try {
    emit(JSON.parse(data) as LiveEvent);
  } catch {
    /* unbekanntes Format ignorieren */
  }
}
function onClosed(c: Connection) {
  if (conn !== c) return;
  c.close();
  conn = null;
  retry ??= window.setTimeout(() => {
    retry = null;
    connect();
  }, 15_000);
}

function openInPage(): Connection | null {
  if (typeof EventSource === 'undefined') return null;
  const es = new EventSource('/api/events', { withCredentials: true });
  const c: Connection = { close: () => es.close() };
  es.addEventListener('ready', onReady);
  es.addEventListener('change', (m) => onChange((m as MessageEvent<string>).data));
  es.onerror = () => es.readyState === EventSource.CLOSED && onClosed(c);
  return c;
}

function connect() {
  if (conn || paused || !wanted) return;
  // Erst nach dem vollständigen Laden verbinden (sonst kann Safari das Laden als nie beendet ansehen)
  if (document.readyState !== 'complete') {
    if (!waitingForLoad) {
      waitingForLoad = true;
      window.addEventListener('load', () => ((waitingForLoad = false), window.setTimeout(connect, 0)), { once: true });
    }
    return;
  }
  conn = openInPage();
}

/**
 * Drucken (Knopf und ⌘P/Strg+P).
 * Safari/WebKit wertet die dauerhaft offene Live-Verbindung als „Seite lädt noch“ und verschiebt window.print()
 * bis zum Ende des Ladens – also endlos. Deshalb wird sie vor dem Drucken getrennt. Safari meldet „afterprint“ schon,
 * während der Druckdialog noch offen ist; verbunden wird daher erst wieder, wenn man danach etwas tut (Klick,
 * Taste), spätestens nach 2 Minuten. Beim Wiederverbinden lädt alles einmal nach.
 */
export function printPage() {
  if (conn || retry !== null) {
    paused = true;
    if (retry !== null) window.clearTimeout(retry);
    retry = null;
    conn?.close();
    conn = null;
    const since = Date.now();
    const resume = () => {
      if (!paused || Date.now() - since < 1500) return;
      paused = false;
      window.removeEventListener('pointerdown', resume, true);
      window.removeEventListener('keydown', resume, true);
      connect();
    };
    window.addEventListener('pointerdown', resume, true);
    window.addEventListener('keydown', resume, true);
    window.setTimeout(() => {
      if (paused) {
        paused = false;
        window.removeEventListener('pointerdown', resume, true);
        window.removeEventListener('keydown', resume, true);
        connect();
      }
    }, 120_000);
  }
  window.print();
}

function disconnect() {
  if (retry !== null) window.clearTimeout(retry);
  retry = null;
  conn?.close();
  conn = null;
  wasReady = false;
}

/** Hält die Verbindung, solange jemand angemeldet ist (einmal in der App einbinden) */
export function LiveEventsConnection() {
  const { user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    wanted = true;
    connect();
    // ⌘P / Strg+P über printPage leiten (sonst blockiert die Live-Verbindung den Druck in Safari)
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        printPage();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      wanted = false;
      disconnect();
    };
  }, [userId]);
  return null;
}

/**
 * Bei passenden Ereignissen `onChange` aufrufen (gebündelt: mehrere Signale kurz hintereinander lösen nur ein
 * Nachladen aus). `resync` passt immer.
 */
/** Jedes Ereignis einzeln und mit Inhalt erhalten (ohne Bündelung), z. B. um ein Handout sofort zu öffnen */
export function useLiveEventRaw(onEvent: (e: LiveEvent) => void) {
  const ref = useRef(onEvent);
  ref.current = onEvent;
  useEffect(() => {
    const h: Handler = (e) => ref.current(e);
    handlers.add(h);
    return () => {
      handlers.delete(h);
    };
  }, []);
}

export function useLiveEvent(match: (e: LiveEvent) => boolean, onChange: () => void) {
  const ref = useRef({ match, onChange });
  ref.current = { match, onChange };
  useEffect(() => {
    let timer: number | null = null;
    const h: Handler = (e) => {
      if (e.type !== 'resync' && !ref.current.match(e)) return;
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        ref.current.onChange();
      }, 250);
    };
    handlers.add(h);
    return () => {
      handlers.delete(h);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);
}
