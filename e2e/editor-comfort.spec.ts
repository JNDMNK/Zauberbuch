import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, setEdges, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique, tool } from './helpers';

/** Karten-Editor: nichts verlieren, Größe ändern, Truhen und Schlösser beim Bauen, Kopie, offene Karte merken */
const stage = (page: Page) => page.getByTestId('builder-stage');
async function grid(page: Page, cols: number, rows: number) {
  await expect(stage(page)).toBeVisible();
  await expect(stage(page)).toHaveAttribute('data-ready', '1');
  await page.waitForTimeout(300);
  const b = (await stage(page).boundingBox())!;
  const k = Math.min((b.width - 24) / cols, (b.height - 24) / rows);
  return (x: number, y: number) => page.mouse.click(b.x + (b.width - cols * k) / 2 + x * k, b.y + (b.height - rows * k) / 2 + y * k);
}
const plan = (): MapPlan => addThing(setEdges(addRoom(emptyPlan(16, 12, 'g'), 2, 2, 8, 6, 'w'), ['h5,2'], 'door'), 'chest', 4, 4);
async function setup(page: Page, name: string) {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique(name));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Schenke', plan: plan(), imageUrl: url });
  const maps = async () => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps;
  const boxes = async (id: string) => (await call(page.request, 'GET', `/api/containers/maps/${id}`)).containers;
  return { story, map, maps, boxes };
}
const build = (page: Page) => page.getByRole('button', { name: 'Weiterbauen' }).click();
/** eine Fackel aufstellen: die kleinste Änderung am Plan */
async function torch(page: Page, cols: number, rows: number, x: number, y: number) {
  const tap = await grid(page, cols, rows);
  await tool(page, 'Objekte');
  await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name: 'Fackel' }).click();
  await tap(x, y);
}
const editor = (page: Page) => page.getByTestId('map-builder');

test('Zurück fragt nach, der Entwurf übersteht das Neuladen, Speichern lässt den Editor offen', async ({ page }) => {
  const { story, map, maps } = await setup(page, 'Entwurf');
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Öffnen: Schenke' }).click();
  await expect(page).toHaveURL(new RegExp(`map=${map.id}`));
  await build(page);
  const save = editor(page).locator('header').getByRole('button', { name: 'Speichern' });
  await expect(save).toBeDisabled();
  // ohne Änderung schließt „Zurück“ den Editor und bleibt auf der Karte
  await stage(page).waitFor();
  await page.goBack();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Schenke' })).toBeVisible();

  await build(page);
  await torch(page, 16, 12, 8.5, 6.5);
  await page.goBack();
  const ask = page.getByRole('dialog', { name: 'Änderungen speichern?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Weiterbauen' }).click();
  await expect(editor(page)).toBeVisible();

  // Neuladen mitten im Bauen
  await page.waitForTimeout(800);
  page.once('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Schenke' })).toBeVisible();
  await build(page);
  await page.getByRole('dialog', { name: 'Nicht gespeicherter Stand' }).getByRole('button', { name: 'Entwurf weiterbauen' }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Karte gespeichert.')).toBeVisible();
  await expect(save).toBeDisabled();
  expect((await maps())[0].lights).toHaveLength(1);
  await page.getByRole('button', { name: 'Editor schließen' }).click();
  await expect(editor(page)).toHaveCount(0);

  // verworfen heißt: beim nächsten Öffnen kommt keine Frage mehr
  await build(page);
  await torch(page, 16, 12, 13.5, 9.5);
  await expect(save).toBeEnabled();
  await page.goBack();
  await ask.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(editor(page)).toHaveCount(0);
  await build(page);
  await expect(editor(page)).toBeVisible();
  await expect(save).toBeDisabled();
});

test('neue Karte: Entwurf steht in der Liste, zweimal speichern legt nur eine Karte an', async ({ page }) => {
  const { story, maps } = await setup(page, 'Neubau');
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Keller');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  await torch(page, 24, 17, 5.5, 5.5);
  await page.waitForTimeout(800);
  page.once('dialog', (d) => void d.accept());
  await page.reload();
  await page.getByTestId('map-drafts').getByRole('button', { name: 'Weiterbauen' }).click();
  await stage(page).waitFor();
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Karte gespeichert.')).toBeVisible();
  await torch(page, 24, 17, 9.5, 5.5);
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Keller' })).toBeVisible();
  expect((await maps()).map((m) => m.name).sort()).toEqual(['Keller', 'Schenke']);
  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await expect(page.getByTestId('map-drafts')).toHaveCount(0);
});

