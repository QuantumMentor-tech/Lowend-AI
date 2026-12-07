import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('dev UI kit renders every component in dark and light themes', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  await page.evaluate(() => {
    window.location.hash = '#/dev/ui-kit';
  });
  await expect(page.getByTestId('ui-kit')).toBeVisible();
  await expect(page.getByText('Primary action').first()).toBeVisible();

  await expect(page).toHaveScreenshot('ui-kit-dark.png', {
    fullPage: true,
    animations: 'disabled',
  });

  await page.getByTestId('ui-kit-theme').click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page).toHaveScreenshot('ui-kit-light.png', {
    fullPage: true,
    animations: 'disabled',
  });

  await app.close();
});
