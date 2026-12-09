import { expect, test, type Page } from '@playwright/test';
import { launchApp } from './helpers';

function blocked(overrides: { id: string; detail: string; fix: string }): string {
  const base = [
    { id: 'script', label: 'Script', detail: '4 scenes ready', status: 'pass', fix: null },
    { id: 'voice', label: 'Voice engine', detail: 'edge voice', status: 'pass', fix: null },
    { id: 'pictures', label: 'Pictures', detail: 'All 4 scenes have a picture', status: 'pass', fix: null },
    { id: 'sources', label: 'Models & keys', detail: 'Picture source ready', status: 'pass', fix: null },
    { id: 'disk', label: 'Disk space', detail: '120.0 GB free', status: 'pass', fix: null },
    { id: 'estimate', label: 'Estimate', detail: '1 min · $0', status: 'pass', fix: null },
  ];
  const checks = base.map((check) =>
    check.id === overrides.id
      ? { ...check, detail: overrides.detail, status: 'fail', fix: overrides.fix }
      : check,
  );
  return JSON.stringify({
    checks,
    blocking: [overrides.id],
    estimate: { lowUsd: 0, highUsd: 0, lowSec: 60, highSec: 120, currency: 'USD' },
    warnings: [],
    ready: false,
  });
}

async function openBuild(page: Page): Promise<void> {
  await page.getByTestId('load-sample').click();
  await page.getByTestId('build-storyboard').click();
  await page.getByTestId('storyboard-workbench').waitFor();
  await page.getByTestId('stage-build').click();
  await page.getByTestId('build-preflight').waitFor();
}

test('failure injection: low disk blocks Start and points to storage', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: blocked({
      id: 'disk',
      detail: '0.3 GB free — about 2.0 GB needed',
      fix: 'storage',
    }),
  });
  try {
    await openBuild(page);
    await expect(page.getByTestId('build-check-disk')).toHaveAttribute('data-status', 'fail');
    await expect(page.getByTestId('build-blocked')).toContainText('0.3 GB free');
    await expect(page.getByTestId('build-fix-disk')).toBeVisible();
    await expect(page.getByTestId('build-start')).toBeDisabled();
  } finally {
    await app.close();
  }
});

test('failure injection: offline provider explains what to do', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: blocked({
      id: 'sources',
      detail: 'The image provider is offline. Check your connection or switch to stock pictures.',
      fix: 'models',
    }),
  });
  try {
    await openBuild(page);
    await expect(page.getByTestId('build-check-sources')).toHaveAttribute('data-status', 'fail');
    await expect(page.getByTestId('build-blocked')).toContainText('provider is offline');
    await expect(page.getByTestId('build-fix-sources')).toBeVisible();
    await expect(page.getByTestId('build-start')).toBeDisabled();
  } finally {
    await app.close();
  }
});

test('failure injection: a missing picture names the scene and the fix', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: blocked({
      id: 'pictures',
      detail: '2 scenes have no picture. Open the Storyboard to add or generate them.',
      fix: 'visuals',
    }),
  });
  try {
    await openBuild(page);
    await expect(page.getByTestId('build-check-pictures')).toHaveAttribute('data-status', 'fail');
    await expect(page.getByTestId('build-blocked')).toContainText('2 scenes have no picture');
    await expect(page.getByTestId('build-fix-pictures')).toBeVisible();
    await expect(page.getByTestId('build-start')).toBeDisabled();
  } finally {
    await app.close();
  }
});
