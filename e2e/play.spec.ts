import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { OUTBOX } from '../playwright.config';
import { ADMIN, call, loggedIn, login, mapImage, openRow, storyWithPlayer, unique } from './helpers';

/** Spielabläufe: Kampf, Karte mit Nebel, Charakterbogen, Einladung, Laden und Reise */

test('Kampf: Schaden über die Karte, Zugwechsel mit Ansage beim Spieler', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Brücke'));
  const pp = await loggedIn(browser, player, password);
  const ch = (await call(pp.request, 'POST', '/api/characters', { name: 'Sam', storyId: story.id })).character;
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Brücke' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/characters`, { characterIds: [ch.id] });
  const e2 = (await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Ork', count: 1, hpMax: 15, ac: 13 })).encounter;
  for (const c of e2.combatants) await call(page.request, 'PATCH', `/api/combat/combatants/${c.id}`, { initiative: c.kind === 'character' ? 5 : 15 });

  // gleich die endgültige Adresse: /combat/… leitet den DM um und klappt eine schon geöffnete Zeile wieder zu
  await page.goto(`/dm/${story.id}/combat/${enc.id}`);
  const ork = await openRow(page, 'Ork');
  await ork.getByPlaceholder('Wert').fill('6');
  await ork.getByRole('button', { name: 'Schaden' }).click();
  await expect(ork.getByRole('meter')).toHaveAttribute('aria-valuenow', '9');

  // erst wenn die Live-Verbindung steht, kommt der Zugwechsel an
  const live = pp.waitForResponse((r) => r.url().endsWith('/api/events'));
  await pp.goto('/characters');
  await live;
  await page.getByRole('button', { name: 'Kampf starten' }).first().click(); // Ork ist dran, Sam als Nächstes
  await expect(pp.getByTestId('turn-alert-next')).toBeVisible();
  await page.getByRole('button', { name: 'Nächster Zug' }).first().click();
  await expect(pp.getByTestId('turn-alert-now')).toContainText('Sam');
  await pp.context().close();
});

test('Karte mit Nebel: Spieler sieht verdeckte Figuren erst nach dem Aufdecken', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Mine'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Mine', imageUrl: url, cols: 15, rows: 10 })).map;
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: true, autoFog: false, fog: '', tokens: [{ id: 'g', x: 0.5, y: 0.5, label: 'Goblin', size: 1 }] });

  const pp = await loggedIn(browser, player, password);
  const seen = async () => (await call<{ maps: { id: string; imageUrl: string; tokens: { label: string }[] }[] }>(pp.request, 'GET', `/api/maps/stories/${story.id}`)).maps.find((m) => m.id === map.id)!;
  const before = await seen();
  expect(before.tokens).toHaveLength(0);
  // Spieler bekommt ein eigenes (vernebeltes) Bild, nie das Original
  expect(before.imageUrl).not.toBe(url);
  expect(before.imageUrl).toMatch(new RegExp(`^/api/maps/${map.id}/image`));
  await pp.goto(`/board/${story.id}?tab=maps`);
  await pp.getByRole('button', { name: /Öffnen: Mine/ }).click();
  await expect(pp.getByText('Goblin')).toHaveCount(0);

  // DM deckt alles auf → Figur erscheint live beim Spieler
  const all = Buffer.from(new Uint8Array(Math.ceil(150 / 8)).fill(255)).toString('base64');
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { fog: all });
  await expect.poll(async () => (await seen()).tokens.map((t) => t.label)).toEqual(['Goblin']);
  await expect(pp.getByText('Goblin').first()).toBeVisible();
  await pp.context().close();
});

