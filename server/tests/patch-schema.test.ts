import { describe, expect, it } from 'vitest';
import { factionUpdateSchema, journeyUpdateSchema, npcUpdateSchema, questBoardUpdateSchema, questUpdateSchema, seriesUpdateSchema, sessionPlanUpdateSchema, shopItemUpdateSchema, shopUpdateSchema } from '@zauberbuch/shared';

describe('Teiländerungen', () => {
  it('fehlende Felder bekommen keine Vorgabewerte (sonst würden gespeicherte Werte überschrieben)', () => {
    for (const schema of [npcUpdateSchema, questUpdateSchema, questBoardUpdateSchema, seriesUpdateSchema, factionUpdateSchema, sessionPlanUpdateSchema, shopUpdateSchema, shopItemUpdateSchema, journeyUpdateSchema]) {
      const input = schema === seriesUpdateSchema || schema === sessionPlanUpdateSchema || schema === questUpdateSchema ? { title: 'Neu' } : { name: 'Neu' };
      expect(schema.parse(input)).toEqual(input);
    }
    expect(shopUpdateSchema.safeParse({}).success).toBe(false);
  });
});
