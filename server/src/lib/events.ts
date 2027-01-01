import type { Response } from 'express';
import { prisma } from './prisma';
import { logger } from './logger';
import type { DisplayRollDto, EffectName, MapStrokeDto } from '@zauberbuch/shared';

/**
 * Live-Aktualisierung per Server-Sent Events.
 * Der Server schickt nur kurze Signale („Infotafel von Geschichte X geändert“) – keine Inhalte. Die Browser laden
 * den betroffenen Bereich daraufhin über die normale API nach; dabei gelten wie immer die Rechte.
 */
export type LiveEvent =
  | { type: 'board'; storyId: string }
  | { type: 'chat'; storyId: string }
  | { type: 'notifications' }
  | { type: 'combat'; storyId: string; encounterId?: string }
  /** Zugwechsel im Kampf: wer ist dran, wer folgt (userId = Besitzer des Charakters) */
  | { type: 'turn'; storyId: string; encounterId: string; round: number; name: string; userId: string | null; nextName: string | null; nextUserId: string | null }
  | { type: 'dice'; storyId: string }
  | { type: 'polls'; storyId: string }
  /** by = zeigender DM (bei ihm öffnet sich nichts) */
  | { type: 'handout'; storyId: string; handoutId: string; by: string }
  | { type: 'party'; storyId: string }
  | { type: 'shop'; storyId: string }
  | { type: 'travel'; storyId: string }
  | { type: 'calendar'; storyId: string }
  | { type: 'maps'; storyId: string }
  /** Behälter auf einer Karte geändert; open = gerade geöffnet (öffnet sich groß) */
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
  /** Fortschrittsuhren (verborgene nur an DMs) */
  | { type: 'clocks'; storyId: string }
  | { type: 'quests'; storyId: string }
  | { type: 'map_ping'; storyId: string; mapId: string; x: number; y: number; by: string; userId: string }
  /** Zeichnung auf einer Karte: live = entsteht gerade, add = fertiger Strich, remove = weggewischte Striche */
  | { type: 'map_draw'; storyId: string; mapId: string; live?: MapStrokeDto; add?: MapStrokeDto; remove?: string[] }
  /** Karte bei den Spielern groß öffnen */
  | { type: 'map_show'; storyId: string; mapId: string; by: string }
  /** Bogen geändert (Mitbearbeiter, Gruppenkasse, Kampf …) – offene Bögen übernehmen die Änderungen; updatedAt = dieser Stand */
  | { type: 'character'; characterId: string; updatedAt?: string }
  /** Persönliche Notizen eines Bogens geändert (Besitzer und Mitbearbeiter) */
  | { type: 'character_notes'; characterId: string }
  /** Meilenstein freigegeben: der Stufenaufstieg öffnet sich beim Besitzer */
  | { type: 'level_up'; storyId: string; characterId: string }
  /** Tisch-Anzeige: anderer Inhalt oder neuer Link */
  | { type: 'display'; storyId: string }
  /** neues Quest-Angebot für diesen Spieler (öffnet sich groß) */
  | { type: 'quest_offer'; storyId: string; questId: string }
  /** schwarzes Brett geöffnet */
  | { type: 'quest_board'; storyId: string; boardId: string }
  /** Rettungswurf angefordert (an die Spieler der betroffenen Charaktere) */
  | { type: 'save_request'; storyId: string; encounterId: string }
  | { type: 'factions'; storyId: string }
  | { type: 'plans'; storyId: string }
  /** laufende Effekte eines Charakters (Besitzer und DM) */
  | { type: 'effects'; storyId: string | null; characterId: string }
  /** Spielabend gestartet, geändert oder beendet */
  | { type: 'game_night'; storyId: string }
  /** nur an Tisch-Anzeigen: Wurf groß einblenden */
  | { type: 'display_roll'; storyId: string; roll: DisplayRollDto }
  /** nur an Tisch-Anzeigen: kurzes Geräusch über der Musik abspielen (soundId = eigene Datei) oder alle anhalten */
  | { type: 'display_sound'; storyId: string; volume: number; effect?: EffectName; soundId?: string; stop?: boolean }
  | { type: 'roll_request'; storyId: string; requestId: string }
  | { type: 'initiative_request'; storyId: string; encounterId: string }
  /** Gelegenheitsangriff möglich (Figur hat die Reichweite von Gegnern verlassen) */
  /** nur DM: Falle ausgelöst */
  | { type: 'trap_triggered'; storyId: string; mapId: string; trapId: string; label: string; note: string; token: string; x: number; y: number }
  /** nur DM: ein Spieler hat einen Hebel umgelegt (name leer = eingebautes Objekt) */
  | { type: 'lever_pulled'; storyId: string; mapId: string; name: string; token: string; x: number; y: number }
  | { type: 'opportunity'; storyId: string; mapId: string; tokenId: string; mover: string; attackers: { tokenId: string; name: string }[] };

interface Client {
  userId: string;
  role: string;
  sessionId?: string;
  res: Response;
}

const HEARTBEAT_MS = 25_000;
const clients = new Set<Client>();

/** Tisch-Anzeigen (ohne Anmeldung, über den geheimen Link einer Geschichte) */
interface DisplayClient {
  storyId: string;
  res: Response;
}
const displays = new Set<DisplayClient>();
/** Ereignisse, die eine Tisch-Anzeige bekommt (nur Signale; Inhalte lädt sie über ihren Link nach) */
const DISPLAY_EVENTS = new Set<LiveEvent['type']>(['maps', 'combat', 'map_ping', 'map_draw', 'display', 'quests', 'display_roll', 'display_sound', 'dice', 'turn', 'clocks']);

