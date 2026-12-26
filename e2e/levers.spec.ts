import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

/** Hebel verbinden, Fallen und Raumnotizen beim Bauen setzen, danach am Spieltisch umlegen */
async function grid(page: Page, cols: number, rows: number) {
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!;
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

test('Hebel, Gittertor, Falle und Notiz im Editor; Spieler legt den Hebel um', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Hebel'));
  const mapsOf = async (p: Page) => (await call<{ maps: StoryMapDto[] }>(p.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Verlies');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  let g = await grid(page, 24, 17);
  await g.drag([2.5, 2.5], [8.5, 8.5]);
  await g.drag([9.5, 2.5], [15.5, 8.5]);
  await page.getByRole('radio', { name: 'Mauer', exact: true }).first().click();
  await page.getByRole('radio', { name: 'Gittertor', exact: true }).click();
  await g.tap(9, 5.5);

  // Hebel und Fackel aufstellen, dann verbinden
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.getByRole('button', { name: 'Fackel', exact: true }).click();
  await g.tap(6.5, 2.5);
  await page.getByLabel('Objekte suchen').fill('hebel');
  await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name: 'Hebel', exact: true }).click();
  await g.tap(4.5, 2.5);
  await g.tap(4.5, 2.5);
  const panel = page.getByTestId('lever-panel');
  await expect(panel).toContainText('bewirkt noch nichts');
  await panel.getByRole('button', { name: 'Verbinden', exact: true }).click();
  g = await grid(page, 24, 17);
  await g.tap(9, 5.5);
  await g.tap(6.5, 2.5);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/hebel-verbinden.png` });
  await panel.getByRole('button', { name: 'Verbinden beenden' }).click();
  await expect(panel).toContainText('Schaltet 1 Gittertor, 1 Licht.');
  await expect(panel.getByRole('checkbox')).toBeChecked();

  // Falle und Raumnotiz
  await page.getByRole('radio', { name: 'Fallen, Notizen, Briefe' }).click();
  g = await grid(page, 24, 17);
  await g.tap(6.4, 6.4);
  await page.getByRole('dialog').getByLabel('Name').fill('Fallgrube');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await g.drag([6.5, 6.5], [11.4, 6.6]);
  await page.getByRole('radio', { name: 'Raumnotiz' }).click();
  await g.tap(12.5, 4.5);
  await page.getByRole('dialog').getByLabel('Titel').fill('Schatzkammer');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/hebel-fallen.png` });

  // Probespiel: der Hebel öffnet das Tor
  await page.getByRole('button', { name: 'Ausprobieren' }).click();
  g = await grid(page, 24, 17);
  await g.drag([12.5, 8.5], [9.5, 5.5]);
  await expect(page.getByRole('button', { name: 'Gittertor: geschlossen' })).toBeVisible();
  await page.getByRole('button', { name: /^Hebel umlegen/ }).click();
  await expect(page.getByRole('button', { name: 'Gittertor: offen' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/hebel-probespiel.png` });
  await page.getByRole('button', { name: 'Weiterbauen' }).first().click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 verbundener Hebel');
  await expect(page.getByRole('dialog')).toContainText('1 Falle');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  await expect(page.getByTestId('trap')).toHaveCount(1);
  await expect(page.getByTestId('map-note')).toContainText('Schatzkammer');
  let map = await mapsOf(page);
  expect(map.traps).toMatchObject([{ label: 'Fallgrube' }]);
  expect(map.traps[0].x * 24).toBeCloseTo(11.5, 5);
  expect(map.traps[0].y * 17).toBeCloseTo(6.5, 5);

  // Spieler steht neben dem Hebel
  const pl = await loggedIn(browser, player, password);
  const { character } = await call(pl.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'v', x: 7.5 / 24, y: 5.5 / 17, label: 'Vaelor', characterId: character.id }] });
  await pl.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await pl.getByTestId('lever').click();
  await expect(pl.getByText('direkt neben dem Hebel stehen')).toBeVisible();
  await call(page.request, 'PUT', `/api/maps/${map.id}/tokens/v`, { x: 5.5 / 24, y: 3.5 / 17 });
  await pl.getByTestId('lever').click();
  await expect(pl.getByText('Hebel umgelegt')).toBeVisible();
  await expect(page.getByText('Vaelor legt um: Hebel')).toBeVisible();
  if (process.env.SHOTS) await pl.screenshot({ path: `${process.env.SHOTS}/hebel-spieler.png` });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/hebel-dm.png` });
  map = await mapsOf(page);
  expect(map.walls.find((w) => w.gate)?.open).toBe(true);
  expect(map.lights[0].on).toBe(false);

  // Weiterbauen: Falle und Notiz sind wieder da, der Radierer nimmt die Falle weg
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  g = await grid(page, 24, 17);
  await page.getByRole('radio', { name: 'Radierer' }).click();
  await g.tap(11.5, 6.5);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  map = await mapsOf(page);
  expect([map.traps.length, map.notes.length, map.walls.find((w) => w.gate)?.open]).toEqual([0, 1, true]);
  await pl.context().close();
});
