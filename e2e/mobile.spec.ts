import { expect, test } from '@playwright/test';
import { ADMIN, login } from './helpers';

test('Handy: Menü öffnet die Navigation', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.getByRole('button', { name: 'Menü' }).click();
  await expect(page.getByRole('link', { name: /Infotafel/ }).last()).toBeVisible();
});
