import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

const shot = async (p: Page, name: string) => void (process.env.SHOTS && (await p.waitForTimeout(700), await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test('Fortschrittsuhren: DM stellt, Spieler und Tisch-Anzeige folgen', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Uhren'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Tempel', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { autoFog: false, fogEnabled: false });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('map-image-hi')).toBeVisible();
  const pp = await loggedIn(browser, player, password);
  await pp.setViewportSize({ width: 390, height: 844 });
  await pp.goto(`/board/${story.id}`);
  const strip = pp.getByTestId('clock-strip');

  // eigene Uhr mit Notiz
  await page.goto(`/dm/${story.id}/clocks`);
  await page.getByRole('button', { name: 'Uhr anlegen' }).click();
  await page.getByLabel('Name').fill('Beschwörung');
  await page.getByLabel(/^Abschnitte/).fill('4');
  await page.getByLabel('Notiz, nur für dich').fill('Das Portal öffnet sich.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  const card = page.getByTestId('clock-card').filter({ hasText: 'Beschwörung' });
  await expect(card).toContainText('0 von 4');
  await card.getByTestId('clock-face').locator('path').nth(1).click();
  await expect(card).toContainText('2 von 4');
  await expect(strip).toHaveCount(0);

  // am Rand: Spieler sehen sie jetzt auch; eine Änderung erscheint auf dem Fernseher kurz groß
  await card.getByText('Am Rand').click();
  const edge = tv.getByTestId('display-clocks-edge');
  await expect(edge).toContainText('2 von 4');
  await expect(strip).toContainText('Beschwörung');
  await expect(strip.getByRole('button')).toHaveCount(0);
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Beschwörung: eins weiter' }).click();
  await expect(tv.getByTestId('display-clock-moved')).toContainText('3 von 4');
  await shot(tv, 'tv-aenderung');
  await expect(tv.getByTestId('display-clock-moved')).toHaveCount(0);
  await expect(strip).toContainText('3 von 4');
  await shot(tv, 'tv-rand');
  await shot(pp, 'spieler-handy');

  // Verfolgungsjagd groß, neue Karte schiebt sie an den Rand
  await page.goto(`/dm/${story.id}/clocks`);
  await page.getByRole('button', { name: 'Verfolgungsjagd' }).click();
  await expect(page.getByTestId('clock-card')).toHaveCount(3);
  for (const [name, n] of [['Flucht', 3], ['Verfolger', 2]] as const) {
    const c = page.getByTestId('clock-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await c.getByTestId('clock-face').locator('path').nth(n - 1).click();
    await expect(c).toContainText(`${n} von 6`);
    await c.getByText('Groß', { exact: true }).click();
  }
  const large = tv.getByTestId('display-clocks-large');
  await expect(large).toContainText('Flucht');
  await expect(large).toContainText('Verfolger');
  await shot(tv, 'tv-gross');
  await shot(page, 'dm-uhren');
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });
  await expect(large).toHaveCount(0);
  await expect(edge).toContainText('Flucht');

  // voll: Hinweis mit Notiz
  await card.getByRole('button', { name: 'Beschwörung: eins weiter' }).click();
  await expect(page.getByText('„Beschwörung“ ist voll! Das Portal öffnet sich.')).toBeVisible();
  await expect(edge).toContainText('Voll!');
  await page.goto(`/dm/${story.id}`);
  await expect(page.getByTestId('clock-strip')).toBeVisible();
  await shot(page, 'dm-ueberblick');

  // Handy: nichts steht seitlich über
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dm/${story.id}/clocks`);
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'dm-handy');
});
