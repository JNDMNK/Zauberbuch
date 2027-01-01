import type { Prisma } from '@prisma/client';
import { characterSheetSchema } from '@zauberbuch/shared';

const select = { id: true, data: true, userId: true, editors: { select: { userId: true } } } as const;

/**
 * Verbrauchte Ladungen stehen im Bogen des Besitzers. Gibt er den Gegenstand ab, wandern sie mit (`to`) oder entfallen
 * (to = null, zurück beim DM). Liefert die Bögen, deren Gegenstände sich geändert haben, mit ihren Bearbeitern.
 */
export async function moveCharges(tx: Prisma.TransactionClient, itemId: string, from: string, to: string | null) {
  const rows = await tx.character.findMany({ where: { id: { in: to ? [from, to] : [from] } }, select });
  const sheets = new Map(rows.map((r) => [r.id, characterSheetSchema.parse(JSON.parse(r.data))]));
  const spent = sheets.get(from)?.itemCharges.find((c) => c.rid === itemId);
  for (const [id, sheet] of sheets) {
    const next = sheet.itemCharges.filter((c) => c.rid !== itemId);
    if (spent && id === to) next.push(spent);
    if (next.length === sheet.itemCharges.length && !(spent && id === to)) continue;
    await tx.character.update({ where: { id }, data: { data: JSON.stringify({ ...sheet, itemCharges: next }) } });
  }
  return rows.map((r) => ({ id: r.id, users: [r.userId, ...r.editors.map((e) => e.userId)] }));
}
