import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Wetter und Musik aus den Karten-Einstellungen wirken im laufenden Kampf sofort auf der Tisch-Anzeige */
test('Kampf: Wetter und Musik der Karte wirken sofort auf der Tisch-Anzeige', async ({ page, browser }) => {
  const shot = (p: typeof page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Wetter'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Moria', imageUrl: url, cols: 15, rows: 10 });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false });
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Brücke' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  const up = await page.request.post(`/api/sounds/stories/${story.id}?name=Trommeln`, { headers: { 'X-Requested-With': 'zauberbuch', 'Content-Type': 'audio/mpeg' }, data: Buffer.alloc(4000, 7) });
  expect(up.ok()).toBeTruthy();
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);
  const ambience = async () => (await call(page.request, 'GET', `/api/display/stories/${story.id}`)).ambience;

  await page.goto(`/combat/${encounter.id}`);
  await page.getByRole('button', { name: 'Karten-Einstellungen' }).click();
  const status = page.getByTestId('map-ambience-status');
  await expect(status).toContainText('zeigt diese Karte gerade nicht');
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'combat', id: encounter.id });
  await expect(status).toContainText('wirken sofort');

  await page.getByTestId('map-weather').selectOption('fog');
  await expect(tv.locator('[data-weather="fog"]')).toBeVisible();
  await page.getByTestId('map-sound').selectOption({ label: '♪ Trommeln' });
  await expect.poll(async () => (await ambience()).playing).toBe(true);
  await expect(status).toContainText('wirken sofort');
  await shot(page, 'kampf-sofort');
  await shot(tv, 'tv-wetter');

  // im Dialog der Tisch-Anzeige umgestellt: die Karte weist darauf hin
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/ambience`, { weather: 'none', playing: false });
  await expect(status).toContainText('läuft gerade: Klar, ohne Musik');
  await shot(page, 'kampf-abweichend');
  await status.getByRole('button').click();
  await expect(tv.locator('[data-weather="fog"]')).toBeVisible();
  expect((await ambience()).playing).toBe(true);
});
