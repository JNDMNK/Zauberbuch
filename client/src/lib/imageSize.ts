/** Breitenstufen, die der Server für Bilder liefert (`?w=`) – siehe server/src/lib/imageSizes.ts */
export const IMAGE_WIDTHS = [480, 960, 1600, 2560] as const;

/** Bildadresse mit gewünschter Breite (auf die nächste Stufe aufgerundet) */
export function withWidth(url: string, width: number): string {
  const w = IMAGE_WIDTHS.find((x) => x >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
  return `${url}${url.includes('?') ? '&' : '?'}w=${w}`;
}

/** passende Breite für die Anzeige auf diesem Gerät (Fensterbreite × Pixeldichte × Zoom) */
export function screenWidth(zoom = 1): number {
  return Math.round(window.innerWidth * (window.devicePixelRatio || 1) * Math.max(1, zoom));
}
