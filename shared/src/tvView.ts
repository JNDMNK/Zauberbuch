import { z } from 'zod';
import type { MapGrid } from './maps';

/**
 * Ausschnitt der Karte auf der Tisch-Anzeige. Automatisch folgen heißt: Der Fernseher rechnet ihn aus den Figuren aus, die
 * er ohnehin bekommt (also nur aus denen, die Spieler sehen). Verborgene Gegner können ihn deshalb nie verschieben.
 */
export const TV_MODES = ['all', 'auto', 'frame'] as const;
export type TvMode = (typeof TV_MODES)[number];

/** Höhe zu Breite des Rahmens, den der DM zieht */
export const TV_RATIO = 9 / 16;

/** Rahmen des DMs: linke obere Ecke und Breite als Anteil des Bildes, die Höhe folgt aus TV_RATIO */
export const tvFrameSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.005).max(1) });
export type TvFrame = z.infer<typeof tvFrameSchema>;

export const tvViewSchema = z.object({
  mode: z.enum(TV_MODES),
  /** bleibt gespeichert, auch wenn gerade etwas anderes gewählt ist */
  frame: tvFrameSchema.nullable().default(null),
});
export type TvView = z.infer<typeof tvViewSchema>;
export const DEFAULT_TV_VIEW: TvView = { mode: 'auto', frame: null };

/** Rechteck in Bildbreiten (auch y und h) */
export interface TvRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Figure = { x: number; y: number; size?: number; characterId?: string | null; /** besiegt */ down?: boolean };

/** Rand um die Figuren und kleinster Ausschnitt, in Feldern: außerhalb des Kampfs mehr Umgebung */
const ROOM = { combat: { margin: 2.5, w: 18, h: 10 }, group: { margin: 4, w: 24, h: 13 } };

/** Was mindestens zu sehen sein muss (need) und was ein neuer Ausschnitt zeigt (ideal); null = ganze Karte */
export function tvFocus(g: MapGrid, figures: Figure[], inCombat: boolean): { need: TvRect; ideal: TvRect } | null {
  // besiegte Gegner im vorigen Raum sollen das Bild nicht festhalten
  const alive = inCombat ? figures.filter((f) => f.characterId || !f.down) : [];
  const shown = alive.length ? alive : figures.filter((f) => f.characterId);
  if (!shown.length) return null;
  const room = inCombat ? ROOM.combat : ROOM.group;
  const edge = (f: Figure) => ((f.size ?? 1) / 2) * g.cell;
  const box = (margin: number): TvRect => {
    const m = margin * g.cell;
    const x = Math.max(0, Math.min(...shown.map((f) => f.x - edge(f))) - m), y = Math.max(0, Math.min(...shown.map((f) => f.y * g.aspect - edge(f))) - m);
    return { x, y, w: Math.min(1, Math.max(...shown.map((f) => f.x + edge(f))) + m) - x, h: Math.min(g.aspect, Math.max(...shown.map((f) => f.y * g.aspect + edge(f))) + m) - y };
  };
  const b = box(room.margin), w = Math.max(b.w, room.w * g.cell), h = Math.max(b.h, room.h * g.cell);
  return { need: box(room.margin / 2), ideal: { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h } };
}

export const tvFrameRect = (f: TvFrame, aspect: number): TvRect => ({ x: f.x, y: f.y * aspect, w: f.w, h: f.w * TV_RATIO });

/** Rahmen so verschieben und verkleinern, dass er ganz auf der Karte liegt */
export function clampTvFrame(f: TvFrame, aspect: number, minW = 0.005): TvFrame {
  const w = Math.min(1, aspect / TV_RATIO, Math.max(minW, f.w));
  return { x: Math.min(1 - w, Math.max(0, f.x)), y: Math.min(1 - (w * TV_RATIO) / aspect, Math.max(0, f.y)), w };
}

/** Rahmen um ein Rechteck herum (Vorschlag, wenn der DM „Selbst festlegen“ wählt) */
export function tvFrameAround(r: TvRect | null, aspect: number): TvFrame {
  if (!r) return clampTvFrame({ x: 0.25, y: 0.25, w: 0.5 }, aspect);
  const w = clampTvFrame({ x: 0, y: 0, w: Math.max(r.w, r.h / TV_RATIO) }, aspect).w;
  return clampTvFrame({ x: r.x + r.w / 2 - w / 2, y: (r.y + r.h / 2 - (w * TV_RATIO) / 2) / aspect, w }, aspect);
}

/** Lage der Karte im Fenster des Fernsehers: Breite der ganzen Karte und linke obere Ecke in Bildpunkten */
export interface TvLayout {
  width: number;
  x: number;
  y: number;
}

/** Karte so legen, dass das Rechteck ganz zu sehen ist; nie kleiner als die ganze Karte und ohne Leere am Rand */
export function tvLayout(r: TvRect | null, W: number, H: number, aspect: number): TvLayout {
  const whole = Math.min(W, H / aspect);
  const width = r ? Math.max(whole, Math.min(W / r.w, H / r.h)) : whole;
  const place = (room: number, size: number, center: number) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, room / 2 - center)));
  return { width, x: place(W, width, r ? (r.x + r.w / 2) * width : 0), y: place(H, width * aspect, r ? (r.y + r.h / 2) * width : 0) };
}

const visible = (l: TvLayout, W: number, H: number): TvRect => ({ x: -l.x / l.width, y: -l.y / l.width, w: W / l.width, h: H / l.width });
const covers = (a: TvRect, b: TvRect) => a.x <= b.x + 1e-6 && a.y <= b.y + 1e-6 && a.x + a.w >= b.x + b.w - 1e-6 && a.y + a.h >= b.y + b.h - 1e-6;

/** Automatisch folgen: stehen bleiben, solange alle gut im Bild sind, damit es nicht bei jedem Schritt wackelt */
export function tvFollow(prev: TvLayout | null, focus: { need: TvRect; ideal: TvRect } | null, W: number, H: number, aspect: number): TvLayout {
  const next = tvLayout(focus?.ideal ?? null, W, H, aspect);
  if (!prev || !focus) return next;
  return covers(visible(prev, W, H), focus.need) && next.width <= prev.width * 1.6 ? prev : next;
}
