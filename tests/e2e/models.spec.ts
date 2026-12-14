import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('Models v2 screenshots, aligned actions and no developer text in the list', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  await page.getByTestId('nav-models').click();
  await expect(page.getByRole('heading', { name: 'Models and tools' })).toBeVisible();
  await expect(page.getByTestId('model-download-whisper_tiny')).toBeVisible();
  const modelList = page.locator('[data-testid^="model-name-"]');
  for (const name of await modelList.allTextContents()) {
    expect(name).not.toMatch(/https:\/\/|\.safetensors/i);
  }

  for (const width of [1280, 1024, 800]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await expect(page).toHaveScreenshot(`models-${width}-dark.png`, {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.02,
    });
    const xs = await page.locator('[data-testid^="model-action-"]').evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().left)),
    );
    expect(new Set(xs).size).toBeLessThanOrEqual(1);

    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await expect(page).toHaveScreenshot(`models-${width}-light.png`, {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.02,
    });
  }

  await app.close();
});

test('Download opens Save to, queues the item and updates the dock', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  await page.getByTestId('nav-models').click();
  await page.getByTestId('model-download-whisper_tiny').click();
  await expect(page.getByRole('dialog', { name: 'Save to' })).toBeVisible();
  await page.getByRole('button', { name: 'Start download' }).click();
  await expect(page.getByTestId('models-download-dock')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Cancel all' }).click();
  await app.close();
});
