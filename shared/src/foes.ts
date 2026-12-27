import { z } from 'zod';
import { cellAt, type MapGrid, type MapNote, type MapWall } from './maps';
import { findRooms, OUTSIDE, type Rooms } from './daylight';

/**
 * Monster, die der DM beim Bauen an ihren Platz stellt (nur DM). Werte kommen erst beim Start des Kampfs aus der
 * Monster-Datenbank; Name und Größe stehen als Kopie dabei, damit sie auch ohne die Datenbank zu zeichnen sind.
 */
export const MAX_FOES = 150;
const unit = z.number().min(0).max(1);
export const mapFoeSchema = z.object({
  id: z.string().min(1).max(40),
  /** Mitte der Figur; bei gerader Größe eine Rasterkreuzung */
  x: unit,
  y: unit,
  templateId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  /** Felder je Seite */
  size: z.number().int().min(1).max(4).default(1),
  /** startet verborgen (Hinterhalt) */
  hidden: z.boolean().default(false),
  /** Teilnehmer, zu dem es im Kampf wurde; null = wartet noch */
  combatantId: z.string().min(1).max(64).nullable().default(null),
});
export type MapFoe = z.output<typeof mapFoeSchema>;

/** Kampf mit wartenden Monstern einer Karte: neu (encounterId fehlt) oder zu einem laufenden Kampf dazu */
export const startFoesSchema = z.object({
  foeIds: z.array(z.string().min(1).max(40)).min(1).max(MAX_FOES),
  encounterId: z.string().min(1).max(64).nullable().default(null),
});
export interface StartFoesResult {
  encounterId: string;
  created: boolean;
  /** so viele Monster kamen dazu */
  added: number;
  /** Namen, deren Werteblock es nicht mehr gibt; sie warten weiter auf der Karte */
  missing: string[];
  /** Spieler, die noch Initiative würfeln */
  requested: number;
}

/** Mitte einer Figur, die in Feldern gemessen bei p steht: eingerastet und ganz auf der Karte */
export function foeSpot(p: { x: number; y: number }, size: number, cols: number, rows: number): { x: number; y: number } {
  const snap = (v: number, max: number) => Math.max(size / 2, Math.min(max - size / 2, size % 2 ? Math.floor(v) + 0.5 : Math.round(v)));
  return { x: snap(p.x, cols), y: snap(p.y, rows) };
}

/** im Freien gehören Monster zusammen, die höchstens so viele Felder auseinander stehen (auch über andere hinweg) */
const OUTDOOR_REACH = 6;
export interface FoeGroup {
  /** Raum aus findRooms, null = nicht rundum geschlossen (draußen, Höhle ohne Mauern) */
  room: number | null;
  foes: MapFoe[];
  /** Titel einer Raumnotiz im selben Raum */
  title: string;
}
/** Wartende Monster nach Räumen; Türen trennen Räume, auch offene */
export function foeGroups(m: MapGrid & { walls: MapWall[]; foes: MapFoe[]; notes: Pick<MapNote, 'x' | 'y' | 'title'>[] }): { groups: FoeGroup[]; rooms: Rooms | null } {
  const waiting = m.foes.filter((f) => !f.combatantId);
  if (!waiting.length) return { groups: [], rooms: null };
  const rooms = findRooms(m, m.walls), inside = new Map<number, MapFoe[]>(), outside: MapFoe[][] = [];
  const roomOf = (p: { x: number; y: number }) => {
    const c = cellAt(m, Math.min(p.x, 1 - 1e-9), Math.min(p.y, 1 - 1e-9));
    return c ? rooms.cells[c.j * m.cols + c.i] : OUTSIDE;
  };
  const far = (a: MapFoe, b: MapFoe) => Math.max(Math.abs(a.x - b.x) / m.cell, (Math.abs(a.y - b.y) * m.aspect) / m.cell);
  for (const f of waiting) {
    const r = roomOf(f);
    if (r !== OUTSIDE) {
      inside.set(r, [...(inside.get(r) ?? []), f]);
      continue;
    }
    // verbindet f mehrere Gruppen, werden sie eine
    const near = outside.filter((l) => l.some((o) => far(o, f) <= OUTDOOR_REACH + 1e-6));
    for (const l of near) outside.splice(outside.indexOf(l), 1);
    outside.push([...near.flat(), f]);
  }
  const titled = m.notes.filter((n) => n.title);
  return {
    rooms,
    groups: [
      ...[...inside].map(([room, foes]) => ({ room, foes, title: titled.find((n) => roomOf(n) === room)?.title ?? '' })),
      ...outside.map((foes) => ({ room: null, foes, title: '' })),
    ],
  };
}
