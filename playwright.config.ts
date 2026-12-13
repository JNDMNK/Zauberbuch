import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser-Tests (Smoke-Tests) gegen den gebauten Server mit frischer Datenbank.
 * Vorher `npm run build`; lokal mit vorinstalliertem Chromium: PW_CHROMIUM=/pfad/zu/chromium npm run e2e
 */
const PORT = Number(process.env.E2E_PORT ?? 8090);
/** Test-Postfach: Mails (Einladungen) landen als mails.jsonl in diesem Ordner */
export const OUTBOX = join(tmpdir(), `zauberbuch-e2e-outbox-${PORT}`);

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'de-DE',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: 'bash e2e/start-server.sh',
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT), SMTP_HOST: 'json', APP_URL: `http://localhost:${PORT}`, MAIL_OUTBOX_DIR: OUTBOX },
  },
});
