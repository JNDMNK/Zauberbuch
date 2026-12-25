import { devices, expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

const failOnPageErrors = (page: Page) => page.on('pageerror', (e) => expect.soft(e.message, 'Fehler auf der Seite').toBe(''));

test('Navigation: Geschichte überall gleich, Zurück in den Kampf, Suche öffnet den Eintrag', async ({ page, browser }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const [nameA, nameB] = [unique('Nav A '), unique('Nav B ')];
  const { story: a, player, userId, password } = await storyWithPlayer(page, nameA);
  const b = (await call(page.request, 'POST', '/api/stories', { name: nameB, members: [{ userId, role: 'player' }] })).story;
  const p = await loggedIn(browser, player, password);
  failOnPageErrors(p);
  const sheet = (await call(p.request, 'POST', '/api/characters', { name: 'Frodo', storyId: a.id })).character;
  const encA = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: a.id, name: 'Kampf A' })).encounter;
  const encB = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: b.id, name: 'Kampf B' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${encA.id}/characters`, { characterIds: [sheet.id] });
  await call(p.request, 'PUT', '/api/stories/active', { storyId: a.id });

  // Einstieg: eigener Bogen der aktiven Geschichte
  await p.goto('/start');
  await expect(p).toHaveURL(new RegExp(`/characters/${sheet.id}`));

  // Geschichte auf der Infotafel wechseln: Kopfzeile und Kampf ziehen mit
  await p.goto(`/board/${a.id}`);
  await p.locator('main').getByRole('link', { name: nameB }).click();
  await expect(p.locator('header').getByRole('button', { name: nameB })).toBeVisible();
  await p.locator('header').getByRole('link', { name: 'Kampf' }).click();
  await expect(p).toHaveURL(new RegExp(`/combat/${encB.id}`));

  // Bogen aus dem Kampf: „Zurück“ führt in den Kampf, auch nach einem Reiterwechsel
  await p.goto(`/combat/${encA.id}`);
  await p.locator(`main a[href="/characters/${sheet.id}"]`).first().click();
  await p.getByRole('tab', { name: 'Zauber', exact: true }).click();
  await p.getByRole('link', { name: 'Zurück: Kampf' }).click();
  await expect(p).toHaveURL(new RegExp(`/combat/${encA.id}`));

  // Suche: Treffer öffnet Karte und Quest direkt
  const [mapName, questName] = [unique('Hafen '), unique('Botengang ')];
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${a.id}/images`, { image: await mapImage(page) });
  await call(page.request, 'POST', `/api/maps/stories/${a.id}`, { name: mapName, imageUrl: url, cols: 15, rows: 10 });
  const quest = (await call(page.request, 'POST', `/api/quests/stories/${a.id}`, { title: questName })).quest;
  const search = async (text: string) => {
    await page.locator('header').getByRole('button', { name: /Schnellsuche/ }).click();
    await page.getByRole('dialog').locator('input').fill(text);
    await page.getByRole('option', { name: new RegExp(text) }).click();
  };
  await search(mapName);
  await expect(page.getByRole('heading', { name: mapName, level: 2 })).toBeVisible();
  await search(questName);
  await expect(page.locator(`#quest-${quest.id}`)).toBeInViewport();
  await p.context().close();
});

test('Handy: untere Leiste führt Spieler zu Bogen, Kampf, Infotafel und Zaubern', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Leiste '));
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const p = await ctx.newPage();
  failOnPageErrors(p);
  await login(p, player, password);
  await call(p.request, 'PUT', '/api/stories/active', { storyId: story.id });
  await p.goto('/');
  const bar = p.getByTestId('bottom-bar');
  for (const [name, path] of [['Bogen', '/characters'], ['Kampf', '/combat'], ['Infotafel', '/board'], ['Zauber', '/']] as const) {
    await bar.getByRole('link', { name }).click();
    await expect(p).toHaveURL((u) => u.pathname === path || (path !== '/' && u.pathname.startsWith(path)));
  }
  await p.goto(`/board/${story.id}?tab=shops`);
  await expect(p.getByRole('button', { name: 'Gruppe & Läden' })).toContainText('Gruppe');
  await bar.getByRole('button', { name: 'Menü' }).click();
  await expect(p.getByRole('link', { name: 'Wiki' }).last()).toBeVisible();
  await ctx.close();
});

