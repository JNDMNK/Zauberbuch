import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, find, loggedIn, login, storyWithPlayer, tool, unique } from './helpers';

/** Monster beim Bauen in die Räume stellen, Kampf mit einem Klick auf den Raum starten */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('Gruft: Monster aufstellen, Raum anklicken, nächster Raum kommt dazu', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Gruft'));
  const p = await loggedIn(browser, player, password);
  await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const ghoul = unique('Ghul'), ogre = unique('Oger');
  await call(page.request, 'POST', `/api/bestiary/dm?storyId=${story.id}`, { name: ghoul, ac: 12, hp: 22, stats: { cr: '1' } });
  await call(page.request, 'POST', `/api/bestiary/dm?storyId=${story.id}`, { name: ogre, ac: 11, hp: 59, stats: { cr: '2', size: 'large' } });

  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByRole('button', { name: /Gruft/ }).click();
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toHaveAttribute('data-ready', '1');
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!;
  const k = Math.min((b.width - 24) / 24, (b.height - 24) / 17);
  const at = (i: number, j: number) => [b.x + (b.width - 24 * k) / 2 + (i + 0.5) * k, b.y + (b.height - 17 * k) / 2 + (j + 0.5) * k] as const;
  await tool(page, 'Monster');
  await page.getByRole('radio', { name: ghoul }).click();
  const foes = page.getByTestId('foe');
  await page.mouse.click(...at(13, 7));
  await page.mouse.click(...at(15, 7));
  await page.mouse.click(...at(17, 8));
  await expect(foes).toHaveCount(3);
  // noch ein Tipp nimmt es weg, Rückgängig holt es zurück
  await page.mouse.click(...at(17, 8));
  await expect(foes).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(foes).toHaveCount(3);
  await page.getByRole('radio', { name: ogre }).click();
  await page.mouse.click(...at(2, 2));
  await expect(foes).toHaveCount(4);
  // ziehen und dann antippen: verborgen
  await page.mouse.move(...at(17, 8));
  await page.mouse.down();
  await page.mouse.move(...at(16, 9), { steps: 5 });
  await page.mouse.up();
  await tool(page, 'Auswählen');
  await page.mouse.click(...at(16, 9));
  const pop = page.getByTestId('map-popover');
  await expect(pop).toContainText(ghoul);
  await pop.getByRole('button', { name: 'Verborgen' }).click();
  await expect(pop.getByRole('button', { name: 'Verborgen' })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'antippen');
  await find(page, 'monster', 'Monster');
  await shot(page, 'editor');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('4 Monster');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const mapOf = async (who = page) => (await call<{ maps: StoryMapDto[] }>(who.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const map = await mapOf();
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false });
  expect((await mapOf(p)).foes).toEqual([]);

  // Klick auf den Boden des Raums, nicht auf ein Monster
  const image = page.locator('[data-map-image]');
  await expect(foes).toHaveCount(4);
  const click = async (i: number, j: number) => {
    await image.scrollIntoViewIfNeeded();
    const r = (await image.boundingBox())!;
    await page.mouse.click(r.x + ((i + 0.5) / 24) * r.width, r.y + ((j + 0.5) / 17) * r.height);
  };
  await click(14, 8);
  await expect(pop).toContainText(`2 × ${ghoul}`);
  await expect(pop).toContainText('verborgen');
  await shot(page, 'raum');
  await pop.getByRole('button', { name: 'Kampf starten' }).click();
  await page.waitForURL(/\/combat\/[a-z0-9]+$/);
  await expect(page.getByRole('article', { name: new RegExp(ghoul) })).toHaveCount(3);
  await expect(page.getByRole('article', { name: 'Vaelor' })).toBeVisible();
  const cells = (await mapOf()).tokens.filter((x) => x.label.startsWith(ghoul)).map((x) => `${Math.floor(x.x * 24)},${Math.floor(x.y * 17)}`).sort();
  expect(cells).toEqual(['13,7', '15,7', '16,9']);
  await p.goto(page.url().replace(/\/dm\/[^/]+/, ''));
  await expect(p.getByRole('article', { name: new RegExp(ghoul) })).toHaveCount(2);
  await expect(p.getByTestId('foe')).toHaveCount(0);

  // der Oger nebenan wartet noch und kommt in denselben Kampf
  await expect(foes).toHaveCount(1);
  await foes.first().click();
  await shot(page, 'dazuholen');
  await pop.getByRole('button', { name: /^Dazuholen/ }).click();
  await expect(page.getByRole('article', { name: ogre })).toBeVisible();
  await expect(foes).toHaveCount(0);
  await shot(page, 'kampf');
});
