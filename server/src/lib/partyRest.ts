import { randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { characterSheetSchema, longRest, rolledRecharges, type CharacterSheet, type OwnCharges, type PartyRestDto, type ChargeReset, type RestCharacterDto } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { badRequest } from './errors';
import { logHpChange } from './combatLog';
import { publishToStory, publishToUsers } from './events';
import { notifyUsers } from './notifications';

/** Lange Rast der ganzen Gruppe: jeder Bogen bekommt dasselbe wie beim Knopf „Lange Rast“ im Bogen */

const MAX_REST_VERSIONS = 10;

const parse = (raw: string): CharacterSheet => {
  try {
    return characterSheetSchema.parse(JSON.parse(raw));
  } catch {
    return characterSheetSchema.parse({});
  }
};

const include = { user: { select: { username: true } }, editors: { select: { userId: true } }, magicItems: { include: { item: true } } } as const;
type Row = Prisma.CharacterGetPayload<{ include: typeof include }>;

function rested(c: Row, own?: OwnCharges) {
  const sheet = parse(c.data);
  const items = c.magicItems.map((h) => ({ ...h.item, chargesReset: h.item.chargesReset as ChargeReset }));
  const r = longRest(sheet, { items, die: (sides) => randomInt(1, sides + 1), own });
  const dto: RestCharacterDto = {
    id: c.id,
    name: sheet.identity.name || c.name || '—',
    player: c.user.username,
    hp: sheet.combat.hpCurrent,
    hpMax: sheet.combat.hpMax,
    hpGained: r.hpGained,
    hitDiceRegained: r.hitDiceRegained,
    slotsRestored: r.slotsRestored,
    resourcesReset: r.resourcesReset,
    recharged: r.recharged.map((x) => x.name),
    chargeRolls: rolledRecharges(sheet, items, 'long').map((i) => ({ itemId: i.id, name: i.name, dice: i.chargesRegain })),
    dead: sheet.combat.hpMax > 0 && sheet.combat.hpCurrent <= 0 && sheet.combat.deathFailures >= 3,
  };
  return { dto, sheet: r.sheet };
}

/** Vorschau: was eine lange Rast jedem Charakter bringt, und ob gerade gekämpft wird */
export async function partyRestPreview(storyId: string): Promise<PartyRestDto> {
  const [chars, fight] = await Promise.all([
    prisma.character.findMany({ where: { storyId }, include, orderBy: { name: 'asc' } }),
    prisma.encounter.findFirst({ where: { storyId, ended: false }, orderBy: { updatedAt: 'desc' }, select: { name: true } }),
  ]);
  return { characters: chars.map((c) => rested(c).dto), fight: fight?.name ?? null };
}

/** Bögen auffüllen; der Stand davor bleibt als Version, falls die Rast ein Versehen war */
export async function partyLongRest(storyId: string, characterIds: string[], by: { id: string; username: string }, charges: { characterId: string; itemId: string; total: number }[] = []): Promise<RestCharacterDto[]> {
  const ids = [...new Set(characterIds)];
  const done = await prisma.$transaction(async (tx) => {
    const chars = await tx.character.findMany({ where: { id: { in: ids }, storyId }, include, orderBy: { name: 'asc' } });
    if (chars.length !== ids.length) throw badRequest('party_character_invalid', 'Character is not part of this story');
    const out: { c: Row; dto: RestCharacterDto; after: number }[] = [];
    for (const c of chars) {
      const { dto, sheet } = rested(c, Object.fromEntries(charges.filter((x) => x.characterId === c.id).map((x) => [x.itemId, x.total])));
      await tx.characterVersion.create({ data: { characterId: c.id, kind: 'rest', data: c.data, createdBy: by.username } });
      const old = await tx.characterVersion.findMany({ where: { characterId: c.id, kind: 'rest' }, orderBy: { createdAt: 'desc' }, skip: MAX_REST_VERSIONS, select: { id: true } });
      if (old.length) await tx.characterVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
      await tx.character.update({ where: { id: c.id }, data: { data: JSON.stringify(sheet) } });
      out.push({ c, dto, after: sheet.combat.hpCurrent });
    }
    return out;
  });
  for (const { c, dto, after } of done) {
    publishToUsers([c.userId, ...c.editors.map((e) => e.userId)], { type: 'character', characterId: c.id });
    if (c.userId !== by.id) await notifyUsers([c.userId], 'party_rest', { dm: by.username, character: dto.name, link: `/characters/${c.id}` });
    // in einem laufenden Kampf: Heilung ins Protokoll, Karten aktualisieren
    const fighting = await prisma.combatant.findMany({ where: { characterId: c.id, encounter: { ended: false } }, select: { encounterId: true, encounter: { select: { storyId: true } } } });
    for (const f of fighting) {
      await logHpChange(f.encounterId, dto.name, dto.hp, after);
      publishToStory(f.encounter.storyId, { type: 'combat', storyId: f.encounter.storyId, encounterId: f.encounterId });
    }
  }
  return done.map((d) => d.dto);
}
