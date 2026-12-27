import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Bild für die Sichtkontrolle, nur wenn SHOTS gesetzt ist */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const failOnPageErrors = (page: Page) => page.on('pageerror', (e) => expect.soft(e.message, 'Fehler auf der Seite').toBe(''));

async function newMap(page: Page, storyId: string, name: string) {
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${storyId}/images`, { image: await mapImage(page) });
  return (await call(page.request, 'POST', `/api/maps/stories/${storyId}`, { name, imageUrl: url, cols: 15, rows: 10 })).map;
}

test('Sichtlinie: Mauer zwischen zwei Figuren', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Sicht '));
  const map = await newMap(page, story.id, 'Halle');
  await call(page.request, 'PUT', `/api/maps/${map.id}`, {
    fogEnabled: false,
    tokens: [{ id: 'a', x: 0.1, y: 0.45, label: 'Frodo', size: 1 }, { id: 'b', x: 0.7, y: 0.45, label: 'Ork', size: 1 }, { id: 'c', x: 0.1, y: 0.85, label: 'Sam', size: 1 }],
    walls: [{ id: 'w', x1: 0.4, y1: 0.2, x2: 0.4, y2: 0.7, kind: 'wall' }],
  });
  await page.goto(`/board/${story.id}?tab=maps`);
  await page.getByRole('button', { name: /Halle/ }).first().click();
  await expect(page.getByLabel('Figur: Frodo')).toBeVisible();
  await page.keyboard.press('s');
  await page.getByLabel('Figur: Frodo').click();
  await page.getByLabel('Figur: Ork').click();
  await expect(page.getByTestId('sight-result')).toContainText('keine Sichtlinie');
  await shot(page, '2-sichtlinie');
});

test('Kampf: Schaden mit einem Klick rückgängig machen', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Undo '));
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Orks' })).encounter;
  const full = (await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Ork', count: 1, hpMax: 15, ac: 13 })).encounter;
  const ork = full.combatants[0].id;
  const hp = async () => (await call(page.request, 'GET', `/api/combat/encounters/${enc.id}`)).encounter.combatants[0].hpCurrent;
  await call(page.request, 'POST', `/api/combat/combatants/${ork}/hp`, { delta: -9 });
  expect(await hp()).toBe(6);
  await page.goto(`/combat/${enc.id}`);
  await expect(page.getByTestId('undo')).toBeVisible();
  await shot(page, '3-rueckgaengig');
  await page.getByTestId('undo').click();
  await expect.poll(hp).toBe(15);
});

test('Meilensteine: DM stellt um, gibt allen eine Stufe, beim Spieler öffnet sich der Aufstieg', async ({ page, browser }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const name = unique('Stufen ');
  const { story, player, password } = await storyWithPlayer(page, name);
  const p = await loggedIn(browser, player, password);
  failOnPageErrors(p);
  const c = (await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: story.id })).character;
  // Standard: EP, kein Knopf
  await page.goto(`/dm/${story.id}`);
  await expect(page.getByTestId('dm-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stufe geben' })).toHaveCount(0);
  await page.goto('/admin/stories');
  await page.locator('li', { hasText: name }).getByRole('button', { name: /bearbeiten/i }).first().click();
  await expect(page.getByRole('radio', { name: /Erfahrungspunkte/ })).toBeChecked();
  await page.getByRole('radio', { name: /Meilensteine/ }).check();
  await page.getByRole('radio', { name: /Meilensteine/ }).scrollIntoViewIfNeeded();
  await shot(page, '5-einstellung');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect.poll(async () => (await call(page.request, 'GET', `/api/characters/${c.id}`)).character.advancement).toBe('milestone');
  // Spieler ist auf einer anderen Seite: Hinweis erscheint überall
  await p.goto('/characters');
  await expect(p.getByText('Frodo').first()).toBeVisible();
  await page.goto(`/dm/${story.id}`);
  await page.getByRole('button', { name: 'Stufe geben' }).click();
  await expect(page.getByTestId('party-levels')).toContainText('Stufe 1 → 2');
  await shot(page, '5-stufe-geben');
  await page.getByRole('button', { name: 'Allen eine Stufe geben' }).click();
  await expect(p.getByText('steigt auf Stufe 2 auf')).toBeVisible();
  await shot(p, '5-spieler');
  await p.getByRole('link', { name: 'Jetzt aufsteigen' }).click();
  await expect(p.getByRole('dialog')).toContainText('Meilenstein-Aufstieg vom DM freigegeben');
  await expect(p).toHaveURL(new RegExp(`/characters/${c.id}$`));
  await shot(p, '5-aufstieg');
  await p.keyboard.press('Escape');
  // im offenen Bogen öffnet sich der nächste Aufstieg von allein
  await expect(p.getByRole('dialog')).toHaveCount(0);
  await call(page.request, 'POST', `/api/stories/${story.id}/level-up`, { action: 'grant' });
  await expect(p.getByRole('dialog')).toBeVisible();
  await p.context().close();
});

test('Monster-Baukasten: Richtwerte, Angriff und errechneter HG', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const name = unique('Bestien ');
  const { story } = await storyWithPlayer(page, name);
  await call(page.request, 'PUT', '/api/stories/active', { storyId: story.id });
  await page.goto('/combat/bestiary');
  await page.getByRole('button', { name: 'Neues Monster' }).click();
  const monster = unique('Sumpftroll ');
  await page.locator('#b-name').fill(monster);
  const builder = page.getByTestId('monster-builder');
  await builder.getByRole('button', { name: /Baukasten/ }).click();
  await builder.getByLabel('Ziel-HG').selectOption('5');
  await builder.getByRole('button', { name: 'Richtwerte übernehmen' }).click();
  await expect(page.locator('#b-ac')).toHaveValue('14');
  await expect(page.locator('#st-cr')).toHaveValue('5');
  await builder.getByLabel('Name').fill('Klauen');
  await builder.getByRole('button', { name: 'Zu den Aktionen' }).click();
  await builder.getByRole('button', { name: /Regeneration/ }).click();
  await expect(builder.getByTestId('builder-cr')).toContainText(/ca\. HG [4-7]/);
  await shot(page, '6-baukasten');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await page.getByRole('button', { name: `Als Vorlage kopieren: ${monster}` }).click();
  await expect(page.locator('#b-name')).toHaveValue(`${monster} (Kopie)`);
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByRole('heading', { name: `${monster} (Kopie)` })).toBeVisible();
  await expect(page.getByRole('heading', { name: monster, exact: true })).toBeVisible();
  await call(page.request, 'PUT', '/api/stories/active', { storyId: null });
});

test('Werteblock einfügen: Text füllt das Monster-Formular', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Einfügen '));
  await call(page.request, 'PUT', '/api/stories/active', { storyId: story.id });
  await page.goto('/combat/bestiary');
  await page.getByRole('button', { name: 'Neues Monster' }).click();
  const paste = page.getByTestId('statblock-paste');
  await paste.getByRole('button', { name: /Werteblock einfügen/ }).click();
  const box = page.locator('#b-paste');
  await box.fill('Nur eine Notiz über Wölfe');
  await expect(paste).toContainText('kein Werteblock zu erkennen');
  await expect(paste.getByRole('button', { name: 'Formular ausfüllen' })).toBeDisabled();
  const monster = unique('Höhlenwicht ');
  await box.fill(
    `Seite 12\n${monster}\nKleiner Humanoide (Goblinoide), neutral böse\nRüstungsklasse 15 (Lederrüstung, Schild)\nTrefferpunkte 7 (2W6)\nBewegungsrate 9 m\nSTR GES KON INT WEI CHA\n8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)\nFertigkeiten Heimlichkeit +6\nHerausforderungsgrad 1/4 (50 EP)\nFlink. Der Wicht kann sich als Bonus-\naktion zurückziehen.\nAKTIONEN\nKrummsäbel. Nahkampfwaffenangriff: +4 auf Treffer, Reichweite 1,5 m, ein\nZiel. Treffer: 5 (1W6 + 2) Hiebschaden.`,
  );
  await expect(page.getByTestId('statblock-paste-result')).toContainText('Seite 12');
  await shot(page, '6-einfuegen');
  await paste.getByRole('button', { name: 'Formular ausfüllen' }).click();
  await expect(paste).toContainText('Das Formular ist ausgefüllt');
  await expect(page.locator('#b-name')).toHaveValue(monster);
  await expect(page.locator('#b-ac')).toHaveValue('15');
  await expect(page.locator('#b-hp')).toHaveValue('7');
  await expect(page.locator('#st-size')).toHaveValue('small');
  await expect(page.locator('#st-ab-dex')).toHaveValue('14');
  await expect(page.locator('#st-cr')).toHaveValue('1/4');
  await shot(page, '6-ausgefuellt');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await page.getByRole('button', { name: monster, exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('+4 auf Treffer, Reichweite 1,5 m, ein Ziel. Treffer: 5 (1W6 + 2) Hiebschaden.');
  await shot(page, '6-werteblock');
  await call(page.request, 'PUT', '/api/stories/active', { storyId: null });
});

test('Vorbereitungs-Check und Papierkorb: gelöschte Karte fällt auf und kommt zurück', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const name = unique('Abend ');
  const { story } = await storyWithPlayer(page, name);
  const mapName = unique('Taverne ');
  const map = await newMap(page, story.id, mapName);
  await call(page.request, 'POST', `/api/story-tools/stories/${story.id}/plans`, { title: 'Abend 1', steps: [{ id: 'a', kind: 'map', refId: map.id }, { id: 'b', kind: 'combat' }] });
  await call(page.request, 'DELETE', `/api/maps/${map.id}`);
  await page.goto(`/board/${story.id}?tab=plan`);
  const check = page.getByTestId('prep-check');
  await expect(check).toContainText('2 Punkte fehlen');
  await check.getByRole('button').click();
  await expect(check).toContainText('Schritt 1 (Karte): der ausgewählte Eintrag wurde gelöscht.');
  await shot(page, '7-check');
  await page.goto('/trash');
  const row = page.getByTestId('trash-list').locator('li', { hasText: mapName });
  await expect(row).toContainText('Gelöscht von admin');
  await shot(page, '8-papierkorb');
  await row.getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect(row).toHaveCount(0);
  await page.goto(`/board/${story.id}?tab=plan`);
  await expect(check).toContainText('1 Punkt fehlt');
  // ganze Geschichte löschen und zurückholen
  await call(page.request, 'DELETE', `/api/stories/${story.id}`);
  await page.goto('/trash');
  await page.getByTestId('trash-list').locator('li', { hasText: name }).getByRole('button', { name: 'Wiederherstellen' }).click();
  await expect.poll(async () => (await call<{ maps: unknown[] }>(page.request, 'GET', `/api/maps/stories/${story.id}`).catch(() => ({ maps: [] }))).maps.length).toBe(1);
});
