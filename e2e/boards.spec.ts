import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

/** Schwarzes Brett im Editor verknüpfen, am Spieltisch auf dem TV zeigen und als Spieler aus der Nähe lesen */
const COLS = 24, ROWS = 17;
const shot = (name: string) => ({ path: `${process.env.SHOTS}/${name}.png` });

test('Schwarzes Brett auf der Karte: Editor, Tisch-Anzeige mit Zurück, Spieler liest aus der Nähe', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Aushang'));
  const { board } = await call(page.request, 'POST', `/api/quests/stories/${story.id}/boards`, { name: 'Zum tänzelnden Pony', description: 'Ein wackliges Brett neben dem Kamin.' });
  await call(page.request, 'POST', `/api/quests/stories/${story.id}`, { title: 'Wölfe im Wald', giver: 'Butterblume', reward: '50 GM', description: 'Wer vertreibt sie?', boardId: board.id });
  await call(page.request, 'POST', `/api/quests/stories/${story.id}`, { title: 'Verlorenes Fass', giver: 'Wirtin', reward: 'Freibier', boardId: board.id });
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);

  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Schenke');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const at = async (x: number, y: number) => {
    await page.waitForTimeout(300);
    const b = (await page.getByTestId('builder-stage').boundingBox())!;
    const k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
    return [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
  };
  const from = await at(2.5, 2.5), to = await at(14.5, 10.5);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.getByLabel('Objekte suchen').fill('brett');
  await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name: 'Schwarzes Brett', exact: true }).click();
  await page.mouse.click(...(await at(8.5, 5.5)));
  const panel = page.getByTestId('board-panel');
  await panel.getByLabel('Verknüpftes Brett').selectOption({ label: 'Zum tänzelnden Pony' });
  await expect(panel.getByRole('checkbox')).toBeChecked();
  if (process.env.SHOTS) await page.screenshot(shot('editor'));
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 verknüpftes Brett');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);

  const map = (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const pl = await loggedIn(browser, player, password);
  const { character } = await call(pl.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'v', x: 11.5 / COLS, y: 5.5 / ROWS, label: 'Vaelor', characterId: character.id }] });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });

  // DM: Klick zeigt das Brett auf dem TV, der Knopf bringt die Karte zurück
  const tv = await (await browser.newContext()).newPage();
  await tv.goto(path);
  await expect(tv.getByRole('button', { name: /Vaelor/ })).toBeVisible();
  await pl.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(pl.getByTestId('map-board')).toBeVisible();
  await page.getByTestId('map-board').click();
  await expect(tv.getByText('Wölfe im Wald')).toBeVisible();
  await expect(page.getByTestId('board-bar')).toContainText('Zum tänzelnden Pony');
  if (process.env.SHOTS) await page.waitForTimeout(400), await page.screenshot(shot('dm')), await tv.screenshot(shot('tv'));
  await expect(pl.getByText('Wölfe im Wald')).toHaveCount(0);
  await page.getByTestId('board-bar').getByRole('button', { name: 'Zurück zur Karte' }).click();
  await expect(tv.getByRole('button', { name: /Vaelor/ })).toBeVisible();
  await expect(page.getByTestId('board-bar')).toHaveCount(0);

  // Spieler: drei Felder entfernt geht es nicht, bei zwei schon, und nur bei ihm
  await pl.getByTestId('map-board').click();
  await expect(pl.getByText('höchstens 2 Felder vom schwarzen Brett')).toBeVisible();
  await expect(pl.getByTestId('board-dialog')).toHaveCount(0);
  await call(page.request, 'PUT', `/api/maps/${map.id}/tokens/v`, { x: 10.5 / COLS, y: 5.5 / ROWS });
  await expect(pl.getByTestId('map-board').locator('span')).toBeVisible();
  await pl.getByTestId('map-board').click();
  const dialog = pl.getByTestId('board-dialog');
  await expect(dialog.getByTestId('quest-note')).toHaveCount(2);
  await dialog.getByTestId('quest-note').filter({ hasText: 'Wölfe' }).getByRole('button', { name: 'Annehmen' }).click();
  await expect(dialog).toContainText('Von dir angenommen');
  await expect(dialog).toContainText('Dabei: Vaelor');
  if (process.env.SHOTS) await pl.screenshot(shot('spieler'));
  await expect(tv.getByText('Wölfe im Wald')).toHaveCount(0);
  await expect(page.getByText('Wölfe im Wald')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Zurück zur Karte' }).click();
  await expect(dialog).toHaveCount(0);

  // Weiterbauen: die Verknüpfung ist noch da
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.mouse.click(...(await at(8.5, 5.5)));
  await expect(panel.getByLabel('Verknüpftes Brett')).toHaveValue(board.id);
});
