import { expect, test } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

/** Briefe im Editor auf Tisch und Brett legen, als Spieler finden, mitnehmen, wieder öffnen; der DM übergibt einen von einem NPC */
const COLS = 24, ROWS = 17;
const shot = (name: string) => ({ path: `${process.env.SHOTS}/${name}.png` });

test('Briefe und Zettel: auf Tisch und Brett legen, mitnehmen, übergeben, im Inventar wieder öffnen', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Post'));
  const { board } = await call(page.request, 'POST', `/api/quests/stories/${story.id}/boards`, { name: 'Zum tänzelnden Pony' });
  await call(page.request, 'POST', `/api/npcs/stories/${story.id}`, { name: 'Butterblume' });
  await call(page.request, 'POST', `/api/quests/stories/${story.id}`, { title: 'Wölfe im Wald', giver: 'Butterblume', reward: '50 GM', boardId: board.id });

  // DM-Bereich: Zettel schreiben
  await page.goto(`/dm/${story.id}/letters`);
  await page.getByRole('button', { name: 'Neuer Brief oder Zettel' }).click();
  let form = page.getByTestId('letter-form');
  await form.getByRole('radio', { name: 'Zettel' }).check();
  await form.getByLabel('Überschrift').fill('Gesucht: Streicher');
  await form.getByLabel('Text', { exact: true }).fill('**Belohnung: 100 GM**\nZu melden beim Vogt.');
  await form.getByRole('checkbox', { name: /Bleibt hängen/ }).check();
  if (process.env.SHOTS) await page.screenshot(shot('schreiben'));
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('letter-card')).toContainText('bleibt hängen');

  // Editor: Tisch und Brett aufstellen
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('Schenke');
  await page.getByRole('button', { name: 'Leere Karte bauen' }).click();
  const at = async (x: number, y: number) => {
    await page.waitForTimeout(300);
    const b = (await page.getByTestId('builder-stage').boundingBox())!;
    const k = Math.min((b.width - 24) / COLS, (b.height - 24) / ROWS);
    return [b.x + (b.width - COLS * k) / 2 + x * k, b.y + (b.height - ROWS * k) / 2 + y * k] as const;
  };
  const drag = async (a: readonly [number, number], b: readonly [number, number]) => {
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(...b, { steps: 6 });
    await page.mouse.up();
  };
  await drag(await at(2.5, 2.5), await at(16.5, 12.5));
  await page.getByRole('radio', { name: 'Objekte' }).click();
  const place = async (search: string, name: string, x: number, y: number) => {
    await page.getByLabel('Objekte suchen').fill(search);
    await page.getByRole('group', { name: 'Objekte' }).getByRole('button', { name, exact: true }).click();
    await page.mouse.click(...(await at(x, y)));
  };
  await place('stuhl', 'Stuhl', 5.5, 5.5);
  await place('brett', 'Schwarzes Brett', 12.5, 5.5);
  await page.getByTestId('board-panel').getByLabel('Verknüpftes Brett').selectOption({ label: 'Zum tänzelnden Pony' });

  // Brief: neu schreiben und auf den Stuhl legen, Zettel ans Brett hängen
  await page.getByRole('radio', { name: 'Fallen, Notizen, Startplätze' }).click();
  await page.getByRole('radio', { name: 'Brief oder Zettel' }).click();
  await page.mouse.click(...(await at(5.5, 5.5)));
  await page.getByTestId('letter-place').getByRole('button', { name: 'Neuer Brief oder Zettel' }).click();
  form = page.getByTestId('letter-form');
  await form.getByLabel('Überschrift').fill('Gandalfs Brief');
  await form.getByLabel('Absender').fill('Gandalf');
  await form.getByLabel('Text', { exact: true }).fill('Lieber Frodo,\n\nschlechte Nachrichten haben mich erreicht. Verlasse Beutelsend **bald** und geh nach Bruchtal.');
  await form.getByRole('button', { name: 'Speichern und hinlegen' }).click();
  await page.mouse.click(...(await at(12.5, 5.5)));
  await page.getByTestId('letter-place').getByRole('button', { name: /Gesucht: Streicher/ }).click();
  await expect(page.getByTestId('map-letter-mark')).toHaveCount(2);

  // Stuhl verschieben: der Brief kommt mit
  await page.getByRole('radio', { name: 'Objekte' }).click();
  await drag(await at(5.5, 5.5), await at(6.5, 7.5));
  if (process.env.SHOTS) await page.screenshot(shot('editor'));
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('2 Briefe und Zettel');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const maps = async () => (await call<{ maps: StoryMapDto[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const map = await maps();
  const lying = map.letters.find((l) => l.title === 'Gandalfs Brief')!;
  expect([lying.x * COLS, lying.y * ROWS].map((n) => Math.floor(n))).toEqual([6, 7]);

  // Spieler: zu weit weg, dann aus der Nähe lesen und mitnehmen
  const pl = await loggedIn(browser, player, password);
  const { character } = await call(pl.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const stand = (x: number, y: number) => call(page.request, 'PUT', `/api/maps/${map.id}/tokens/v`, { x: x / COLS, y: y / ROWS });
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false, tokens: [{ id: 'v', x: 9.5 / COLS, y: 9.5 / ROWS, label: 'Vaelor', characterId: character.id }] });
  await pl.goto(`/board/${story.id}?tab=maps&map=${map.id}`);
  const mark = pl.getByTestId('map-letter-mark');
  await expect(mark).toHaveCount(1); // der Zettel hängt am Brett
  await expect(mark).toHaveAccessibleName('Brief');
  await mark.click();
  await expect(pl.getByText('höchstens 2 Felder von dem Brief')).toBeVisible();
  await stand(8.5, 8.5);
  await expect(mark.locator('span')).toBeVisible();
  if (process.env.SHOTS) await pl.screenshot(shot('spieler-karte'));
  await mark.click();
  const found = pl.getByTestId('map-letter');
  await expect(found).toContainText('schlechte Nachrichten');
  if (process.env.SHOTS) await pl.screenshot(shot('spieler-brief'));
  await found.getByRole('button', { name: 'Mitnehmen' }).click();
  await expect(pl.getByText('ist jetzt im Inventar von Vaelor')).toBeVisible();
  await expect(mark).toHaveCount(0);
  await expect(page.getByTestId('map-letter-mark')).toHaveCount(1);

  // am Brett: Abschrift nehmen, der Zettel bleibt
  await stand(12.5, 7.5);
  await pl.getByTestId('map-board').click();
  const note = pl.getByTestId('board-letter');
  await expect(note).toContainText('Gesucht: Streicher');
  if (process.env.SHOTS) await pl.screenshot(shot('spieler-brett'));
  await note.getByRole('button', { name: /Lesen/ }).click();
  await found.getByRole('button', { name: 'Abschrift nehmen' }).click();
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: /Lesen/ }).click();
  await expect(found).toContainText('Vaelor hat ihn schon');
  expect((await maps()).letters).toHaveLength(1);

  // DM zeigt das Brett auf dem TV: der Zettel ist dort zu lesen
  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const tv = await (await browser.newContext()).newPage();
  await tv.goto(path);
  await page.getByTestId('map-board').click();
  await expect(tv.getByTestId('tv-letter')).toContainText('Zu melden beim Vogt.');
  await expect(tv.getByTestId('quest-note')).toContainText('Wölfe im Wald');
  if (process.env.SHOTS) await tv.screenshot(shot('tv-brett'));

  // Übergabe durch einen NPC geht beim Spieler sofort auf
  await call(page.request, 'POST', `/api/letters/stories/${story.id}`, { title: 'Warnung', kind: 'note', body: 'Trau dem Wirt nicht!' });
  await page.goto(`/dm/${story.id}/letters`);
  const card = page.getByTestId('letter-card').filter({ hasText: 'Warnung' });
  await card.getByRole('button', { name: 'Übergeben' }).click();
  const give = page.getByTestId('letter-give');
  await give.getByRole('checkbox', { name: 'Vaelor' }).check();
  await give.getByLabel('Überbracht von').fill('Butterblume');
  if (process.env.SHOTS) await page.screenshot(shot('uebergeben'));
  await pl.goto(`/characters/${character.id}?tab=features`);
  await expect(pl.getByRole('button', { name: 'Lesen: Gandalfs Brief' })).toBeVisible();
  await give.getByRole('button', { name: 'Übergeben' }).click();
  const reader = pl.getByTestId('letter-reader');
  await expect(reader).toContainText('Butterblume steckt dir einen Zettel zu.');
  await expect(reader).toContainText('Trau dem Wirt nicht!');
  if (process.env.SHOTS) await pl.screenshot(shot('spieler-uebergabe'));
  await reader.getByRole('button', { name: 'Schließen' }).click();
  await expect(pl.getByRole('button', { name: 'Lesen: Warnung' })).toBeVisible(); // offener Bogen zieht nach
  await expect(card).toContainText('Im Besitz von Vaelor');
  if (process.env.SHOTS) await page.screenshot(shot('dm-bereich'));

  // im Inventar wieder öffnen
  await pl.goto(`/characters/${character.id}?letter=${lying.letterId}`);
  await expect(reader).toContainText('Bruchtal');
  await reader.getByRole('button', { name: 'Schließen' }).click();
  await expect(pl).not.toHaveURL(/letter=/);
  await pl.getByRole('tab', { name: 'Merkmale & Inventar' }).click();
  await pl.getByRole('button', { name: 'Lesen: Gandalfs Brief' }).click();
  await expect(reader).toContainText('schlechte Nachrichten');
  await reader.getByRole('button', { name: 'Schließen' }).click();
  if (process.env.SHOTS) await pl.getByRole('button', { name: 'Lesen: Gandalfs Brief' }).scrollIntoViewIfNeeded(), await pl.screenshot(shot('inventar'));

  // Weiterbauen: der mitgenommene Brief kommt nicht zurück
  await page.goto(`/dm/${story.id}/maps?map=${map.id}`);
  await page.getByRole('button', { name: 'Weiterbauen' }).click();
  await expect(page.getByTestId('map-letter-mark')).toHaveCount(1);
});
