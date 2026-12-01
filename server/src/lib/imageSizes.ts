import sharp from "sharp";

/**
 * Verkleinerte Bildfassungen für große Karten und Bilder: `?w=` wählt eine Breite (auf die nächste Stufe aufgerundet),
 * das Ergebnis ist WebP und bleibt im Speicher (begrenzt), solange es gebraucht wird. Kleinere Bilder kommen unverändert.
 */
export const IMAGE_WIDTHS = [480, 960, 1600, 2560] as const;
const CACHE_BYTES = 192 * 1024 * 1024;
const cache = new Map<string, { type: string; data: Buffer }>();

let bytes = 0;

/** gewünschte Breite aus der Anfrage (undefined = Original) */
export function requestedWidth(q: unknown): number | undefined {
  const n = Number(q);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return IMAGE_WIDTHS.find((w) => w >= n) ?? undefined;
}

type Img = { type: string; data: Buffer };

/** Bild in der gewünschten Breite; `load` liefert das Original und wird bei einem Treffer im Speicher gar nicht erst aufgerufen */
export async function sizedImage(
  key: string,
  width: number | undefined,
  load: () => Promise<Img | null>,
): Promise<Img | null> {
  if (!width) return load();
  const k = `${key}@${width}`;
  const hit = cache.get(k);
  if (hit) {
    // zuletzt benutzt nach hinten
    cache.delete(k);
    cache.set(k, hit);
    return hit;
  }
  const img = await load();
  if (!img) return null;
  let out = img;
  try {
    const meta = await sharp(img.data).metadata();
    if ((meta.width ?? 0) > width)
      out = {
        type: "image/webp",
        data: await sharp(img.data)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: width <= 480 ? 60 : 82 })
          .toBuffer(),
      };
  } catch {
    return img;
  }
  cache.set(k, out);
  bytes += out.data.length;
  while (bytes > CACHE_BYTES && cache.size > 1) {
    const [oldKey, old] = cache.entries().next().value!;
    cache.delete(oldKey);
    bytes -= old.data.length;
  }
  return out;
}
