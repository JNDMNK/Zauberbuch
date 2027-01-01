import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, login, unique } from './helpers';

const step = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Weiter', exact: true }).click();
const option = (page: Page, name: string) => page.getByTestId('spell-picker').getByRole('checkbox', { name, exact: true });

test('Magier anlegen: Zauber im Assistenten wählen, beim Aufstieg weitere nachholen', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.goto('/characters');
  await page.getByRole('button', { name: 'Neuer Charakter (Assistent)' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Ohne Geschichte/ }).click();
  await step(page);
  await dialog.getByLabel('Name des Charakters').fill(unique('Elminster'));
  await step(page);
  await dialog.getByRole('button', { name: /^Mensch/ }).first().click();
  await step(page);
  // Kämpfer zaubern nicht: kein Schritt „Zauber“
  await dialog.getByRole('button', { name: /^Kämpfer/ }).click();
  await expect(dialog.getByRole('button', { name: /\d+\. Zauber$/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: /^Magier/ }).click();
  await expect(dialog.getByRole('button', { name: /\d+\. Zauber$/ })).toHaveCount(1);
  await step(page);
  await dialog.getByRole('button', { name: /^(Weiter|Überspringen)$/ }).click();
  await dialog.getByRole('radio', { name: 'Würfeln / eigene Werte' }).click();
  await dialog.getByLabel('Intelligenz: Grundwert').fill('11');
  await step(page);
  await dialog.getByRole('checkbox', { name: 'Arkane Kunde' }).check();
  await dialog.getByRole('checkbox', { name: 'Geschichte' }).check();
  await step(page);

  await expect(dialog.getByText('Zaubertricks: 0 von 3')).toBeVisible();
  await option(page, 'Licht').check();
  await dialog.getByRole('button', { name: '1. Grad' }).click();
  // Feuerball (3. Grad) gibt es auf Stufe 1 nicht, Heilendes Wort steht nicht auf der Magierliste
  await dialog.getByLabel('Zauber suchen').fill('e');
  await expect(option(page, 'Magisches Geschoss')).toBeVisible();
  for (const other of ['Feuerball', 'Heilendes Wort']) await expect(option(page, other)).toHaveCount(0);
  await dialog.getByLabel('Zauber suchen').fill('');
  await option(page, 'Magisches Geschoss').check();
  await expect(dialog.getByText('Zauberbuch: 1 von 6')).toBeVisible();
  await dialog.getByRole('group', { name: /Davon vorbereiten/ }).getByRole('checkbox', { name: 'Magisches Geschoss' }).check();
  await step(page);
  await step(page);
  await expect(dialog.getByText('Zauber: Magisches Geschoss')).toBeVisible();
  await dialog.getByRole('button', { name: 'Charakter erstellen' }).click();
  await page.waitForURL(/\/characters\/[^/]+$/);
  const id = page.url().split('/').pop()!;
  const spells = async () => (await call(page.request, 'GET', `/api/characters/${id}`)).character.data.spellcasting.spells.map((s: any) => [s.slug, s.prepared]);
  expect(await spells()).toEqual([['light', false], ['magic-missile', true]]);

  // Aufstieg auf Stufe 2: zwei neue fürs Zauberbuch, schon Vorhandenes wird nicht mehr angeboten
  const { data } = (await call(page.request, 'GET', `/api/characters/${id}`)).character;
  await call(page.request, 'PUT', `/api/characters/${id}`, { data: { ...data, identity: { ...data.identity, xp: 300 } } });
  await page.reload();
  await page.getByRole('button', { name: /Stufenaufstieg auf Stufe 2/ }).click();
  const up = page.getByRole('dialog');
  await expect(up.getByText('Zauberbuch: 0 von 2')).toBeVisible();
  await up.getByText('Schule der Hervorrufung', { exact: true }).click();
  await up.getByRole('button', { name: '1. Grad' }).click();
  await expect(option(page, 'Magisches Geschoss')).toHaveCount(0);
  await option(page, 'Schild').check();
  await up.getByRole('button', { name: 'Stufe 2 übernehmen' }).click();
  await expect.poll(spells).toEqual([['light', false], ['magic-missile', true], ['shield', false]]);
});
