import { describe, expect, it } from 'vitest';
import { crToXp, encounterDifficulty, normalizeCr } from '@zauberbuch/shared';

describe('Schwierigkeit von Begegnungen', () => {
  it('liest Herausforderungsgrade', () => {
    expect(normalizeCr('1/4')).toBe('1/4');
    expect(normalizeCr('0,5')).toBe('1/2');
    expect(normalizeCr('HG 5 (1.800 EP)')).toBe('5');
    expect(normalizeCr('CR 1/8')).toBe('1/8');
    expect(normalizeCr('')).toBeNull();
    expect(normalizeCr('31')).toBeNull();
    expect(crToXp('2')).toBe(450);
  });

  it('bewertet nach dem EP-Budget der Gruppe', () => {
    // 4 Charaktere Stufe 3: Budget niedrig 600, mittel 900, hoch 1600
    const four = [3, 3, 3, 3];
    expect(encounterDifficulty(four, ['1/4', '1/4']).rating).toBe('trivial'); // 100 EP
    expect(encounterDifficulty(four, ['1', '1']).rating).toBe('low'); // 400 EP
    expect(encounterDifficulty(four, ['2', '1']).rating).toBe('moderate'); // 650 EP
    const r = encounterDifficulty(four, ['3', '2', 'unbekannt']); // 1150 EP
    expect(r).toMatchObject({ rating: 'high', totalXp: 1150, budget: { low: 600, moderate: 900, high: 1600 }, xpPerCharacter: 287, unknown: 1 });
    expect(encounterDifficulty(four, ['5']).rating).toBe('beyond'); // 1800 EP
    expect(encounterDifficulty([], ['5']).rating).toBe('none');
  });
});
