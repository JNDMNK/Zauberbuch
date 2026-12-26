import { expect, test, type Page } from '@playwright/test';
import type { StoryMapDto } from '@zauberbuch/shared';
import { ADMIN, call, loggedIn, login, storyWithPlayer, unique } from './helpers';

/** Startplätze im Editor, verborgene Gegner und Aufladung im Kampf */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('Gruft: Startplätze ändern, Kampf stellt auf, Hinterhalt aufdecken, Feueratem abhaken', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const { story, player, password } = await storyWithPlayer(page, unique('Hinterhalt'));
  const p = await loggedIn(browser, player, password);
  const { character } = await call(p.request, 'POST', '/api/characters', { name: 'Vaelor', storyId: story.id });

  // Beispielkarte bringt Startplätze mit; einen dazu, einen weg, einen verschieben
  await page.goto(`/dm/${story.id}/maps`);
  await page.getByRole('button', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /Selbst bauen/ }).click();
  await page.getByRole('button', { name: /Gruft/ }).click();
  const stage = page.getByTestId('builder-stage');
  await expect(stage).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('start-foe')).toHaveCount(6);
  await page.getByRole('radio', { name: 'Übergänge, Startplätze' }).click();
  await page.getByRole('radio', { name: 'Startplatz Gegner' }).click();
  const b = (await stage.boundingBox())!;
  const k = Math.min((b.width - 24) / 24, (b.height - 24) / 17);
  const at = (i: number, j: number) => [b.x + (b.width - 24 * k) / 2 + (i + 0.5) * k, b.y + (b.height - 17 * k) / 2 + (j + 0.5) * k] as const;
  await page.mouse.click(...at(13, 7));
  await expect(page.getByTestId('start-foe')).toHaveCount(7);
  await page.mouse.click(...at(13, 7));
  await expect(page.getByTestId('start-foe')).toHaveCount(6);
  // Platz der Gruppe antippen: gehört jetzt den Gegnern, zurück mit Rückgängig
  await page.mouse.click(...at(3, 9));
  await expect(page.getByTestId('start-foe')).toHaveCount(7);
  await page.keyboard.press('Control+z');
  await page.mouse.move(...at(16, 6));
  await page.mouse.down();
  await page.mouse.move(...at(15, 7), { steps: 5 });
  await page.mouse.up();
  await shot(page, 'editor');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('dialog')).toContainText('12 Startplätze');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('map-builder')).toHaveCount(0);
  const mapOf = async (who = page) => (await call<{ maps: StoryMapDto[] }>(who.request, 'GET', `/api/maps/stories/${story.id}`)).maps[0];
  const map = await mapOf();
  expect(map.starts.filter((s) => s.side === 'foe').map((s) => `${Math.floor(s.x * 24)},${Math.floor(s.y * 17)}`)).toContain('15,7');
  await shot(page, 'karte');
  // auf der fertigen Karte; das Tastenkürzel wirkt erst, wenn sie fertig aufgebaut ist
  await expect(async () => {
    await page.keyboard.press('y');
    await expect(page.getByText('Tippe auf ein Feld, um dort einen Startplatz zu setzen')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await page.getByRole('radio', { name: 'Gegner' }).click();
  const last = page.getByTestId('start-foe').first();
  // erst mit geladenem Bild steht die Größe der Karte fest
  await expect.poll(() => page.getByRole('img', { name: 'Gruft', exact: true }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const lb = (await last.boundingBox())!;
  await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await expect(page.getByTestId('start-foe')).toHaveCount(5);
  await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await expect(page.getByTestId('start-foe')).toHaveCount(6);

  // Kampf: offenes Skelett, zwei verborgene Ghule, Drache mit Feueratem
  await call(page.request, 'PUT', `/api/maps/${map.id}`, { shown: true, fogEnabled: false });
  const { encounter } = await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Gruft der Ahnen' });
  const { template } = await call(page.request, 'POST', `/api/bestiary/dm?storyId=${story.id}`, { name: 'Junger Drache', ac: 17, hp: 110, stats: { size: 'large', actions: [{ name: 'Biss', text: 'Treffer: 2W10' }, { name: 'Feueratem (Aufladung 5–6)', text: '12W6' }, { name: 'Furcht (2/Tag)', text: '…' }] } });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encounter.id}`, { mapId: map.id });
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/characters`, { characterIds: [character.id] });
  await call(page.request, 'POST', `/api/combat/encounters/${encounter.id}/monsters`, { name: 'Junger Drache', ac: 17, hpMax: 110, initiative: 18, templateId: template.id });
  await page.goto(`/dm/${story.id}/combat/${encounter.id}`);
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Monster hinzufügen' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Ghul');
  await page.locator('#m-hp').fill('22');
  await page.getByLabel(/Anzahl/).fill('2');
  await page.getByText('Verborgen starten').click();
  await shot(page, 'dialog');
  await page.getByRole('dialog').getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByTestId('reveal')).toHaveCount(2);

  await p.goto(`/combat/${encounter.id}`);
  await expect(p.getByRole('article', { name: 'Junger Drache' })).toBeVisible();
  await expect(p.getByText('Ghul')).toHaveCount(0);

  const dragon = page.getByRole('article', { name: 'Junger Drache' });
  await dragon.getByRole('button', { name: 'Feueratem: 1 von 1 übrig' }).click();
  await expect(dragon.getByRole('button', { name: 'Feueratem: 0 von 1 übrig' })).toBeVisible();
  await shot(page, 'kampf');
  await shot(p, 'spieler');
  // zu Beginn seines Zugs würfelt die App
  // Antwort des Servers abwarten statt der Meldung: ist er aufgeladen, würfelt die App nicht noch einmal
  let rolled = false;
  for (let turn = 0; turn < 8 && !rolled; turn++) {
    const answer = page.waitForResponse((r) => r.url().endsWith(`/encounters/${encounter.id}/turn`));
    await page.getByRole('button', { name: /Nächster Zug|Kampf starten/ }).first().click();
    rolled = (await (await answer).text()).includes('"type":"recharge"');
  }
  expect(rolled).toBe(true);
  await expect(page.getByText(/Junger Drache: Feueratem (ist wieder aufgeladen|lädt nicht auf) \(W6: \d\)/).first()).toBeVisible();
  await shot(page, 'aufladung');
  await expect(page.getByTestId('initiative-strip').getByLabel('Verborgen')).toHaveCount(2);
  if (process.env.SHOTS) {
    await page.getByRole('article', { name: 'Ghul 2' }).scrollIntoViewIfNeeded();
    await shot(page, 'verborgen');
  }

  await page.getByTestId('reveal').first().click();
  await expect(page.getByTestId('reveal')).toHaveCount(1);
  await expect(p.getByRole('article', { name: /Ghul/ })).toHaveCount(1);
  await page.getByTestId('reveal-all').click();
  await expect(p.getByRole('article', { name: /Ghul/ })).toHaveCount(2);
  await expect(page.getByTestId('reveal-all')).toHaveCount(0);

  // Aufstellen fragt nach, weil der Kampf schon läuft
  await page.getByTestId('place-on-starts').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Auf Startplätze stellen' }).click();
  await expect(page.getByText('Alle Figuren stehen auf ihren Startplätzen.')).toBeVisible();
  const hero = (await mapOf()).tokens.find((x) => x.characterId === character.id)!;
  expect(Math.floor(hero.x * 24)).toBe(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await dragon.scrollIntoViewIfNeeded();
  await shot(page, 'handy');
});
