import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, storyWithPlayer, unique } from './helpers';

/** Karten-Editor: selbst bauen, speichern, weiterbauen; Hochladen bleibt daneben bestehen */
const stage = (page: Page) => page.getByTestId('builder-stage');
/** Feldkoordinaten → Bildschirm (ganze Karte eingepasst) */
async function grid(page: Page, cols: number, rows: number) {
  await expect(stage(page)).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await stage(page).boundingBox())!;
  const k = Math.min((b.width - 24) / cols, (b.height - 24) / rows);
  const at = (x: number, y: number) => [b.x + (b.width - cols * k) / 2 + x * k, b.y + (b.height - rows * k) / 2 + y * k] as const;
  return {
    tap: (x: number, y: number) => page.mouse.click(...at(x, y)),
    drag: async (a: [number, number], z: [number, number]) => {
      await page.mouse.move(...at(...a));
      await page.mouse.down();
      await page.mouse.move(...at(...z), { steps: 6 });
      await page.mouse.up();
    },
  };
}
const mapsOf = async (page: Page, storyId: string) => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${storyId}`)).maps;

test('Karte selbst bauen: Raum, schräge Mauer mit Tür, speichern und weiterbauen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Bauplan'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Mühlenkeller');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const g = await grid(page, 24, 17);
  await g.drag([2.5, 2.5], [9.5, 9.5]);
  await page.getByRole('radio', { name: 'Mauer', exact: true }).first().click();
  await g.drag([2, 7], [7, 2]);
  await page.getByRole('radio', { name: 'Tür', exact: true }).click();
  await g.tap(4.5, 4.5);
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.getByRole('button', { name: 'Fackel' }).click();
  await g.tap(8.5, 8.5);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 Tür');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Mühlenkeller' })).toBeVisible();
  let [map] = await mapsOf(page, story.id);
  expect(map.plan?.lines).toMatchObject([{ x1: 2, y1: 7, x2: 7, y2: 2, holes: [{ kind: 'door' }] }]);
  expect(map.walls.filter((w) => w.kind === 'door')).toHaveLength(1);
  expect(map.lights).toHaveLength(1);
  expect((await page.request.get(map.imageUrl)).headers()['content-type']).toContain('image/jpeg');

  // weiterbauen: zweiter Raum kommt dazu, ohne Speichern fragt der Editor nach
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const h = await grid(page, 24, 17);
  await h.drag([12.5, 2.5], [15.5, 5.5]);
  await page.getByRole('button', { name: 'Editor schließen' }).click();
  await expect(page.getByText('Änderungen speichern?')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  [map] = await mapsOf(page, story.id);
  expect(map.plan?.floor.split('').filter((f) => f === 's')).toHaveLength(80);
});

test('Mauerart und Boden wählen, vorhandene Mauer per Tipp ändern', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Mauerarten'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Kerker');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  await page.getByRole('button', { name: 'Marmor', exact: true }).click();
  await page.getByRole('radio', { name: 'Mauerart' }).click();
  await page.getByRole('button', { name: 'Ziegel', exact: true }).click();
  const g = await grid(page, 24, 17);
  await g.drag([2.5, 2.5], [5.5, 5.5]);
  await page.getByRole('radio', { name: 'Mauer', exact: true }).first().click();
  await page.getByRole('button', { name: 'Gitter', exact: true }).click();
  await expect(page.getByText('Man sieht hindurch')).toBeVisible();
  const h = await grid(page, 24, 17);
  await h.tap(6, 3.5);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const [map] = await mapsOf(page, story.id);
  expect(map.plan?.floor.split('').filter((f) => f === 'm')).toHaveLength(16);
  expect(map.plan?.styles).toMatchObject({ 'v6,3': 'bars', 'v6,4': 'brick', 'h2,2': 'brick' });
  expect(map.walls.filter((w) => w.kind === 'window')).toHaveLength(1);
});

test('Bild hochladen geht weiter über „Neue Karte“', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Upload'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Karte hochladen/ }).click();
  await (await chooser).setFiles({ name: 'Höhle.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await expect(page.getByRole('heading', { name: 'Höhle' })).toBeVisible();
  const [map] = await mapsOf(page, story.id);
  expect(map).toMatchObject({ name: 'Höhle', cols: 32, plan: null });
  await expect(page.getByRole('button', { name: 'Weiterbauen' })).toHaveCount(0);
});

test('Objekte: suchen, im Baukasten selbst bauen, aufstellen und ändern', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Objekte'));
  const label = unique('Runentruhe');
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Lager');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const g = await grid(page, 24, 17);
  await page.getByRole('radio', { name: 'Objekte' }).click();
  // Suche findet auch verwandte Wörter
  const palette = page.getByRole('group', { name: 'Objekte' });
  await page.getByLabel('Objekte suchen').fill('schatz');
  await expect(palette.getByRole('button', { name: 'Goldhaufen' })).toBeVisible();
  await expect(palette.getByRole('button', { name: 'Stuhl' })).toHaveCount(0);
  await palette.getByRole('button', { name: 'Goldhaufen' }).click();
  await g.tap(2.5, 2.5);
  await page.getByLabel('Objekte suchen').fill('');

  // neues Objekt aus Form und fertigem Teil
  await palette.getByRole('button', { name: 'Neu bauen' }).click();
  const kit = page.getByTestId('object-builder');
  await kit.getByLabel('Name des Objekts').fill(label);
  await kit.getByRole('button', { name: 'Gold', exact: true }).click();
  await kit.getByRole('button', { name: 'Rechteck' }).click();
  await kit.getByRole('radio', { name: 'Fertige Teile' }).click();
  await kit.getByLabel('Objekte suchen').fill('kerze');
  await kit.getByRole('button', { name: 'Kerzen', exact: true }).click();
  const b = (await kit.getByTestId('object-stage').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2 + 8, b.y + b.height / 2 + 8);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 8, { steps: 4 });
  await page.mouse.up();
  await kit.getByRole('radio', { name: 'Eigenschaften' }).click();
  await kit.getByLabel('Behälter').check();
  await kit.getByRole('button', { name: 'Breite in Feldern vergrößern' }).click();
  await kit.getByRole('button', { name: 'Speichern' }).click();
  await expect(kit).toHaveCount(0);
  await g.tap(6.5, 6.5);

  // ändern wirkt auf das aufgestellte Exemplar
  await palette.getByRole('button', { name: label }).click();
  await page.getByRole('button', { name: 'Objekt bearbeiten' }).click();
  await kit.getByRole('radio', { name: 'Eigenschaften' }).click();
  await kit.getByLabel('Versperrt Sicht und Weg').check();
  await kit.getByRole('button', { name: 'Speichern' }).click();
  await expect(kit).toHaveCount(0);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const [map] = await mapsOf(page, story.id);
  expect(map.plan?.things.map((x) => x.type)).toEqual(['gold', expect.stringMatching(/^own-/)]);
  expect(Object.values(map.plan!.own)).toMatchObject([{ name: label, w: 2, h: 1, container: true, blocks: true, parts: [{ shape: 'rect', mat: 'gold' }, { shape: 'thing', thing: 'candles' }] }]);
  expect(map.walls).toHaveLength(4);
});

test('Höhen: Berg malen, Treppe und Kletterstelle setzen, speichern', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Berge'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bergpass');
  await page.getByRole('radio', { name: 'Gras', exact: true }).click();
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  await page.getByRole('radio', { name: 'Höhe', exact: true }).click();
  await page.getByRole('radio', { name: '5 × 5' }).click();
  const g = await grid(page, 24, 17);
  await g.drag([4.5, 4.5], [10.5, 4.5]);
  await page.getByRole('radio', { name: '2', exact: true }).click();
  await page.getByRole('radio', { name: '3 × 3' }).click();
  await g.tap(5.5, 4.5);
  await page.getByRole('radio', { name: 'Treppe', exact: true }).click();
  await g.drag([8.5, 7.1], [9.5, 7.1]);
  await page.getByRole('radio', { name: 'Kletterstelle' }).click();
  await g.tap(7.1, 4.5);
  await g.tap(20.5, 12.5);
  await expect(page.getByText('Hier ist keine Kliffkante.')).toBeVisible();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('2 Höhenstufen');
  await expect(page.getByRole('dialog')).toContainText('3 Aufgänge');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const [map] = await mapsOf(page, story.id);
  expect(map.heights.split('').filter((h) => h === '1')).toHaveLength(46);
  expect(map.heights.split('').filter((h) => h === '2')).toHaveLength(9);
  expect(map.ramps).toEqual({ 'h8,7': 'stairs', 'h9,7': 'stairs', 'v7,4': 'climb' });
});
