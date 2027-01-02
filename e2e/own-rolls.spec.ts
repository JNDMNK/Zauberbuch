import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, openRow, storyWithPlayer, unique } from './helpers';

const shot = async (p: Page, name: string) => void (process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

/** Wer mit echten Würfeln spielt, trägt sein Ergebnis ein, statt die App würfeln zu lassen */
test('Spieler trägt eigene Würfe ein: Angriff, Zauber, Heiltrank, Rast, Todesrettungswurf, Würfelbecher', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Würfel'));
  const p = await loggedIn(browser, player, password);
  const ch = (await call(p.request, 'POST', '/api/characters', { name: 'Mira', storyId: story.id })).character;
  const wand = unique('Stab ');
  const item = (await call(page.request, 'POST', '/api/items', { name: wand, charges: 7, chargesRegain: '1W6+1', chargesReset: 'long', storyId: story.id, holderIds: [ch.id] })).item;
  const put = async (combat: object, more: object = {}) => {
    const { data } = (await call(p.request, 'GET', `/api/characters/${ch.id}`)).character;
    await call(p.request, 'PUT', `/api/characters/${ch.id}`, { data: { ...data, ...more, combat: { ...data.combat, ...combat } } });
  };
  const data = async () => (await call(p.request, 'GET', `/api/characters/${ch.id}`)).character.data;
  const rolls = async () => (await call(p.request, 'GET', `/api/dice/stories/${story.id}`)).rolls;
  await put(
    { hpMax: 60, hpCurrent: 5, hitDiceTotal: '3W8', hitDiceCurrent: '3' },
    { itemCharges: [{ rid: item.id, used: 7 }], attacks: [{ name: 'Dolch', damage: '1W4 + 2', damageType: 'Stich' }], inventory: [{ name: 'Heiltrank · 2W4 + 2 Heilung', qty: 1 }], spellcasting: { ...ch.data.spellcasting, slots: ch.data.spellcasting.slots.map((s: object, i: number) => (i === 2 ? { total: 1, used: 0 } : s)), spells: [{ level: 3, name: 'Feuerball', slug: 'fireball', prepared: true, extra: false }] } },
  );

  // Angriff: nur eingetragene Werte, nichts wird dazu gewürfelt
  await call(p.request, 'PUT', '/api/stories/active', { storyId: story.id });
  await p.goto(`/characters/${ch.id}`);
  await p.getByRole('button', { name: 'Angriff würfeln: Dolch' }).first().click();
  const dlg = p.getByRole('dialog');
  await expect(dlg.getByRole('button', { name: 'Eintragen' })).toBeDisabled();
  await dlg.getByLabel(/Angriff \(Gesamt/).fill('17');
  await dlg.getByLabel(/Schaden \(Gesamt/).fill('5');
  await shot(p, 'angriff');
  await dlg.getByRole('button', { name: 'Eintragen' }).click();
  await expect(dlg.getByText('selbst gewürfelt')).toHaveCount(2);
  await expect(dlg.getByText('17', { exact: true })).toBeVisible();
  expect((await rolls()).map((r: { total: number; dice: unknown[] }) => [r.total, r.dice.length])).toEqual([[5, 0], [17, 0]]);
  await dlg.getByRole('button', { name: 'Schließen' }).last().click();

  // Zauber: Platz verbraucht, eingetragener Schaden statt 8W6
  await p.goto(`/characters/${ch.id}?tab=spells`);
  await p.getByRole('button', { name: 'Wirken: Feuerball' }).click();
  await dlg.getByRole('checkbox', { name: /8d6/ }).check();
  await dlg.getByLabel(/Schaden \(Gesamt/).fill('31');
  await shot(p, 'zauber');
  await dlg.getByRole('button', { name: 'Wirken', exact: true }).click();
  await expect(dlg.getByText('31', { exact: true })).toBeVisible();
  await expect.poll(async () => (await data()).spellcasting.slots[2].used).toBe(1);
  await p.goto(`/characters/${ch.id}`);

  // kurze Rast: Augenzahl des Trefferwürfels, höchstens 8
  await p.getByRole('button', { name: 'Kurze Rast', exact: true }).click();
  const die = dlg.getByRole('textbox', { name: /Augenzahl des W8/ });
  await die.fill('9');
  await expect(dlg.getByRole('button', { name: /^Eintragen/ })).toBeDisabled();
  await die.fill('6');
  await die.press('Enter');
  await expect(dlg.getByText('= +6')).toBeVisible();
  await expect(die).toHaveValue('');
  await shot(p, 'kurze-rast');
  await dlg.getByRole('button', { name: 'Rast beenden' }).click();
  await expect.poll(async () => (await data()).combat.hpCurrent).toBe(11);

  // Heiltrank
  await p.goto(`/characters/${ch.id}?tab=features`);
  await p.getByRole('button', { name: 'Trinken: Heiltrank' }).click();
  await dlg.getByLabel(/Heilung \(Gesamt/).fill('9');
  await shot(p, 'heiltrank');
  await dlg.getByRole('button', { name: 'Trinken', exact: true }).click();
  await expect(p.getByText('+9 Trefferpunkte, jetzt 20/60')).toBeVisible();
  await dlg.getByRole('button', { name: 'Schließen' }).last().click();
  await expect.poll(async () => (await data()).combat.hpCurrent).toBe(20);

  // lange Rast: Ladungen
  await p.goto(`/characters/${ch.id}`);
  await p.getByRole('button', { name: 'Lange Rast', exact: true }).click();
  await dlg.getByLabel(new RegExp(`Ladungen für ${wand}`)).fill('4');
  await shot(p, 'lange-rast');
  await dlg.getByRole('button', { name: 'Rast beenden' }).click();
  await expect.poll(async () => (await data()).itemCharges[0]?.used).toBe(3);

  // Würfelbecher: Enter trägt ein, statt zu würfeln
  await p.getByRole('button', { name: /^Würfel/ }).first().click();
  const own = dlg.getByRole('textbox', { name: 'Selbst gewürfelt? Gesamtergebnis eintragen' });
  await own.fill('13');
  await own.press('Enter');
  await expect(dlg.getByText(/1W20 \(selbst gewürfelt\)/).first()).toBeVisible();
  await shot(p, 'wuerfelbecher');
  expect((await rolls())[0]).toMatchObject({ total: 13, dice: [] });
  await p.keyboard.press('Escape');

  // Todesrettungswurf im Kampf
  await put({ hpCurrent: 0 });
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Brücke' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/characters`, { characterIds: [ch.id] });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`/combat/${enc.id}`);
  const save = p.getByRole('textbox', { name: /Augenzahl des W20/ });
  await save.fill('12');
  await shot(p, 'todesrettung-handy');
  await save.press('Enter');
  await expect.poll(async () => (await data()).combat.deathSuccesses).toBe(1);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('DM würfelt für Monster selbst, Tabellen und Reise nehmen eigene Werte', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Monster'));
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Höhle' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/monsters`, { name: 'Ork', count: 1, hpMax: 15, ac: 13, attack: 'Axt: +5 zum Treffen, 9 (1W12 + 3) Hiebschaden' });
  await page.goto(`/combat/${enc.id}`);
  await page.getByRole('button', { name: 'Kampf-Einstellungen' }).click();
  await page.getByLabel('Monster selbst würfeln').check();
  await shot(page, 'einstellung');
  await page.keyboard.press('Escape');
  const card = await openRow(page, 'Ork');
  await card.getByText('+5 zum Treffen').click();
  const ask = page.getByTestId('own-monster-roll');
  await expect(ask).toContainText('1W20 + 5');
  await shot(page, 'monster-fragen');
  await ask.getByRole('textbox').fill('19');
  await ask.getByRole('textbox').press('Enter');
  await expect(ask).toHaveCount(0);
  const results = page.getByRole('region', { name: 'Monsterwürfe' });
  await expect(results).toContainText('19');
  await expect(results).toContainText('selbst gewürfelt');
  await shot(page, 'monster-ergebnis');

  // Rettungswurf: der Ork wartet auf den Wurf des DMs
  const e = (await call(page.request, 'GET', `/api/combat/encounters/${enc.id}`)).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${enc.id}/save-request`, { ability: 'dex', dc: 12, combatantIds: [e.combatants[0].id], rollMonsters: false });
  await page.reload();
  const panel = page.getByTestId('save-panel');
  await panel.getByRole('textbox', { name: 'Selbst gewürfelt? Gesamtergebnis eintragen' }).fill('14');
  await panel.getByRole('button', { name: 'Eintragen' }).click();
  await expect(panel.getByTestId('save-result')).toContainText('14');
  await expect(panel.getByTestId('save-result')).toContainText('geschafft');

  // Zufallstabelle
  await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}`, { title: 'Gerüchte', kind: 'table', tableRows: ['1-3: Nebel', '4-6: Wölfe'] });
  await page.goto(`/dm/${story.id}/notes`);
  await page.getByRole('button', { name: /Gerüchte/ }).first().click();
  const row = page.getByRole('textbox', { name: /Augenzahl des W6/ });
  await row.fill('5');
  await row.press('Enter');
  await expect(page.getByText(/5.*Wölfe/).first()).toBeVisible();
  await shot(page, 'tabelle');

  // Reisetag mit eigenem W100
  await call(page.request, 'POST', `/api/travel/stories/${story.id}`, { name: 'Nach Bree', distance: 200, encounterChance: 50, terrain: 'forest' });
  await page.goto(`/dm/${story.id}/travel`);
  const d100 = page.getByLabel('Begegnung selbst gewürfelt (W100)');
  await d100.fill('101');
  await expect(page.getByRole('button', { name: 'Einen Tag reisen' })).toBeDisabled();
  await d100.fill('77');
  await shot(page, 'reise');
  await page.getByRole('button', { name: 'Einen Tag reisen' }).click();
  await expect(page.getByTestId('journey-day')).toContainText('77');
});
