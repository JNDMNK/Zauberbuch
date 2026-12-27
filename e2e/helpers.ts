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

/** Karte mit Übergängen und Markierungen dicht an allen Rändern, dazu Notiz und Falle */
export async function mapWithEdges(page: Page, storyId: string) {
  const { url } = await call(page.request, 'POST', `/api/dm-notes/stories/${storyId}/images`, { image: await mapImage(page) });
  const make = async (name: string) => (await call(page.request, 'POST', `/api/maps/stories/${storyId}`, { name, imageUrl: url, cols: 15, rows: 10 })).map;
  const crypt = await make('Gruft');
  const map = await make('Schenke');
  const spots = [0.03, 0.5, 0.97].flatMap((x) => [0.04, 0.5, 0.96].map((y) => ({ x, y })));
  await call(page.request, 'PUT', `/api/maps/${map.id}`, {
    links: spots.map((s, i) => ({ id: `l${i}`, ...s, label: i % 2 ? `Treppe ${i}` : `T${i}`, targetMapId: crypt.id, tx: 0.5, ty: 0.5 })),
    markers: spots.filter((p) => p.y !== 0.5).map((p, i) => ({ id: `m${i}`, x: p.x, y: p.y < 0.5 ? 0.33 : 0.8, label: `Punkt ${i}`, note: 'Hier knarzt die Diele.', color: 'red', visible: true })),
    traps: [{ id: 't', x: 0.25, y: 0.5, label: 'Grube', note: '', radius: 0, ability: null, dc: null, armed: true, once: false }],
    notes: [{ id: 'n', x: 0.75, y: 0.5, title: 'Kamin', text: 'Asche' }],
  });
  return map as { id: string };
}

/** jedes Fenster an einem Symbol der Karte öffnen: ganz im Bild und von nichts verdeckt */
export async function expectPopoversVisible(page: Page) {
  const pop = page.getByTestId('map-popover');
  for (const name of [/^Übergang: T/, /^Punkt \d/])
    for (const symbol of await page.getByRole('button', { name }).all()) {
      await symbol.click();
      await expect(pop).toBeVisible();
      const hidden = await pop.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const pts = [0.02, 0.5, 0.98].flatMap((fx) => [0.04, 0.5, 0.96].map((fy) => [r.left + r.width * fx, r.top + r.height * fy]));
        return pts.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
      });
      expect(hidden, `${await symbol.getAttribute('aria-label')}: verdeckte Stellen`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
    }
}

/** Werkzeug im Karten-Editor wählen: Gruppe in der Leiste, dann der Eintrag darunter */
const TOOLS = {
  Auswählen: ['Auswählen'], Bereich: ['Auswählen', 'Bereich, Vorlagen'], Raum: ['Raum', 'Raum bauen'], Dach: ['Raum', 'Dach'], Mauer: ['Mauern & Türen'], Boden: ['Boden & Höhe', 'Boden'], Höhe: ['Boden & Höhe', 'Höhe'], Objekte: ['Objekte'], Verstreuen: ['Objekte', 'Verstreuen'],
  Falle: ['Spielleitung', 'Falle'], Raumnotiz: ['Spielleitung', 'Raumnotiz'], Brief: ['Spielleitung', 'Brief oder Zettel'], Übergang: ['Spielleitung', 'Übergang'], 'Startplatz Gruppe': ['Spielleitung', 'Startplatz Gruppe'], 'Startplatz Gegner': ['Spielleitung', 'Startplatz Gegner'], Monster: ['Spielleitung', 'Monster'],
} as const;
export async function tool(page: Page, name: keyof typeof TOOLS) {
  for (const n of TOOLS[name]) await page.getByTestId('map-builder').getByRole('radio', { name: n, exact: true }).click();
}
/** Suche im Karten-Editor: tippen und den Treffer anklicken */
export async function find(page: Page, q: string, name: string) {
  await page.getByLabel('Werkzeug, Boden, Objekt suchen').fill(q);
  await page.getByRole('group', { name: 'Treffer' }).getByRole('button', { name, exact: true }).first().click();
}

/** DM-Kampfansicht: schmale Zeile eines Teilnehmers aufklappen, falls sie noch zu ist */
export async function openRow(page: Page, name: string) {
  const card = page.getByRole('article', { name, exact: true });
  await expect(card).toBeVisible();
  const closed = card.locator('button[title="Karte aufklappen"]');
  if (await closed.count()) await closed.click();
  await expect(closed).toHaveCount(0);
  return card;
}
