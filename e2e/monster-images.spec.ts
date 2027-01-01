import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Bilder für Monster und NPCs: in der Datenbank hinterlegen, auf Karte, Kampfliste und Fernseher sehen */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
/** gemaltes Gesicht als PNG */
const facePng = (page: Page, skin: string, eye: string) =>
  page.evaluate(([skin, eye]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 300;
    const g = c.getContext('2d')!;
    const disc = (x: number, y: number, r: number, f: string) => ((g.fillStyle = f), g.beginPath(), g.arc(x, y, r, 0, 7), g.fill());
    g.fillStyle = '#2b2118';
    g.fillRect(0, 0, 300, 300);
    disc(150, 160, 105, skin);
    for (const x of [110, 190]) (disc(x, 140, 20, '#fff'), disc(x, 142, 10, eye));
    g.fillStyle = '#3a0d0d';
    g.fillRect(100, 205, 100, 16);
    return c.toDataURL('image/png');
  }, [skin, eye]);
const loaded = (page: Page, sel: string) => expect.poll(() => page.locator(sel).first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

test('Bild hinterlegen, Figur und Kampfliste zeigen es, auch am Fernseher', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Bilder'));
  const ork = unique('Ork');
  const png = async (skin: string, eye: string) => Buffer.from((await facePng(page, skin, eye)).split(',')[1], 'base64');

  await page.goto(`/dm/${story.id}/monsters`);
  await page.getByRole('button', { name: 'Neues Monster' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Name', { exact: true }).fill(ork);
  await form.locator('#b-hp').fill('15');
  await form.locator('input[type=file]').setInputFiles({ name: 'ork.png', mimeType: 'image/png', buffer: await png('#5d8a3a', '#c00') });
  await expect(form.getByTestId('monster-image')).toBeVisible();
  await shot(page, 'formular');
  await form.getByRole('button', { name: 'Speichern' }).click();
  const card = page.getByRole('listitem').filter({ hasText: ork });
  await expect(card.getByTestId('face')).toBeVisible();

  const upload = async (image: string) => (await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image })).url as string;
  await call(page.request, 'POST', `/api/npcs/stories/${story.id}`, { name: 'Gerstenmann', attitude: 'friendly', imageUrl: await upload(await facePng(page, '#e0b08a', '#246')) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Lichtung', imageUrl: await upload(await mapImage(page)), cols: 15, rows: 10 })).map;
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false });
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Lichtung' })).encounter;
  await call(page.request, 'PATCH', `/api/combat/encounters/${enc.id}`, { mapId: map.id });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Räuber', hpMax: 9, initiative: 3 });

  // Monster aus der Datenbank, Verbündeter mit dem Bild des NPCs
  await page.goto(`/dm/${story.id}/combat/${enc.id}`);
  const add = async (item: RegExp) => {
    await page.getByRole('button', { name: 'Hinzufügen' }).first().click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await add(/Monster hinzufügen/);
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(ork) }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await add(/Verbündeten/);
  await page.getByLabel('NPC aus dem Verzeichnis').selectOption({ label: 'Gerstenmann' });
  await expect(page.locator('#m-name')).toHaveValue('Gerstenmann');
  await page.locator('#m-hp').fill('12');
  await shot(page, 'verbuendeter');
  await page.getByRole('dialog').getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  for (const name of [ork, 'Gerstenmann']) {
    await expect(page.getByRole('article', { name, exact: true }).getByTestId('face')).toBeVisible();
    await expect(page.getByRole('button', { name: `Figur: ${name}` }).locator('img')).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Figur: Räuber' }).locator('img')).toHaveCount(0);
  await loaded(page, `button[aria-label="Figur: ${ork}"] img`);
  await shot(page, 'kampf');

  // Spieler und Fernseher
  const p = await loggedIn(browser, player, password);
  await p.goto(`/combat/${enc.id}`);
  await expect(p.getByRole('article', { name: ork, exact: true }).getByTestId('face')).toBeVisible();
  await loaded(p, `article[aria-label="${ork}"] img`);
  await shot(p, 'spieler');
  const path = (await call(page.request, 'POST', `/api/display/stories/${story.id}/token`)).path;
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/state`, { kind: 'combat', id: enc.id });
  const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  await tv.goto(path);
  await expect(tv.getByTestId('face')).toHaveCount(2);
  await loaded(tv, '[data-testid=face]');
  await shot(tv, 'tv');

  // freie Figur auf der Karte: NPC auswählen
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: /Lichtung/ }).first().click();
  const orkToken = page.getByRole('button', { name: `Figur: ${ork}` });
  await expect(orkToken).toBeVisible();
  await page.keyboard.press('f');
  // ein freies Feld links neben der Figur des Orks
  const b = (await orkToken.boundingBox())!;
  await page.mouse.click(b.x - 3.5 * b.width, b.y + b.height / 2);
  await page.getByLabel('Wer ist das?').selectOption({ label: 'Gerstenmann' });
  await shot(page, 'figur');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Figur: Gerstenmann' }).locator('img')).toHaveCount(2);
});
