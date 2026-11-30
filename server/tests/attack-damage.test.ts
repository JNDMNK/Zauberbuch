import { describe, expect, it } from 'vitest';
import { attackDamageRoll } from '@zauberbuch/shared';

describe('Waffenschaden aus dem Bogen', () => {
  it('liest Würfel und Bonus; ohne Bonus kommt der Attributsmodifikator dazu; kritisch verdoppelt Würfel', () => {
    expect(attackDamageRoll('1W8 + 3', 2)).toEqual({ pool: { '8': 1 }, modifier: 3, expression: '1W8 + 3' });
    expect(attackDamageRoll('2d6', 3)).toEqual({ pool: { '6': 2 }, modifier: 3, expression: '2W6 + 3' });
    expect(attackDamageRoll('1w6+1w4+mod', 2, true)).toEqual({ pool: { '6': 2, '4': 2 }, modifier: 2, expression: '2W4 + 2W6 + 2' });
    expect(attackDamageRoll('W12 - 1', 4)).toEqual({ pool: { '12': 1 }, modifier: -1, expression: '1W12 − 1' });
    expect(attackDamageRoll('Speer', 1)).toBeNull();
    expect(attackDamageRoll('1W7', 1)).toBeNull();
    expect(attackDamageRoll('', 1)).toBeNull();
  });
});
