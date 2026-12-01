import type { CSSProperties } from 'react';
import type { MapGrid } from '@zauberbuch/shared';

/** Lage und Spalten/Zeilen des Rasters als CSS-Grid über dem Kartenbild */
export function gridBoxStyle(g: MapGrid): CSSProperties {
  return {
    left: `${g.gridX0 * 100}%`,
    top: `${(g.gridY0 / g.aspect) * 100}%`,
    width: `${g.cols * g.cell * 100}%`,
    height: `${((g.rows * g.cell) / g.aspect) * 100}%`,
    gridTemplateColumns: `repeat(${g.cols}, 1fr)`,
    gridTemplateRows: `repeat(${g.rows}, 1fr)`,
  };
}
