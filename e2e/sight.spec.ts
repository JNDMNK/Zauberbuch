import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Automatischer Nebel: durchs Fenster fällt die Sicht als Kegel mit geraden Kanten (Karte 15 × 10 Felder) */
const wall = (id: string, y1: number, y2: number, kind: 'wall' | 'window') => ({ id, x1: 5 / 15, y1: y1 / 10, x2: 5 / 15, y2: y2 / 10, kind, open: false, locked: false, secret: false });
const WALLS = [wall('a', 0, 4, 'wall'), wall('f', 4, 6, 'window'), wall('b', 6, 10, 'wall')];

/** Helligkeit des geladenen Kartenbilds an Feldkoordinaten */
const brightness = (page: Page, points: [number, number][]) =>
  page.getByTestId('map-image-hi').evaluate((el, pts) => {
    const img = el as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return pts.map(([x, y]) => g.getImageData(Math.round((x / 15) * c.width), Math.round((y / 10) * c.height), 1, 1).data[0]);
  }, points);

test('Sicht durch ein Fenster hat gerade Kanten, für Spieler und in der Vorschau des DM', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Sicht'));
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id });
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Turm', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, autoFog: true, walls: WALLS, tokens: [{ id: 'f', x: 2.5 / 15, y: 0.5, label: 'Frodo', characterId: character.id }] });

  await p.goto(`/board/${story.id}?tab=maps`);
  await p.getByRole('button', { name: /Turm/ }).first().click();
  await expect(p.getByTestId('map-image-hi')).toBeVisible();
  // Kegelkante bei x = 7,6: y = 5 ± 2,04 – hell und schwarz liegen im selben Feld
  await expect.poll(async () => (await brightness(p, [[7.6, 3.2]]))[0]).toBeGreaterThan(150);
  const [inside, outside, room] = await brightness(p, [[7.6, 3.2], [7.6, 2.7], [1.5, 1.5]]);
  expect(inside).toBeGreaterThan(150);
  expect(outside).toBeLessThan(40);
  expect(room).toBeGreaterThan(150);
  await expect(p.getByTestId('party-sight')).toHaveCount(0);

  // DM: Vorschau der Gruppensicht und Pinsel über ein angeschnittenes Feld
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: /Turm/ }).first().click();
  await expect(page.getByTestId('dm-fog')).toBeVisible();
  await page.getByRole('button', { name: 'Karten-Einstellungen' }).click();
  await page.getByLabel('Sicht der Gruppe').check();
  await expect(page.getByTestId('party-sight')).toBeVisible();
  const [now] = (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps;
  expect(now.fogDetail).not.toBe('');
  expect(now.sight?.near).toHaveLength(1);
});

test('Lichtschein beim DM endet an Mauern, durch die offene Tür fällt er hinaus', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Licht'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Hütte', imageUrl: url, cols: 15, rows: 10 });
  const walls = [wall('a', 0, 4, 'wall'), { ...wall('t', 4, 5, 'wall'), kind: 'door' as const }, wall('b', 5, 10, 'wall')];
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { walls, lights: [{ id: 'k', x: 3.5 / 15, y: 0.45, bright: 6, on: true, label: 'Kamin' }] });
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: /Hütte/ }).first().click();
  const lit = () => page.getByTestId('light-glow').locator('path').evaluate((el) => [[2.5, 2.5], [7.5, 4.5], [7.5, 1.5]].map(([x, y]) => (el as unknown as SVGPathElement).isPointInFill(new DOMPoint(x, y))));
  expect(await lit()).toEqual([true, false, false]);
  await call(page.request, 'PUT', `/api/maps/${map.id}/doors/t`, { open: true });
  await expect.poll(lit).toEqual([true, true, false]);
});
