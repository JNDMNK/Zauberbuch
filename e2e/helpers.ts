import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

export const ADMIN = { username: 'admin', password: 'admin12345' };
const HEADERS = { 'X-Requested-With': 'zauberbuch' };

/** über die Oberfläche anmelden */
export async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.fill('input[autocomplete=username]', username);
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL((url) => !['/login', '/start'].includes(url.pathname));
}

/** neuer Browser-Kontext mit angemeldetem Benutzer */
export async function loggedIn(browser: Browser, username: string, password: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, username, password);
  return page;
}

/** JSON-Aufruf mit der Sitzung der Seite */
export async function call<T = Record<string, any>>(req: APIRequestContext, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, data?: unknown): Promise<T> {
  const r = await req.fetch(url, { method, headers: HEADERS, data });
  expect(r.ok(), `${method} ${url} → ${r.status()} ${await r.text()}`).toBeTruthy();
  return (r.status() === 204 ? {} : await r.json()) as T;
}

let n = 0;
/** eindeutiger Name je Testlauf (die Datenbank bleibt während eines Laufs bestehen) */
export const unique = (base: string) => `${base}${Date.now().toString(36).slice(-4)}${n++}`;

/** Spieler anlegen (als Admin) und Geschichte mit ihm erstellen */
export async function storyWithPlayer(admin: Page, name: string) {
  const player = unique('spieler');
  const user = (await call(admin.request, 'POST', '/api/users', { username: player, password: 'password123' })).user;
  const story = (await call(admin.request, 'POST', '/api/stories', { name, members: [{ userId: user.id, role: 'player' }] })).story;
  return { story, player, userId: user.id as string, password: 'password123' };
}

/** einfaches Kartenbild (Raster) als Data-URL, erzeugt im Browser */
export async function mapImage(page: Page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 400;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c9b48a';
    g.fillRect(0, 0, 600, 400);
    g.strokeStyle = '#8a7650';
    for (let i = 0; i <= 15; i++) (g.beginPath(), g.moveTo(i * 40, 0), g.lineTo(i * 40, 400), g.stroke());
    for (let j = 0; j <= 10; j++) (g.beginPath(), g.moveTo(0, j * 40), g.lineTo(600, j * 40), g.stroke());
    return c.toDataURL('image/png');
  });
}
