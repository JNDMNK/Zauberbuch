import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, planContainers } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Kisten: DM befüllt und öffnet, der Spieler davor sieht den Inhalt und nimmt ihn ins Inventar */
async function setup(page: Page) {
  await login(page, ADMIN.username, ADMIN.password);
  const s = await storyWithPlayer(page, unique('Schatzkammer'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${s.story.id}/images`, { image: await mapImage(page) });
  return { ...s, url: url as string };
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('Truhe befüllen, für den Spieler davor öffnen, Inhalt ins Inventar nehmen', async ({ page, browser }) => {
  const { story, player, password, url } = await setup(page);
  const p = await loggedIn(browser, player, password);
  const char = (await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id })).character;
  const plan = addThing(addThing(addRoom(emptyPlan(15, 10, 'g'), 1, 1, 12, 8, 'w'), 'chest', 5, 5, 0), 'barrel', 10, 3, 0);
  const { map } = await call(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Schatzkammer', plan, imageUrl: url });
  const at = (i: number, j: number) => ({ x: (i + 0.5) / 15, y: (j + 0.5) / 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'f', label: 'Frodo', characterId: char.id, ...at(6, 5) }] });
  expect(planContainers(plan)).toHaveLength(2);

  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  const chest = page.getByTestId('container').and(page.getByRole('button', { name: /Behälter: Truhe/ }));
  await expect(page.getByTestId('container')).toHaveCount(2);
  await chest.click();
  const dlg = page.getByTestId('container-dialog');
  await dlg.getByLabel('Gold', { exact: true }).fill('12');
  await dlg.getByLabel('Gegenstand', { exact: true }).fill('Alte Krone');
  await dlg.getByRole('button', { name: '+ Gegenstand' }).click();
  await dlg.getByLabel('Anzahl').nth(1).fill('3');
  await dlg.getByLabel('Gegenstand', { exact: true }).nth(1).fill('Kerze');
  await expect(dlg.getByText('steht davor', { exact: true })).toBeVisible();
  await expect(dlg.getByRole('checkbox', { name: /Frodo/ })).toBeChecked();
  await shot(page, 'dm-dialog');

  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByAltText('Schatzkammer').first()).toBeVisible();
  await expect(p.getByTestId('container')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(chest).toHaveAccessibleName(/offen für Frodo/);
  await shot(page, 'dm-karte');

  // geht beim Spieler von selbst auf
  const view = p.getByTestId('container-view');
  await expect(view.getByText('12 GM')).toBeVisible();
  await shot(p, 'spieler');
  await view.getByLabel('Anzahl von Kerze').fill('2');
  await view.getByRole('button', { name: 'Nehmen: Kerze' }).click();
  await expect(view.getByText('Schon genommen (1)')).toBeVisible();
  await p.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click();
  await p.getByTestId('container').click();
  await view.getByRole('button', { name: 'Alles nehmen' }).click();
  await expect(view.getByText('Hier ist nichts (mehr) drin.')).toBeVisible();
  const { data } = (await call(p.request, 'GET', `/api/characters/${char.id}`)).character;
  expect(data.coins.gp).toBe(12);
  expect(data.inventory).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Kerze', qty: 3 }), expect.objectContaining({ name: 'Alte Krone', qty: 1 })]));

  // der DM sieht, wer was genommen hat, und schließt wieder
  await chest.click();
  await dlg.getByText('Schon genommen (4)').click();
  await expect(dlg.getByTestId('container-taken')).toContainText('Alte Krone → Frodo');
  await dlg.getByRole('button', { name: 'Wieder schließen' }).click();
  await expect(view).toHaveCount(0);
  await expect(p.getByTestId('container')).toHaveCount(0);
});

test('Behälter frei auf ein hochgeladenes Bild setzen und verschieben', async ({ page }) => {
  const { story, url } = await setup(page);
  const { map } = await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Bild', imageUrl: url, cols: 15, rows: 10 });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await expect(page.getByTestId('map-image-hi')).toBeVisible();
  await page.keyboard.press('b');
  const img = (await page.getByTestId('map-image-hi').boundingBox())!;
  await page.mouse.click(img.x + img.width * 0.3, img.y + img.height * 0.3);
  const dlg = page.getByTestId('container-dialog');
  await dlg.getByLabel('Name', { exact: true }).fill('Eisentruhe');
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  const box = page.getByRole('button', { name: /Behälter: Eisentruhe/ });
  await expect(box).toBeVisible();
  const b = (await box.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(img.x + img.width * 0.6, img.y + img.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await call(page.request, 'GET', `/api/containers/maps/${map.id}`)).containers[0].x).toBeCloseTo(0.6, 1);
  await expect(dlg).toHaveCount(0);
  // Handy: der Dialog passt in die Breite
  await page.setViewportSize({ width: 375, height: 760 });
  await box.click();
  await expect(dlg).toBeVisible();
  await shot(page, 'handy');
  expect(await dlg.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test('Bibliothek beim Befüllen durchsuchen, Fenster liegt im Kampf ganz vorn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { story, url } = await setup(page);
  const magic = unique('Flammenzunge');
  const { item } = await call(page.request, 'POST', '/api/items', { name: magic, nameEn: 'Flame Tongue' });
  const char = (await call(page.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id })).character;
  const plan = addThing(addRoom(emptyPlan(15, 10, 'g'), 1, 1, 12, 8, 'w'), 'chest', 5, 5, 0);
  const { map } = await call(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Halle', plan, imageUrl: url });
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Überfall' });
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/characters`, { characterIds: [char.id] });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });

  await page.goto(`/combat/${encounter.id}`);
  await page.getByTestId('container').click();
  const dlg = page.getByTestId('container-dialog');
  await expect(dlg).toBeVisible();
  await shot(page, 'kampf-dialog');
  // an keiner Stelle des Fensters liegt etwas anderes darüber
  const covered = await page.getByRole('dialog').evaluate((el) => {
    const r = el.getBoundingClientRect();
    let n = 0;
    for (let x = r.left + 12; x < r.right - 12; x += 20) for (let y = Math.max(r.top, 0) + 12; y < Math.min(r.bottom, innerHeight) - 12; y += 20) if (!el.contains(document.elementFromPoint(x, y))) n++;
    return n;
  });
  expect(covered).toBe(0);

  const field = dlg.getByLabel('Gegenstand', { exact: true });
  await field.click();
  const list = dlg.getByRole('listbox', { name: 'Bibliothek' });
  await expect.poll(() => list.getByRole('option').count()).toBeGreaterThan(20);
  await shot(page, 'bibliothek');
  await field.fill('tongue flame');
  await expect(list.getByRole('option').filter({ hasText: magic })).toBeVisible();
  await field.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(dlg).toBeVisible();
  await field.fill(magic);
  await field.press('ArrowDown');
  await field.press('Enter');
  await expect(field).toHaveValue(magic);
  await dlg.getByRole('button', { name: '+ Gegenstand' }).click();
  await field.nth(1).fill('heiltr');
  await list.getByRole('option', { name: /^Heiltrank/ }).first().click();
  await dlg.getByRole('button', { name: '+ Gegenstand' }).click();
  await field.nth(2).fill('Omas Kochlöffel');
  await expect(dlg.getByText('Nicht in der Bibliothek.')).toBeVisible();
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(dlg).toHaveCount(0);
  const { containers } = await call(page.request, 'GET', `/api/containers/maps/${map.id}`);
  expect(containers[0].items).toMatchObject([{ name: magic, magicItemId: item.id }, { name: expect.stringMatching(/^Heiltrank/), catalogId: expect.any(String) }, { name: 'Omas Kochlöffel', magicItemId: null, catalogId: null }]);
});
