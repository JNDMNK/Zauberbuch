import type { CombatLogDto, CombatLogKind } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { logger } from './logger';

/** Eintrag ins Kampf-Protokoll (Fehler beim Protokollieren brechen die eigentliche Aktion nie ab) */
export async function logCombat(encounterId: string, kind: CombatLogKind, data: CombatLogDto['data'], opts: { hidden?: boolean; secret?: boolean; round?: number } = {}) {
  try {
    const round = opts.round ?? (await prisma.encounter.findUnique({ where: { id: encounterId }, select: { round: true } }))?.round ?? 1;
    await prisma.combatLog.create({ data: { encounterId, kind, round, data: JSON.stringify(data), hidden: !!opts.hidden, secret: !!opts.secret } });
  } catch (err) {
    logger.warn(`Kampf-Protokoll: ${(err as Error).message}`);
  }
}

/** LP-Änderung als Schaden/Heilung (und „besiegt“ bzw. „bewusstlos“ bei 0) protokollieren */
export async function logHpChange(encounterId: string, name: string, from: number, to: number, opts: { hidden?: boolean; secret?: boolean; character?: boolean; round?: number } = {}) {
  if (opts.character) {
    // Bogen speichert beim Tippen: schnelle Folge-Änderungen zu einem Eintrag zusammenfassen
    const recent = await prisma.combatLog.findMany({ where: { encounterId, kind: { in: ['damage', 'heal', 'down'] }, createdAt: { gt: new Date(Date.now() - 15_000) } }, orderBy: { createdAt: 'desc' } });
    const mine = recent.filter((l) => {
      try {
        const d = JSON.parse(l.data) as { name?: string; character?: boolean };
        return d.name === name && d.character;
      } catch {
        return false;
      }
    });
    const first = mine.filter((l) => l.kind !== 'down').at(-1);
    if (first) {
      from = (JSON.parse(first.data) as { from: number }).from;
      await prisma.combatLog.deleteMany({ where: { id: { in: mine.map((l) => l.id) } } });
    }
  }
  if (from === to) return;
  await logCombat(encounterId, to < from ? 'damage' : 'heal', { name, amount: Math.abs(to - from), from, to, character: opts.character }, opts);
  if (to <= 0 && from > 0) await logCombat(encounterId, 'down', { name, character: opts.character }, { round: opts.round, secret: opts.secret });
}
