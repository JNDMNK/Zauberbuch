import { describe, expect, it } from 'vitest';
import { spellArea, spellRangeMeters } from '@zauberbuch/shared';

describe('Zauber-Fläche erkennen', () => {
  it('liest Form und Größe', () => {
    expect(spellArea(['Jede Kreatur in einer Kugel mit 6 m Radius um diesen Punkt'])).toEqual({ shape: 'sphere', size: 6 });
    expect(spellArea(['Selbst (4,5-m-Kegel)'])).toEqual({ shape: 'cone', size: 4.5 });
    expect(spellArea(['Ein Blitz in einer Linie von 30 m Länge und 1,5 m Breite'])).toEqual({ shape: 'line', size: 30 });
    expect(spellArea(['each creature in a 20-foot-radius sphere'])).toEqual({ shape: 'sphere', size: 6 });
    expect(spellArea(['Self (15-foot cone)'])).toEqual({ shape: 'cone', size: 4.5 });
    expect(spellArea(['a 15-foot cube originating from you'])).toEqual({ shape: 'cube', size: 4.5 });
    expect(spellArea(['Du berührst eine Kreatur.'])).toBeNull();
  });
  it('liest die Reichweite', () => {
    expect(spellRangeMeters('45 m')).toBe(45);
    expect(spellRangeMeters('150 feet')).toBe(45);
    expect(spellRangeMeters('Selbst (4,5-m-Kegel)')).toBe(0);
    expect(spellRangeMeters('Berührung')).toBe(1.5);
    expect(spellRangeMeters('Sicht')).toBeNull();
  });
});
