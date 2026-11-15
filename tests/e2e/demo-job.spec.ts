import { expect, test } from '@playwright/test';
import { launchApp, openSetup, progressValue } from './helpers';

test('demo job: progress, pause, resume, done', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  try {
    await openSetup(page);
    await page.getByTestId('demo-start').click();

    const status = page.getByTestId('job-status');
    await expect(status).toHaveAttribute('data-status', 'running', { timeout: 20_000 });
    await expect
      .poll(async () => progressValue(page), { timeout: 30_000, intervals: [200] })
      .toBeGreaterThanOrEqual(20);

    await page.getByTestId('demo-pause').click();
    await expect(status).toHaveAttribute('data-status', 'paused', { timeout: 20_000 });

    const paused = await progressValue(page);
    await page.waitForTimeout(1500);
    expect(await progressValue(page)).toBe(paused);

    await page.getByTestId('demo-resume').click();
    await expect(status).toHaveAttribute('data-status', 'running', { timeout: 20_000 });
    await expect(status).toHaveAttribute('data-status', 'done', { timeout: 60_000 });

    await expect(page.getByTestId('job-progress')).toHaveAttribute('data-progress', '100');
    await expect(page.getByTestId('job-step-9')).toHaveAttribute('data-status', 'done');
  } finally {
    await app.close();
  }
});
