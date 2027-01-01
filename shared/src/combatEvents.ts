import { z } from 'zod';

/**
 * Geplante Ereignisse eines Kampfs (nur DM): Erinnerung oder Verstärkung, fällig zu Beginn einer Runde oder nach einer
 * Initiative, einmalig oder in jeder Runde. Plan (`Encounter.events`) und Stand (`Encounter.eventState`) sind getrennt,
 * damit „Rückgängig“ nur den Stand zurücknimmt und spätere Änderungen am Plan behält.
 */
export const MAX_COMBAT_EVENTS = 30;

/** Monster aus der Monster-Datenbank; ihre Werte kommen erst beim Eintreffen von dort */
export const eventMonsterSchema = z.object({
  templateId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(20).default(1),
  /** Spieler erfahren nichts davon, bis der DM aufdeckt */
  hidden: z.boolean().default(false),
  allied: z.boolean().default(false),
});
export type EventMonster = z.output<typeof eventMonsterSchema>;

const fields = {
  title: z.string().trim().max(80).default(''),
  note: z.string().trim().max(500).default(''),
  /** ab dieser Runde */
  round: z.number().int().min(1).max(999),
  /** nach allen mit dieser Initiative; null = zu Beginn der Runde */
  initiative: z.number().int().min(-20).max(99).nullable().default(null),
  /** in jeder Runde ab `round`, sonst nur in `round` */
  repeat: z.boolean().default(false),
  monsters: z.array(eventMonsterSchema).max(10).default([]),
  /** Monster von selbst dazuholen, sonst nur erinnern */
  auto: z.boolean().default(false),
};
export const combatEventSchema = z.object({ id: z.string().min(1).max(64), ...fields });
export type CombatEvent = z.output<typeof combatEventSchema>;
export const combatEventInputSchema = z.object(fields).refine((e) => e.title || e.monsters.length, { path: ['title'], message: 'Title or monsters required' });
export type CombatEventInput = z.input<typeof combatEventInputSchema>;

/** Warum die Monster nicht von selbst kamen: Kampf voll oder Monster nicht mehr in der Datenbank */
export const EVENT_PROBLEMS = ['full', 'missing'] as const;
const firedSchema = z.object({
  /** Zeitpunkt laut Plan, als es eintrat: ein verschobenes Ereignis ist wieder offen */
  key: z.string(),
  round: z.number(),
  done: z.boolean(),
  /** dazugekommene Teilnehmer */
  ids: z.array(z.string()).default([]),
  names: z.array(z.string()).default([]),
  problem: z.enum(EVENT_PROBLEMS).nullable().default(null),
});
export type FiredEvent = z.output<typeof firedSchema>;
export const eventStateSchema = z.record(z.string(), firedSchema);
export type EventState = z.output<typeof eventStateSchema>;

export interface CombatEventDto extends CombatEvent {
  /** zuletzt eingetreten (null = steht noch aus); `done` = vom DM erledigt */
  fired: Omit<FiredEvent, 'key' | 'ids'> | null;
}

export const eventKey = (e: Pick<CombatEvent, 'round' | 'initiative' | 'repeat'>) => `${e.round}|${e.initiative ?? ''}|${e.repeat ? 1 : 0}`;
/** Stand des Ereignisses, sofern er noch zum geplanten Zeitpunkt gehört */
export const firedOf = (e: CombatEvent, state: EventState): FiredEvent | null => (state[e.id]?.key === eventKey(e) ? state[e.id] : null);

/** Name für Liste und Protokoll: Titel, sonst die Monster */
export const eventTitle = (e: Pick<CombatEvent, 'title' | 'monsters'>) => e.title || e.monsters.map((m) => (m.count > 1 ? `${m.count}× ${m.name}` : m.name)).join(', ');

/** Stelle im Kampf: wer mit welcher Initiative in welcher Runde am Zug ist (ohne Initiative ganz am Ende) */
export interface CombatTime {
  round: number;
  initiative: number | null;
}
/** Liegt das Ereignis der Runde `round` schon hinter dieser Stelle? */
export const eventPassed = (e: Pick<CombatEvent, 'initiative'>, round: number, at: CombatTime) => round < at.round || (round === at.round && (e.initiative === null || at.initiative === null || at.initiative < e.initiative));

/** Erstes Ereignis, das beim Wechsel von `from` (null = Runde beginnt erst) nach `to` eintritt und es noch nicht ist */
export function nextDueEvent(events: CombatEvent[], state: EventState, from: CombatTime | null, to: CombatTime): { event: CombatEvent; round: number } | null {
  const rounds = from && from.round < to.round ? [from.round, to.round] : [to.round];
  const due = rounds.flatMap((round) =>
    events
      .filter((e) => (e.repeat ? round >= e.round : round === e.round) && eventPassed(e, round, to) && !(from && eventPassed(e, round, from)) && (firedOf(e, state)?.round ?? 0) < round)
      .map((event) => ({ event, round })),
  );
  const at = (e: CombatEvent) => e.initiative ?? Infinity;
  return due.sort((a, b) => a.round - b.round || (at(a.event) === at(b.event) ? 0 : at(b.event) - at(a.event)))[0] ?? null;
}

/** Runden zurückgesetzt: alles steht wieder aus, außer Verstärkung, die noch im Kampf ist (sie käme sonst doppelt) */
export const resetEvents = (state: EventState, present: ReadonlySet<string>): EventState => Object.fromEntries(Object.entries(state).filter(([, f]) => f.ids.some((id) => present.has(id))));

/** Reihenfolge in der Liste: nach Runde, darin von hoher zu niedriger Initiative */
export const compareEvents = (a: CombatEvent, b: CombatEvent) => a.round - b.round || (b.initiative ?? 1000) - (a.initiative ?? 1000) || Number(a.repeat) - Number(b.repeat);
