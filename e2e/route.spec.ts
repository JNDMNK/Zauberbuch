import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Standort der Gruppe als Anteil des Kartenbilds */
const party = (p: Page) =>
  p.evaluate(() => {
    const i = document.querySelector('[data-map-image]')!.getBoundingClientRect(), m = document.querySelector('[data-testid="route-party"]')!.getBoundingClientRect();
    return Math.round(((m.left + m.width / 2 - i.left) / i.width) * 100) / 100;
  });

test('Reiseroute: DM zeichnet den Weg ein, die Gruppe rückt je Reisetag vor, auch beim Spieler und auf dem Fernseher', async ({ page, browser }, info) => {
  const shot = (p: Page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/route-${name}-${info.project.name}.png` }) : undefined);
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Route'));
  const image = process.env.WORLD ? `data:image/png;base64,${(await import('node:fs')).readFileSync(process.env.WORLD, 'base64')}` : await mapImage(page);
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Weltkarte', imageUrl: url, cols: 48, rows: 32, aspect: 2 / 3 });
  await call(page.request, 'POST', `/api/travel/stories/${story.id}`, { name: 'Über die Nebelberge', from: 'Bruchtal', to: 'Düsterwald', distance: 90, encounterChance: 0 });

  await page.goto(`/dm/${story.id}/travel`);
  await page.getByRole('button', { name: 'Weg auf Karte einzeichnen' }).click();
  await page.getByLabel('Karte', { exact: true }).selectOption({ label: 'Weltkarte' });
  // die neue Karte ist verborgen und liegt im Nebel
  await page.getByRole('button', { name: 'Freigeben' }).click();
  await page.getByRole('button', { name: 'Nebel ausschalten' }).click();
  await expect(page.getByText('Auf dieser Karte liegt Nebel')).toHaveCount(0);
  const canvas = page.getByTestId('route-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const b = (await canvas.boundingBox())!;
  const spot = (x: number, y: number) => ({ x: b.x + x * b.width, y: b.y + y * b.height });
  const save = page.getByTestId('route-dialog').getByRole('button', { name: 'Speichern' });
  // tippen …
  await page.mouse.click(spot(0.1, 0.5).x, spot(0.1, 0.5).y);
  await expect(save).toBeDisabled();
  await page.mouse.click(spot(0.3, 0.5).x, spot(0.3, 0.5).y);
  // … und frei weiterzeichnen
  await page.mouse.move(spot(0.35, 0.5).x, spot(0.35, 0.5).y);
  await page.mouse.down();
  for (const x of [0.45, 0.6, 0.75, 0.9]) await page.mouse.move(spot(x, 0.5).x, spot(x, 0.5).y, { steps: 6 });
  await page.mouse.up();
  const points = canvas.getByRole('button', { name: /^Wegpunkt/ });
  await expect(points).toHaveCount(4);
  // Punkt auf der Linie, verschieben, rückgängig, entfernen
  await page.mouse.click(spot(0.2, 0.5).x, spot(0.2, 0.5).y);
  await expect(points).toHaveCount(5);
  await page.mouse.move(spot(0.2, 0.5).x, spot(0.2, 0.5).y);
  await page.mouse.down();
  await page.mouse.move(spot(0.2, 0.2).x, spot(0.2, 0.2).y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await points.nth(1).boundingBox())!.y).toBeLessThan(spot(0, 0.3).y);
  await shot(page, 'zeichnen');
  await page.getByTestId('route-dialog').getByRole('button', { name: 'Rückgängig' }).click();
  await expect.poll(async () => (await points.nth(1).boundingBox())!.y).toBeGreaterThan(spot(0, 0.4).y);
  await points.nth(1).focus();
  await page.keyboard.press('Delete');
  await expect(points).toHaveCount(4);
  await save.click();
  await expect(page.getByTestId('route-dialog')).toHaveCount(0);

  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  await page.getByTestId('journey-route').getByRole('button', { name: 'Auf Tisch-Anzeige' }).click();
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('route-party')).toBeVisible();
  await expect(tv.getByTestId('route-to')).toHaveText('Düsterwald');
  expect(await party(tv)).toBeCloseTo(0.1, 1);

  const pp = await loggedIn(browser, player, password);
  await pp.goto(`/board/${story.id}?tab=travel`);
  await expect(pp.getByRole('button', { name: /Weg (ändern|auf)/ })).toHaveCount(0);
  await pp.getByRole('link', { name: 'Karte öffnen' }).click();
  await expect(pp.getByTestId('route-party')).toBeVisible();

  // DM: direkt auf der Karte weiterreisen; 36 von 90 km = 40 % des Wegs
  await page.getByRole('link', { name: 'Karte öffnen' }).click();
  await page.getByRole('button', { name: /^Die Gruppe/ }).click();
  await page.getByTestId('route-popover').getByRole('button', { name: 'Einen Tag reisen' }).click();
  for (const p of [page, tv, pp]) await expect.poll(() => party(p)).toBeCloseTo(0.42, 2);
  await expect(page.getByTestId('route-popover')).toContainText('36 km von 90 km');
  await shot(page, 'dm');
  await shot(tv, 'tv');
  await shot(pp, 'spieler');

  // Spieler sehen nur noch das Zurückgelegte
  await page.goto(`/dm/${story.id}/travel`);
  await page.getByLabel('Spieler sehen auch den Weg, der noch vor ihnen liegt').click();
  for (const p of [tv, pp]) {
    await expect(p.getByTestId('route-ahead')).toHaveCount(0);
    await expect(p.getByTestId('route-to')).toHaveCount(0);
    await expect(p.getByTestId('route-done')).toBeAttached();
  }
  await shot(page, 'reise');
  await shot(tv, 'tv-ohne-ziel');

  // Weg wieder abnehmen
  await page.getByRole('button', { name: 'Weg ändern' }).click();
  await page.getByRole('button', { name: 'Weg von der Karte nehmen' }).click();
  await expect(tv.getByTestId('route-party')).toHaveCount(0);
});
