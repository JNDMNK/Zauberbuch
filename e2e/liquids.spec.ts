import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, encodeFog, paintFloor, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Wasser, Lava und Säure bewegen sich; Boot, Boden und Nebel stehen still (Karte 16 × 10 Felder) */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.getByTestId('liquid-layer').locator('..').screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

/** Hat sich das Bild in diesem Ausschnitt (Feldkoordinaten) nach kurzer Zeit geändert? */
async function moves(page: Page, x: number, y: number, w = 0.6, h = 0.6) {
  const b = (await page.getByTestId('liquid-layer').boundingBox())!;
  const k = b.width / 16;
  const clip = { x: b.x + x * k, y: b.y + y * k, width: w * k, height: h * k };
  const before = await page.screenshot({ clip });
  await page.waitForTimeout(400);
  return !before.equals(await page.screenshot({ clip }));
}

test('Flüssigkeiten bewegen sich, alles andere steht still', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Schmiede'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  let plan = addRoom(emptyPlan(16, 10, 'g'), 9, 1, 6, 8, 's');
  for (const [i, j, w, h, f] of [[1, 1, 6, 5, 'o'], [3, 2, 3, 3, 'O'], [10, 2, 4, 3, 'l'], [10, 6, 4, 2, 'f']] as const) plan = paintFloor(plan, i, j, w, h, f);
  plan = addThing(plan, 'boat', 1, 1);
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Lavaschmiede', plan, imageUrl: url });
  // einmal über den Editor speichern: erst der zeichnet das echte Kartenbild
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  await expect(page.getByTestId('liquid-layer')).toHaveAttribute('data-running', '1');
  // Wolkenschatten ziehen auch über Gras und Boot, hier zählt nur die Flüssigkeit
  await page.getByTestId('light-layer').evaluate((el) => (el.style.visibility = 'hidden'));
  await page.waitForTimeout(600);
  for (const [x, y] of [[4, 3], [11.5, 3], [11.5, 6.5]]) expect(await moves(page, x, y), `Feld ${x},${y}`).toBe(true);
  expect(await moves(page, 7.6, 7.6), 'Gras').toBe(false);
  expect(await moves(page, 1.7, 2.7), 'Boot').toBe(false);
  await shot(page, 'dm');

  // Spieler: nur das aufgedeckte Wasser bewegt sich, die Lava im Nebel verrät sich nicht
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: true, autoFog: false, fog: encodeFog(Array.from({ length: 160 }, (_, n) => n % 16 < 8)) });
  const p = await loggedIn(browser, player, password);
  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByTestId('liquid-layer')).toHaveAttribute('data-running', '1');
  await p.waitForTimeout(600);
  expect(await moves(p, 4, 3)).toBe(true);
  expect(await moves(p, 11.5, 3)).toBe(false);
  await shot(p, 'spieler');

  // „Weniger Bewegung“ am Gerät: das Bild steht
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await expect(p.getByTestId('liquid-layer')).toHaveCount(0);
});
