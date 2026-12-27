import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

/** Unbekannte magische Gegenstände: anlegen, beim Spieler verdeckt, im Bogen und in der Gruppenkasse aufdecken */
test('Gegenstand als unbekannt anlegen und für die Gruppe aufdecken', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Schatz'));
  const p = await loggedIn(browser, player, password);
  const char = (await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id })).character;
  const real = unique('Ring des Schutzes ');

  await page.goto(`/admin/items?story=${story.id}`);
  await page.getByRole('button', { name: 'Neuer Gegenstand' }).click();
  const form = page.getByRole('dialog');
  await form.locator('#item-name').fill(real);
  await form.locator('#item-desc').fill('Du erhältst einen Bonus von +1 auf Rüstungsklasse und Rettungswürfe.');
  await form.getByLabel('Für Spieler erst unbekannt').check();
  await expect(form.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  await form.getByLabel('Spieler sehen als Name').fill('verzierter Ring');
  await form.getByLabel('Spieler sehen als Beschreibung').fill('Silber, innen feine Runen. Er fühlt sich warm an.');
  await form.getByRole('checkbox', { name: /Frodo/ }).check();
  await form.locator('#item-hidden').scrollIntoViewIfNeeded();
  await shot(page, 'dm-anlegen');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Spieler sehen: „verzierter Ring“')).toBeVisible();

  await p.goto(`/characters/${char.id}?tab=items`);
  await expect(p.getByRole('button', { name: 'verzierter Ring' })).toBeVisible();
  await expect(p.getByText('unbekannt', { exact: true })).toBeVisible();
  await expect(p.getByText(real)).toHaveCount(0);
  await shot(p, 'spieler-vorher');

  // der DM deckt im Bogen auf, der offene Bogen des Spielers zieht nach
  await page.goto(`/characters/${char.id}?tab=items`);
  await page.getByRole('button', { name: real, exact: true }).click();
  await shot(page, 'dm-bogen');
  await page.getByRole('button', { name: `Aufdecken: ${real}` }).click();
  await page.getByRole('button', { name: 'Aufdecken', exact: true }).click();
  await expect(page.getByText(`„${real}“ ist aufgedeckt`)).toBeVisible();
  await expect(p.getByRole('button', { name: real })).toBeVisible();
  await expect(p.getByText('verzierter Ring')).toHaveCount(0);
  await shot(p, 'spieler-nachher');

  // Gruppenkasse
  const potion = unique('Trank der Riesenstärke ');
  const { item } = await call(page.request, 'POST', '/api/items', { name: potion, unknownName: 'trüber Trank', storyId: story.id });
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Orks' });
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/loot`, { items: [{ name: potion, qty: 1, target: 'party', magicItemId: item.id }] });
  await p.goto(`/board/${story.id}?tab=party`);
  await expect(p.getByRole('cell', { name: 'trüber Trank Orks' })).toBeVisible();
  await expect(p.getByText(potion)).toHaveCount(0);
  await page.goto(`/board/${story.id}?tab=party`);
  await expect(page.getByText(`in Wahrheit: ${potion}`)).toBeVisible();
  await shot(page, 'dm-kasse');
  await page.getByRole('button', { name: `Aufdecken: ${potion}` }).click();
  await page.getByRole('button', { name: 'Aufdecken', exact: true }).click();
  await expect(p.getByRole('cell', { name: `${potion} Orks` })).toBeVisible();

  // Handy: der Dialog passt in die Breite
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/admin/items?story=${story.id}`);
  await page.getByRole('button', { name: `Bearbeiten: ${real}` }).click();
  await page.locator('#item-unknown-desc').scrollIntoViewIfNeeded();
  await shot(page, 'dm-handy');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
