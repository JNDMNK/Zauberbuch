import { z } from 'zod';
import type { Combatant } from '@prisma/client';
import { characterSheetSchema, mapTokenSchema, type CharacterSheet, type CombatLogDto, type CombatLogKind, type CombatUndoDto, type MapToken, type UndoKind } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { conflict, notFound } from './errors';
import { logCombat } from './combatLog';
import { freeFoes, showTokens, syncEncounterTokens } from './mapCombat';
import { publishToStory, publishToUsers } from './events';
import { revertZones, storedZones, type StoredZone } from './mapZones';

/**
 * Letzte Aktion im Kampf rückgängig machen (nur DM). Vor und nach jeder Aktion wird der Kampf verglichen und nur der
 * Unterschied gespeichert. Zurückgesetzt werden genau diese Felder; hat sich ein Wert inzwischen anders geändert (z. B.
 * trägt ein Spieler LP im Bogen ein), wird bei Zahlen nur der Anteil dieser Aktion zurückgerechnet, alles andere bleibt.
 */
const KEEP = 20;

const ENCOUNTER_FIELDS = ['round', 'turnCombatantId', 'ended', 'saveRequest', 'eventState'] as const;
const FIXED = new Set(['id', 'encounterId', 'createdAt']);
/** Felder im Bogen, die der Kampf ändert; `num` = bei späterer Änderung anteilig zurückrechnen */
const SHEET_FIELDS: Record<string, { get: (s: CharacterSheet) => unknown; set: (s: CharacterSheet, v: never) => void; num?: (s: CharacterSheet) => number }> = {
  hpCurrent: { get: (s) => s.combat.hpCurrent, set: (s, v) => (s.combat.hpCurrent = v), num: (s) => s.combat.hpMax || Infinity },
  hpTemp: { get: (s) => s.combat.hpTemp, set: (s, v) => (s.combat.hpTemp = v), num: () => Infinity },
  deathSuccesses: { get: (s) => s.combat.deathSuccesses, set: (s, v) => (s.combat.deathSuccesses = v) },
  deathFailures: { get: (s) => s.combat.deathFailures, set: (s, v) => (s.combat.deathFailures = v) },
  wildShape: { get: (s) => s.wildShape, set: (s, v) => (s.wildShape = v) },
  concentration: { get: (s) => s.spellcasting.concentration, set: (s, v) => (s.spellcasting.concentration = v) },
  xp: { get: (s) => s.identity.xp, set: (s, v) => (s.identity.xp = v), num: () => Infinity },
};

/** dazu die TP jedes Begleiters im Bogen („companion:<rid>“) */
const sheetKeys = (s: CharacterSheet) => [...Object.keys(SHEET_FIELDS), ...s.companions.map((c) => `companion:${c.rid}`)];
function sheetField(key: string): (typeof SHEET_FIELDS)[string] | undefined {
  if (!key.startsWith('companion:')) return SHEET_FIELDS[key];
  const row = (s: CharacterSheet) => s.companions.find((c) => `companion:${c.rid}` === key);
  return {
    get: (s) => row(s)?.hpCurrent ?? null,
    set: (s, v) => {
      const c = row(s);
      if (c && typeof v === 'number') c.hpCurrent = v;
    },
    num: (s) => row(s)?.hpMax ?? 0,
  };
}

