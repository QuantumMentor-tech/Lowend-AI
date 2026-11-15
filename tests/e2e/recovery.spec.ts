import { expect, test } from '@playwright/test';
import { killApp, launchApp, openSetup, progressValue } from './helpers';

test('killing the app mid-run recovers the job on restart and finishes it', async ({
  browserName: _browserName,
}, testInfo) => {
  const userDataDir = testInfo.outputPath('userData');
  const first = await launchApp(userDataDir);
  await openSetup(first.page);
  await first.page.getByTestId('demo-start').click();
  await expect(first.page.getByTestId('job-status')).toHaveAttribute('data-status', 'running', {
    timeout: 20_000,
  });
  await expect
    .poll(async () => progressValue(first.page), { timeout: 30_000, intervals: [200] })
    .toBeGreaterThanOrEqual(20);

  // Simulate a crash: terminate the app process without a graceful quit.
  await killApp(first.app);

  // Same user-data folder, so the same database is reopened.
  const second = await launchApp(userDataDir);
  try {
    await second.page.getByTestId('nav-setup').click();
    const status = second.page.getByTestId('job-status');

    await expect(status).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
    await expect(second.page.getByTestId('job-recovered')).toContainText('Recovered 1 time');
    await expect(second.page.getByTestId('job-progress')).toHaveAttribute('data-progress', '100');
  } finally {
    await second.app.close();
  }
});
