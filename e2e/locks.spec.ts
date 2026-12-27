import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, tool, unique } from './helpers';

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test('Schlüssel anlegen, Tür abschließen; Spieler schließt auf oder knackt das Schloss', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Schloss'));
  const mapsOf = async () => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const pl = await loggedIn(browser, player, password);
  const { character } = await call(pl.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });

  // im Editor: Raum, Tür, abschließen, Schlüssel und SG am Fenster der Tür
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Keller');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  const at = async (x: number, y: number) => {
    const b = (await stage.boundingBox())!, k = Math.min((b.width - 24) / 24, (b.height - 24) / 17);
    return [b.x + (b.width - 24 * k) / 2 + x * k, b.y + (b.height - 17 * k) / 2 + y * k] as const;
  };
  await page.mouse.move(...(await at(4.5, 4.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(10.5, 9.5)), { steps: 6 });
  await page.mouse.up();
  await tool(page, 'Mauer');
  await page.getByRole('radio', { name: 'Tür', exact: true }).click();
  await page.mouse.click(...(await at(7.5, 4)));
  await tool(page, 'Auswählen');
  await page.mouse.click(...(await at(7.5, 4)));
  const pop = page.getByTestId('map-popover');
  await pop.getByRole('button', { name: 'Abschließen' }).click();
  await pop.getByLabel('Schlüssel', { exact: true }).selectOption({ label: 'Neuer Schlüssel …' });
  await pop.getByLabel('Name des Schlüssels').fill('Kellerschlüssel');
  await pop.getByRole('button', { name: 'Anlegen' }).click();
  await expect(pop.getByLabel('Schlüssel', { exact: true }).locator('option:checked')).toHaveText('Kellerschlüssel');
  await pop.getByLabel('Schloss knacken').selectOption('15');
  await shot(page, 'editor');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 abgeschlossen');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const map = await mapsOf();
  const door = () => mapsOf().then((m) => m.walls.find((w) => w.kind === 'door')!);
  expect(await door()).toMatchObject({ locked: true, lock: { dc: 15, retry: false } });

  // Spieler: erst zu weit weg, dann ohne Werkzeug, dann ein misslungener Wurf
  const token = (x: number, y: number) => ({ id: 'v', x: x / 24, y: y / 17, label: 'Vaelor', characterId: character.id });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [token(12.5, 2.5)] });
  await pl.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  const lock = (p: Page) => p.getByRole('button', { name: /^Tür: geschlossen, abgeschlossen/ });
  await lock(pl).click();
  const tryBox = pl.getByTestId('door-try');
  await expect(tryBox).toContainText('direkt an der Tür stehen');
  await call(page.request, 'PUT', `/api/maps/${map.id}/tokens/v`, { x: 7.5 / 24, y: 3.5 / 17 });
  await expect(tryBox).toContainText('brauchst du Diebeswerkzeug');
  const sheet = (await call(pl.request, 'GET', `/api/characters/${character.id}`)).character.data;
  await call(pl.request, 'PUT', `/api/characters/${character.id}`, { data: { ...sheet, abilities: { ...sheet.abilities, dex: 16 }, proficiencies: { ...sheet.proficiencies, tools: 'Diebeswerkzeug' } } });
  await pl.reload();
  await lock(pl).click();
  await expect(tryBox.getByRole('button', { name: 'Schloss knacken (W20 + 5)' })).toBeVisible();
  await shot(pl, 'spieler-knacken');
  await tryBox.getByLabel('Selbst gewürfelt').fill('9');
  await tryBox.getByRole('button', { name: 'Eintragen' }).click();
  await expect(tryBox).toContainText('9 reicht nicht');
  await expect(tryBox).toContainText('schon versucht');
  await expect(page.getByText('Vaelor scheitert an einem Schloss (9).')).toBeVisible();

  // DM: neuen Versuch erlauben und den Schlüssel geben
  await lock(page).click();
  await expect(pop.getByRole('button', { name: /^Neuen Versuch erlauben/ })).toBeVisible();
  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await shot(page, 'dm-handy');
    await page.setViewportSize({ width: 1400, height: 900 });
  }
  await shot(page, 'dm-schloss');
  await pop.getByRole('button', { name: /^Neuen Versuch erlauben/ }).click();
  await expect(pop.getByRole('button', { name: /^Neuen Versuch erlauben/ })).toHaveCount(0);
  await expect(tryBox.getByRole('button', { name: /^Schloss knacken/ })).toBeVisible();
  await pop.getByRole('button', { name: 'Schlüssel verwalten' }).click();
  const keys = page.getByTestId('keys-dialog');
  await expect(keys).toContainText('Passt in: Keller');
  await keys.getByRole('button', { name: 'Geben: Kellerschlüssel' }).click();
  await keys.getByLabel('Vaelor').check();
  await shot(page, 'schluessel');
  await keys.getByRole('button', { name: 'Übergeben' }).click();
  await expect(keys).toContainText('Bei: Vaelor');
  await page.keyboard.press('Escape');

  await pl.reload();
  await lock(pl).click();
  await expect(tryBox.getByRole('button', { name: 'Mit Schlüssel aufschließen' })).toBeVisible();
  await shot(pl, 'spieler-schluessel');
  // am Handy passt das Fenster ganz auf den Schirm
  await pl.setViewportSize({ width: 390, height: 844 });
  await expect(tryBox.getByRole('button', { name: 'Eintragen' })).toBeInViewport({ ratio: 1 });
  await shot(pl, 'spieler-handy');
  await tryBox.getByRole('button', { name: 'Mit Schlüssel aufschließen' }).click();
  await expect(pl.getByText('Aufgeschlossen, die Tür ist offen.')).toBeVisible();
  await expect(tryBox).toHaveCount(0);
  await expect(page.getByText('Vaelor schließt eine Tür auf.')).toBeVisible();
  expect(await door()).toMatchObject({ open: true, locked: false });
  await pl.goto(`/characters/${character.id}?tab=features`);
  await expect(pl.getByRole('img', { name: 'Schlüssel' }).first()).toBeVisible();
  await pl.context().close();
});

test('Karte aus einem Bild: der DM stellt das Schloss direkt an der Tür ein', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Bild'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Bild', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { walls: [{ id: 'd', x1: 0.4, y1: 0.5, x2: 0.5, y2: 0.5, kind: 'door' }] });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: /^Tür: geschlossen/ }).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: /^Tür: geschlossen, abgeschlossen/ }).click();
  const pop = page.getByTestId('map-popover');
  await pop.getByLabel('Schloss knacken').selectOption('12');
  await pop.getByLabel('Nach Fehlschlag gleich wieder versuchen').check();
  await expect.poll(async () => (await call(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0].walls[0].lock).toEqual({ keyId: null, dc: 12, retry: true, tried: [] });
  await pop.getByRole('button', { name: 'Aufschließen und öffnen' }).click();
  await expect(page.getByRole('button', { name: 'Tür: offen' })).toBeVisible();
});
