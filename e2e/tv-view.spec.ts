import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Was der Fernseher zeigt, in Feldern (Karte 48 × 32) */
const seen = (tv: Page) =>
  tv.evaluate(() => {
    const p = document.querySelector('[data-map-scroll]')!.getBoundingClientRect(), i = document.querySelector('[data-map-image]')!.getBoundingClientRect();
    const f = 48 / i.width;
    return { left: (p.left - i.left) * f, top: (p.top - i.top) * f, right: (p.right - i.left) * f, bottom: (p.bottom - i.top) * f, cols: p.width * f };
  });

test('Fernseher folgt Gruppe und Kampf, verrät Verborgene nicht, und der DM zieht den Ausschnitt selbst', async ({ page, browser }, info) => {
  const shot = (p: Page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/tv-${name}-${info.project.name}.png` }) : undefined);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Ausschnitt'));
  const hero = async (name: string) => (await call(page.request, 'POST', '/api/characters', { name, storyId: story.id })).character.id as string;
  const mira = await hero('Mira'), thorin = await hero('Thorin');
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Gruft', imageUrl: url, cols: 48, rows: 32, aspect: 2 / 3 });
  const put = (body: object) => call(page.request, 'PUT', `/api/maps/${map.id}`, body);
  const at = (id: string, x: number, y: number, more: object = {}) => ({ id, x: (x + 0.5) / 48, y: (y + 0.5) / 32, label: id, ...more });
  const party = (x: number, y: number) => [at('Mira', x, y, { characterId: mira, color: 'blue' }), at('Thorin', x + 1, y + 1, { characterId: thorin, color: 'blue' })];
  await put({ fogEnabled: false, shown: true, tokens: party(10, 10) });
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'map', id: map.id });
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('map-image-hi')).toBeVisible();

  // ohne Einstellung: der Gruppe nach
  await expect.poll(async () => (await seen(tv)).cols).toBeLessThan(30);
  const start = await seen(tv);
  expect(start.left).toBeLessThan(10);
  expect(start.right).toBeGreaterThan(12);
  await shot(tv, 'gruppe');
  await put({ tokens: party(38, 20) });
  await expect.poll(async () => (await seen(tv)).right).toBeGreaterThan(41);
  await expect.poll(async () => (await seen(tv)).left).toBeGreaterThan(15);

  // verborgener Gegner am anderen Ende: nichts bewegt sich
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'combat', id: encounter.id });
  await expect(tv.getByText(/Hinterhalt/)).toBeVisible();
  await tv.waitForTimeout(1500);
  const fight = await seen(tv);
  await put({ tokens: [...party(38, 20), at('Schatten', 3, 3, { visible: false }), at('Skelett', 36, 19)] });
  await expect(tv.getByRole('button', { name: /Skelett/, includeHidden: true })).toHaveCount(1);
  await tv.waitForTimeout(1300);
  expect(await seen(tv)).toEqual(fight);
  await shot(tv, 'kampf');
  // aufgedeckt: beide sind im Bild
  await put({ tokens: [...party(38, 20), at('Schatten', 3, 3), at('Skelett', 36, 19)] });
  await expect.poll(async () => (await seen(tv)).left).toBeLessThan(3);
  expect((await seen(tv)).right).toBeGreaterThan(39);
  await put({ tokens: party(38, 20) });

  // DM: selbst festlegen
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await expect(page.getByTestId('map-image-hi')).toBeVisible();
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'Zeigen', exact: true }).click();
    if (name === 'Selbst festlegen') await shot(page, 'menue');
    await page.getByRole('menuitemradio', { name }).click();
  };
  await choose('Selbst festlegen');
  const frame = page.getByTestId('tv-frame');
  await expect(frame).toBeVisible();
  await expect(page.getByText('Das zeigt der Fernseher')).toBeVisible();
  const box = async () => (await frame.boundingBox())!;
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await Promise.all([page.waitForResponse((r) => r.url().endsWith(`/api/maps/${map.id}`) && r.request().method() === 'PUT'), page.mouse.up()]);
  };
  const before = await box();
  await page.getByText('Das zeigt der Fernseher').scrollIntoViewIfNeeded();
  const label = (await page.getByText('Das zeigt der Fernseher').boundingBox())!;
  await drag({ x: label.x + 40, y: label.y + 8 }, -60, -20);
  expect((await box()).x).toBeLessThan(before.x - 30);
  expect((await box()).width).toBeCloseTo(before.width, 0);
  const corner = (await page.getByTestId('tv-frame-nw').boundingBox())!;
  const wide = await box();
  await drag({ x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, 40, 25);
  const small = await box();
  expect(small.width).toBeLessThan(wide.width - 20);
  expect(small.x + small.width).toBeCloseTo(wide.x + wide.width, 0);
  await shot(page, 'rahmen');
  // der Fernseher zeigt genau das (daneben steht die Zugliste, deshalb darf es oben und unten mehr sein)
  const { tvView } = (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const f = tvView.frame!;
  await expect.poll(async () => (await seen(tv)).cols).toBeCloseTo(f.w * 48, 0);
  await expect.poll(async () => (await seen(tv)).left).toBeCloseTo(f.x * 48, 0);
  await shot(tv, 'selbst');

  // ein Klick: ganze Karte, der Rahmen bleibt gemerkt
  await page.getByRole('button', { name: 'Wieder die ganze Karte zeigen' }).click();
  await expect(frame).toHaveCount(0);
  await expect.poll(async () => { const s = await seen(tv); return s.left <= 0.1 && s.top <= 0.1 && s.right >= 47.9 && s.bottom >= 31.9; }).toBe(true);
  await shot(tv, 'ganz');
  await choose('Selbst festlegen');
  expect((await box()).width).toBeCloseTo(small.width, 0);
  await choose('Automatisch folgen');
  await expect(frame).toHaveCount(0);
  await expect.poll(async () => (await seen(tv)).left).toBeGreaterThan(15);
});
