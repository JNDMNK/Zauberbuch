import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Haus von (3,2) bis (10,8) auf einer Karte mit 15 × 10 Feldern, Tür in der Westwand */
const line = (id: string, x1: number, y1: number, x2: number, y2: number, kind = 'wall') => ({ id, x1: x1 / 15, y1: y1 / 10, x2: x2 / 15, y2: y2 / 10, kind, open: false, locked: false, secret: false });
const HOUSE = [line('n', 3, 2, 10, 2), line('o', 10, 2, 10, 8), line('s', 10, 8, 3, 8), line('w1', 3, 8, 3, 5), line('t', 3, 5, 3, 4, 'door'), line('w2', 3, 4, 3, 2)];

test('Raum ist dunkel, bis die Tür aufgeht; Innenhof und Schalter wirken sofort', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Tageslicht'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Haus', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { walls: HOUSE });
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: /Haus/ }).first().click();
  const shade = page.getByTestId('light-layer');
  /** Helligkeit des Lichtbilds in einem Feld: dunkel < 130 < dämmrig < 200 < hell */
  const level = (i: number, j: number) => () => shade.evaluate((el, [x, y]) => { const v = (el as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data[1]; return v < 130 ? 'dunkel' : v < 200 ? 'dämmrig' : 'hell'; }, [i * 12 + 6, j * 12 + 6] as const);
  await expect.poll(level(4, 4)).toBe('dunkel');
  await call(page.request, 'PUT', `/api/maps/${map.id}/doors/t`, { open: true });
  await expect.poll(level(4, 7)).toBe('dämmrig');
  await expect.poll(level(4, 4)).toBe('hell');

  // Innenhof: Dach ab und wieder drauf
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('menuitemradio', { name: /Mauern & Türen/ }).click();
  await page.getByRole('button', { name: 'Innenhof' }).click();
  const box = (await page.getByTestId('map-image-hi').boundingBox())!;
  const tap = (x: number, y: number) => page.mouse.click(box.x + (x / 15) * box.width, box.y + (y / 10) * box.height);
  await tap(6.5, 5.5);
  await expect(page.getByTestId('sky-mark')).toHaveCount(1);
  await expect.poll(level(4, 7)).toBe('hell');
  await tap(1.5, 3.5);
  await expect(page.getByText('Hier ist schon freier Himmel.')).toBeVisible();
  await tap(8.5, 3.5);
  await expect(page.getByTestId('sky-mark')).toHaveCount(0);
  await expect.poll(level(4, 7)).toBe('dämmrig');

  await page.getByRole('button', { name: 'Karten-Einstellungen' }).click();
  await page.getByLabel('Räume sind überdacht').click();
  await expect(shade).toHaveCount(0);
});
