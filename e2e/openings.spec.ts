import { expect, test, type Page } from '@playwright/test';
import { addRoom, emptyPlan, openings, setEdges, type MapPlan, type StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** breite Türen, Tore und Fenster im Karten-Editor setzen, ändern und am Spieltisch öffnen */
async function grid(page: Page, cols: number, rows: number) {
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await stage.boundingBox())!;
  const k = Math.min((b.width - 24) / cols, (b.height - 24) / rows);
  const at = (x: number, y: number) => [b.x + (b.width - cols * k) / 2 + x * k, b.y + (b.height - rows * k) / 2 + y * k] as const;
  return { tap: (x: number, y: number) => page.mouse.click(...at(x, y)), hover: (x: number, y: number) => page.mouse.move(...at(x, y)) };
}
const plan = (): MapPlan => setEdges(addRoom(emptyPlan(24, 17, 'g'), 5, 4, 14, 9, 's'), ['h14,13', 'h15,13'], 'door');
const mapsOf = async (page: Page, storyId: string) => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${storyId}`)).maps;

test('Breite Öffnungen setzen, zusammenfassen, speichern und als Ganzes öffnen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Tore'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}/built`, { name: 'Festung', plan: plan(), imageUrl: url });
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  const g = await grid(page, 24, 17);
  await page.getByRole('radio', { name: 'Mauer', exact: true }).first().click();
  const width = (n: number) => page.getByRole('radiogroup', { name: 'Breite (Felder)' }).getByRole('radio', { name: String(n), exact: true }).click();
  const kind = (name: string) => page.getByRole('radio', { name, exact: true }).last().click();
  await expect(page.getByRole('radiogroup', { name: 'Breite (Felder)' })).toHaveCount(0);
  await kind('Gittertor');
  await width(4);
  await g.tap(9.5, 13);
  await kind('Fenster');
  await width(3);
  await g.tap(12.5, 4);
  await kind('Tür');
  await width(3);
  await g.tap(5, 8.5);
  // zwei einzelne Türen nebeneinander werden zu einer
  await width(2);
  await g.tap(15.5, 13);
  // am Rand der breiten Tür getippt: abgeschlossen ist sie als Ganzes
  await kind('Abschließen');
  await g.tap(5, 7.3);
  await kind('Fenster');
  await width(5);
  await g.hover(19, 8.5);
  await page.waitForTimeout(300);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/editor.png` });
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('2 Türen');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);

  const saved = async () => (await mapsOf(page, story.id))[0];
  const m = await saved();
  expect(openings(m.plan!).map((o) => `${o.key} ${o.kind} ${o.n}`).sort()).toEqual(['h11,4 window 3', 'h14,13 door 2', 'h8,13 gate 4', 'v5,7 door 3']);
  expect(m.walls.filter((w) => w.kind === 'door').map((w) => [w.id, w.locked]).sort()).toEqual([['plan-h14,13', false], ['plan-h8,13', false], ['plan-v5,7', true]]);
  // am Spieltisch: ein Knopf je Tor, er öffnet es ganz
  await page.getByRole('button', { name: /^Gittertor: / }).click();
  await expect.poll(async () => (await saved()).walls.filter((w) => w.open).map((w) => w.id)).toEqual(['plan-h8,13']);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/karte.png` });
});
