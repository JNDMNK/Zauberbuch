import { expect, test } from '@playwright/test';
import { ADMIN, call, login, unique } from './helpers';

test('Handy: Menü öffnet die Navigation', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.getByRole('button', { name: 'Menü' }).click();
  await expect(page.getByRole('link', { name: /Infotafel/ }).last()).toBeVisible();
});

/** nichts ragt seitlich über den Bildschirm, kein Textblock wird zur schmalen Spalte gequetscht */
async function layoutProblems(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > W + 1) out.push(`seitlich scrollbar: ${document.documentElement.scrollWidth} > ${W}`);
    const clipped = (el: Element) => {
      for (let e = el.parentElement; e; e = e.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(e).overflowX) && e !== document.documentElement) return true;
      return false;
    };
    for (const e of document.querySelectorAll('main *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(e);
      if (r.right > W + 1 && !clipped(e)) out.push(`ragt rechts heraus: ${e.tagName} "${(e as HTMLElement).innerText?.slice(0, 30)}"`);
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 3);
      if (ownText && r.width < 90 && r.height > 3.5 * (parseFloat(cs.lineHeight) || 20)) out.push(`gequetscht: ${e.tagName} "${(e as HTMLElement).innerText.slice(0, 30)}"`);
    }
    return [...new Set(out)].slice(0, 5);
  });
}

test('Handy: Infotafel, Laden, NSCs, DM-Bildschirm und Kampf-Menüs passen auf den Bildschirm', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const player = unique('spieler');
  const user = (await call(page.request, 'POST', '/api/users', { username: player, password: 'password123' })).user;
  const story = (await call(page.request, 'POST', '/api/stories', { name: 'T.Ippis Story 2026', description: 'Freie Story', members: [{ userId: user.id, role: 'player' }] })).story;
  const shop = await call(page.request, 'POST', `/api/shops/stories/${story.id}`, { name: 'Krämerladen zum goldenen Hufeisen', open: true });
  await call(page.request, 'POST', `/api/shops/${shop.id}/items`, { items: [{ name: 'Seil, Hanf (50 Fuß)', priceCp: 100, stock: 3 }] });
  await call(page.request, 'POST', `/api/npcs/stories/${story.id}`, { name: 'Bürgermeister Albrecht von Hohenstein' });
  const enc = (await call(page.request, 'POST', '/api/combat/encounters', { storyId: story.id, name: 'Überfall an der Brücke' })).encounter;

  for (const url of [`/board/${story.id}`, `/board/${story.id}?tab=shops`, `/board/${story.id}?tab=npcs`, `/dm/${story.id}`, `/dm/${story.id}/monsters`, `/dm/${story.id}/dates`, `/combat/${enc.id}`]) {
    await page.goto(url);
    await page.locator('main h1, main h2').first().waitFor();
    await page.waitForTimeout(400);
    expect(await layoutProblems(page), url).toEqual([]);
  }
  // Kopf der Infotafel: Titel über die ganze Breite, nicht neben die Knöpfe gequetscht
  await page.goto(`/board/${story.id}`);
  const title = page.getByRole('heading', { name: 'T.Ippis Story 2026', level: 2 });
  expect((await title.boundingBox())!.width).toBeGreaterThan(200);
  // Aufklappmenüs im Kampf bleiben im Bild
  await page.goto(`/combat/${enc.id}`);
  for (const name of [/Hinzufügen/, /Runde/]) {
    await page.getByRole('button', { name }).first().click();
    const menu = page.getByRole('menu').first();
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await layoutProblems(page)).toEqual([]);
    await page.keyboard.press('Escape');
  }
});
