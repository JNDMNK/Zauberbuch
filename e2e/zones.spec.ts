import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '../shared/src/index';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Zauberflächen, die bleiben: teilen mit Dauer, Figur und Sicht, im Kampf ablaufen lassen (Karte 15 × 10) */
test('Nebelwolke nimmt die Sicht, wandert mit der Figur und läuft im Kampf ab', async ({ page, browser }) => {
  test.slow();
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Nebel'));
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id });
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Arena', imageUrl: url, cols: 15, rows: 10 });
  const at = (i: number, j: number) => ({ x: (i + 0.5) / 15, y: (j + 0.5) / 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, tokens: [{ id: 'f', ...at(2, 4), label: 'Frodo', characterId: character.id }, { id: 'o', ...at(12, 4), label: 'Ork', color: 'red' }] });

  const ork = p.getByRole('button', { name: 'Figur: Ork' });
  await p.goto(`/board/${story.id}?tab=maps`);
  await p.getByRole('button', { name: /Arena/ }).first().click();
  await expect(ork).toBeVisible();

  // Spieler legt eine Nebelwolke zwischen sich und den Ork
  await p.getByRole('button', { name: 'Ganze Karte' }).click();
  await p.getByRole('button', { name: 'Schablone', exact: true }).click();
  await p.getByLabel('Radius').selectOption('3');
  const img = p.getByTestId('map-image-hi');
  await img.scrollIntoViewIfNeeded();
  const b = (await img.boundingBox())!;
  await p.mouse.click(b.x + (7 / 15) * b.width, b.y + 0.5 * b.height);
  const fields = p.getByTestId('zone-fields');
  await fields.getByLabel('Name').fill('Nebelwolke');
  await fields.getByLabel('Runden').fill('1');
  await fields.getByLabel('Sicht').selectOption({ label: 'Nebel' });
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/teilen.png` });
  await p.getByRole('button', { name: 'Für alle zeigen' }).click();
  await expect(p.getByTestId('shared-templates').locator('path[data-sight="fog"]')).toHaveCount(1);
  await expect(ork).toHaveCount(0);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/spieler.png` });

  // im Fenster an der Fläche: mit Frodo wandern lassen, seine Figur zieht sie mit
  await p.getByRole('button', { name: 'Ansehen', exact: true }).click();
  const tag = p.getByRole('button', { name: /^(Nebel )?Nebelwolke/ }).or(p.locator('button[title="Dauer, Figur und Sicht ändern"]')).first();
  await tag.click();
  const pop = p.getByTestId('map-popover');
  await pop.getByLabel('Wandert mit').selectOption({ label: 'Frodo' });
  await expect.poll(async () => (await call(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0].templates[0].ox).toBeCloseTo(at(2, 4).x);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/fenster.png` });
  await p.keyboard.press('Escape');
  await call(p.request, 'PUT', `/api/maps/${map.id}/tokens/f`, at(4, 7));
  await expect.poll(async () => p.getByTestId('shared-templates').locator('g').first().evaluate((el) => (el as unknown as SVGGElement).style.transform)).toContain('translate(4.5px, 7.5px)');

  // DM: Kampf, nach einer Runde ist die Fläche weg
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Kampf' })).encounter;
  for (const [name, initiative] of [['Goblin', 15], ['Warg', 5]] as const) await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name, hpMax: 7, initiative });
  await call(page.request, 'PATCH', `/api/combat/encounters/${enc.id}`, { mapId: map.id });
  await page.goto(`/dm/${story.id}/combat/${enc.id}`);
  await expect(page.getByTestId('zone-rounds')).toHaveText('1');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dm.png` });
  for (let n = 0; n < 2; n++) await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/turn`, { direction: 1 });
  await expect(page.getByTestId('zone-rounds')).toHaveText('1');
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/turn`, { direction: 1 });
  await expect(page.getByTestId('shared-templates')).toHaveCount(0);
  await expect(ork).toBeVisible();
});
