import { expect, test } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

test('Anmeldung und Zauberliste', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await expect(page.getByRole('link', { name: /Zauber/i }).first()).toBeVisible();
  await page.goto('/spells/fireball');
  await expect(page.getByRole('heading', { name: 'Feuerball' })).toBeVisible();
});

test('Schnellsuche mit / findet Zauber und öffnet ihn', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.goto('/characters');
  await expect(page.getByRole('heading', { name: 'Charakterbögen', level: 1 })).toBeVisible();
  await page.keyboard.press('/');
  const dialog = page.getByRole('dialog', { name: 'Schnellsuche' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').fill('feuerball');
  await expect(dialog.getByRole('option', { name: /Feuerball/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/spells\/fireball$/);
});

test('Infotafel: Geschichte mit Reitern, Spieler sieht freigegebenen NPC', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Moria'));
  await call(page.request, 'POST', `/api/npcs/stories/${story.id}`, { name: 'Balin', revealed: true });
  await call(page.request, 'POST', `/api/npcs/stories/${story.id}`, { name: 'Geheimer Drache', revealed: false });
  await page.goto(`/board/${story.id}`);
  for (const tab of ['Beiträge', 'Termine']) await expect(page.getByRole('button', { name: tab, exact: true }).first()).toBeVisible();
  const pp = await loggedIn(browser, player, password);
  await pp.goto(`/board/${story.id}?tab=npcs`);
  for (const tab of ['Beiträge', 'Termine', 'Welt', 'Quests', 'Gruppe & Läden']) await expect(pp.getByRole('button', { name: tab, exact: true }).first()).toBeVisible();
  await expect(pp.getByText('Balin').first()).toBeVisible();
  await expect(pp.getByText('Geheimer Drache')).toHaveCount(0);
  await pp.context().close();
});

test('Kampf: Begegnungsvorlage speichern und in neuen Kampf übernehmen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const story = (await call(page.request, 'POST', '/api/stories', { name: unique('Lager') })).story;
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Ork-Lager' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Ork', count: 2, hpMax: 15, ac: 13 });
  const enc2 = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt' })).encounter;
  const tplName = unique('Orks');
  await page.goto(`/combat/${enc.id}`);
  await page.getByRole('button', { name: /Hinzufügen/ }).first().click();
  await page.getByRole('menuitem', { name: 'Vorlagen …' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name der Vorlage').fill(tplName);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog.getByTestId('encounter-template').filter({ hasText: tplName })).toContainText('2× Ork');
  await page.goto(`/combat/${enc2.id}`);
  await page.getByRole('button', { name: /Hinzufügen/ }).first().click();
  await page.getByRole('menuitem', { name: 'Vorlagen …' }).click();
  await page.getByRole('dialog').getByTestId('encounter-template').filter({ hasText: tplName }).getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByRole('article', { name: 'Ork 1' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Ork 2' })).toBeVisible();
});

test('Karte: Spieler setzt eine Notiz-Nadel', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Brücke'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Brücke', imageUrl: url, cols: 15, rows: 10 })).map;
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false });
  const pp = await loggedIn(browser, player, password);
  await pp.goto(`/board/${story.id}?tab=maps`);
  await pp.getByRole('button', { name: /Öffnen: Brücke/ }).click();
  await pp.getByRole('button', { name: 'Ganze Karte' }).click();
  await pp.getByRole('button', { name: 'Notiz-Nadel', exact: true }).click();
  const box = (await pp.locator('.cursor-crosshair').first().boundingBox())!;
  await pp.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await pp.getByRole('dialog').getByPlaceholder(/Falle/).fill('Hier war die Falle');
  await pp.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(pp.getByTestId('map-pin')).toContainText('Hier war die Falle');
  await pp.context().close();
});

test('Status-Seite: Änderungsverlauf zeigt die installierte Version und lässt sich aufklappen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.goto('/admin/status');
  const log = page.getByRole('region', { name: 'Änderungsverlauf' });
  const versions = log.getByRole('heading', { level: 3 });
  await expect(versions).toHaveCount(5);
  const newest = (await versions.first().textContent())!;
  await expect(log.getByRole('listitem').filter({ has: page.getByText('Installiert') }).getByRole('heading', { name: newest, exact: true })).toBeVisible();
  await log.getByRole('button', { name: /Alle \d+ Versionen anzeigen/ }).click();
  await expect(log.getByRole('heading', { name: '1.0.0', exact: true })).toBeVisible();
  await log.getByRole('button', { name: 'Weniger anzeigen' }).click();
  await expect(versions).toHaveCount(5);
});
