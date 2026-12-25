import { describe, expect, it } from 'vitest';
import { gridOf, reachableCells, speedMeters, templateCells, templateOrigin, templatePath, tokenDistanceM, type MapWall } from '@zauberbuch/shared';

// 20 × 20 Felder, Bild quadratisch
const g = gridOf({ cols: 20, rows: 20 });
const at = (i: number, j: number, size = 1) => ({ x: (i + size / 2) / 20, y: (j + size / 2) / 20, size });
const idx = (i: number, j: number) => j * 20 + i;
const wall = (x1: number, y1: number, x2: number, y2: number, kind: MapWall['kind'] = 'wall'): MapWall => ({ id: `${x1}${y1}${x2}${y2}`, x1: x1 / 20, y1: y1 / 20, x2: x2 / 20, y2: y2 / 20, kind, open: false, locked: false, secret: false, gate: false });

describe('Bewegung', () => {
  it('Bewegungsrate aus Text', () => {
    expect(speedMeters('9 m')).toBe(9);
    expect(speedMeters('30 ft., fly 60 ft.')).toBe(9);
    expect(speedMeters('7,5 m, Klettern 7,5 m')).toBe(7.5);
    expect(speedMeters('30')).toBe(9);
    expect(speedMeters('9')).toBe(9);
    expect(speedMeters('')).toBeNull();
  });

  it('9 m = 6 Felder, diagonal gleich weit; Mauern versperren', () => {
    const free = reachableCells(g, [], at(5, 5), 9);
    expect(free.get(idx(11, 5))).toBe(6);
    expect(free.get(idx(11, 11))).toBe(6);
    expect(free.has(idx(12, 5))).toBe(false);
    // Mauer bei x = 7 von oben bis unten → rechts davon unerreichbar
    const walled = reachableCells(g, [wall(7, 0, 7, 20)], at(5, 5), 9);
    expect(walled.has(idx(6, 5))).toBe(true);
    expect(walled.has(idx(7, 5))).toBe(false);
    // Tür offen → durch
    const door = reachableCells(g, [wall(7, 0, 7, 5), { ...wall(7, 5, 7, 6, 'door'), open: true }, wall(7, 6, 7, 20)], at(5, 5), 9);
    expect(door.get(idx(8, 5))).toBe(3);
    // Fenster versperren den Weg ebenfalls
    expect(reachableCells(g, [wall(7, 0, 7, 20, 'window')], at(5, 5), 9).has(idx(7, 5))).toBe(false);
    // schwieriges Gelände ab Spalte 7: kostet doppelt → nur noch 3 statt 6 Felder weit (6 → 7 kostet 2 …)
    const rough = reachableCells(g, [], at(5, 5), 9, undefined, (k) => k % 20 >= 7);
    expect(rough.get(idx(6, 5))).toBe(1);
    expect(rough.get(idx(7, 5))).toBe(3);
    expect(rough.get(idx(8, 5))).toBe(5);
    expect(rough.has(idx(9, 5))).toBe(false);
    // nur aufgedeckte Felder
    const fog = reachableCells(g, [], at(5, 5), 9, (k) => k % 20 <= 6);
    expect(fog.has(idx(7, 5))).toBe(false);
  });

  it('große Figuren belegen mehrere Felder', () => {
    const big = reachableCells(g, [], at(5, 5, 2), 1.5);
    expect(big.get(idx(6, 6))).toBe(0);
    expect(big.has(idx(7, 6))).toBe(true);
    expect(big.has(idx(8, 6))).toBe(false);
  });
});

describe('Schablonen', () => {
  it('Kugel 6 m um eine Rasterkreuzung: 4 Felder Radius', () => {
    const o = templateOrigin(g, 'sphere', 10.1 / 20, 9.9 / 20);
    expect(o).toEqual({ x: 0.5, y: 0.5 });
    const s = templateCells(g, 'sphere', o, o, 6);
    expect(s.has(idx(13, 9))).toBe(true);
    expect(s.has(idx(14, 9))).toBe(false);
    expect(s.has(idx(6, 10))).toBe(true);
  });

  it('Kegel, Linie, Würfel', () => {
    const o = { x: 10 / 20, y: 10 / 20 };
    // Kegel 4,5 m aus der Kantenmitte nach rechts: 1 + 1 + 3 Felder
    const co = templateOrigin(g, 'cone', 10.1 / 20, 10.4 / 20);
    expect(co).toEqual({ x: 0.5, y: 10.5 / 20 });
    const cone = templateCells(g, 'cone', co, { x: 1, y: 10.5 / 20 }, 4.5);
    expect([...cone].sort((a, b) => a - b)).toEqual([idx(12, 9), idx(10, 10), idx(11, 10), idx(12, 10), idx(12, 11)]);
    const lo = templateOrigin(g, 'line', 10.5 / 20, 10.5 / 20);
    const line = templateCells(g, 'line', lo, { x: 1, y: 10.5 / 20 }, 9); // 6 Felder ab dem eigenen
    expect([...line].sort((a, b) => a - b)).toEqual([10, 11, 12, 13, 14, 15].map((i) => idx(i, 10)));
    const cube = templateCells(g, 'cube', o, { x: 0, y: 0 }, 3); // 2 × 2 nach links oben
    expect([...cube].sort((a, b) => a - b)).toEqual([idx(8, 8), idx(9, 8), idx(8, 9), idx(9, 9)]);
  });
});

describe('Umriss der Schablonen', () => {
  it('Kreis, Kegel, Balken und Quadrat in Rasterkoordinaten', () => {
    const o = { x: 0.5, y: 0.5 };
    const right = { x: 1, y: 0.5 };
    expect(templatePath(g, 'sphere', o, o, 6)).toBe('M6 10A4 4 0 1 1 14 10A4 4 0 1 1 6 10Z');
    expect(templatePath(g, 'cube', o, { x: 0, y: 0 }, 3)).toBe('M10 10L8 10L8 8L10 8Z');
    expect(templatePath(g, 'line', at(10, 10), { x: 1, y: 10.5 / 20 }, 9)).toBe('M10 10L16 10L16 11L10 11Z');
    // Kegel: Spitze im Ursprung, beide Kanten so lang wie die Reichweite
    expect(templatePath(g, 'cone', o, right, 4.5)).toBe('M10 10L12.683 8.658A3 3 0 0 1 12.683 11.342Z');
  });
});

describe('Reichweite', () => {
  it('Kante zu Kante, angrenzend = 1,5 m', () => {
    expect(tokenDistanceM(g, at(5, 5), at(6, 6))).toBe(1.5);
    expect(tokenDistanceM(g, at(5, 5), at(9, 7))).toBe(6);
    expect(tokenDistanceM(g, at(5, 5), at(6, 5, 2))).toBe(1.5);
    expect(tokenDistanceM(g, at(5, 5), at(7, 5, 2))).toBe(3);
    expect(tokenDistanceM(g, at(5, 5), at(5, 5))).toBe(0);
  });
});
