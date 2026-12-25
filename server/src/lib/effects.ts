import type { ActiveEffect } from '@prisma/client';
import { clampDate, dayNumber, fromDayNumber, type CalendarConfig, type GameDate } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { publishToUsers } from './events';
import { notifyUsers } from './notifications';

/** Laufende Effekte: Ende nach Spielwelt-Zeit bzw. Rast, zentral für Kalender, Reise und Rast im Bogen */

type CalendarState = { config: CalendarConfig; now: GameDate };
export type EndedEffect = { character: string; name: string; hidden: boolean };

const hoursOf = (c: CalendarConfig, d: GameDate) => dayNumber(c, d) * 24 + d.hour;
export const untilOf = (e: ActiveEffect): GameDate | null =>
  e.untilYear === null || e.untilMonth === null || e.untilDay === null ? null : { year: e.untilYear, month: e.untilMonth, day: e.untilDay, hour: e.untilHour ?? 0 };
/** verbleibende Stunden (≤ 0 = abgelaufen) */
export function remainingHours(e: ActiveEffect, cal: CalendarState): number | null {
  const until = untilOf(e);
  return until ? hoursOf(cal.config, clampDate(cal.config, until)) - hoursOf(cal.config, cal.now) : null;
}
/** Datum in `hours` Stunden als Spalten */
export function untilData(cal: CalendarState, hours: number) {
  const total = hoursOf(cal.config, cal.now) + hours;
  const days = Math.floor(total / 24);
  const d = fromDayNumber(cal.config, days, total - days * 24);
  return { untilYear: d.year, untilMonth: d.month, untilDay: d.day, untilHour: d.hour };
}

type WithCharacter = ActiveEffect & { character: { id: string; name: string; userId: string; editors: { userId: string }[] } };
const include = { character: { select: { id: true, name: true, userId: true, editors: { select: { userId: true } } } } } as const;

const storyDms = async (storyId: string | null) => (storyId ? (await prisma.storyMember.findMany({ where: { storyId, role: 'dm' }, select: { userId: true } })).map((m) => m.userId) : []);

/** Offene Bögen und den DM-Bildschirm nachladen; verdeckte Effekte melden sich nur beim DM */
export async function publishEffects(e: Pick<WithCharacter, 'storyId' | 'hidden' | 'character'>) {
  const players = e.hidden ? [] : [e.character.userId, ...e.character.editors.map((x) => x.userId)];
  publishToUsers([...new Set([...players, ...(await storyDms(e.storyId))])], { type: 'effects', storyId: e.storyId, characterId: e.character.id });
}

/** Effekte beenden und melden: Spieler sehen ihre eigenen, von verdeckten erfährt nur der DM */
async function end(list: WithCharacter[], reason: 'time' | 'rest', quietFor: string | null): Promise<EndedEffect[]> {
  if (!list.length) return [];
  await prisma.activeEffect.updateMany({ where: { id: { in: list.map((e) => e.id) } }, data: { endedAt: new Date(), endReason: reason } });
  const groups = new Map<string, WithCharacter[]>();
  for (const e of list) groups.set(`${e.characterId}:${e.hidden}`, [...(groups.get(`${e.characterId}:${e.hidden}`) ?? []), e]);
  for (const g of groups.values()) {
    const [{ character, hidden, storyId }] = g;
    const to = (hidden ? await storyDms(storyId) : [character.userId]).filter((id) => id !== quietFor);
    await notifyUsers(to, 'effect_ended', { character: character.name || '—', effects: g.map((e) => e.name).join(', '), link: hidden && storyId ? `/dm-screen/${storyId}` : `/characters/${character.id}` });
    await publishEffects(g[0]);
  }
  return list.map((e) => ({ character: e.character.name || '—', name: e.name, hidden: e.hidden }));
}

/**
 * Kalender einer Geschichte wurde geändert. Vergangene Zeit beendet Effekte; wird die Zeit zurückgestellt (Korrektur),
 * laufen dadurch beendete wieder. Neue Monatslängen oder das erste eingestellte Datum sind keine vergangene Zeit – dann
 * bleibt die Restdauer.
 */
export async function calendarChanged(storyId: string, before: CalendarState & { exists: boolean }, after: CalendarState, by: string | null): Promise<EndedEffect[]> {
  const where = { storyId, untilYear: { not: null }, OR: [{ endedAt: null }, { endReason: 'time' }] };
  if (!before.exists || JSON.stringify(before.config) !== JSON.stringify(after.config)) {
    for (const e of await prisma.activeEffect.findMany({ where })) await prisma.activeEffect.update({ where: { id: e.id }, data: untilData(after, remainingHours(e, before)!) });
    return [];
  }
  const list = await prisma.activeEffect.findMany({ where, include });
  const back = list.filter((e) => e.endedAt && remainingHours(e, after)! > 0);
  if (back.length) {
    await prisma.activeEffect.updateMany({ where: { id: { in: back.map((e) => e.id) } }, data: { endedAt: null, endReason: '' } });
    for (const e of back) await publishEffects(e);
  }
  return end(list.filter((e) => !e.endedAt && remainingHours(e, after)! <= 0), 'time', by);
}

/** Rast: beendet Effekte bis zur kurzen bzw. langen Rast (lange Rast beendet beide) */
export async function restEnds(where: { characterId: string | { in: string[] } } | { character: { storyId: string }; storyId: string }, kind: 'short' | 'long', by: string | null): Promise<EndedEffect[]> {
  const list = await prisma.activeEffect.findMany({ where: { ...where, endedAt: null, rest: { in: kind === 'long' ? ['short', 'long'] : ['short'] } }, include });
  return end(list, 'rest', by);
}
