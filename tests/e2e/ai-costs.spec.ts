import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('AI tools explain the missing provider and never charge silently', async ({
  browserName: _browserName,
}, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  try {
    // Fresh profile: no API key, so every paid action is blocked and priced as unavailable.
    const writerBadge = page.getByTestId('cost-badge-writer');
    await expect(writerBadge).toBeVisible();
    await expect(writerBadge).toHaveAttribute('data-available', 'false');
    await expect(writerBadge).toContainText('no provider');

    await page.getByLabel('Topic', { exact: true }).fill('a lighthouse');
    await expect(page.getByTestId('writer-generate')).toBeDisabled();
    await expect(page.getByText(/Add an API key in Settings/)).toBeVisible();

    // Hook and improve badges are present on the script tools as well.
    await expect(page.getByTestId('cost-badge-hook')).toHaveAttribute('data-available', 'false');
    await expect(page.getByTestId('cost-badge-improve')).toHaveAttribute('data-available', 'false');

    // The ledger starts empty and reports zero spend.
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('ledger-calls')).toHaveText('0');
    await expect(page.getByTestId('ledger-empty')).toBeVisible();
  } finally {
    await app.close();
  }
});
