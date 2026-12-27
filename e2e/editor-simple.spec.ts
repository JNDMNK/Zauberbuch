import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, setEdges, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, find, login, mapImage, storyWithPlayer, tool, unique } from './helpers';

/** Karten-Editor, vereinfachte Bedienung: Auswählen, Suche, Favoriten, Handy; Bauwerkzeuge nur noch im Editor */
const COLS = 20, ROWS = 12;
/** zwei Räume mit Tür dazwischen, Truhe links, Falle rechts */
const plan = (): MapPlan => addThing(setEdges(addRoom(addRoom(emptyPlan(COLS, ROWS, 'g'), 2, 2, 6, 7, 'w'), 8, 2, 6, 7, 'w'), ['v8,5'], 'door'), 'chest', 4, 4);
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/simple-${name}.png` }) : undefined);
async function setup(page: Page, name: string) {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique(name));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Haus', plan: plan(), imageUrl: url });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { traps: [{ id: 'falle', x: 12.5 / COLS, y: 4.5 / ROWS, label: 'Grube', note: '', radius: 0, ability: null, dc: null, armed: true, once: false }] });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  const saved = async () => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps.find((m) => m.id === map.id)!;
  return { story, url, map, saved };
}
async function at(page: Page) {
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toHaveAttribute('data-ready', '1');
  const b = (await stage.boundingBox())!, k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
  return (x: number, y: number) => [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
}
const drag = async (page: Page, a: readonly [number, number], b: readonly [number, number]) => {
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 6 });
  await page.mouse.up();
};
const saveNow = async (page: Page) => {
  const save = page.getByTestId('map-builder').locator('header').getByRole('button', { name: 'Speichern' });
  // gesperrt ist der Knopf schon während des Speicherns, also auf die Antwort warten
  const done = page.waitForResponse((r) => /\/plan$/.test(r.url()) && r.request().method() !== 'GET' && r.ok());
  await save.click();
  await done;
  await expect(save).toBeDisabled();
};

test('Auswählen: Tür, Mauer, Raum, Truhe und Falle direkt antippen und ändern', async ({ page }) => {
  const { saved } = await setup(page, 'Antippen');
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const p = await at(page), tap = (x: number, y: number) => page.mouse.click(...p(x, y));
  const pop = page.getByTestId('map-popover'), save = page.locator('header').getByRole('button', { name: 'Speichern' });
  await expect(page.getByRole('radio', { name: 'Auswählen' })).toBeChecked();
  // ein Tipp ins Freie und Ziehen ändern nichts
  await tap(17, 10);
  await expect(pop).toHaveCount(0);

  // Tür: breiter, Gittertor, abschließen
  await tap(8, 5.5);
  await expect(pop).toHaveAccessibleName('Tür');
  await shot(page, 'tuer');
  await pop.getByRole('button', { name: 'Breiter' }).click();
  await expect(pop.getByRole('status')).toHaveText('2 Felder breit');
  await pop.getByRole('radio', { name: 'Gittertor' }).click();
  await expect(pop).toHaveAccessibleName('Gittertor');
  await pop.getByRole('button', { name: 'Abschließen' }).click();
  await expect(pop.getByRole('button', { name: 'Abgeschlossen' })).toBeVisible();

  // Mauer: Fenster einsetzen, dann ist es gleich ausgewählt; Mauerart bis zur Ecke
  await tap(4.5, 2);
  await expect(pop).toHaveAccessibleName('Mauer: Stein');
  await pop.getByRole('button', { name: 'Fenster' }).click();
  await expect(pop).toHaveAccessibleName('Fenster');
  await tap(6.5, 2);
  await pop.getByRole('button', { name: 'Ziegel', exact: true }).click();
  await expect(pop).toHaveAccessibleName('Mauer: Ziegel');

  // Raum: Boden und Dach
  await page.keyboard.press('Escape');
  await tap(6, 7);
  await expect(pop).toHaveAccessibleName('Raum');
  await pop.getByRole('group', { name: 'Bodenart' }).getByRole('button', { name: 'Steinplatten', exact: true }).click();
  await pop.getByRole('button', { name: 'Nur diesen Raum' }).click();
  await expect(pop.getByRole('status')).toContainText('Ohne Dach');
  await shot(page, 'raum');

  // Truhe: der zweite Tipp nimmt den Raum darunter, Ausgewähltes lässt sich ziehen
  await tap(4.5, 4.5);
  await expect(pop.getByTestId('loot-panel')).toBeVisible();
  await tap(4.5, 4.5);
  await expect(pop).toHaveAccessibleName('Raum');
  await tap(4.5, 4.5);
  await drag(page, p(4.5, 4.5), p(3.5, 7.5));
  await expect(pop).toHaveAccessibleName('Truhe');

  // Falle: bearbeiten und löschen
  await tap(12.5, 4.5);
  await expect(pop).toHaveAccessibleName('Falle');
  await page.keyboard.press('Delete');
  await expect(pop).toHaveCount(0);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await tap(12.5, 4.5);
  await pop.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Fallgrube');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);

  // Ziehen auf freier Fläche verschiebt nur die Karte
  await saveNow(page);
  await drag(page, p(17, 10), p(15, 9));
  await expect(save).toBeDisabled();
  const m = await saved(), q = m.plan!;
  expect(Object.values(q.edges).filter((k) => k === 'gate')).toHaveLength(2);
  expect(m.walls.find((w) => w.gate)).toMatchObject({ locked: true });
  expect([q.edges['h4,2'], q.styles['h2,2'], q.styles['h4,2'], q.styles['h8,2']]).toEqual(['window', 'brick', 'brick', undefined]);
  expect([q.floor[3 * COLS + 3], q.floor[3 * COLS + 10]]).toEqual(['s', 'w']);
  expect(m.skies).toHaveLength(1);
  expect(q.things[0]).toMatchObject({ i: 3, j: 7 });
  expect(m.traps[0].label).toBe('Fallgrube');
});

test('Suche stellt das Werkzeug ein, ein Tipp baut keinen Raum, Favoriten bleiben', async ({ page }) => {
  const { saved } = await setup(page, 'Suche');
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const p = await at(page), save = page.locator('header').getByRole('button', { name: 'Speichern' });
  await find(page, 'innenhof', 'Dach');
  await expect(page.getByRole('radio', { name: 'Dach' })).toBeChecked();
  await find(page, 'geheim', 'Geheimtür');
  await page.mouse.click(...p(14, 5.5));
  await find(page, 'lava', 'Lava');
  await page.mouse.click(...p(17.5, 10.5));
  await page.keyboard.press('f');
  await page.keyboard.type('fass');
  await shot(page, 'suche');
  await page.getByRole('group', { name: 'Treffer' }).getByRole('button', { name: 'Fass', exact: true }).click();
  await page.mouse.click(...p(10.5, 7.5));
  const quick = page.getByRole('group', { name: 'Favoriten und zuletzt benutzt' });
  await expect(quick.getByRole('button')).toHaveText(['Fass']);
  await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name: 'Tisch', exact: true }).click();
  await page.getByRole('button', { name: 'Zu den Favoriten: Tisch' }).click();
  await expect(quick.getByRole('button')).toHaveText(['Tisch', 'Fass']);
  await shot(page, 'favoriten');
  // Radierer neben Rückgängig, noch ein Klick führt zurück
  await page.getByRole('button', { name: 'Radierer' }).click();
  await page.mouse.click(...p(10.5, 7.5));
  await page.getByRole('button', { name: 'Radierer' }).click();
  await expect(page.getByRole('radio', { name: 'Objekte', exact: true })).toBeChecked();
  await saveNow(page);

  await tool(page, 'Raum');
  await page.mouse.click(...p(16.5, 3.5));
  await expect(page.getByText('Halte gedrückt und ziehe ein Rechteck auf.')).toBeVisible();
  await expect(save).toBeDisabled();
  const q = (await saved()).plan!;
  expect([q.edges['v14,5'], q.floor[10 * COLS + 17], q.things.length]).toEqual(['secret', 'l', 1]);
  // auch beim nächsten Mal
  await page.getByRole('button', { name: 'Editor schließen' }).click();
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await tool(page, 'Objekte');
  await expect(quick.getByRole('button')).toHaveText(['Tisch', 'Fass']);
});

test('Kartenansicht: Bauwerkzeuge nur noch im Editor, bei hochgeladenen Bildern bleibt alles', async ({ page }) => {
  const { story, url, map } = await setup(page, 'Ansicht');
  const items = page.getByRole('menuitemradio');
  const menu = () => page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await menu();
  await expect(items).toHaveText([/Aufdecken/, /Verdecken/, /Markierung/, /Figur/, /Licht/, /Falle/, /Raumnotiz/, /Brief/, /Behälter/]);
  await shot(page, 'ansicht');
  await page.getByRole('menuitem', { name: /Umbauen im Karten-Editor/ }).click();
  await expect(page.getByTestId('map-builder')).toBeVisible();
  await page.getByRole('button', { name: 'Editor schließen' }).click();

  // von Hand ergänzte Mauer: das Werkzeug bleibt, damit man sie noch löschen kann
  const { maps } = await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`);
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { walls: [...maps[0].walls, { id: 'hand', x1: 0.8, y1: 0.2, x2: 0.8, y2: 0.5, kind: 'wall' }] });
  await page.reload();
  await menu();
  await expect(items.filter({ hasText: 'Mauern & Türen' })).toBeVisible();
  await expect(items).toHaveCount(10);

  const { map: picture } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Bild', imageUrl: url, cols: 15, rows: 10 });
  await page.goto(`/dm/${story.id}/maps?map=${picture.id}`);
  await menu();
  await expect(items).toHaveCount(14);
  await expect(page.getByRole('menuitem', { name: /Umbauen/ })).toHaveCount(0);
  // Startplätze setzt man hier weiter in der Ansicht
  await items.filter({ hasText: 'Startplätze' }).click();
  await page.getByRole('radio', { name: 'Gegner' }).click();
  await expect.poll(() => page.getByRole('img', { name: 'Bild', exact: true }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const b = (await page.getByRole('img', { name: 'Bild', exact: true }).boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.3);
  await expect(page.getByTestId('start-foe')).toHaveCount(1);
});

