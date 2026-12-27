import { expect, test, type Page } from '@playwright/test';
import type { MapPlan, StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, find, login, storyWithPlayer, tool, unique } from './helpers';

/** Karten-Editor: Wildnis und Dorf auswürfeln, Bäume und Felsen verstreuen */
async function start(page: Page, story: string) {
  await page.goto(`/dm/${story}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
}
async function save(page: Page, storyId: string, name: string): Promise<StoryMapDto & { plan: MapPlan }> {
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const { maps } = await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${storyId}`);
  return maps.find((m) => m.name === name)! as StoryMapDto & { plan: MapPlan };
}

test('Wildnis und Dorf auswürfeln und speichern', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Wildnis'));
  await start(page, story.id);
  await page.getByRole('button', { name: /Karte auswürfeln/ }).click();
  await page.getByRole('radio', { name: 'Wildnis' }).click();
  await page.getByRole('radio', { name: 'Gebirge' }).click();
  await page.getByLabel('Fluss').check();
  await page.getByRole('radio', { name: 'Dicht' }).click();
  await page.getByRole('button', { name: 'Neu würfeln' }).click();
  await page.getByRole('button', { name: 'Im Editor öffnen' }).click();
  await expect(page.getByRole('heading', { name: 'Gebirge' })).toBeVisible();
  const wild = await save(page, story.id, 'Gebirge');
  expect(wild.plan.floor).toContain('o');
  expect(wild.plan.heights).toMatch(/[1-4]/);
  expect(wild.plan.things.some((t) => t.type === 'pine')).toBe(true);

  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Karte auswürfeln/ }).click();
  await page.getByRole('radio', { name: 'Dorf' }).click();
  await page.getByRole('radio', { name: 'Schneedorf' }).click();
  await page.getByLabel('Palisade mit Toren').check();
  await page.getByLabel('Name').fill('Winterheim');
  await page.getByRole('button', { name: 'Im Editor öffnen' }).click();
  const village = await save(page, story.id, 'Winterheim');
  expect(Object.values(village.plan.edges)).toContain('gate');
  // der Platz im Palisadenring bleibt unter freiem Himmel
  expect(village.skies).toHaveLength(1);
});

test('Streupinsel: verstreuen, rückgängig, entfernen, Hinweis auf Dielen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Streuen'));
  await start(page, story.id);
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Lichtung');
  await page.getByRole('radio', { name: 'Gras', exact: true }).click();
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const box = (await page.getByTestId('builder-stage').boundingBox())!, k = Math.min((box.width - 24) / 24, (box.height - 24) / 17);
  const at = (x: number, y: number) => [box.x + (box.width - 24 * k) / 2 + x * k, box.y + (box.height - 17 * k) / 2 + y * k] as const;
  const stroke = async (a: [number, number], b: [number, number]) => {
    await page.mouse.move(...at(...a));
    await page.mouse.down();
    await page.mouse.move(...at(...b), { steps: 8 });
    await page.mouse.up();
  };
  // Haus mit Dielen in der Mitte
  await find(page, 'Holz', 'Holz');
  await tool(page, 'Raum');
  await stroke([9.5, 6.5], [14.5, 10.5]);
  await find(page, 'verstreuen', 'Bäume und Felsen verstreuen');
  await page.getByRole('radio', { name: 'Dicht' }).click();
  await stroke([11.5, 8.5], [12.5, 8.5]);
  await expect(page.getByText('Hier wächst nichts.')).toBeVisible();
  await page.getByRole('radio', { name: '9 × 9' }).click();
  await stroke([4, 3], [20, 3]);
  await stroke([4, 14], [20, 14]);
  let map = await save(page, story.id, 'Lichtung');
  expect(map.plan.things.length).toBeGreaterThan(12);
  expect(map.plan.things.every((t) => ['tree', 'willow', 'bush', 'fern', 'rock', 'boulder', 'pebbles'].includes(t.type))).toBe(true);

  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await tool(page, 'Verstreuen');
  await page.getByRole('radio', { name: 'Entfernen' }).click();
  await page.getByRole('radio', { name: '9 × 9' }).click();
  await page.waitForTimeout(300);
  await stroke([2, 14], [22, 14]);
  const before = map.plan.things.length;
  map = await save(page, story.id, 'Lichtung');
  expect(map.plan.things.length).toBeLessThan(before);
  expect(map.plan.things.every((t) => t.j < 10)).toBe(true);
});
