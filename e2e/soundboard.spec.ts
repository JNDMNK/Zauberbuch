import { expect, test } from '@playwright/test';
import { ADMIN, call, login, storyWithPlayer, unique } from './helpers';

/** kleine gültige WAV-Datei (0,3 s Ton) */
function wav() {
  const n = 2400;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 3) * 9000), 44 + i * 2);
  return b;
}

test('Geräusche: Leiste im DM-Bereich spielt auf der Tisch-Anzeige über der Musik', async ({ page, browser }) => {
  const shot = (p: typeof page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
  await login(page, ADMIN.username, ADMIN.password);
  const { story } = await storyWithPlayer(page, unique('Geraeusche'));
  await page.goto(`/dm/${story.id}`);
  await page.getByRole('button', { name: 'Geräusche', exact: true }).click();
  const bar = page.getByTestId('soundboard');
  await bar.getByRole('button', { name: 'Donner' }).click();
  await expect(page.getByText('Keine Tisch-Anzeige verbunden')).toBeVisible();

  const { path } = await call(page.request, 'POST', `/api/display/stories/${story.id}/token`);
  const music = await page.request.post(`/api/sounds/stories/${story.id}?name=Trommeln`, { headers: { 'X-Requested-With': 'zauberbuch', 'Content-Type': 'audio/wav' }, data: wav() });
  const { sound } = await music.json();
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  // Playwright gilt dem Browser schon als Bedienung der Seite: die Sperre bis zum ersten Klick hier nachstellen
  await tv.addInitScript(() => {
    let clicked = false;
    window.addEventListener('pointerdown', () => (clicked = true), true);
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      get state() {
        return clicked ? super.state : 'suspended';
      }
      resume() {
        return clicked ? super.resume() : new Promise<void>(() => undefined);
      }
    };
  });
  await tv.goto(path);
  await expect(tv.getByTestId('display')).toContainText(story.name);
  const last = tv.getByTestId('display-effect');
  await call(page.request, 'PUT', `/api/display/stories/${story.id}/ambience`, { soundId: sound.id, playing: true, loop: true });

  // der Browser am Fernseher verlangt zuerst einen Klick, danach kommt das wartende Geräusch
  await bar.getByRole('button', { name: 'Donner' }).click();
  await tv.getByTestId('enable-sound').click();
  await expect(last).toHaveAttribute('data-last', 'thunder');
  await expect(tv.getByTestId('enable-sound')).toHaveCount(0);
  const playing = () => tv.locator('audio').evaluate((a: HTMLAudioElement) => !a.paused);
  await expect.poll(playing).toBe(true);
  await bar.getByRole('button', { name: 'Wolfsgeheul' }).click();
  await expect(last).toHaveAttribute('data-last', 'wolf');
  expect(await playing()).toBe(true);

  // eigenes Geräusch: in der Leiste, nicht bei der Musik; die Leiste bleibt beim Wechsel des Bereichs offen
  await bar.locator('input[type=file]').setInputFiles({ name: 'Eulenruf.wav', mimeType: 'audio/wav', buffer: wav() });
  await bar.getByRole('button', { name: 'Eulenruf', exact: true }).click();
  await expect(last).toHaveAttribute('data-last', /^c[a-z0-9]{10,}$/);
  await page.getByRole('link', { name: 'Karten', exact: true }).first().click();
  await expect(page).toHaveURL(/\/maps$/);
  await expect(bar).toBeVisible();
  await shot(page, 'leiste');
  await page.getByRole('button', { name: 'Mehr', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tisch-Anzeige' }).click();
  await expect(page.getByTestId('ambience')).toContainText('Trommeln');
  await expect(page.getByTestId('ambience')).not.toContainText('Eulenruf');
  await page.keyboard.press('Escape');

  await bar.getByLabel('Lautstärke der Geräusche').fill('0.3');
  await expect.poll(async () => (await call(page.request, 'GET', `/api/display/stories/${story.id}`)).ambience.effectVolume).toBe(0.3);
  // auch am eigenen Gerät
  await bar.getByLabel('Auch auf diesem Gerät abspielen').check();
  await bar.getByRole('button', { name: 'Glocke' }).click();
  await expect(page.getByTestId('sound-here')).toHaveAttribute('data-last', 'bell');
  await bar.getByRole('button', { name: 'Anhalten' }).click();
  expect(await playing()).toBe(true);
  page.once('dialog', (d) => void d.accept());
  await bar.getByRole('button', { name: '„Eulenruf“ löschen' }).click();
  await expect(bar.getByText('Eulenruf')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'handy');
  const box = (await bar.boundingBox())!;
  const nav = (await page.getByTestId('bottom-bar').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
});
