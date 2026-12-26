import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, storyWithPlayer, unique } from './helpers';

/** Treppen und Leitern im Editor gleich mit einer anderen Karte verbinden, danach im Kampf hinübergehen */
const COLS = 24, ROWS = 17;
async function build(page: Page, storyId: string, name: string) {
  await page.goto(`/dm/${storyId}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
}
async function tap(page: Page, x: number, y: number) {
  await page.waitForTimeout(300);
  const b = (await page.getByTestId('builder-stage').boundingBox())!;
  const k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
  await page.mouse.click(b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k);
}
async function put(page: Page, search: string, name: string, x: number, y: number) {
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.getByLabel('Objekte suchen').fill(search);
  await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name, exact: true }).click();
  await tap(page, x, y);
}
async function save(page: Page) {
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
}

test('Treppe im Editor verlinken, Rückweg an der Leiter, mit dem Kampf hinüber', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Treppen'));
  const mapOf = async (name: string) => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps.find((m) => m.name === name)!;
  const panel = page.getByTestId('link-panel');
  await build(page, story.id, 'Keller');
  await put(page, 'leiter', 'Leiter', 18.5, 10.5);
  // noch gibt es keine zweite Karte
  await panel.getByRole('button', { name: 'Zielkarte festlegen' }).click();
  await expect(page.getByRole('dialog')).toContainText('Lege zuerst eine weitere Karte an');
  await page.keyboard.press('Escape');
  await save(page);
  // die gerade gebaute Karte bleibt sonst offen
  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await expect(page.getByRole('button', { name: 'Neue Karte' })).toBeVisible();

  await build(page, story.id, 'Schenke');
  await put(page, 'treppe', 'Treppe', 4.5, 4.5);
  await expect(panel).toContainText('Führt noch nirgendwohin.');
  await panel.getByRole('button', { name: 'Zielkarte festlegen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  // das Bild füllt die Fläche ganz, sonst läge der Punkt neben der getippten Stelle
  const area = (await page.getByTestId('arrival-picker').boundingBox())!;
  expect(area.width / area.height).toBeCloseTo(COLS / ROWS, 1);
  await page.mouse.click(area.x + area.width * 0.3, area.y + area.height * 0.3);
  await page.mouse.click(area.x + (area.width * 18.7) / COLS, area.y + (area.height * 10.3) / ROWS);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/treppe-ziel.png` });
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(panel).toContainText('Führt zu „Keller“.');
  await expect(page.getByTestId('builder-links')).toContainText('Keller');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/treppe-editor.png` });
  // Rückgängig löst die Verbindung, Wiederholen stellt sie her
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByTestId('builder-links')).toHaveCount(0);
  await page.getByRole('button', { name: 'Wiederholen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(dialog).toContainText('1 Übergang');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);

  const cellar = await mapOf('Keller'), tavern = await mapOf('Schenke');
  // Ankunft und Rückweg liegen auf der Leiter
  expect(tavern.links[0].tx * COLS).toBeCloseTo(18.5, 5);
  expect(tavern.links[0].ty * ROWS).toBeCloseTo(10.5, 5);
  expect(cellar.links).toMatchObject([{ targetMapId: tavern.id, tx: tavern.links[0].x, ty: tavern.links[0].y }]);

  // im Keller weiterbauen: die Leiter kennt ihren Weg schon
  await page.goto(`/dm/${story.id}/maps?map=${cellar.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await tap(page, 18.5, 10.5);
  await expect(panel).toContainText('Führt zu „Schenke“.');
  await panel.getByRole('button', { name: 'Ziel ändern' }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // im Kampf
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Überfall' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: tavern.id });
  await page.goto(`/combat/${encounter.id}`);
  await page.getByRole('button', { name: /^Übergang: / }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/treppe-kampf.png` });
  await page.getByRole('button', { name: 'Mit dem ganzen Kampf hinüber' }).click();
  await expect(page.getByRole('button', { name: 'Übergang: Schenke' })).toBeVisible();
});

test('Übergang auf freier Strecke und Startplätze im Editor festlegen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Wege'));
  const mapOf = async (name: string) => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps.find((m) => m.name === name)!;
  await build(page, story.id, 'Stadt');
  await save(page);
  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await expect(page.getByRole('button', { name: 'Neue Karte' })).toBeVisible();
  await build(page, story.id, 'Landstraße');
  await page.getByRole('radio', { name: 'Übergänge, Startplätze' }).click();
  await tap(page, 22.3, 8.6);
  const dialog = page.getByRole('dialog'), signs = page.getByTestId('builder-links');
  await expect(dialog).toContainText('Übergang anlegen');
  await dialog.getByLabel('Beschriftung').fill('Zur Stadt');
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(signs).toContainText('Zur Stadt');
  // ein Tipp darauf bearbeitet ihn, statt einen zweiten zu setzen
  await tap(page, 22.5, 8.5);
  await expect(dialog).toContainText('Übergang bearbeiten');
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await page.keyboard.press('Escape');
  // ziehen
  const b = (await page.getByTestId('builder-stage').boundingBox())!, k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
  const at = (x: number, y: number) => [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
  await page.mouse.move(...at(22.5, 8.5));
  await page.mouse.down();
  await page.mouse.move(...at(22.5, 4.5), { steps: 5 });
  await page.mouse.up();
  await page.getByRole('radio', { name: 'Startplatz Gruppe' }).click();
  await tap(page, 3.5, 8.5);
  await page.getByRole('radio', { name: 'Startplatz Gegner' }).click();
  await tap(page, 12.5, 8.5);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/uebergang-editor.png` });
  // ein zweiter Übergang, gleich wieder wegradiert
  await page.getByRole('radio', { name: 'Übergang', exact: true }).click();
  await tap(page, 6.5, 2.5);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(signs.locator('[aria-label], button')).toHaveCount(2);
  await page.keyboard.press('8');
  await tap(page, 6.5, 2.5);
  await expect(signs.locator('[aria-label], button')).toHaveCount(1);
  await page.keyboard.press('0');
  await expect(page.getByRole('radio', { name: 'Bereich' })).toBeChecked();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(dialog).toContainText('1 Übergang');
  await expect(dialog).toContainText('2 Startplätze');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);

  const road = await mapOf('Landstraße'), town = await mapOf('Stadt');
  expect(road.links).toMatchObject([{ label: 'Zur Stadt', targetMapId: town.id }]);
  expect(road.links[0].x * COLS).toBeCloseTo(22.5, 5);
  expect(road.links[0].y * ROWS).toBeCloseTo(4.5, 5);
  expect(road.starts.map((s) => s.side).sort()).toEqual(['foe', 'party']);
  expect(town.links).toMatchObject([{ targetMapId: road.id, tx: road.links[0].x, ty: road.links[0].y }]);

  // am Spieltisch hinüber, mit der ganzen Gruppe im Kampf
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Wegelagerer' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: road.id });
  await page.goto(`/combat/${encounter.id}`);
  await page.getByRole('button', { name: /^Übergang: / }).click();
  await page.getByRole('button', { name: 'Mit dem ganzen Kampf hinüber' }).click();
  await expect(page.getByRole('button', { name: 'Übergang: Landstraße' })).toBeVisible();
});
