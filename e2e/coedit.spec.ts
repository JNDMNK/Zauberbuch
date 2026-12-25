import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, storyWithPlayer, unique } from './helpers';

/** Besitzer und Mitbearbeiter haben denselben Bogen offen: Änderungen erscheinen live und gehen nicht verloren */
async function open(browser: Browser) {
  const admin = await loggedIn(browser, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(admin, unique('Duo'));
  const helper = unique('helfer');
  const helperUser = (await call(admin.request, 'POST', '/api/users', { username: helper, password })).user;
  const a = await loggedIn(browser, player, password);
  const { character } = await call(a.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });
  const data = { ...character.data, combat: { ...character.data.combat, hpMax: 30, hpCurrent: 30 }, inventory: [{ name: 'Seil', qty: 1, weight: 10, ref: null }] };
  await call(a.request, 'PUT', `/api/characters/${character.id}`, { data });
  await call(a.request, 'PUT', `/api/characters/${character.id}/settings`, { storyId: story.id, editorIds: [helperUser.id] });
  const b = await loggedIn(browser, helper, password);
  const goto = async (tab = '') => {
    for (const p of [a, b]) {
      await p.goto(`/characters/${character.id}${tab}`);
      await expect(p.getByLabel('Charaktername')).toHaveValue('Vaelor');
    }
    await a.waitForTimeout(500); // Live-Verbindung steht
  };
  const stored = async () => (await call(a.request, 'GET', `/api/characters/${character.id}`)).character.data;
  return { admin, a, b, story, id: character.id as string, goto, stored };
}
const saved = (p: Page) => expect(p.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
const boxed = (p: Page, label: string): Locator => p.locator('section.sheet-box', { has: p.getByRole('heading', { name: label, exact: true }) }).locator('input').last();

test('Mitbearbeiten: Änderungen erscheinen beim anderen ohne Neuladen, in beide Richtungen', async ({ browser }) => {
  const { a, b, goto } = await open(browser);
  await goto();
  await boxed(a, 'Bewegungsrate').fill('9 m');
  await expect(boxed(b, 'Bewegungsrate')).toHaveValue('9 m');
  await boxed(b, 'Rüstungsklasse').fill('17');
  await expect(boxed(a, 'Rüstungsklasse')).toHaveValue('17');
});

test('Mitbearbeiten: gleichzeitige Änderungen an verschiedenen Feldern bleiben beide erhalten', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto();
  await Promise.all([
    a.getByLabel('Ideale').fill('Freiheit').then(() => boxed(a, 'Aktuelle Trefferpunkte').fill('22')),
    b.getByLabel('Makel').fill('Neugier').then(() => boxed(b, 'Rüstungsklasse').fill('15')),
  ]);
  const values = async () => {
    const s = await stored();
    return { ideals: s.personality.ideals, flaws: s.personality.flaws, hp: s.combat.hpCurrent, ac: s.combat.ac };
  };
  await expect.poll(values).toEqual({ ideals: 'Freiheit', flaws: 'Neugier', hp: 22, ac: '15' });
  for (const p of [a, b]) {
    await expect(p.getByLabel('Ideale')).toHaveValue('Freiheit');
    await expect(p.getByLabel('Makel')).toHaveValue('Neugier');
  }
  // und es bleibt dabei
  await a.waitForTimeout(1500);
  expect(await values()).toEqual({ ideals: 'Freiheit', flaws: 'Neugier', hp: 22, ac: '15' });
});

test('Mitbearbeiten: das eigene Speichern kommt dran, während der andere laufend ändert', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto();
  let run = true;
  const other = (async () => {
    // alle 0,3 s ein anderer Stand vom Server
    for (let i = 0; run; i++) {
      const old = await stored();
      await call(b.request, 'PUT', `/api/characters/${await a.evaluate(() => location.pathname.split('/').pop())}`, { data: { symbolName: `Zeichen ${i}` }, base: { symbolName: old.symbolName } });
      await b.waitForTimeout(300);
    }
  })();
  await a.getByLabel('Ideale').fill('Freiheit');
  await expect.poll(async () => (await stored()).personality.ideals, { timeout: 4000 }).toBe('Freiheit');
  run = false;
  await other;
});

test('Mitbearbeiten: nacheinander gespeichert überschreibt der zweite nicht den ersten', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto();
  await a.getByLabel('Ideale').fill('Freiheit');
  await saved(a);
  await a.waitForTimeout(1500);
  await b.getByLabel('Makel').fill('Neugier');
  await b.waitForTimeout(1500);
  expect((await stored()).personality).toMatchObject({ ideals: 'Freiheit', flaws: 'Neugier' });
});

test('Mitbearbeiten: beide tragen gleichzeitig einen Gegenstand ein, das Inventar behält alle', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto('?tab=features');
  const add = async (p: Page, name: string) => {
    const box = p.locator('table.sheet-table:visible').first();
    await p.getByRole('button', { name: 'Gegenstand hinzufügen' }).first().click();
    await box.locator('tbody tr').last().locator('input').first().fill(name);
  };
  await Promise.all([add(a, 'Glücksstein'), add(b, 'Drachenzahn')]);
  await a.waitForTimeout(3000);
  expect((await stored()).inventory.map((i: { name: string }) => i.name).sort()).toEqual(['Drachenzahn', 'Glücksstein', 'Seil']);
});

