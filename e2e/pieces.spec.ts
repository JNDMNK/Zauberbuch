import { expect, test, type Page } from '@playwright/test';
import type { MapPlan, StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, storyWithPlayer, unique } from './helpers';

/** Karten-Editor: Bereiche kopieren und verschieben, Raumvorlagen, Dungeon auswürfeln */
const COLS = 24, ROWS = 17;
async function grid(page: Page) {
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!;
  const k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
  const at = (x: number, y: number) => [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
  return {
    tap: (x: number, y: number) => page.mouse.click(...at(x, y)),
    drag: async (a: [number, number], z: [number, number]) => {
      await page.mouse.move(...at(...a));
      await page.mouse.down();
      await page.mouse.move(...at(...z), { steps: 6 });
      await page.mouse.up();
    },
  };
}
async function build(page: Page, storyId: string, name: string) {
  await page.goto(`/dm/${storyId}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
}
async function save(page: Page, storyId: string, name: string): Promise<MapPlan> {
  await page.getByRole('button', { name: 'Fertig' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const { maps } = await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${storyId}`);
  return maps.find((m) => m.name === name)!.plan!;
}
const slabs = (p: MapPlan) => [...p.floor].flatMap((f, n) => (f === 's' ? [`${n % p.cols},${Math.floor(n / p.cols)}`] : []));

test('Bereich kopieren, drehen, verschieben, löschen und als Vorlage auf einer anderen Karte einsetzen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Kopie'));
  const label = unique('Wachstube');
  await build(page, story.id, 'Erste');
  const g = await grid(page);
  // Raum 4 × 3 mit Truhe
  await g.drag([1.5, 1.5], [4.5, 3.5]);
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await page.getByRole('button', { name: 'Truhe', exact: true }).click();
  await g.tap(1.5, 1.5);
  await page.getByRole('radio', { name: 'Bereich' }).click();
  await g.drag([1.5, 1.5], [4.5, 3.5]);

  await page.getByRole('button', { name: 'Als Vorlage speichern' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(label);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: label })).toBeVisible();

  // Kopie gedreht nach rechts unten: 3 × 4
  await g.drag([1.5, 1.5], [4.5, 3.5]);
  await page.getByRole('button', { name: 'Kopieren' }).click();
  await page.getByRole('button', { name: 'Drehen' }).click();
  await g.tap(15.5, 10.5);
  await page.getByRole('button', { name: 'Einsetzen', exact: true }).click();
  // Original verschieben: um 5 nach rechts
  await page.getByRole('button', { name: 'Auswahl aufheben' }).click();
  await g.drag([1.5, 1.5], [4.5, 3.5]);
  await g.drag([2.5, 2.5], [7.5, 2.5]);
  let plan = await save(page, story.id, 'Erste');
  expect(slabs(plan).filter((c) => Number(c.split(',')[1]) < 5)).toEqual(['6,1', '7,1', '8,1', '9,1', '6,2', '7,2', '8,2', '9,2', '6,3', '7,3', '8,3', '9,3']);
  expect(slabs(plan)).toHaveLength(24);
  expect(plan.things.map((t) => [t.type, t.rot])).toEqual(expect.arrayContaining([['chest', 0], ['chest', 1]]));
  expect(plan.things.find((t) => t.rot === 0)).toMatchObject({ i: 6, j: 1 });
  expect(Object.keys(plan.edges)).toHaveLength(28);

  // weiterbauen: Kopie löschen, Rückgängig holt sie zurück
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const h = await grid(page);
  await page.getByRole('radio', { name: 'Bereich' }).click();
  await h.drag([12.5, 7.5], [20.5, 15.5]);
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await h.drag([12.5, 7.5], [20.5, 15.5]);
  await page.keyboard.press('Delete');
  plan = await save(page, story.id, 'Erste');
  expect(slabs(plan)).toHaveLength(12);

  // Vorlage auf einer neuen Karte, danach umbenennen und löschen
  await page.getByRole('button', { name: 'Alle Karten' }).click();
  await expect(page.getByRole('button', { name: 'Neue Karte' })).toBeVisible();
  await build(page, story.id, 'Zweite');
  const z = await grid(page);
  await page.getByRole('radio', { name: 'Bereich' }).click();
  await page.getByRole('button', { name: label }).click();
  await z.tap(4.5, 4.5);
  await page.getByRole('button', { name: 'Einsetzen', exact: true }).click();
  await page.getByRole('button', { name: 'Auswahl aufheben' }).click();
  await page.getByRole('button', { name: label }).click();
  await page.getByRole('button', { name: 'Vorlage umbenennen' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(`${label} II`);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Vorlage löschen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByRole('button', { name: `${label} II` })).toHaveCount(0);
  plan = await save(page, story.id, 'Zweite');
  expect([slabs(plan).length, plan.things.length]).toEqual([12, 1]);
});

test('Dungeon auswürfeln und im Editor weiterbauen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Dungeon'));
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Dungeon auswürfeln/ }).click();
  await page.getByRole('radio', { name: 'Gruft' }).click();
  const shot = () => page.getByTestId('dungeon-preview').evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.2));
  const before = await shot();
  await page.getByRole('button', { name: 'Neu würfeln' }).click();
  await expect.poll(shot).not.toBe(before);
  await page.getByRole('button', { name: 'Im Editor öffnen' }).click();
  await expect(page.getByRole('heading', { name: 'Gruft' })).toBeVisible();
  const plan = await save(page, story.id, 'Gruft');
  expect([plan.cols, plan.rows]).toEqual([COLS, ROWS]);
  expect(plan.things.some((t) => t.type === 'stairs')).toBe(true);
});

test('Festung und Gebirge: Vorlagen aus den Gruppen einsetzen, Höhen und Hebel kommen auf der Karte an', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Burg'));
  await build(page, story.id, 'Burg');
  const g = await grid(page);
  await page.getByRole('radio', { name: 'Bereich' }).click();
  for (const [group, name, x, y] of [['Festung', 'Torhaus', 6, 4], ['Gebirge', 'Hügel', 18, 12]] as const) {
    await page.getByRole('radio', { name: group, exact: true }).click();
    await page.getByRole('button', { name, exact: true }).click();
    await g.tap(x, y);
    await page.getByRole('button', { name: 'Einsetzen', exact: true }).click();
    await page.getByRole('button', { name: 'Auswahl aufheben' }).click();
  }
  const plan = await save(page, story.id, 'Burg');
  expect(plan.things.find((t) => t.type === 'lever')?.lever?.targets).toHaveLength(4);
  expect(Object.values(plan.edges).filter((k) => k === 'gate')).toHaveLength(4);
  expect(plan.heights).toContain('2');
  expect(Object.values(plan.ramps).sort()).toEqual(['climb', 'ramp', 'ramp', 'ramp']);
});
