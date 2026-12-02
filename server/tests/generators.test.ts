import { describe, expect, it } from 'vitest';
import { GENERATOR_PEOPLES, LOOT_TIERS, generateLoot, generateNpc, generateRumor, generateTavern } from '@zauberbuch/shared';

describe('Zufallsgeneratoren', () => {
  it('liefern vollständige Ergebnisse', () => {
    for (const p of GENERATOR_PEOPLES) {
      const n = generateNpc(p);
      expect(n.people).toBe(p);
      expect(n.name).toMatch(/^\S+ \S+$/);
      expect(n.job && n.quirk && n.motive && n.voice).toBeTruthy();
    }
    const tv = generateTavern();
    expect(tv.name).toMatch(/^Zum /);
    expect(tv.guests).toHaveLength(2);
    expect(generateRumor().text).toMatch(/\.$/);
    for (const tier of LOOT_TIERS) {
      const l = generateLoot(tier, [{ id: 'x', name: 'Seil', weight: 10 }]);
      expect(l.coins.gp).toBeGreaterThan(0);
      expect(l.items.every((i) => i.name === 'Seil' && i.ref === 'x')).toBe(true);
    }
    // ohne Datenbank keine Gegenstände
    expect(generateLoot('17-20', []).items).toEqual([]);
  });
});