function openStream(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  res.write('event: ready\ndata: {}\n\n');
  const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  beat.unref();
  return beat;
}

/** Live-Verbindung einer Tisch-Anzeige registrieren */
export function addDisplayClient(storyId: string, res: Response) {
  const beat = openStream(res);
  const client: DisplayClient = { storyId, res };
  displays.add(client);
  const close = () => {
    clearInterval(beat);
    displays.delete(client);
  };
  res.on('close', close);
  res.on('error', close);
}

/** Tisch-Anzeigen einer Geschichte trennen (Link widerrufen oder erneuert) */
export function closeDisplayClients(storyId: string) {
  for (const d of [...displays]) {
    if (d.storyId !== storyId) continue;
    displays.delete(d);
    d.res.end();
  }
}

/** Wie viele Tisch-Anzeigen einer Geschichte sind gerade verbunden? */
export const displayCount = (storyId: string) => [...displays].filter((d) => d.storyId === storyId).length;

export function publishToDisplays(storyId: string, event: LiveEvent) {
  if (!DISPLAY_EVENTS.has(event.type)) return;
  const anonymous = (s?: MapStrokeDto) => s && { ...s, userId: '' };
  // Pings und Zeichnungen ohne Benutzerkennung weitergeben
  const safe = event.type === 'map_draw' ? { ...event, live: anonymous(event.live), add: anonymous(event.add) } : event.type === 'map_ping' ? { ...event, userId: '' } : event.type === 'turn' ? { ...event, userId: null, nextUserId: null } : event;
  const payload = `event: change\ndata: ${JSON.stringify(safe)}\n\n`;
  for (const d of displays) {
    if (d.storyId !== storyId) continue;
    try {
      d.res.write(payload);
    } catch (err) {
      logger.warn(`Live-Ereignis (Tisch-Anzeige) konnte nicht gesendet werden: ${String(err)}`);
    }
  }
}

/** Neue SSE-Verbindung registrieren (bleibt offen, bis der Browser sie schließt) */
export function addClient(user: { id: string; role: string }, res: Response, sessionId?: string) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  // nginx (auch Nginx Proxy Manager) puffert diese Antwort dann nicht
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  res.write('event: ready\ndata: {}\n\n');

  const client: Client = { userId: user.id, role: user.role, sessionId, res };
  clients.add(client);
  // Kommentarzeile hält Proxys (Standard-Timeout 60 s) und Router wach
  const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  beat.unref();
  const close = () => {
    clearInterval(beat);
    clients.delete(client);
  };
  res.on('close', close);
  res.on('error', close);
}

/** Live-Verbindungen abgemeldeter Geräte schließen (keep = dieses Gerät behalten) */
export function closeClients(userId: string, opts: { sessionId?: string; keep?: string } = {}) {
  for (const c of [...clients]) {
    if (c.userId !== userId) continue;
    if (opts.sessionId && c.sessionId !== opts.sessionId) continue;
    if (opts.keep && c.sessionId === opts.keep) continue;
    clients.delete(c);
    c.res.end();
  }
}

function send(filter: (c: Client) => boolean, event: LiveEvent) {
  const payload = `event: change\ndata: ${JSON.stringify(event)}\n\n`;
  for (const c of clients) {
    if (!filter(c)) continue;
    try {
      c.res.write(payload);
    } catch (err) {
      logger.warn(`Live-Ereignis konnte nicht gesendet werden: ${String(err)}`);
    }
  }
}

/** An bestimmte Benutzer */
export function publishToUsers(userIds: Iterable<string>, event: LiveEvent) {
  const ids = new Set(userIds);
  if (ids.size === 0 || clients.size === 0) return;
  send((c) => ids.has(c.userId), event);
}

/** An alle, die eine Geschichte sehen: Mitglieder und Admins (Admins sehen jede Geschichte); only = nur ein Teil davon („player“ samt Tisch-Anzeige) */
export function publishToStory(storyId: string, event: LiveEvent, only?: 'dm' | 'player') {
  if (only !== 'dm' && displays.size > 0) publishToDisplays(storyId, event);
  if (clients.size === 0) return;
  prisma.storyMember
    .findMany({ where: { storyId }, select: { userId: true, role: true } })
    .then((rows) => {
      const role = new Map(rows.map((r) => [r.userId, r.role]));
      // wie roleFromMembership: Admins leiten jede Geschichte, außer sie spielen darin selbst mit
      const of = (c: Client) => role.get(c.userId) ?? (c.role === 'admin' ? 'dm' : null);
      send((c) => (only ? of(c) === only : of(c) !== null), event);
    })
    .catch((err) => logger.warn(`Live-Ereignis: Mitglieder konnten nicht geladen werden: ${String(err)}`));
}

/** Hat der Benutzer die App gerade geöffnet (Live-Verbindung)? */
export const isUserConnected = (userId: string) => [...clients].some((c) => c.userId === userId);

/** Anzahl offener Verbindungen (für Tests) */
export const liveClientCount = () => clients.size;

/** Beim Herunterfahren alle Verbindungen schließen, sonst wartet server.close() ewig */
export function closeAllClients() {
  for (const c of clients) c.res.end();
  clients.clear();
  for (const d of displays) d.res.end();
  displays.clear();
}

/** Öffentlichen Wurf kurz groß auf den Tisch-Anzeigen der Geschichte zeigen (falls eingeschaltet) */
export async function showRollOnDisplay(storyId: string, roll: DisplayRollDto) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { displayToken: true, displayRolls: true } });
  if (story?.displayToken && story.displayRolls) publishToDisplays(storyId, { type: 'display_roll', storyId, roll });
}
