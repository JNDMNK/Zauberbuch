import { expect, test, type Page } from '@playwright/test';
import { templateCells, planGrid, emptyPlan, type StoryMapDto } from '../shared/src/index';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Schablonen erscheinen als echte Form; ihre Fläche passt zu den Feldern, nach denen Treffer zählen (Karte 15 × 10) */
const g = planGrid(emptyPlan(15, 10));
const SHAPES = [
  { shape: 'cone', size: 9, ox: 3 / 15, oy: 0.5, tx: 9 / 15, ty: 0.2 },
  { shape: 'line', size: 12, ox: 2.5 / 15, oy: 0.85, tx: 12 / 15, ty: 0.65 },
  { shape: 'sphere', size: 3, ox: 12 / 15, oy: 0.3, tx: 12 / 15, ty: 0.3 },
  { shape: 'cube', size: 3, ox: 12 / 15, oy: 0.7, tx: 1, ty: 1 },
] as const;

/** Feldmitten, die in einem gezeichneten Umriss liegen */
const covered = (page: Page, testId: string, n: number) =>
  page.getByTestId(testId).evaluate((el, k) => {
    const svg = el as unknown as SVGSVGElement;
    const path = svg.querySelectorAll('path')[k];
    return Array.from({ length: 150 }, (_, i) => i).filter((i) => path.isPointInFill(new DOMPoint((i % 15) + 0.5, Math.floor(i / 15) + 0.5)));
  }, n);

test('Kegel, Linie, Kugel und Würfel als echte Formen, beim Zielen und geteilt', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Formen'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Arena', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'g', x: 6.5 / 15, y: 0.35, label: 'Goblin', color: 'red' }] });
  for (const s of SHAPES) await call(page.request, 'POST', `/api/maps/${map.id}/templates`, s);

  const p = await loggedIn(browser, player, password);
  await p.goto(`/board/${story.id}?tab=maps`);
  await p.getByRole('button', { name: /Arena/ }).first().click();
  await expect(p.getByTestId('shared-templates').locator('path')).toHaveCount(4);
  for (const [n, s] of SHAPES.entries()) {
    const cells = [...templateCells(g, s.shape, { x: s.ox, y: s.oy }, { x: s.tx, y: s.ty }, s.size)].sort((a, b) => a - b);
    expect(cells.length).toBeGreaterThan(3);
    expect(await covered(p, 'shared-templates', n), s.shape).toEqual(cells);
  }

  // selbst zielen: Kegel aufziehen, der Goblin wird als getroffen gemeldet
  await p.getByRole('button', { name: 'Ganze Karte' }).click();
  await p.getByRole('button', { name: 'Schablone', exact: true }).click();
  await p.getByRole('radiogroup', { name: 'Form' }).getByRole('button', { name: 'Kegel' }).click();
  await p.locator('select').filter({ hasText: '4,5 m' }).first().selectOption('9');
  const img = p.getByTestId('map-image-hi');
  await img.scrollIntoViewIfNeeded();
  const b = (await img.boundingBox())!;
  await p.mouse.move(b.x + (3 / 15) * b.width, b.y + 0.4 * b.height);
  await p.mouse.down();
  await p.mouse.move(b.x + (8 / 15) * b.width, b.y + 0.35 * b.height, { steps: 5 });
  await p.mouse.up();
  await expect(p.getByTestId('template-shape').locator('path')).toHaveAttribute('d', /A6 6 0 0 1/);
  await expect(p.getByText(/Goblin/).first()).toBeVisible();
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
});
