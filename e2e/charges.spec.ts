import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

const shot = async (p: Page, name: string) => void (process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

/** Ladungen im Bogen abstreichen und bei der Rast zurückbekommen, Heiltränke trinken */
test('Zauberstab zählt Ladungen, Heiltrank wird getrunken', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Tränke'));
  const p = await loggedIn(browser, player, password);
  const ch = (await call(p.request, 'POST', '/api/characters', { name: 'Mira', storyId: story.id })).character;
  await call(p.request, 'PUT', `/api/characters/${ch.id}`, {
    data: { ...ch.data, combat: { ...ch.data.combat, hpMax: 60, hpCurrent: 5 }, inventory: [{ name: 'Heiltrank · 2W4 + 2 Heilung', qty: 2 }, { name: 'Seil', qty: 1 }] },
  });
  const data = async () => (await call(p.request, 'GET', `/api/characters/${ch.id}`)).character.data;
  const wand = unique('Stab des Feuers ');
  const brew = unique('Trank der Götter ');

  // DM legt den Zauberstab an
  await page.goto(`/admin/items?story=${story.id}`);
  await page.getByRole('button', { name: 'Neuer Gegenstand' }).click();
  const form = page.getByRole('dialog');
  await form.locator('#item-name').fill(wand);
  await form.getByLabel('Ladungen', { exact: true }).fill('7');
  await form.getByLabel('Wie viele').fill('viele');
  await expect(form.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  await form.getByLabel('Wie viele').fill('1W6+1');
  await form.getByRole('checkbox', { name: /Mira/ }).check();
  await form.getByLabel('Ladungen', { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, 'dm-anlegen');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('7 Ladungen')).toBeVisible();
  await call(page.request, 'POST', '/api/items', { name: brew, healDice: '8W4+8', storyId: story.id, holderIds: [ch.id] });

  // Spieler streicht zwei Ladungen ab
  await p.goto(`/characters/${ch.id}?tab=items`);
  await p.getByRole('group', { name: `${wand}: 7/7` }).getByRole('button').nth(5).click();
  await expect(p.getByText('Ladungen: 5/7')).toBeVisible();
  await p.getByRole('group', { name: `${wand}: 5/7` }).getByRole('button').nth(0).click();
  await expect(p.getByText('Ladungen: 0/7')).toBeVisible();
  await expect.poll(async () => (await data()).itemCharges[0]?.used).toBe(7);
  await shot(p, 'ladungen');

  // magischer Heiltrank: heilt 16 bis 40 und verschwindet
  await p.getByRole('button', { name: `Trinken: ${brew}` }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Trinken', exact: true }).click();
  await expect(p.getByText(/^\+\d+ Trefferpunkte, jetzt \d+\/60$/)).toBeVisible();
  await p.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click();
  await expect(p.getByRole('button', { name: brew })).toHaveCount(0);
  await expect.poll(async () => (await data()).combat.hpCurrent).toBeGreaterThanOrEqual(21);
  const before = (await data()).combat.hpCurrent;

  // Heiltrank im Inventar: erst einer weniger, dann ist die Zeile weg
  await p.goto(`/characters/${ch.id}?tab=features`);
  await expect(p.getByRole('button', { name: /^Trinken/ })).toHaveCount(1);
  for (const left of [1, 0]) {
    await p.getByRole('button', { name: 'Trinken: Heiltrank' }).click();
    if (left) await shot(p, 'trinken');
    await p.getByRole('dialog').getByRole('button', { name: 'Trinken', exact: true }).click();
    await expect(p.getByText(/^\+\d+ Trefferpunkte/)).toBeVisible();
    if (left) await shot(p, 'getrunken');
    await p.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click();
    await expect.poll(async () => (await data()).inventory.map((i: { name: string; qty: number }) => i.qty)).toEqual(left ? [1, 1] : [1]);
  }
  expect((await data()).combat.hpCurrent).toBeGreaterThanOrEqual(Math.min(60, before + 8));

  // lange Rast: 2 bis 7 Ladungen zurück
  await p.goto(`/characters/${ch.id}`);
  await p.getByRole('button', { name: 'Lange Rast', exact: true }).click();
  await expect(p.getByRole('dialog')).toContainText(`Ladungen zurück: ${wand} (1W6 + 1)`);
  await shot(p, 'rast');
  await p.getByRole('button', { name: 'Rast beenden' }).click();
  await expect(p.getByText(new RegExp(`Ladungen: ${wand} \\+[2-7]`))).toBeVisible();
  await expect.poll(async () => (await data()).itemCharges[0]?.used ?? 0).toBeLessThanOrEqual(5);

  // am Handy passt die Inventarzeile mit Knopf ins Bild
  await call(p.request, 'PUT', `/api/characters/${ch.id}`, { data: { ...(await data()), inventory: [{ name: 'Heiltrank · 2W4 + 2 Heilung', qty: 2 }] } });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`/characters/${ch.id}?tab=features`);
  await p.getByRole('button', { name: 'Trinken: Heiltrank' }).scrollIntoViewIfNeeded();
  await shot(p, 'handy');
  expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