test('Mitbearbeiten: beim Tippen bleibt man in der eigenen Zeile und an der eigenen Stelle', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto('?tab=features');
  const names = (p: Page) => p.locator('table.sheet-table:visible').first().getByLabel('Gegenstand / Ausrüstung');
  await b.getByRole('button', { name: 'Gegenstand hinzufügen' }).first().click();
  await names(b).last().pressSequentially('Lat');
  await saved(b);
  // der andere löscht die Zeile darüber und legt eine neue an, während hier weitergetippt wird
  await expect(names(a)).toHaveCount(2);
  await a.getByRole('button', { name: 'Entfernen: Seil' }).click();
  await expect(names(b)).toHaveCount(1);
  await b.keyboard.type('erne', { delay: 60 });
  await expect(names(a).first()).toHaveValue('Laterne');
  expect((await stored()).inventory.map((i: { name: string }) => i.name)).toEqual(['Laterne']);
  // langer Text: Schreibmarke bleibt, wenn davor etwas dazukommt
  const text = (p: Page) => p.getByLabel('Sinne', { exact: false }).first();
  await text(a).fill('Ende');
  await expect(text(b)).toHaveValue('Ende');
  await text(b).evaluate((el: HTMLTextAreaElement) => (el.focus(), el.setSelectionRange(2, 2)));
  await text(a).fill('Vorne Ende');
  await expect(text(b)).toHaveValue('Vorne Ende');
  await b.keyboard.type('X');
  await expect(text(b)).toHaveValue('Vorne EnXde');
});

test('Mitbearbeiten: offline geänderter Bogen überschreibt nicht, was andere inzwischen geändert haben', async ({ browser }) => {
  const { a, b, goto, stored } = await open(browser);
  await goto();
  await b.context().setOffline(true);
  await b.getByLabel('Makel').fill('Neugier');
  await expect(b.getByText(/Offline/).first()).toBeVisible();
  await b.waitForTimeout(1200);
  await boxed(a, 'Bewegungsrate').fill('9 m');
  await saved(a);
  await a.waitForTimeout(1200);
  await b.context().setOffline(false);
  await expect(b.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();
  await expect(boxed(b, 'Bewegungsrate')).toHaveValue('9 m');
  await expect(a.getByLabel('Makel')).toHaveValue('Neugier');
  const s = await stored();
  expect([s.personality.flaws, s.combat.speed]).toEqual(['Neugier', '9 m']);
});

test('Mitbearbeiten: beide schreiben im selben langen Text, beide Absätze bleiben', async ({ browser }) => {
  const { a, b, goto, stored, id } = await open(browser);
  const base = await stored();
  await call(a.request, 'PUT', `/api/characters/${id}`, { data: { ...base, features: { ...base.features, backstory: 'Anfang\nMitte\nEnde' } } });
  await goto('?tab=background');
  const field = (p: Page) => p.locator('textarea').filter({ hasText: 'Mitte' });
  await Promise.all([field(a).fill('Anfang von A\nMitte\nEnde'), field(b).fill('Anfang\nMitte\nEnde von B')]);
  await a.waitForTimeout(2500);
  expect((await stored()).features.backstory).toBe('Anfang von A\nMitte\nEnde von B');
  await expect(a.locator('textarea').filter({ hasText: 'Mitte' })).toHaveValue('Anfang von A\nMitte\nEnde von B');
});

test('Offener Bogen: Schaden vom DM im Kampf kommt an und wird vom nächsten Speichern nicht zurückgesetzt', async ({ browser }) => {
  const { admin, a, b, goto, stored, story, id } = await open(browser);
  const { encounter } = await call(admin.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt' });
  const added = (await call(admin.request, 'POST', `/api/combat/encounters/${encounter.id}/characters`, { characterIds: [id] })).encounter;
  await goto();
  await call(admin.request, 'POST', `/api/combat/combatants/${added.combatants[0].id}/hp`, { delta: -12 });
  await expect(boxed(a, 'Aktuelle Trefferpunkte')).toHaveValue('18');
  await expect(boxed(b, 'Aktuelle Trefferpunkte')).toHaveValue('18');
  await a.getByLabel('Ideale').fill('Freiheit');
  await a.waitForTimeout(1500);
  expect((await stored()).combat.hpCurrent).toBe(18);
});

test('Mitbearbeiten: Notizen erscheinen live beim anderen', async ({ browser }) => {
  const { a, b, goto } = await open(browser);
  await goto('?tab=notes');
  await a.getByRole('button', { name: 'Neue Notiz' }).click();
  await a.getByLabel('Titel').fill('Der Vogt lügt');
  await a.getByRole('button', { name: 'Speichern' }).click();
  await expect(b.getByText('Der Vogt lügt')).toBeVisible();
});
