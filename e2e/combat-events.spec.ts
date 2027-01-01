import { devices, expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

/** Ereignisse im Kampf vorausplanen: Hortaktion jede Runde, Verstärkung von selbst oder per Knopf */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('DM plant Hortaktion und Verstärkung, im Kampf werden sie fällig, Spieler sehen nur die Wölfe', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Hort'));
  const wolf = unique('Wolf');
  await call(page.request, 'POST', `/api/bestiary/dm?storyId=${story.id}`, { name: wolf, ac: 13, hp: 11, stats: { cr: '1/4' } });
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Drachenhort' })).encounter;
  for (const [name, initiative] of [['Drache', 24], ['Kobold', 1]] as const) await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name, hpMax: 50, initiative });
  await page.goto(`/dm/${story.id}/combat/${enc.id}`);

  await page.getByTestId('combat-events-strip').getByRole('button', { name: 'Ereignisse planen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Hortaktion' }).click();
  await expect(dialog.getByLabel('Initiative', { exact: true })).toHaveValue('20');
  await dialog.getByLabel('Notiz für dich').fill('Die Decke bröckelt: GES SG 15, sonst 2W6 Wuchtschaden');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await dialog.getByRole('button', { name: 'Ereignis planen' }).click();
  await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  await dialog.getByLabel('Was passiert?').fill('Verstärkung');
  await dialog.getByRole('combobox', { name: 'Monster dazu' }).selectOption({ label: wolf });
  await dialog.getByLabel(`Anzahl ${wolf}`).selectOption('2');
  await shot(page, 'formular');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog.getByTestId('combat-events').getByRole('listitem')).toHaveCount(2);
  await shot(page, 'liste');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByTestId('combat-events-strip')).toContainText('Runde 2: Verstärkung');
  await shot(page, 'vor-dem-start');

  const due = page.getByTestId('combat-events-due');
  const next = page.getByTestId('combat-toolbar').getByRole('button', { name: 'Nächster Zug' });
  await page.getByRole('button', { name: 'Kampf starten' }).first().click();
  await expect(page.getByTestId('active-combatant').getByRole('article')).toHaveAccessibleName('Drache');
  await expect(due).toHaveCount(0);
  await next.click();
  await expect(due).toContainText('Hortaktion');
  await expect(due).toContainText('Die Decke bröckelt');
  await shot(page, 'hortaktion');
  await due.getByRole('button', { name: 'Erledigt' }).click();
  await expect(due).toHaveCount(0);

  await next.click();
  await expect(due).toContainText(`Neu im Kampf: ${wolf} 1, ${wolf} 2`);
  await expect(page.getByRole('article')).toHaveCount(4);
  await shot(page, 'verstaerkung');
  const p = await loggedIn(browser, player, password);
  await p.goto(`/combat/${enc.id}`);
  await expect(p.getByRole('article')).toHaveCount(4);
  await expect(p.getByText('Hortaktion')).toHaveCount(0);
  await expect(p.getByText('Verstärkung')).toHaveCount(0);

  // Rückgängig nimmt Zug, Wölfe und Ereignis zurück
  await page.getByTestId('undo').click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(due).toHaveCount(0);

  // im laufenden Kampf umstellen: nur erinnern, am Handy per Knopf dazuholen
  const ctx = await browser.newContext({ ...devices['Pixel 7'], storageState: await page.context().storageState() });
  const phone = await ctx.newPage();
  await phone.goto(`/dm/${story.id}/combat/${enc.id}`);
  await phone.getByTestId('combat-toolbar').getByRole('button', { name: 'Runde' }).click();
  await phone.getByRole('menuitem', { name: 'Ereignisse (2)' }).click();
  await phone.getByRole('button', { name: 'Bearbeiten: Verstärkung' }).click();
  await phone.getByLabel('Nur erinnern, ich hole sie per Knopf').check();
  await shot(phone, 'handy-formular');
  await phone.getByRole('button', { name: 'Speichern' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Schließen' }).click();
  await phone.getByTestId('turn-bar-bottom').getByRole('button', { name: 'Nächster Zug' }).click();
  const box = phone.getByTestId('combat-events-due');
  await expect(box).toContainText(`Warten auf dich: 2× ${wolf}`);
  await shot(phone, 'handy-erinnerung');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  await box.getByRole('button', { name: 'Dazuholen' }).click();
  await expect(phone.getByRole('article')).toHaveCount(4);
  await expect(box).toHaveCount(0);
});
