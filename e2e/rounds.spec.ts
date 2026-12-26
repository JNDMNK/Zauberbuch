import { expect, test, type Page } from '@playwright/test';
import { addRoom, addThing, emptyPlan, setEdges, setHeight, setRound, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Runde Ecken: Raum rund aufziehen, Mauer- und Bergecken antippen oder überstreichen, speichern */
const SHOTS = process.env.SHOTS;
async function grid(page: Page, cols: number, rows: number) {
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!, k = Math.min((b.width - 24) / cols, (b.height - 24) / rows);
  const at = (x: number, y: number) => [b.x + (b.width - cols * k) / 2 + x * k, b.y + (b.height - rows * k) / 2 + y * k] as const;
  return {
    tap: (x: number, y: number) => page.mouse.click(...at(x, y)),
    drag: async (...points: [number, number][]) => {
      await page.mouse.move(...at(...points[0]));
      await page.mouse.down();
      for (const p of points.slice(1)) await page.mouse.move(...at(...p), { steps: 12 });
      await page.mouse.up();
    },
  };
}

test('Mauer- und Bergecken runden, wieder eckig machen und speichern', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Rund'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Rundturm');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const g = await grid(page, 24, 17);
  const radius = (n: number) => page.getByRole('radiogroup', { name: 'Radius (Felder)' }).getByRole('radio', { name: String(n), exact: true }).click();

  // runder Raum, daneben ein eckiger
  await page.getByRole('radio', { name: 'Runde Ecken' }).click();
  await radius(3);
  await g.drag([2.5, 2.5], [7.5, 7.5]);
  await page.getByRole('radio', { name: 'Gerade Ecken' }).click();
  await g.drag([10.5, 2.5], [15.5, 7.5]);

  // zwei Ecken in einem Zug runden, eine davon wieder eckig machen
  await page.getByRole('radio', { name: 'Mauer', exact: true }).first().click();
  await page.getByRole('radio', { name: 'Ecke runden' }).click();
  await radius(2);
  await g.drag([10, 2], [16, 2]);
  await g.tap(16, 8);
  await g.tap(16, 8);
  await page.getByRole('radio', { name: 'Tür', exact: true }).click();
  await g.tap(13.5, 8);

  // Berg malen und alle vier Ecken überstreichen
  await page.getByRole('radio', { name: 'Höhe', exact: true }).click();
  await page.getByRole('radio', { name: '5 × 5' }).click();
  await g.tap(20.5, 12.5);
  await page.getByRole('radio', { name: 'Ecke runden' }).click();
  await g.drag([18, 10], [23, 10], [23, 15], [18, 15]);
  await g.tap(4.5, 13.5);
  await expect(page.getByText('Hier ist keine Bergecke')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor.png` });

  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const [map] = (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps;
  expect(map.plan?.rounds).toEqual({ '2,2': 3, '8,2': 3, '2,8': 3, '8,8': 3, '10,2': 2, '16,2': 2, '18,10': 2, '23,10': 2, '23,15': 2, '18,15': 2 });
  expect(map.arcs).toHaveLength(4);
  expect(map.walls.filter((w) => w.kind === 'door')).toHaveLength(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dm.png` });

  // Spieler: solange der Berg nicht erkundet ist, verrät die Karte seine Ecken nicht
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: true, autoFog: true });
  const other = await loggedIn(browser, player, password);
  const seen = (await call<{ maps: StoryMapDto[] }>(other.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  expect(seen.plan ?? null).toBeNull();
  expect(seen.arcs ?? []).toEqual([]);
  await other.context().close();
});

test('Spieler am runden Turm und runden Berg: Dach, Sicht und Ecken nach dem Erkunden', async ({ page, browser }) => {
  let plan = addRoom(emptyPlan(20, 14, 'g'), 2, 3, 6, 6, 's', 3);
  plan = addThing(setEdges(plan, ['v8,5'], 'door'), 'fire', 4, 5);
  plan = setHeight(plan, 12, 3, 5, 5, 2);
  for (const k of ['12,3', '17,3', '12,8', '17,8']) plan = setRound(plan, k, 2);
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Turm'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Turm', plan, imageUrl: url });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const place = (x: number, y: number) => call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: true, autoFog: true, tokens: [{ id: 'a', x: x / 20, y: y / 14, label: 'Vaelor', characterId: character.id, color: 'blue', visible: true, size: 1 }] });
  const mine = async () => (await call<{ maps: StoryMapDto[] }>(p.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  await place(10.5, 1.5);
  // die abgewandte Ecke des Bergs kennt der Spieler noch nicht
  const first = (await mine()).arcs ?? [];
  expect(first.some((a) => a.x === 17 && a.y === 8)).toBe(false);
  await p.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  await expect(p.getByTestId('light-layer')).toHaveAttribute('data-ready', '1');
  if (SHOTS) (await p.waitForTimeout(1000), await p.locator('[data-map-image]').locator('..').screenshot({ path: `${SHOTS}/spieler-draussen.png` }));
  await place(4.5, 6.5);
  if (SHOTS) (await p.waitForTimeout(1500), await p.locator('[data-map-image]').locator('..').screenshot({ path: `${SHOTS}/spieler-drinnen.png` }));
  // auf dem Berg sieht man alles ringsum
  await place(14.5, 5.5);
  await expect.poll(async () => (await mine()).arcs?.length).toBe(4);
  await p.context().close();
});
