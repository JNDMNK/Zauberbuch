import type { GameNight } from '@prisma/client';
import { GAME_NIGHT_MAX_HOURS } from '@zauberbuch/shared';
import { prisma } from './prisma';

export const presentIds = (n: Pick<GameNight, 'present'>): string[] => {
  try {
    const v = JSON.parse(n.present);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** laufender Spielabend einer Geschichte (vergessene Abende gelten nach einigen Stunden als vorbei) */
export const currentGameNight = (storyId: string) =>
  prisma.gameNight.findFirst({ where: { storyId, endedAt: null, startedAt: { gte: new Date(Date.now() - GAME_NIGHT_MAX_HOURS * 3600_000) } }, orderBy: { startedAt: 'desc' } });
