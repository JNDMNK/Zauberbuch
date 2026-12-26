import { COIN_KEYS, planContainers, type MapPlan } from '@zauberbuch/shared';
import { prisma } from './prisma';

/**
 * Nach dem Weiterbauen: Behälter rücken mit ihrem Objekt mit. Ist das Objekt weg, bleibt ein befüllter Behälter frei an
 * seiner Stelle stehen, damit nichts verloren geht; ein leerer verschwindet. Umrücken zählt nicht als Änderung des
 * Inhalts, sonst wiese der Server den Inhalt aus dem Editor zurück (rev).
 */
export async function syncContainers(mapId: string, plan: MapPlan) {
  const rows = await prisma.mapContainer.findMany({ where: { mapId, thingId: { not: null } }, include: { _count: { select: { items: true } } } });
  if (!rows.length) return;
  const things = new Map(planContainers(plan).map((t) => [t.id, t]));
  await prisma.$transaction(
    rows.flatMap((c) => {
      const t = things.get(c.thingId!);
      if (t) return t.x === c.x && t.y === c.y ? [] : [prisma.mapContainer.update({ where: { id: c.id }, data: { x: t.x, y: t.y, updatedAt: c.updatedAt } })];
      if (!c._count.items && COIN_KEYS.every((k) => !c[k])) return [prisma.mapContainer.delete({ where: { id: c.id } })];
      return [prisma.mapContainer.update({ where: { id: c.id }, data: { thingId: null } })];
    }),
  );
}
