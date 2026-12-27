import { devices, expect, test, type Page } from '@playwright/test';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Kampfansicht des DM im laufenden Kampf: am Zug oben, alle anderen als Zeilen, kurzer Kopf, Leiste am Handy */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

async function fight(page: Page) {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Gruft'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Gruft', imageUrl: url, cols: 15, rows: 10 })).map;
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt in der Gruft' })).encounter;
  await call(page.request, 'PATCH', `/api/combat/encounters/${enc.id}`, { mapId: map.id });
  let e = enc;
  for (const [name, count, hpMax] of [['Goblin', 8, 7], ['Wolf', 3, 11], ['Oger', 1, 59]] as const) e = (await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name, count, hpMax, ac: 13 })).encounter;
  // Wolf 1 bis 3, Goblin 1 bis 8, Oger
  for (const c of e.combatants) await call(page.request, 'PATCH', `/api/combat/combatants/${c.id}`, { initiative: c.name === 'Oger' ? 1 : c.name.startsWith('Wolf') ? 20 : 10 });
  return { story, enc, url: `/dm/${story.id}/combat/${enc.id}` };
}
const width = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test('DM: am Zug oben, andere als Zeilen, Zeile aufklappen und Schaden eintragen', async ({ page }) => {
  const { url } = await fight(page);
  await page.goto(url);
  await expect(page.getByRole('article')).toHaveCount(12);
  await expect(page.getByRole('region', { name: 'Schwierigkeit' })).toBeVisible();
  // schon vor dem Start schmale Zeilen, Initiative direkt eintragen: der Oger rutscht nach vorn
  await expect(page.getByTestId('combat-rows').getByRole('article')).toHaveCount(12);
  await expect(page.getByPlaceholder('Wert')).toHaveCount(0);
  const ini = (name: string) => page.getByRole('article', { name, exact: true }).getByLabel('Initiative', { exact: true });
  await ini('Oger').fill('25');
  await ini('Oger').press('Enter');
  await expect(page.getByTestId('combat-rows').getByRole('article').first()).toHaveAccessibleName('Oger');
  await shot(page, 'vor-dem-start');
  await ini('Oger').fill('1');
  await ini('Oger').press('Enter');
  await expect(page.getByTestId('combat-rows').getByRole('article').last()).toHaveAccessibleName('Oger');
  await page.getByRole('button', { name: 'Kampf starten' }).first().click();

  const active = page.getByTestId('active-combatant').getByRole('article');
  const rows = page.getByTestId('combat-rows').getByRole('article');
  await expect(active).toHaveAccessibleName('Wolf 1');
  await expect(rows).toHaveCount(11);
  await expect(rows.first()).toHaveAccessibleName('Wolf 2');
  await expect(page.getByRole('region', { name: 'Schwierigkeit' })).toHaveCount(0);
  await expect(page.getByTestId('turn-bar-bottom')).toBeHidden();
  await shot(page, 'rechner');

  // aufklappen, besiegen: rutscht ans Ende
  await rows.first().getByRole('button').click();
  await rows.first().getByPlaceholder('Wert').fill('11');
  await rows.first().getByRole('button', { name: 'Schaden' }).click();
  await expect(rows.last()).toHaveAccessibleName('Wolf 2');
  await rows.last().getByRole('button', { name: 'Karte zuklappen' }).click();
  await expect(rows.last().getByRole('meter')).toHaveAttribute('aria-valuenow', '0');

  // Pfeiltaste wählt die nächste Zeile, Zahl + Enter trifft sie, Z öffnet ihre Zustände
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await expect(rows.first()).toHaveAccessibleName('Wolf 3');
  await expect(rows.first().getByRole('meter')).toHaveAttribute('aria-valuenow', '7');
  await page.keyboard.press('z');
  await expect(rows.first().getByRole('button', { name: 'Karte zuklappen' })).toBeVisible();

  // Zugwechsel weit unten auf der Seite: zurück zur Karte am Zug
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByTestId('turn-bar').getByRole('button', { name: 'Nächster Zug' }).click();
  await expect(active).toHaveAccessibleName('Wolf 3');
  await expect(active.getByRole('heading')).toBeInViewport();

  // Umbenennen steckt jetzt im Menü; nach dem Ende alle als Zeilen
  await page.getByRole('button', { name: 'Kampf', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Kampf umbenennen' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Kampf beenden' }).click();
  await expect(page.getByTestId('active-combatant')).toHaveCount(0);
  await expect(rows).toHaveCount(12);
});

test('DM am Handy: Zug-Leiste unten, nichts ragt über den Rand', async ({ browser }) => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  const ctx = await browser.newContext({ ...phone, locale: 'de-DE' });
  const page = await ctx.newPage();
  const { url } = await fight(page);
  const w = page.viewportSize()!.width;
  await page.goto(url);
  await expect(page.getByTestId('initiative-strip')).toBeVisible();
  await page.getByTestId('combat-rows').scrollIntoViewIfNeeded();
  await shot(page, 'handy-vor-dem-start');
  expect(await width(page)).toBeLessThanOrEqual(w); // „Nebeneinander“ vor dem Start
  await page.getByRole('button', { name: 'Kampf starten' }).first().click();
  const bar = page.getByTestId('turn-bar-bottom');
  await expect(bar).toContainText('Wolf 1');
  expect(await width(page)).toBeLessThanOrEqual(w);
  await bar.getByRole('button', { name: 'Nächster Zug' }).click();
  await expect(bar).toContainText('Wolf 2');
  await bar.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(bar).toContainText('Wolf 1');
  // die Leiste schließt bündig an die Navigation an
  const box = (await bar.boundingBox())!, nav = (await page.getByTestId('bottom-bar').boundingBox())!;
  expect(Math.abs(box.y + box.height - nav.y)).toBeLessThanOrEqual(3);
  await page.getByRole('button', { name: 'Nur Kampfkarten' }).click();
  await shot(page, 'handy');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await shot(page, 'handy-ende');
  await ctx.close();
});
