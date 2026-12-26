import { expect, test, type Browser, type Page } from '@playwright/test';
import { samplePlans, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Lebendige Karten: Dächer, Licht, gleitende Figuren, Wetter nur draußen */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.locator('[data-map-image]').locator('..').screenshot({ path: `${process.env.SHOTS}/mood-${name}.png` }) : undefined);

async function setup(page: Page, browser: Browser, plan: MapPlan, settings: object) {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Stimmung'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Taverne', plan, imageUrl: url });
  // einmal über den Editor speichern: erst der zeichnet das echte Kartenbild
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const put = (body: object) => call<{ map: StoryMapDto }>(page.request, 'PUT', `/api/maps/${map.id}`, body);
  await put({ shown: true, ...settings });
  const place = (x: number, y: number, light = 0) => put({ tokens: [{ id: 'a', x: x / plan.cols, y: y / plan.rows, label: 'Vaelor', characterId: character.id, color: 'blue', visible: true, size: 1, light }] });
  return { story, p, map, put, place };
}

test('Dach geht beim Betreten auf, Flammen brennen, Figur gleitet, alles abschaltbar', async ({ page, browser }) => {
  const plan = samplePlans.tavern();
  const { story, p, map, place } = await setup(page, browser, plan, {});
  await place(3.5, 14.5);
  await expect(page.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  await expect(page.getByTestId('flame-layer')).toHaveAttribute('data-running', '1');
  await page.waitForTimeout(500);
  await shot(page, 'dm');

  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  // durchs geschlossene Dach sieht man keine Flammen
  await expect(p.getByTestId('flame-layer')).toHaveCount(0);
  await p.waitForTimeout(500);
  await shot(p, 'draussen');
  await place(8.5, 7.5);
  await expect(p.getByTestId('flame-layer')).toHaveAttribute('data-running', '1');
  const token = p.getByRole('button', { name: /Vaelor/ }).first();
  expect(await token.evaluate((el) => el.style.transition)).toMatch(/left \d+ms/);
  await p.waitForTimeout(1200);
  await shot(p, 'drinnen');

  await p.getByRole('button', { name: 'Karten-Einstellungen' }).click();
  await p.getByLabel('Bewegung auf der Karte').click();
  await expect(p.getByTestId('flame-layer')).toHaveCount(0);
  await expect(p.getByTestId('light-layer')).toBeVisible();
  expect(await token.evaluate((el) => el.style.transition)).toMatch(/none/);
  await p.getByLabel('Bewegung auf der Karte').click();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await expect(p.getByTestId('flame-layer')).toHaveCount(0);
});

test('Nacht im Freien und Regen auf der Tisch-Anzeige: in der Taverne bleibt es trocken', async ({ page, browser }) => {
  const plan = samplePlans.tavern();
  const { story, map, put, place } = await setup(page, browser, plan, { fogEnabled: false });
  await place(8.5, 7.5);
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/ambience`, { weather: 'storm' });
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  await expect(tv.locator('[data-dry-box]')).toHaveCount(1);
  /** gezeichnete Regenpunkte in einem Bereich (Felder), über mehrere Bilder gezählt */
  const wet = (x: number, y: number, w: number, h: number) =>
    tv.evaluate(async ([x, y, w, h, cols]) => {
      const cv = document.querySelector<HTMLCanvasElement>('[data-testid=weather]')!, b = document.querySelector('[data-dry-box]')!.getBoundingClientRect(), k = b.width / cols;
      let n = 0;
      for (let r = 0; r < 20; r++) {
        await new Promise((done) => requestAnimationFrame(done));
        n += cv.getContext('2d')!.getImageData(b.left + x * k, b.top + y * k, w * k, h * k).data.filter((v, i) => i % 4 === 3 && v > 0).length;
      }
      return n;
    }, [x, y, w, h, plan.cols] as const);
  expect(await wet(7, 6, 3, 3)).toBe(0);
  expect(await wet(0, 12, 6, 4)).toBeGreaterThan(0);
  await shot(tv, 'tv-sturm');
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/ambience`, { weather: 'none' });
  await put({ lighting: 'dark' });
  await expect(page.getByTestId('light-layer')).toBeVisible();
  await tv.waitForTimeout(1200);
  await shot(tv, 'tv-nacht');
});

test('Gruft im Dunkeln: Licht der Fackeln, nichts hinter dem Nebel', async ({ page, browser }) => {
  const { story, p, map, place } = await setup(page, browser, samplePlans.crypt(), { lighting: 'dark' });
  await place(15.5, 8.5, 6);
  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  await p.waitForTimeout(800);
  await shot(p, 'gruft');
  await shot(page, 'gruft-dm');
});