test('DM-Bereich: alles in einer Leiste, Infotafel nur Beiträge und Termine', async ({ page, browser }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Bereich '));
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Ork', count: 1, hpMax: 15, ac: 13 });
  await page.goto(`/board/${story.id}`);
  const tabs = page.getByRole('navigation', { name: 'Infotafel' });
  await expect(tabs.getByRole('button')).toHaveCount(2);
  await page.getByRole('link', { name: 'DM-Bereich' }).click();
  await expect(page.getByTestId('dm-screen')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'DM-Bereich' }).last();
  for (const [name, path] of [['Ablauf', 'plan'], ['Karten', 'maps'], ['NPCs & Fraktionen', 'npcs'], ['Quests', 'quests'], ['Handouts', 'handouts'], ['Reisen', 'travel'], ['Kasse & Beute', 'party'], ['Läden', 'shops'], ['Kampagnenbuch', 'notes'], ['Monster', 'monsters'], ['Termine & Kalender', 'dates']] as const) {
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/dm/${story.id}/${path}$`));
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  await nav.getByRole('link', { name: /^Kampf/ }).click();
  await expect(page).toHaveURL(new RegExp(`/dm/${story.id}/combat/${enc.id}$`));
  await expect(page.getByRole('article', { name: 'Ork' })).toBeVisible();
  // alte Adressen führen in den DM-Bereich
  for (const [from, to] of [[`/combat/${enc.id}`, `combat/${enc.id}`], [`/board/${story.id}?tab=shops`, 'shops'], [`/board/${story.id}?tab=dm`, 'notes'], [`/dm-screen/${story.id}`, '']]) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`/dm/${story.id}/?${to}$`));
  }
  // Spieler: Infotafel mit allen Reitern, kein DM-Bereich
  const p = await loggedIn(browser, player, password);
  await p.goto(`/dm/${story.id}`);
  await expect(p.getByText('Du leitest noch keine Geschichte')).toBeVisible();
  await expect(p.locator('header').getByRole('link', { name: 'DM', exact: true })).toHaveCount(0);
  await p.goto(`/board/${story.id}`);
  await expect(p.getByRole('navigation', { name: 'Infotafel' }).getByRole('button')).toHaveCount(5);
  await p.context().close();
});

test('Neue Geschichte: doppelte Wiki-Namen stören nicht, leere Pflichtlisten werden vor dem Speichern gemeldet', async ({ page }) => {
  failOnPageErrors(page);
  await login(page, ADMIN.username, ADMIN.password);
  const { entry } = await call(page.request, 'POST', '/api/wiki', { kind: 'god', name: 'Thor', data: { pantheon: 'Eigene' } });
  try {
    await page.goto('/admin/stories');
    const name = unique('Doppelt ');
    await page.getByRole('button', { name: 'Neue Geschichte' }).click();
    await page.fill('#story-name', name);
    await expect(page.getByRole('heading', { name: 'Götter (67)' })).toBeVisible();

    // alle Bücher abgewählt: keine Sprache mehr übrig
    const save = page.locator('form button[type=submit]');
    await page.getByLabel('Nur ausgewählte Quellen').check();
    await page.getByLabel(/Spielerhandbuch/).uncheck();
    await expect(page.getByText('Wähle hier noch mindestens einen Eintrag aus: Sprachen')).toBeVisible();
    await expect(save).toBeDisabled();

    await page.getByLabel('Alle Quellen (keine Einschränkung)').check();
    await save.click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  } finally {
    await call(page.request, 'DELETE', `/api/wiki/${entry.id}`);
  }
});
