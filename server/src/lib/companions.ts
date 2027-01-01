import type { Combatant, Prisma } from '@prisma/client';
import { MAX_COMBATANTS, abilityModifier, characterSheetSchema, sizeToCells, srdBeast, type Ability, type CharacterSheet, type MapToken, type SheetCompanion } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { logCombat, logHpChange } from './combatLog';
import { publishToUsers } from './events';

/**
 * Begleiter im Kampf: eigener Teilnehmer (kind = ally) mit `masterId` und `companionRid`. Name, RK, TP und Angriffe
 * gelten wie beim Charakter aus dem Bogen. Die Spalten am Teilnehmer halten den letzten Stand fest, falls der Begleiter
 * während des Kampfs aus dem Bogen gelöscht wird.
 */
export const masterInclude = { select: { id: true, userId: true, name: true, data: true, user: { select: { username: true } } } } as const;
type Master = { data: string } | null | undefined;

const parse = (raw: string): CharacterSheet => {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
};
const clamp = (c: SheetCompanion) => Math.max(0, Math.min(c.hpMax, c.hpCurrent));
const valuesOf = (c: SheetCompanion) => ({ ac: c.ac, hpMax: c.hpMax, hpCurrent: clamp(c), initiativeBonus: companionSave(c, 'dex') });
/** Begleiter haben keine eigenen Übungen: Attributsmodifikator */
export const companionSave = (c: SheetCompanion | null | undefined, ability: string) => (c ? abilityModifier(c.abilities[ability as Ability]) : 0);
/** Größe der Figur in Feldern laut SRD-Vorlage */
export const companionSize = (c: SheetCompanion | null | undefined) => sizeToCells(c?.beast ? srdBeast(c.beast)?.size : null);

/** Teilnehmer mit den aktuellen Werten aus dem Bogen */
export function withSheetValues<T extends Combatant & { master?: Master }>(c: T): T & { companion: SheetCompanion | null } {
  const companion = c.masterId && c.master ? (parse(c.master.data).companions.find((x) => x.rid === c.companionRid) ?? null) : null;
  return companion ? { ...c, ...valuesOf(companion), name: companion.name.trim() || c.name, companion } : { ...c, companion: null };
}
/** wie withSheetValues, lädt den Bogen selbst (nur bei Begleitern) */
export async function liveCombatant<T extends Combatant>(c: T) {
  const master = c.masterId ? await prisma.character.findUnique({ where: { id: c.masterId }, select: { data: true } }) : null;
  return withSheetValues({ ...c, master });
}

/** Neue TP eines Begleiters in den Bogen schreiben; offene Bögen übernehmen sie */
export async function saveCompanionHp(c: Combatant, hpCurrent: number) {
  const ch = c.masterId ? await prisma.character.findUnique({ where: { id: c.masterId }, include: { editors: { select: { userId: true } } } }) : null;
  if (!ch) return;
  const sheet = parse(ch.data);
  const row = sheet.companions.find((x) => x.rid === c.companionRid);
  if (!row) return;
  row.hpCurrent = hpCurrent;
  await prisma.character.update({ where: { id: ch.id }, data: { data: JSON.stringify(sheet) } });
  publishToUsers([ch.userId, ...ch.editors.map((e) => e.userId)], { type: 'character', characterId: ch.id });
}

/** Im Bogen geänderte TP kämpfender Begleiter ins Protokoll */
export async function logCompanionHp(characterId: string, before: CharacterSheet, after: CharacterSheet) {
  const changed = after.companions.flatMap((c) => {
    const old = before.companions.find((x) => x.rid === c.rid);
    return old && clamp(old) !== clamp(c) ? [{ c, from: clamp(old) }] : [];
  });
  if (!changed.length) return;
  const fighting = await prisma.combatant.findMany({ where: { masterId: characterId, companionRid: { in: changed.map((x) => x.c.rid!) }, encounter: { ended: false } } });
  for (const f of fighting) {
    const { c, from } = changed.find((x) => x.c.rid === f.companionRid)!;
    await logHpChange(f.encounterId, c.name.trim() || f.name, from, clamp(c), { hidden: false });
  }
}

/** Begleiter in den Kampf holen: ohne rid alle mit „Kämpft mit“. Wer schon kämpft, bleibt, wie er ist. */
export async function addCompanions(e: { id: string; round: number }, characterIds: string[], rid?: string): Promise<number> {
  if (!characterIds.length) return 0;
  const [chars, present] = await Promise.all([
    prisma.character.findMany({ where: { id: { in: characterIds } }, select: { id: true, data: true } }),
    prisma.combatant.findMany({ where: { encounterId: e.id }, select: { masterId: true, companionRid: true } }),
  ]);
  const data: Prisma.CombatantCreateManyInput[] = chars.flatMap((ch) =>
    parse(ch.data)
      .companions.filter((c) => (rid ? c.rid === rid : c.fights) && !present.some((p) => p.masterId === ch.id && p.companionRid === c.rid))
      .map((c) => ({ encounterId: e.id, kind: 'ally', masterId: ch.id, companionRid: c.rid!, name: c.name.trim() || 'Begleiter', hideStats: false, ...valuesOf(c) })),
  );
  const add = data.slice(0, Math.max(0, MAX_COMBATANTS - present.length));
  if (!add.length) return 0;
  await prisma.combatant.createMany({ data: add });
  await logCombat(e.id, 'join', { names: add.map((c) => c.name!) }, { round: e.round });
  return add.length;
}

/** Figur gehört zu diesem Begleiter */
export const isCompanionToken = (t: MapToken, c: Pick<Combatant, 'masterId' | 'companionRid'>) => !!c.masterId && t.companion?.characterId === c.masterId && t.companion.rid === c.companionRid;
