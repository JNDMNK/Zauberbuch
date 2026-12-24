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
  await page.getByRole('button', { name: 'Speichern' }).click();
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
  await expect(page.getByText('Änderungen verwerfen?')).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  [map] = await mapsOf(page, story.id);
  expect(map.plan?.floor.split('').filter((f) => f === 's')).toHaveLength(80);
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