test('Charakterbogen: Werte ändern, automatisch speichern, nach Neuladen erhalten', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const ch = (await call(page.request, 'POST', '/api/characters', { name: unique('Frodo') })).character;
  await page.goto(`/characters/${ch.id}`);
  const hp = page.locator('section.sheet-box', { hasText: 'Aktuelle Trefferpunkte' }).locator('input').nth(1);
  await hp.fill('17');
  await hp.blur();
  await expect(page.getByText('Gespeichert').first()).toBeVisible();
  await expect.poll(async () => (await call(page.request, 'GET', `/api/characters/${ch.id}`)).character.data.combat.hpCurrent).toBe(17);
  await page.reload();
  await expect(page.locator('section.sheet-box', { hasText: 'Aktuelle Trefferpunkte' }).locator('input').nth(1)).toHaveValue('17');
});

test('Einladung: Mail-Link öffnen, Passwort setzen, direkt in der Geschichte', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const story = (await call(page.request, 'POST', '/api/stories', { name: unique('Bree') })).story;
  const name = unique('gast');
  const r = await call(page.request, 'POST', '/api/users', { username: name, email: `${name}@example.org`, invite: true, language: 'de', stories: [{ storyId: story.id, role: 'player' }] });
  expect(r.inviteSent).toBe(true);
  const mails = (await readFile(join(OUTBOX, 'mails.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as { to: string; text: string });
  const mail = mails.reverse().find((m) => m.to === `${name}@example.org`)!;
  const link = /(http\S+reset-password\?\S+)/.exec(mail.text)![1];

  const ctx = await browser.newContext();
  const gp = await ctx.newPage();
  await gp.goto(link);
  await gp.getByLabel(/Neues Passwort/).fill('geheim12345');
  await gp.getByLabel('Passwort wiederholen').fill('geheim12345');
  await gp.locator('button[type=submit]').click();
  await gp.waitForURL((u) => !['/reset-password', '/start'].includes(u.pathname));
  await gp.goto(`/board/${story.id}`);
  await expect(gp.getByRole('heading', { name: story.name })).toBeVisible();
  await ctx.close();
});

test('Laden und Reise: Spieler kauft, DM reist einen Tag, Ration wird verbraucht', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Weg'));
  const pp = await loggedIn(browser, player, password);
  const ch = (await call(pp.request, 'POST', '/api/characters', { name: 'Sam', storyId: story.id })).character;
  const full = (await call(pp.request, 'GET', `/api/characters/${ch.id}`)).character;
  await call(pp.request, 'PUT', `/api/characters/${ch.id}`, { data: { ...full.data, coins: { pp: 0, gp: 5, ep: 0, sp: 0, cp: 0 } } });
  const shop = await call(page.request, 'POST', `/api/shops/stories/${story.id}`, { name: 'Krämer', open: true });
  await call(page.request, 'POST', `/api/shops/${shop.id}/items`, { items: [{ name: 'Rationen (1 Tag)', priceCp: 50 }] });

  await pp.goto(`/board/${story.id}?tab=shops`);
  await pp.getByTestId('shop-item').getByRole('button', { name: 'Kaufen' }).click();
  await pp.getByRole('button', { name: 'Jetzt kaufen' }).click();
  await expect.poll(async () => (await call(pp.request, 'GET', `/api/characters/${ch.id}`)).character.data.inventory.map((i: { name: string; qty: number }) => `${i.qty}× ${i.name}`)).toEqual(['1× Rationen (1 Tag)']);

  await page.goto(`/board/${story.id}?tab=travel`);
  await page.getByRole('button', { name: 'Neue Reise' }).click();
  await page.getByLabel('Name').fill('Nach Bree');
  await page.locator('#journey-distance').fill('50');
  await page.locator('#journey-chance').fill('0');
  await page.getByRole('button', { name: 'Reise beginnen' }).click();
  await page.getByRole('button', { name: 'Einen Tag reisen' }).click();
  await expect(page.getByTestId('journey-progress')).toContainText('36 km von 50 km');
  await pp.goto(`/board/${story.id}?tab=travel`);
  await expect(pp.getByTestId('travel-supplies')).toContainText('Sam: 0 Rationen');
  await pp.context().close();
});