test.describe('am Handy', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
  test('alle Werkzeuge ohne Wischen, Einstellungen klappen beim Zeichnen weg, die Karte springt nicht', async ({ page }) => {
    const { saved } = await setup(page, 'Handy');
    await page.getByRole('button', { name: 'Weiterbauen' }).click();
    const p = await at(page), tap = (x: number, y: number) => page.touchscreen.tap(...p(x, y));
    const stage = page.getByTestId('builder-stage'), sheet = page.getByTestId('builder-sheet'), pop = page.getByTestId('map-popover');
    const size = async () => (await stage.boundingBox())!.height;
    const free = await size();
    expect(free / 664).toBeGreaterThan(0.6);
    for (const r of await page.getByRole('radiogroup', { name: 'Werkzeug', exact: true }).getByRole('radio').all()) {
      const b = (await r.boundingBox())!;
      expect([b.x >= 0, b.x + b.width <= 390]).toEqual([true, true]);
    }
    await tap(8, 5.5);
    await expect(pop).toHaveAccessibleName('Tür');
    await shot(page, 'handy-tuer');
    await pop.getByRole('button', { name: 'Schließen', exact: true }).tap();
    await tool(page, 'Boden');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Pflaster', exact: true }).tap();
    await shot(page, 'handy-boden');
    expect(await size()).toBe(free);
    await tap(3.5, 3.5);
    await expect(sheet).toHaveCount(0);
    await shot(page, 'handy-zeichnen');
    // Hilfe und Suche
    await page.getByRole('button', { name: 'Hilfe' }).tap();
    await expect(sheet).toContainText('Male den gewählten Boden');
    await page.getByRole('button', { name: 'Suchen' }).tap();
    await find(page, 'fackel', 'Fackel');
    await expect(sheet).toHaveCount(0);
    await tap(6.5, 7.5);
    await saveNow(page);
    const q = (await saved()).plan!;
    expect([q.floor[3 * COLS + 3], q.things.at(-1)?.type]).toEqual(['c', 'torch']);
  });
});
