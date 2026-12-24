import { expect, test, type Page } from '@playwright/test';
import { ADMIN, call, loggedIn, login, mapImage, storyWithPlayer, unique } from './helpers';

/** Ein ganzer Spielabend: Start, TV-Rückblick, Kampf aus dem Ablauf, vorgeplanter Zug, laufende Effekte, Bericht */

const shot = async (p: Page, name: string) => void (process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));

test('Spielabend vom Start bis zum Bericht', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, ADMIN.username, ADMIN.password);
  page.on('dialog', (d) => void d.accept());
  const { story, player, password } = await storyWithPlayer(page, unique('Abend'));
  const pp = await loggedIn(browser, player, password);
  await pp.setViewportSize({ width: 390, height: 844 });
  const ch = (await call(pp.request, 'POST', '/api/characters', { name: 'Sam', storyId: story.id })).character;
  await call(pp.request, 'PUT', `/api/characters/${ch.id}`, { data: { ...ch.data, spellcasting: { ...ch.data.spellcasting, spells: [{ level: 0, name: 'Licht', slug: 'light', prepared: true, extra: false }] } } });
  await call(page.request, 'POST', `/api/board/stories/${story.id}/posts`, { title: 'Sitzung 1', body: '## Was geschah\n\nDie Gruppe floh aus Bree.\n', category: 'sessions' });
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${story.id}/images`, { image: await mapImage(page) });
  const map = (await call(page.request, 'POST', `/api/maps/stories/${story.id}`, { name: 'Wald', imageUrl: url, cols: 15, rows: 10 })).map;
  const prep = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Vorlage' })).encounter;
  await call(page.request, 'POST', `/api/combat/encounters/${prep.id}/monsters`, { name: 'Wolf', count: 2, hpMax: 5, ac: 13 });
  const tpl = (await call(page.request, 'POST', `/api/combat/encounters/${prep.id}/template`, { name: 'Wolfsrudel' })).template;
  await call(page.request, 'POST', `/api/story-tools/stories/${story.id}/plans`, {
    title: 'Heute Abend',
    steps: [
      { id: 'a', kind: 'note', text: 'Begrüßung' },
      { id: 'b', kind: 'combat', text: '', combat: { templateId: tpl.id, mapId: map.id } },
    ],
  });
  const quest = (await call(page.request, 'POST', `/api/quests/stories/${story.id}`, { title: 'Wölfe vertreiben' })).quest;

  // 1. Spielabend starten: Rückblick auf dem TV, Ablauf offen
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await tv.goto((await call(page.request, 'POST', `/api/display/stories/${story.id}/token`)).path);
  await page.goto(`/board/${story.id}`);
  await page.getByTestId('game-night').getByRole('button', { name: 'Spielabend starten' }).click();
  await expect(page.getByRole('dialog')).toContainText('Die Gruppe floh aus Bree.');
  await shot(page, '1-start');
  await page.getByRole('dialog').getByRole('button', { name: 'Los geht’s' }).click();
  await expect(tv.getByTestId('display-recap')).toContainText('Die Gruppe floh aus Bree.');
  await shot(tv, '1-tv');
  await expect(page.getByText('Begrüßung').first()).toBeVisible();

  // 2. „Weiter“ startet den Kampf
  await shot(page, '2-plan');
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.waitForURL(/\/combat\//);
  await expect(page.getByRole('article', { name: 'Wolf 1', exact: true })).toBeVisible();
  await shot(page, '2-combat');
  const encId = page.url().split('/combat/')[1].split(/[?#]/)[0];
  const enc = (await call(page.request, 'GET', `/api/combat/encounters/${encId}`)).encounter;
  const by = (n: string) => enc.combatants.find((c: { name: string }) => c.name === n);
  await call(page.request, 'PATCH', `/api/combat/combatants/${by('Sam').id}`, { initiative: 10 });
  await call(page.request, 'PATCH', `/api/combat/combatants/${by('Wolf 1').id}`, { initiative: 20 });
  await call(page.request, 'PATCH', `/api/combat/combatants/${by('Wolf 2').id}`, { initiative: 1 });

  // 3. Zug am Handy vorplanen
  // Erst starten, wenn die Live-Verbindung steht, sonst geht die Ansage unter Last verloren
  const live = pp.waitForResponse((r) => r.url().endsWith('/api/events'));
  await pp.goto('/characters');
  await live;
  await page.getByRole('button', { name: 'Kampf starten' }).first().click();
  const next = pp.getByTestId('turn-alert-next');
  await expect(next).toBeVisible();
  await shot(pp, '3-alert');
  await next.getByRole('button', { name: /plan/i }).click();
  const dlg = pp.getByTestId('turn-plan-dialog');
  await dlg.getByText('Zauber', { exact: true }).click();
  await dlg.locator('select').selectOption('Licht');
  await dlg.getByText('Wolf 1', { exact: true }).click();
  await shot(pp, '3-dialog');
  await pp.getByRole('dialog').getByRole('button', { name: 'Merken' }).click();
  await expect(pp.getByTestId('turn-plan-dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nächster Zug' }).first().click();
  await expect(pp.getByTestId('turn-alert-now')).toContainText('Licht → Wolf 1');
  await shot(pp, '3-now');
  // Plan ausführen: Zauber wirken, 1 Stunde Dauer wird als laufender Effekt gemerkt
  await pp.goto(`/combat/${encId}`);
  await pp.getByTestId('turn-plan').getByRole('button', { name: 'Jetzt wirken' }).click();
  await expect(pp.getByLabel(/Als laufenden Effekt eintragen \(1 Std\.\)/)).toBeChecked();
  await shot(pp, '3-cast');
  await pp.getByRole('dialog').getByRole('button', { name: 'Wirken' }).click();
  await expect.poll(async () => (await call(pp.request, 'GET', `/api/effects/characters/${ch.id}`)).effects.map((e: { name: string; remaining: number }) => [e.name, e.remaining])).toEqual([['Licht', 1]]);
  await expect.poll(async () => (await call(pp.request, 'GET', `/api/combat/encounters/${encId}`)).encounter.combatants.find((c: { name: string }) => c.name === 'Sam').turnState.action).toBe(true);
  await shot(page, '3-dm');
  for (const n of ['Wolf 1', 'Wolf 2']) await call(page.request, 'POST', `/api/combat/combatants/${by(n).id}/hp`, { delta: -5 });
  await call(page.request, 'PATCH', `/api/combat/encounters/${encId}`, { ended: true });

  // 4. laufender Effekt: am Handy eintragen, Kalender lässt ihn ablaufen; verdeckter Fluch nur beim DM
  await pp.goto(`/characters/${ch.id}`);
  const box = pp.getByTestId('effects-box');
  await box.getByRole('button', { name: 'Effekt eintragen' }).click();
  const form = pp.getByRole('dialog');
  await form.getByPlaceholder(/Magierrüstung/).fill('Magierrüstung');
  await form.getByRole('button', { name: '8 Std.' }).click();
  await shot(pp, '4-form');
  await form.getByRole('button', { name: 'Effekt eintragen' }).click();
  await expect(box).toContainText('noch 8 Std.');
  await box.scrollIntoViewIfNeeded();
  await shot(pp, '4-box');
  await page.goto(`/dm-screen/${story.id}`);
  await expect(page.getByTestId('dm-screen')).toContainText('Magierrüstung');
  await page.getByRole('button', { name: 'Effekte verwalten: Sam' }).click();
  const dm = page.getByTestId('effects-dialog');
  await dm.getByPlaceholder(/Magierrüstung/).fill('Fluch der Nacht');
  await dm.getByText(/Verdeckt/).click();
  await dm.getByRole('button', { name: 'Effekt eintragen' }).click();
  await expect(dm.getByText('Fluch der Nacht')).toBeVisible();
  await shot(page, '4-dm');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dm-screen')).toContainText('Fluch der Nacht');
  await call(page.request, 'POST', `/api/calendar/stories/${story.id}/advance`, { hours: 8 });
  await expect(box).toContainText('Keine laufenden Effekte');

  // 5. Spielabend beenden: Bericht als Entwurf
  await call(page.request, 'PUT', `/api/quests/${quest.id}`, { title: 'Wölfe vertreiben', status: 'done' });
  await page.goto(`/board/${story.id}`);
  await page.getByTestId('game-night').getByRole('button', { name: /beenden/i }).click();
  const body = page.locator('textarea').first();
  await expect(body).toHaveValue(/Im Kampf „Wolfsrudel“ besiegte die Gruppe nach 1 Runde 2× Wolf\./);
  await expect(body).toHaveValue(/Die Quest „Wölfe vertreiben“ ist abgeschlossen\./);
  await expect(body).toHaveValue(/Sam/);
  await page.waitForTimeout(600);
  await shot(page, '5-draft');
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(page.getByRole('heading', { name: 'Was geschah' }).first()).toBeVisible();
  for (const p of [pp, tv]) await p.context().close();
});