type Change = [before: unknown, after: unknown];
type Changes = Record<string, Change>;
interface Diff {
  encounter: Changes;
  combatants: Record<string, Changes>;
  sheets: Record<string, Changes>;
  removed: Combatant[];
  added: string[];
  /** Figuren entfernter Teilnehmer auf der verknüpften Karte */
  tokens: MapToken[];
  /** Zauberflächen der Karte, falls sich ihre Dauer geändert hat oder abgelaufen ist (fehlt bei älteren Einträgen) */
  zones?: { mapId: string; before: StoredZone[]; after: StoredZone[] };
  logs: string[];
  /** erster Eintrag für die Beschriftung */
  entry: CombatUndoDto['entry'];
  /** Eintrag nur für den DM (verborgene Gegner) */
  secret?: boolean;
  /** angeforderte Konzentrationswürfe (Wurf → Charakter und seine Konzentration vorher) */
  rolls: { id: string; characterId: string; concentration: unknown }[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const parseSheet = (raw: string): CharacterSheet => {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
};
const parseTokens = (raw: string): MapToken[] => {
  try {
    return z.array(mapTokenSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
};

async function snapshot(encounterId: string) {
  const e = await prisma.encounter.findUnique({
    where: { id: encounterId },
    include: { combatants: { include: { character: { select: { id: true, data: true } }, master: { select: { id: true, data: true } } } }, logs: { select: { id: true } }, map: { select: { id: true, tokens: true, templates: true } } },
  });
  if (!e) return null;
  const rolls = await prisma.rollRequest.findMany({ where: { storyId: e.storyId, purpose: `concentration:${e.id}` }, select: { id: true, entries: true } });
  const sheets = new Map<string, Record<string, unknown>>();
  for (const c of e.combatants) {
    const owner = c.character ?? c.master;
    if (!owner || sheets.has(owner.id)) continue;
    const s = parseSheet(owner.data);
    sheets.set(owner.id, Object.fromEntries(sheetKeys(s).map((k) => [k, structuredClone(sheetField(k)!.get(s))])));
  }
  return {
    encounter: Object.fromEntries(ENCOUNTER_FIELDS.map((k) => [k, e[k]])) as Record<string, unknown>,
    combatants: new Map(e.combatants.map(({ character, master, ...c }) => (void character, void master, [c.id, c as Combatant]))),
    sheets,
    logs: new Set(e.logs.map((l) => l.id)),
    rolls: new Map(rolls.map((r) => [r.id, r.entries])),
    tokens: e.map ? parseTokens(e.map.tokens) : [],
    zones: e.map ? { mapId: e.map.id, raw: e.map.templates } : null,
  };
}
type Snapshot = NonNullable<Awaited<ReturnType<typeof snapshot>>>;

function changesBetween(a: Record<string, unknown>, b: Record<string, unknown>): Changes {
  const out: Changes = {};
  for (const k of Object.keys(b)) if (!FIXED.has(k) && !same(a[k], b[k])) out[k] = [a[k] ?? null, b[k] ?? null];
  return out;
}

async function diffOf(a: Snapshot, b: Snapshot): Promise<Diff | null> {
  const d: Diff = { encounter: changesBetween(a.encounter, b.encounter), combatants: {}, sheets: {}, removed: [], added: [], tokens: [], logs: [], entry: null, rolls: [] };
  for (const [id, before] of a.combatants) {
    const after = b.combatants.get(id);
    if (!after) {
      d.removed.push(before);
      d.tokens.push(...a.tokens.filter((t) => t.combatantId === id));
      continue;
    }
    const ch = changesBetween(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>);
    if (Object.keys(ch).length) d.combatants[id] = ch;
  }
  for (const id of b.combatants.keys()) if (!a.combatants.has(id)) d.added.push(id);
  for (const [id, before] of a.sheets) {
    const after = b.sheets.get(id);
    const ch = after ? changesBetween(before, after) : {};
    if (Object.keys(ch).length) d.sheets[id] = ch;
  }
  if (a.zones && a.zones.mapId === b.zones?.mapId && a.zones.raw !== b.zones.raw) {
    const before = storedZones(a.zones.raw), after = storedZones(b.zones.raw);
    const then = new Map(after.map((x) => [x.id, x.rounds]));
    if (before.some((x) => then.get(x.id) !== x.rounds)) d.zones = { mapId: a.zones.mapId, before, after };
  }
  if (![d.encounter, d.combatants, d.sheets].some((x) => Object.keys(x).length) && !d.removed.length && !d.added.length) return null;
  d.logs = [...b.logs].filter((id) => !a.logs.has(id));
  if (d.logs.length) {
    const first = await prisma.combatLog.findFirst({ where: { id: { in: d.logs } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    if (first) d.entry = { kind: first.kind as CombatLogKind, data: JSON.parse(first.data) as CombatLogDto['data'], hidden: first.hidden };
    d.secret = first?.secret;
  }
  for (const [id, raw] of b.rolls) {
    if (a.rolls.has(id)) continue;
    const characterId = (JSON.parse(raw) as { characterId: string }[])[0]?.characterId;
    if (characterId) d.rolls.push({ id, characterId, concentration: a.sheets.get(characterId)?.concentration ?? null });
  }
  return d;
}

/** je Kampf nacheinander, damit sich die Vergleiche zweier gleichzeitiger Aktionen nicht vermischen */
const queues = new Map<string, Promise<unknown>>();
async function inOrder<T>(encounterId: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(encounterId) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  queues.set(encounterId, run);
  try {
    return await run;
  } finally {
    if (queues.get(encounterId) === run) queues.delete(encounterId);
  }
}

/** Aktion ausführen und zum Rückgängigmachen merken (nichts geändert: nichts merken) */
export function withUndo<T>(encounterId: string, kind: UndoKind, name: string, fn: () => Promise<T>): Promise<T> {
  return inOrder(encounterId, async () => {
    const before = await snapshot(encounterId);
    const result = await fn();
    const after = await snapshot(encounterId);
    const diff = before && after ? await diffOf(before, after) : null;
    if (diff) {
      await prisma.encounterUndo.create({ data: { encounterId, kind, name: name.slice(0, 80), data: JSON.stringify(diff) } });
      const old = await prisma.encounterUndo.findMany({ where: { encounterId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: KEEP, select: { id: true } });
      if (old.length) await prisma.encounterUndo.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
    }
    return result;
  });
}

const latest = (encounterId: string) => prisma.encounterUndo.findFirst({ where: { encounterId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });

export async function undoDto(encounterId: string): Promise<CombatUndoDto | null> {
  const u = await latest(encounterId);
  if (!u) return null;
  const d = JSON.parse(u.data) as Diff;
  return { id: u.id, kind: u.kind as UndoKind, name: u.name, entry: d.entry, more: Math.max(0, d.logs.length - 1) };
}

/** Wert vor der Aktion; inzwischen geändert: bei Zahlen nur den Anteil der Aktion zurückrechnen, sonst unverändert lassen */
function reverted(current: unknown, [before, after]: Change, max: number | null): unknown {
  if (same(current, after)) return before;
  if (max !== null && typeof current === 'number' && typeof before === 'number' && typeof after === 'number') return Math.max(0, Math.min(max, current - (after - before)));
  return current;
}

/** Letzte Aktion zurücknehmen; undoId schützt vor Doppelklicks und veralteter Anzeige */
export async function undoLast(encounterId: string, undoId: string): Promise<void> {
  await inOrder(encounterId, async () => {
    const u = await latest(encounterId);
    if (!u) throw notFound('undo_empty', 'Nothing to undo');
    if (u.id !== undoId) throw conflict('undo_stale', 'Another action happened in the meantime');
    const d = JSON.parse(u.data) as Diff;
    const e = await prisma.encounter.findUniqueOrThrow({ where: { id: encounterId }, include: { combatants: true } });
    const present = new Map(e.combatants.map((c) => [c.id, c as unknown as Record<string, unknown>]));

    // Hinzugefügte entfernen, Entfernte mit ihrer alten Kennung wiederherstellen (Verweise nur, solange es das Ziel noch gibt)
    const characterIds = d.removed.flatMap((c) => [c.characterId, c.masterId].filter((x) => !!x) as string[]);
    const templateIds = d.removed.flatMap((c) => (c.templateId ? [c.templateId] : []));
    const characters = new Set((await prisma.character.findMany({ where: { id: { in: characterIds } }, select: { id: true } })).map((c) => c.id));
    const templates = new Set((await prisma.monsterTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true } })).map((t) => t.id));
    const again = d.removed
      .filter((c) => !present.has(c.id) && (!c.characterId || characters.has(c.characterId)) && (!c.masterId || characters.has(c.masterId)))
      .map((c) => ({ ...c, templateId: c.templateId && templates.has(c.templateId) ? c.templateId : null }));

    // Konzentration, die erst der angeforderte Wurf beendet hat, gehört zur zurückgenommenen Aktion
    const sheets: Record<string, Changes> = structuredClone(d.sheets);
    const rolls = await prisma.rollRequest.findMany({ where: { id: { in: d.rolls.map((r) => r.id) } } });
    for (const r of rolls) {
      const from = d.rolls.find((x) => x.id === r.id)!;
      const failed = (JSON.parse(r.entries) as { success: boolean | null }[]).some((x) => x.success === false);
      if (failed && from.concentration) (sheets[from.characterId] ??= {}).concentration ??= [from.concentration, null];
    }

    const touched: string[] = [];
    await prisma.$transaction(async (tx) => {
      if (d.added.length) await tx.combatant.deleteMany({ where: { encounterId, id: { in: d.added } } });
      for (const c of again) await tx.combatant.create({ data: { ...c, createdAt: new Date(c.createdAt) } });
      for (const [id, changes] of Object.entries(d.combatants)) {
        const cur = present.get(id);
        if (!cur) continue;
        const data = Object.fromEntries(Object.entries(changes).map(([k, ch]) => [k, reverted(cur[k], ch, k === 'hpCurrent' ? Number(cur.hpMax) : null)]));
        await tx.combatant.update({ where: { id }, data });
      }
      for (const [id, changes] of Object.entries(sheets)) {
        const ch = await tx.character.findUnique({ where: { id }, select: { data: true } });
        if (!ch) continue;
        const sheet = parseSheet(ch.data);
        for (const [k, change] of Object.entries(changes)) {
          const f = sheetField(k);
          if (f) f.set(sheet, reverted(f.get(sheet), change, f.num ? f.num(sheet) : null) as never);
        }
        await tx.character.update({ where: { id }, data: { data: JSON.stringify(sheet) } });
        touched.push(id);
      }
      const ids = new Set([...e.combatants.filter((c) => !d.added.includes(c.id)).map((c) => c.id), ...again.map((c) => c.id)]);
      const enc = Object.fromEntries(Object.entries(d.encounter).map(([k, ch]) => [k, reverted((e as unknown as Record<string, unknown>)[k], ch, null)]));
      const turn = 'turnCombatantId' in enc ? (enc.turnCombatantId as string | null) : e.turnCombatantId;
      await tx.encounter.update({ where: { id: encounterId }, data: { ...enc, turnCombatantId: turn && ids.has(turn) ? turn : null, updatedAt: new Date() } });
      if (rolls.length) await tx.rollRequest.updateMany({ where: { id: { in: rolls.map((r) => r.id) } }, data: { open: false } });
      await tx.combatLog.deleteMany({ where: { encounterId, id: { in: d.logs } } });
      await tx.encounterUndo.delete({ where: { id: u.id } });
    });

    // Figur wieder an ihren alten Platz
    if (e.mapId && d.tokens.length) {
      const m = await prisma.storyMap.findUnique({ where: { id: e.mapId }, select: { tokens: true } });
      const list = m ? parseTokens(m.tokens) : [];
      const back = d.tokens.filter((t) => again.some((c) => c.id === t.combatantId) && !list.some((x) => x.id === t.id));
      if (back.length) await prisma.storyMap.update({ where: { id: e.mapId }, data: { tokens: JSON.stringify([...list, ...back]) } });
    }
    if (d.zones) await revertZones(e.storyId, d.zones.mapId, d.zones.before, d.zones.after);
    if (e.mapId && d.added.length) await freeFoes([e.mapId], d.added);
    if (e.mapId && (d.added.length || again.length)) await syncEncounterTokens(encounterId);
    // verborgen oder wieder verborgen: Figur ausblenden, und der Name steht nur im Protokoll des DMs
    const now = await prisma.combatant.findMany({ where: { encounterId }, select: { id: true, hidden: true } });
    const flipped = Object.keys(d.combatants).filter((id) => 'hidden' in d.combatants[id]);
    for (const hidden of [true, false]) await showTokens(encounterId, now.filter((c) => c.hidden === hidden && flipped.includes(c.id)).map((c) => c.id), !hidden);
    const affected = new Set([...Object.keys(d.combatants), ...again.map((c) => c.id)]);
    const secret = u.kind === 'event' || !!d.secret || now.some((c) => c.hidden && affected.has(c.id)) || d.added.some((id) => present.get(id)?.hidden);
    await logCombat(encounterId, 'undo', { name: u.name, ...d.entry?.data, undone: d.entry?.kind ?? (u.kind as UndoKind) }, { hidden: d.entry?.hidden, secret });
    for (const id of touched) {
      const c = await prisma.character.findUnique({ where: { id }, select: { userId: true, editors: { select: { userId: true } } } });
      if (c) publishToUsers([c.userId, ...c.editors.map((x) => x.userId)], { type: 'character', characterId: id });
    }
    for (const r of rolls) publishToStory(e.storyId, { type: 'roll_request', storyId: e.storyId, requestId: r.id });
  });
}
