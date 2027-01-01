import { devices, expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Begleiter im Kampf: kommen mit dem Charakter, der Spieler würfelt, greift an und trägt TP ein */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('Begleiter: Schalter im Bogen, Initiative, Angriff und TP durch den Spieler', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Wald'));
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Lichtung', imageUrl: url, cols: 15, rows: 10 })).map;
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true });

  const pl = await loggedIn(browser, player, password);
  const ch = (await call(pl.request, 'POST', '/api/characters', { name: 'Radagast', storyId: story.id })).character;
  await pl.goto(`/characters/${ch.id}?tab=companions`);
  for (const [beast, kind] of [['wolf', 'companion'], ['owl', 'familiar']]) {
    await pl.getByLabel('Art', { exact: true }).last().selectOption(kind);
    await pl.getByLabel('Vorlage').selectOption(beast);
    await pl.getByRole('button', { name: 'Begleiter hinzufügen' }).click();
  }
  await pl.getByTestId('companion-card').first().getByLabel('Kämpft mit').check();
  await shot(pl, 'bogen');
  await expect.poll(async () => (await call(pl.request, 'GET', `/api/characters/${ch.id}`)).character.data.companions.map((c: { fights: boolean }) => c.fights)).toEqual([true, false]);

  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Hinterhalt' })).encounter;
  await call(page.request, 'PATCH', `/api/combat/encounters/${enc.id}`, { mapId: map.id });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Goblin', count: 2, hpMax: 7, ac: 13, initiative: 3 });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/characters`, { characterIds: [ch.id] });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/initiative-request`);

  // Initiative: erst der Held, dann der Wolf mit derselben
  const ask = pl.getByTestId('initiative-request');
  await expect(ask.getByText('Wolf')).toBeVisible();
  await call(pl.request, 'POST', `/api/combat/combatants/${(await call(pl.request, 'GET', `/api/combat/encounters/${enc.id}`)).encounter.combatants.find((c: { name: string }) => c.name === 'Radagast').id}/initiative-roll`, { total: 15 });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/initiative-request`);
  await ask.getByRole('button', { name: 'Wie Radagast (15)' }).click();
  await expect(ask).toHaveCount(0);

  await pl.goto(`/combat/${enc.id}`);
  const card = (name: string) => pl.getByRole('article', { name, exact: true });
  await expect(pl.getByRole('article')).toHaveCount(4);
  await expect(card('Wolf')).toContainText('Tiergefährte von Radagast');
  await expect(pl.getByRole('article').nth(1)).toHaveAccessibleName('Wolf');
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/turn`, { direction: 1 });
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/turn`, { direction: 1 });
  await expect(pl.getByTestId('turn-alert-now')).toContainText('Wolf');
  await pl.getByTestId('turn-alert-now').getByRole('button').click();
  // der Hinweis kommt vor dem neu geladenen Kampf: erst wenn die Karte den Zug zeigt, hakt ein Angriff die Aktion ab
  await expect(card('Wolf')).toHaveAttribute('aria-current', 'step');
  await shot(pl, 'spieler');

  // der Zughinweis kommt vor der neuen Kampfliste an
  await expect(card('Wolf').getByTestId('turn-tracker')).toBeVisible();
  await card('Wolf').getByRole('button', { name: /Biss/ }).click();
  await pl.getByRole('dialog').getByRole('button', { name: 'Angriff & Schaden würfeln' }).click();
  await pl.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click();
  await expect(card('Wolf').getByTestId('turn-tracker').getByRole('button', { name: 'Aktion', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await card('Wolf').getByPlaceholder('Wert').fill('4');
  await card('Wolf').getByRole('button', { name: 'Schaden' }).click();
  await expect(card('Wolf').getByRole('meter')).toHaveAttribute('aria-valuenow', '7');
  await expect(card('Radagast').getByPlaceholder('Wert')).toHaveCount(0);

  // Vertrauten dazuholen: Initiative wird gleich gefragt
  await card('Radagast').getByRole('button', { name: 'Eule in den Kampf holen' }).click();
  await expect(ask.getByText('Eule')).toBeVisible();
  await pl.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click();
  await expect(card('Eule')).toBeVisible();
  await card('Radagast').getByRole('button', { name: 'Eule wegschicken' }).click();
  await expect(card('Eule')).toHaveCount(0);

  // DM: Wolf am Zug oben, ohne Werte-Bearbeitung
  await page.goto(`/dm/${story.id}/combat/${enc.id}`);
  const active = page.getByTestId('active-combatant').getByRole('article');
  await expect(active).toHaveAccessibleName('Wolf');
  await expect(active.getByRole('button', { name: 'Bearbeiten' })).toHaveCount(0);
  await shot(page, 'dm');

  const phone = await browser.newContext({ ...devices['Pixel 7'], storageState: await pl.context().storageState() });
  const ph = await phone.newPage();
  await ph.goto(`/combat/${enc.id}`);
  await ph.getByRole('article', { name: 'Wolf', exact: true }).scrollIntoViewIfNeeded();
  expect(await ph.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ph.viewportSize()!.width);
  await shot(ph, 'handy');
});
