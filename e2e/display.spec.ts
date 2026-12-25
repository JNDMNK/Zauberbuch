import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Freigegebene Karte ganz im Nebel: Tisch-Anzeige und DM bekommen einen Hinweis statt nur Schwarz */
test('Tisch-Anzeige: Karte ganz im Nebel wird erklärt und lässt sich mit einem Klick aufdecken', async ({ page, browser }) => {
  const shot = (p: typeof page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Tisch'));
  const { character } = await call(page.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id });
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const { map } = await call<{ map: StoryMapDto }>(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Moria', imageUrl: url, cols: 15, rows: 10 });
  // neue Karten starten mit automatischem Nebel; zuerst der Nebel von Hand
  expect(map.autoFog).toBe(true);
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { autoFog: false });
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto(path);

  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  const hint = page.getByTestId('map-dark-hint');
  const dark = tv.getByTestId('display-dark');
  await expect(page.getByTestId('map-image-hi')).toBeVisible();
  // noch nicht freigegeben: kein Hinweis beim Vorbereiten
  await expect(hint).toHaveCount(0);
  await page.getByRole('button', { name: 'Karten-Einstellungen' }).click();
  await page.getByLabel('Für Spieler freigegeben').click();
  await expect(hint).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Zeigen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Auf Tisch-Anzeige' }).or(page.getByRole('button', { name: 'Auf Tisch-Anzeige' })).click();
  await expect(page.getByText('dort aber noch ganz schwarz')).toBeVisible();
  await expect(dark).toBeVisible();
  await shot(page, 'dm-hinweis');
  await shot(tv, 'tv-nebel');

  await page.keyboard.press('Escape');
  await hint.getByRole('button', { name: 'Alles aufdecken' }).click();
  await expect(hint).toHaveCount(0);
  await expect(dark).toHaveCount(0);
  await expect(tv.getByTestId('map-image-hi')).toBeVisible();
  await shot(tv, 'tv-offen');

  // automatischer Nebel ohne Figur, dann mit Figur; derselbe Weg über den Kampf
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { autoFog: true, fog: '' });
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Brücke' });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'combat', id: encounter.id });
  await expect(tv.getByText(/Brücke/)).toBeVisible();
  await expect(dark).toBeVisible();
  await expect(hint).toContainText('Spielercharakters');
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { tokens: [{ id: 'f', x: 2.5 / 15, y: 0.45, label: 'Frodo', characterId: character.id }] });
  await expect(dark).toHaveCount(0);
  await expect(hint).toHaveCount(0);

  // Figur steht, aber der automatische Nebel ist aus: ein Klick schaltet ihn ein
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { autoFog: false, fog: '' });
  await expect(dark).toBeVisible();
  await shot(page, 'dm-figur');
  await hint.getByRole('button', { name: 'Automatischen Nebel einschalten' }).click();
  await expect(dark).toHaveCount(0);
  await expect(hint).toHaveCount(0);

  // Nebel aus
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { tokens: [], autoFog: false, fog: '' });
  await expect(dark).toBeVisible();
  await hint.getByRole('button', { name: 'Nebel ausschalten' }).click();
  await expect(dark).toHaveCount(0);
});
