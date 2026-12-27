import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, setEdges, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Dach einzelner Gebäude im Karten-Editor ausschalten: links ein Haus mit zwei Räumen, rechts ein einzelnes */
const COLS = 20, ROWS = 12;
const plan = (): MapPlan => {
  let p = addRoom(addRoom(addRoom(emptyPlan(COLS, ROWS, 'g'), 2, 2, 4, 5, 'w'), 6, 2, 3, 5, 'w'), 12, 2, 5, 5, 'w', false, 'wood');
  p = setEdges(p, ['h3,7', 'h14,7', 'v6,4'], 'door');
  return addThing(addThing(p, 'table', 3, 3), 'table', 13, 3);
};
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/roof-${name}.png` }) : undefined);

test('Dach aus: Gebäude antippen, Raum einzeln, Rückgängig; Regen und Tageslicht kommen nur dort hinein', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Dach'));
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Dorf', plan: plan(), imageUrl: url });
  const saved = async () => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];

  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toHaveAttribute('data-ready', '1');
  await page.getByRole('radio', { name: 'Dach' }).click();
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!, k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
  const spot = (x: number, y: number) => [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
  const tap = (x: number, y: number) => page.mouse.click(...spot(x, y));
  const save = page.getByTestId('map-builder').locator('header').getByRole('button', { name: 'Speichern' });
  const undo = page.getByRole('button', { name: 'Rückgängig' });

  // freie Wiese: kein Gebäude
  await tap(10.5, 9.5);
  await expect(page.getByText('Hier ist kein Gebäude.')).toBeVisible();
  await expect(save).toBeDisabled();
  // nur ein Raum, zurück, dann das ganze Haus
  await page.getByRole('radio', { name: 'Nur diesen Raum' }).or(page.getByRole('button', { name: 'Nur diesen Raum' })).click();
  await tap(7.5, 4.5);
  await save.click();
  await expect(save).toBeDisabled();
  await expect.poll(async () => (await saved()).skies.length).toBe(1);
  await undo.click();
  await page.getByRole('radio', { name: 'Ganzes Gebäude' }).or(page.getByRole('button', { name: 'Ganzes Gebäude' })).click();
  await tap(4.5, 5.5);
  await page.mouse.move(...spot(14.5, 5.5));
  await page.waitForTimeout(300);
  await shot(page, 'editor');
  await save.click();
  await expect(save).toBeDisabled();
  await expect.poll(async () => (await saved()).skies.length).toBe(2);
  await page.getByRole('button', { name: 'Editor schließen' }).click();

  const put = (body: object) => call(page.request, 'PUT', `/api/maps/${map.id}`, body);
  await put({ shown: true, tokens: [{ id: 'a', x: 10.5 / COLS, y: 9.5 / ROWS, label: 'Vaelor', characterId: character.id, color: 'blue', visible: true, size: 1 }] });
  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  await p.waitForTimeout(600);
  await shot(p, 'spieler');
  // Tageslicht: im offenen Haus so hell wie draußen
  const lum = (i: number, j: number) => page.getByTestId('light-layer').evaluate((el, [x, y]) => (el as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data[1], [i * 12 + 6, j * 12 + 6] as const);
  await expect(page.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  expect(await lum(3, 5)).toBeGreaterThan(240);
  expect(await lum(13, 5)).toBeLessThan(200);

  // Regen auf der Tisch-Anzeige
  await put({ fogEnabled: false });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/ambience`, { weather: 'storm' });
  const { path } = await call<{ path: string }>(page.request, 'POST', `/api/display/stories/${story.id}/token`, {});
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  await expect(tv.locator('[data-dry-box]')).toBeVisible();
  await tv.waitForTimeout(1000);
  const wet = (x: number, y: number, w: number, h: number) =>
    tv.evaluate(async ([x, y, w, h, cols]) => {
      const cv = document.querySelector<HTMLCanvasElement>('[data-testid=weather]')!, r = document.querySelector('[data-dry-box]')!.getBoundingClientRect(), k = r.width / cols;
      let n = 0;
      for (let f = 0; f < 20; f++) {
        await new Promise((done) => requestAnimationFrame(done));
        n += cv.getContext('2d')!.getImageData(r.left + x * k, r.top + y * k, w * k, h * k).data.filter((v, i) => i % 4 === 3 && v > 0).length;
      }
      return n;
    }, [x, y, w, h, COLS] as const);
  expect(await wet(3, 3, 2, 3)).toBeGreaterThan(0);
  expect(await wet(13, 3, 3, 3)).toBe(0);
  await shot(tv, 'regen');
});
