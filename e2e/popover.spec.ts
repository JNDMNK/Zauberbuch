import { expect, test } from '@playwright/test';
import { ADMIN, call, expectPopoversVisible, login, mapWithEdges, storyWithPlayer, unique } from './helpers';

/** Fenster an Kartensymbolen (Übergang, Markierung) sind an jedem Rand ganz zu sehen */
test('Fenster an Symbolen am Kartenrand liegen nicht hinter dem Seitenmenü', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Rand'));
  const map = await mapWithEdges(page, story.id);
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await expect(page.getByRole('button', { name: 'Übergang: T0' })).toBeVisible();
  await expectPopoversVisible(page);

  // vergrößert: Karte scrollt in ihrem Rahmen, das Fenster geht mit und verschwindet mit dem Symbol
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Vergrößern' }).click();
  await expectPopoversVisible(page);
  const pop = page.getByTestId('map-popover');
  await page.getByRole('button', { name: 'Übergang: T0' }).click();
  await expect(pop).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/uebergang-rand.png` });
  await page.locator('[data-map-scroll]').evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
  await expect(pop).toBeHidden();
  await page.locator('[data-map-scroll]').evaluate((el) => el.scrollTo(0, 0));
  await expect(pop).toBeVisible();
  // Klick daneben schließt
  await page.locator('h1, h2').first().click();
  await expect(pop).toHaveCount(0);

  // Falle und Notiz öffnen einen Dialog in der Bildmitte
  for (const id of ['trap', 'map-note']) {
    await page.getByTestId(id).click();
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.keyboard.press('Escape');
  }

  // Kampfhilfe, geteilt und „Nur Karte“ mit schwebender Leiste
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Überfall' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  await page.goto(`/combat/${encounter.id}`);
  await expectPopoversVisible(page);
  await page.getByRole('button', { name: 'Nur Karte' }).click();
  await expect(page.getByTestId('floating-toolbar')).toBeVisible();
  await expectPopoversVisible(page);

  // „Gruppe hinüberführen“ wirkt weiterhin
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Übergang: T0' }).click();
  await pop.getByRole('button', { name: 'Karte „Gruft“ ansehen' }).click();
  await expect(page.getByAltText('Gruft').first()).toBeVisible();
});
