import { expect, test, type Page } from '@playwright/test';
import { addRoom, emptyPlan, paintFloor, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Lava und Säure: Schaden je Karte im Editor, Figur hineinziehen, Vorschlag anwenden (Karte 16 × 10 Felder) */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const at = (i: number, j: number) => ({ x: (i + 0.5) / 16, y: (j + 0.5) / 10 });

test('Lava: Schaden im Editor einstellen, Figur hineinziehen, Vorschlag halbieren und anwenden', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Schmiede'));
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const sheet = async () => (await call(p.request, 'GET', `/api/characters/${character.id}`)).character.data;
  const data = await sheet();
  data.identity.name = 'Vaelor';
  Object.assign(data.combat, { hpCurrent: 38, hpMax: 38 });
  await call(p.request, 'PUT', `/api/characters/${character.id}`, { data });

  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  let plan = addRoom(emptyPlan(16, 10, 'g'), 1, 1, 14, 8, 's');
  plan = paintFloor(paintFloor(plan, 8, 2, 3, 6, 'l'), 12, 2, 2, 3, 'f');
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Lavaschmiede', plan, imageUrl: url });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'v', ...at(5, 4), label: 'Vaelor', characterId: character.id }] });

  // Editor: Schaden für diese Karte
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await expect(page.getByTestId('builder-stage')).toHaveAttribute('data-ready', '1');
  await page.keyboard.press('4');
  await page.getByRole('button', { name: 'Lava', exact: true }).click();
  const dice = page.getByLabel('Schaden durch Lava');
  await expect(dice).toHaveValue('10W10');
  await dice.fill('viel');
  await expect(dice).toHaveAttribute('aria-invalid', 'true');
  await dice.fill('2w10+4');
  await dice.press('Enter');
  await expect(dice).toHaveValue('2W10 + 4');
  await shot(page, 'editor');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dice).toBeInViewport();
  await shot(page, 'editor-handy');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);

  // der Spieler zieht seine Figur in die Lava
  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  const layer = p.getByTestId('liquid-layer');
  await expect(layer).toHaveAttribute('data-running', '1');
  await layer.scrollIntoViewIfNeeded();
  const b = (await layer.boundingBox())!;
  const pos = (i: number, j: number) => [b.x + (b.width * (i + 0.5)) / 16, b.y + (b.height * (j + 0.5)) / 10] as const;
  await p.mouse.move(...pos(5, 4));
  await p.mouse.down();
  await p.mouse.move(...pos(7, 4), { steps: 4 });
  await p.mouse.move(...pos(9, 4), { steps: 4 });
  await p.mouse.up();

  const box = page.getByTestId('hazards');
  await expect(box).toContainText('Vaelor gerät in Lava');
  await expect(box).toContainText('2W10 + 4');
  await shot(page, 'vorschlag');
  await expect(p.getByTestId('hazards')).toHaveCount(0);
  const input = page.getByLabel('Schaden für Vaelor');
  const full = Number(await input.inputValue());
  expect(full).toBeGreaterThanOrEqual(6);
  await box.getByRole('button', { name: 'Halbieren' }).click();
  await expect(input).toHaveValue(String(Math.floor(full / 2)));
  await box.getByRole('button', { name: 'Anwenden' }).click();
  await expect(box).toHaveCount(0);
  expect((await sheet()).combat.hpCurrent).toBe(38 - Math.floor(full / 2));

  // Kampf: Zugbeginn in der Lava, auch in der Ansicht ohne Karte; am Handy ohne seitliches Scrollen
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Schmiede' });
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/characters`, { characterIds: [character.id] });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { tokens: [] });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  const id = (await call(page.request, 'GET', `/api/combat/encounters/${encounter.id}`)).encounter.combatants[0].id;
  await call(page.request, 'PUT', `/api/maps/${map.id}/tokens/c${id}`, at(9, 5));
  await page.goto(`/combat/${encounter.id}`);
  // aufgestellt wird neben der Lava, erst das Hineinsetzen zählt als Betreten
  await expect(box).toContainText('Vaelor gerät in Lava');
  await box.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(box).toHaveCount(0);
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/turn`, { direction: 1 });
  await expect(page.getByText('Vaelor beginnt den Zug in Lava')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await box.scrollIntoViewIfNeeded();
  await shot(page, 'handy');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // die Figur steht schon in der Lava: nur der Zugbeginn zählt
  await box.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(box).toHaveCount(0);
});