test('Truhe füllen, Tür abschließen, Karte vergrößern und Kopie anlegen', async ({ page }) => {
  const { story, map, maps, boxes } = await setup(page, 'Ausbau');
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { tokens: [{ id: 'a', x: 7.5 / 16, y: 5.5 / 12, label: 'Troll' }] });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await build(page);
  const tap = await grid(page, 16, 12);
  await tool(page, 'Mauer');
  await page.getByRole('radio', { name: 'Abschließen' }).click();
  await tap(5.5, 2.1);
  await tool(page, 'Objekte');
  await tap(4.5, 4.5);
  await page.getByTestId('loot-panel').getByRole('button', { name: 'Befüllen' }).click();
  const loot = page.getByTestId('loot-dialog');
  await loot.getByLabel('Name', { exact: true }).fill('Eisentruhe');
  await loot.getByRole('spinbutton', { name: 'Gold' }).fill('25');
  await loot.getByLabel('Gegenstand', { exact: true }).fill('heiltr');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/editor-bibliothek.png` });
  await loot.getByRole('option', { name: /^Heiltrank/ }).first().click();
  await loot.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByTestId('loot-panel')).toContainText('Eisentruhe: 25');
  await page.locator('header').getByRole('button', { name: 'Größe ändern' }).click();
  const size = page.getByTestId('resize-dialog');
  await size.getByRole('button', { name: 'Links: Ein Feld mehr' }).click({ clickCount: 2 });
  await size.getByRole('button', { name: 'Unten: Ein Feld weniger' }).click();
  await expect(size.getByRole('status')).toHaveText('16 × 12 → 18 × 11');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/groesse.png` });
  await size.getByRole('button', { name: 'Übernehmen' }).click();
  await page.waitForTimeout(400);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/editor.png` });
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 befüllter Behälter');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(editor(page)).toHaveCount(0);
  const [m] = await maps();
  expect([m.cols, m.rows]).toEqual([18, 11]);
  expect([m.tokens[0].x * 18, m.tokens[0].y * 11].map((v) => Math.round(v * 10) / 10)).toEqual([9.5, 5.5]);
  expect(m.walls.find((w) => w.id === 'plan-h7,2')).toMatchObject({ kind: 'door', locked: true });
  expect(await boxes(m.id)).toMatchObject([{ name: 'Eisentruhe', coins: { gp: 25 }, items: [{ name: expect.stringMatching(/^Heiltrank/), catalogId: expect.any(String) }] }]);

  await page.getByRole('button', { name: 'Duplizieren' }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Nach dem Brand');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/kopie.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Kopie anlegen' }).click();
  await expect(page.getByRole('heading', { name: 'Nach dem Brand' })).toBeVisible();
  const copy = (await maps()).find((x) => x.name === 'Nach dem Brand')!;
  expect(copy).toMatchObject({ tokens: [], shown: false });
  expect(await boxes(copy.id)).toMatchObject([{ name: 'Eisentruhe' }]);
});

test('Inhalt, der sich am Spieltisch geändert hat, wird nicht überschrieben', async ({ page }) => {
  const { story, map, boxes } = await setup(page, 'Beute');
  const put = (gp: number, rev: string | null) => call(page.request, 'PUT', `/api/containers/maps/${map.id}`, { thingId: map.plan!.things[0].id, x: 0, y: 0, name: 'Truhe', coins: { gp }, rev });
  const { container } = await put(50, null);
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await build(page);
  const tap = await grid(page, 16, 12);
  await tool(page, 'Objekte');
  await tap(4.5, 4.5);
  await page.getByTestId('loot-panel').getByRole('button', { name: 'Inhalt ändern' }).click();
  await page.getByTestId('loot-dialog').getByRole('spinbutton', { name: 'Gold' }).fill('99');
  await page.getByTestId('loot-dialog').getByRole('button', { name: 'Übernehmen' }).click();
  await put(10, container.rev);
  await page.keyboard.press('Control+s');
  await expect(page.getByText('„Truhe“ hat sich inzwischen am Spieltisch geändert.')).toBeVisible();
  await expect(page.getByTestId('loot-panel')).toContainText('Truhe: 10');
  expect(await boxes(map.id)).toMatchObject([{ coins: { gp: 10 } }]);
});

test('offene Karte und verdeckte Schnellwürfe bleiben beim Wechsel des Bereichs und beim Neuladen', async ({ page }) => {
  const { story, map } = await setup(page, 'Merken');
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Öffnen: Schenke' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Schenke' })).toBeVisible();
  await page.goto(`/dm/${story.id}`);
  await page.getByRole('button', { name: 'W100' }).click();
  await expect(page.getByTestId('dm-screen-rolls').getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId('dm-screen-rolls').getByRole('listitem')).toHaveCount(1);
  await page.goto(`/dm/${story.id}/maps`);
  await expect(page.getByRole('heading', { name: 'Schenke' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`map=${map.id}`));
  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await expect(page.getByRole('button', { name: 'Neue Karte' })).toBeVisible();
  await page.goto(`/dm/${story.id}/maps`);
  await expect(page.getByRole('button', { name: 'Neue Karte' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Öffnen: Schenke' })).toBeVisible();
});
