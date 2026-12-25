import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

const shot = async (p: Page, name: string) => void (process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test('DM lässt die Gruppe rasten: offener Bogen zieht nach, spätere Änderungen überschreiben die Rast nicht', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Rast'));
  const pp = await loggedIn(browser, player, password);
  await pp.setViewportSize({ width: 390, height: 844 });
  const make = async (name: string, combat: object) => {
    const ch = (await call(pp.request, 'POST', '/api/characters', { name, storyId: story.id })).character;
    const slots = ch.data.spellcasting.slots.map((s: object, i: number) => (i === 0 ? { ...s, total: 3, used: 3 } : s));
    await call(pp.request, 'PUT', `/api/characters/${ch.id}`, {
      data: { ...ch.data, identity: { ...ch.data.identity, classLevel: 'Kleriker 4', level: 4 }, combat: { ...ch.data.combat, hpMax: 30, hitDiceTotal: '4W8', hitDiceCurrent: '0', ...combat }, resources: [{ name: 'Ki', max: 4, used: 3, reset: 'short' }], spellcasting: { ...ch.data.spellcasting, slots } },
    });
    return ch.id as string;
  };
  const mira = await make('Mira', { hpCurrent: 7 });
  await make('Borin', { hpCurrent: 0, deathFailures: 3 });
  const data = async () => (await call(pp.request, 'GET', `/api/characters/${mira}`)).character.data;

  const live = pp.waitForResponse((r) => r.url().endsWith('/api/events'));
  await pp.goto(`/characters/${mira}`);
  await live;
  const hp = pp.locator('section.sheet-box', { hasText: 'Aktuelle Trefferpunkte' }).locator('input').nth(1);
  await expect(hp).toHaveValue('7');

  await page.goto(`/dm/${story.id}`);
  await page.getByRole('button', { name: 'Lange Rast für alle' }).click();
  const list = page.getByTestId('party-rest');
  await expect(list).toContainText('+23 TP');
  await expect(list.getByRole('checkbox', { name: /Mira/ })).toBeChecked();
  await expect(list.getByRole('checkbox', { name: /Borin/ })).not.toBeChecked();
  await shot(page, 'dialog');
  await page.getByRole('button', { name: 'Rasten', exact: true }).click();
  await expect(page.getByText('Lange Rast beendet, 1 Bogen aufgefüllt')).toBeVisible();
  await expect(page.getByTestId('dm-screen-party')).toContainText('30/30');

  // der offene Bogen zeigt die Rast sofort; eine Änderung danach speichert sie mit
  await expect(hp).toHaveValue('30');
  await shot(pp, 'bogen');
  await hp.fill('29');
  await expect.poll(async () => (await data()).combat.hpCurrent).toBe(29);
  const after = await data();
  expect(after.combat.hitDiceCurrent).toBe('2');
  expect(after.spellcasting.slots[0].used).toBe(0);
  expect(after.resources[0].used).toBe(0);

  // im Kalender: Uhr läuft weiter; am Handy passt der Dialog ins Bild
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dm/${story.id}`);
  await expect(page.getByRole('button', { name: 'Lange Rast für alle' })).toBeInViewport({ ratio: 1 });
  await shot(page, 'ueberblick-handy');
  await page.goto(`/dm/${story.id}/dates`);
  await expect(page.getByText(/16 Uhr/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Lange Rast für alle' }).click();
  await expect(list).toBeVisible();
  await shot(page, 'handy');
  await page.getByRole('button', { name: 'Rasten', exact: true }).click();
  await expect(page.getByText(/0 Uhr/).first()).toBeVisible();
});
