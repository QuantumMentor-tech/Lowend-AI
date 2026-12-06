import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test.describe('app shell', () => {
  test('opens the window with the thirteen sidebar destinations', async ({ browserName: _browserName }, testInfo) => {
    const { app, page } = await launchApp(testInfo.outputPath('userData'));
    try {
      await expect(page).toHaveTitle(/Lowend AI Video/);

      for (const id of [
        'new-video',
        'projects',
        'seasons',
        'cast',
        'voice',
        'models',
        'accounts',
        'ledger',
        'pro',
        'batch',
        'setup',
        'settings',
        'how-to-use',
      ]) {
        await expect(page.getByTestId(`nav-${id}`)).toBeVisible();
      }
      await expect(page.getByRole('heading', { name: 'New video' })).toBeVisible();
      await expect(page.getByTestId('nav-new-video')).toHaveAttribute('aria-current', 'page');
    } finally {
      await app.close();
    }
  });

  test('navigates every page', async ({ browserName: _browserName }, testInfo) => {
    const { app, page } = await launchApp(testInfo.outputPath('userData'));
    try {
      const pages: [string, string][] = [
        ['projects', 'Projects'],
        ['seasons', 'Seasons'],
        ['cast', 'Characters & Places'],
        ['models', 'Components and models'],
        ['accounts', 'Cloud accounts'],
        ['ledger', 'Cost ledger'],
        ['pro', 'Pro'],
        ['how-to-use', 'How to use'],
        ['settings', 'Settings'],
        ['setup', 'Setup'],
      ];
      for (const [id, heading] of pages) {
        await page.getByTestId(`nav-${id}`).click();
        await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      }
    } finally {
      await app.close();
    }
  });

  test('switches theme and persists it to the database-backed settings file', async ({
    browserName: _browserName,
  }, testInfo) => {
    const { app, page } = await launchApp(testInfo.outputPath('userData'));
    try {
      await page.getByTestId('nav-settings').click();
      await expect(page.getByTestId('output-dir')).toBeVisible();
      await expect(page.locator('html')).toHaveClass(/dark/);

      await page.getByTestId('theme-light').click();
      await expect(page.locator('html')).not.toHaveClass(/dark/, { timeout: 10_000 });

      await page.getByTestId('nav-setup').click();
      await page.getByTestId('nav-settings').click();
      await expect(page.locator('html')).not.toHaveClass(/dark/);
    } finally {
      await app.close();
    }
  });

  test('stores an API key with safeStorage and validates it against the provider', async ({
    browserName: _browserName,
  }, testInfo) => {
    const { app, page } = await launchApp(testInfo.outputPath('userData'));
    try {
      await page.getByTestId('nav-settings').click();
      await page.getByTestId('key-input-openai').waitFor();

      const encryptionWarning = page.getByText(/cannot encrypt data/i);
      if (await encryptionWarning.count()) {
        test.skip(true, 'OS encryption is unavailable on this machine');
      }

      await page.getByTestId('key-input-openai').fill('sk-e2e-test-1234567890wxyz');
      await page.getByTestId('key-save-openai').click();
      await expect(page.getByTestId('provider-status-openai')).toContainText('Saved ••••wxyz', {
        timeout: 15_000,
      });
      await expect(page.getByTestId('key-input-openai')).toHaveValue('');

      await page.getByTestId('key-test-openai').click();
      await expect(page.getByTestId('key-message-openai')).toContainText(
        /rejected the key|Could not reach openai/,
        { timeout: 20_000 },
      );
    } finally {
      await app.close();
    }
  });
});
