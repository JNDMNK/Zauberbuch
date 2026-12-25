import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN, call, login, unique } from './helpers';

test.describe('Gesamtsicherung', () => {
  test('große Datei herunterladen, hochladen, prüfen und einspielen', async ({ page }) => {
    await login(page, ADMIN.username, ADMIN.password);
    const name = unique('Gesichert ');
    const { story } = await call(page.request, 'POST', '/api/stories', { name });
    // groß genug für mehrere Stücke beim Hochladen
    const r = await page.request.post(`/api/sounds/stories/${story.id}?name=Musik`, { headers: { 'X-Requested-With': 'zauberbuch', 'Content-Type': 'audio/mpeg' }, data: Buffer.concat([Buffer.from('ID3'), randomBytes(5_000_000)]) });
    expect(r.ok(), await r.text()).toBeTruthy();

    await page.goto('/admin/import-export');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Gesamtsicherung herunterladen' }).click();
    const file = await (await download).path();
    expect(readFileSync(file).length).toBeGreaterThan(9_000_000);

    await call(page.request, 'POST', '/api/stories', { name: `${name} danach` });
    const chunks: string[] = [];
    page.on('request', (q) => q.method() === 'PUT' && chunks.push(q.url()));
    await page.locator('input[type=file][accept*=gzip]').setInputFiles({ name: 'sicherung.json', mimeType: 'application/json', buffer: readFileSync(file) });
    await expect(page.getByText('sicherung.json')).toBeVisible();
    expect(chunks.length).toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Alle Daten ersetzen' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Alle Daten ersetzen' }).click();
    await expect(page.getByText(/Wiederherstellung abgeschlossen/)).toBeVisible({ timeout: 40_000 });

    // die Anmeldung war Teil der Sicherung und gilt weiter
    const names = (await call<{ stories: { name: string }[] }>(page.request, 'GET', '/api/stories')).stories.map((s) => s.name);
    expect(names).toContain(name);
    expect(names).not.toContain(`${name} danach`);
  });

  test('fremde Datei wird abgelehnt, fehlgeschlagene externe Sicherung meldet die Glocke', async ({ page }) => {
    await login(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin/import-export');
    await page.locator('input[type=file][accept*=gzip]').setInputFiles({ name: 'falsch.json', mimeType: 'application/json', buffer: Buffer.from('{"spells":[]}') });
    await expect(page.getByText('Die Datei ist keine')).toBeVisible();

    await call(page.request, 'PUT', '/api/backup/remote', { enabled: true, type: 'folder', folder: '/gibt/es/nicht' });
    await page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(page.getByText('Sicherung angelegt')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: /neue Benachrichtigung/ }).click();
    await page.getByText('Die externe Sicherung ist fehlgeschlagen').first().click();
    await page.waitForURL('**/admin/status');
    await call(page.request, 'PUT', '/api/backup/remote', { enabled: false, type: 'folder', folder: '/gibt/es/nicht' });
  });
});
