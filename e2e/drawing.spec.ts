import { expect, test, type Locator, type Page } from '@playwright/test';
import type { MapStrokeDto, StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

const strokes = (p: Page) => p.getByTestId('draw-layer').locator('g[data-stroke]');
/** Strich in Anteilen der Karte ziehen; hold = vor dem Loslassen prüfen */
async function drag(p: Page, pts: [number, number][], hold?: () => Promise<void>) {
  const layer: Locator = p.getByTestId('draw-layer');
  await layer.scrollIntoViewIfNeeded();
  const b = (await layer.boundingBox())!;
  const at = ([x, y]: [number, number]) => [b.x + x * b.width, b.y + y * b.height] as const;
  await p.mouse.move(...at(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 8 });
  await hold?.();
  await p.mouse.up();
}

/** Geschichte mit Spieler und freigegebener Karte; eine Figur steht genau dort, wo gezeichnet wird */
async function sharedMap(page: Page) {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Skizze'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Gruft', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 't1', x: 0.3, y: 0.35, label: 'Ork', color: 'red' }], tvView: { mode: 'all' } });
  return { story, player, password, map };
}
const shot = (p: Page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('Gemeinsam zeichnen: live bei DM, Spieler und Fernseher, der DM wischt alles weg', async ({ page, browser }) => {
  const { story, player, password, map } = await sharedMap(page);
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });

  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('map-image-hi')).toBeVisible();
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await expect(page.getByTestId('map-image-hi')).toBeVisible();
  const frodo = await loggedIn(browser, player, password);
  await frodo.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(frodo.getByTestId('map-image-hi')).toBeVisible();

  // Spieler zieht: DM und Fernseher sehen es, bevor die Maus losgelassen ist
  await frodo.getByRole('button', { name: 'Zeichnen', exact: true }).click();
  await frodo.getByRole('radio', { name: 'Gelb' }).click();
  await drag(frodo, [[0.3, 0.35], [0.45, 0.25], [0.6, 0.5], [0.75, 0.4]], async () => {
    for (const p of [page, tv]) {
      await expect(strokes(p)).toHaveCount(1);
      await expect(p.getByTestId('draw-name')).toHaveText(player);
    }
  });
  for (const p of [page, tv]) {
    await expect(p.getByTestId('draw-name')).toHaveCount(0);
    await expect(strokes(p)).toHaveCount(1);
  }
  expect((await call(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0].tokens[0]).toMatchObject({ x: 0.3, y: 0.35 });

  // DM: Pfeil; ein bloßer Tipp zählt nicht
  await page.keyboard.press('d');
  await page.getByRole('radio', { name: 'Pfeil' }).click();
  await page.getByRole('radio', { name: 'Blau' }).click();
  await page.getByRole('button', { name: 'Dick' }).click();
  await drag(page, [[0.2, 0.8], [0.4, 0.7], [0.62, 0.6]]);
  await drag(page, [[0.5, 0.9]]);
  for (const p of [page, frodo, tv]) await expect(strokes(p)).toHaveCount(2);
  const saved = async () => (await call<{ strokes: MapStrokeDto[] }>(page.request, 'GET', `/api/map-drawings/${map.id}`)).strokes;
  await expect.poll(async () => (await saved()).map((s) => [s.color, s.arrow, s.thick, s.points.length > 4])).toEqual([['yellow', false, false, true], ['blue', true, true, false]]);
  await shot(page, 'dm');
  await shot(frodo, 'spieler');
  await shot(tv, 'tv');

  // zurücknehmen trifft nur Eigenes; nach dem Neuladen steht die Zeichnung noch da
  await drag(frodo, [[0.1, 0.1], [0.2, 0.2]]);
  await expect(strokes(page)).toHaveCount(3);
  await frodo.getByRole('button', { name: 'Rückgängig' }).click();
  for (const p of [page, frodo, tv]) await expect(strokes(p)).toHaveCount(2);
  await frodo.reload();
  await expect(strokes(frodo)).toHaveCount(2);
  await expect(frodo.getByRole('button', { name: 'Zeichnung wegwischen' })).toHaveCount(0);

  // ein Klick, auch ohne das Werkzeug
  await page.getByRole('button', { name: 'Ansehen', exact: true }).click();
  await page.getByRole('button', { name: 'Zeichnung wegwischen' }).click();
  for (const p of [page, frodo, tv]) await expect(strokes(p)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zeichnung wegwischen' })).toHaveCount(0);
  expect(await saved()).toEqual([]);
});

test('Zeichnen am Handy: ein Finger zeichnet, zwei zoomen; der DM wischt es im Kampf weg', async ({ page, browser }) => {
  const { story, player, password, map } = await sharedMap(page);
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await login(phone, player, password);
  await phone.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(phone.getByTestId('map-image-hi')).toBeVisible();
  await phone.getByRole('button', { name: 'Zeichnen', exact: true }).click();
  const layer = phone.getByTestId('draw-layer');
  await layer.scrollIntoViewIfNeeded();
  await phone.waitForTimeout(300);
  const b = (await layer.boundingBox())!;
  const cdp = await phone.context().newCDPSession(phone);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x: b.x + x * b.width, y: b.y + y * b.height, id })) });
  await touch('touchStart', [[0.2, 0.3]]);
  for (let n = 1; n <= 10; n++) await touch('touchMove', [[0.2 + n * 0.05, 0.3 + n * 0.03]]);
  await touch('touchEnd', []);
  await expect(strokes(phone)).toHaveCount(1);
  await shot(phone, 'handy');
  // mit dem zweiten Finger endet der Strich und es wird gezoomt
  await touch('touchStart', [[0.4, 0.5]]);
  await touch('touchMove', [[0.45, 0.5]]);
  await touch('touchStart', [[0.45, 0.5], [0.6, 0.5]]);
  for (let n = 1; n <= 5; n++) await touch('touchMove', [[0.45 - n * 0.03, 0.5], [0.6 + n * 0.03, 0.5]]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await layer.boundingBox())!.width).toBeGreaterThan(b.width * 1.5);
  await expect(strokes(phone)).toHaveCount(1);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Kampfhilfe „Nur Karte“: auch dort wischt ein Klick alles weg
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Überfall' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  await page.goto(`/dm/${story.id}/combat/${encounter.id}`);
  await page.getByRole('button', { name: 'Nur Karte' }).click();
  await expect(page.getByTestId('floating-toolbar')).toBeVisible();
  await expect(strokes(page)).toHaveCount(1);
  await shot(page, 'kampf');
  await page.getByRole('button', { name: 'Zeichnung wegwischen' }).click();
  for (const p of [page, phone]) await expect(strokes(p)).toHaveCount(0);
});
