import { expect, test, type Page } from '@playwright/test';
import { launchApp } from './helpers';

const READY_PREFLIGHT = JSON.stringify({
  checks: [
    { id: 'script', label: 'Script', detail: '4 scenes ready', status: 'pass', fix: null },
    { id: 'voice', label: 'Voice engine', detail: 'edge voice', status: 'pass', fix: null },
    { id: 'pictures', label: 'Pictures', detail: 'Stock pictures will be filled during the build', status: 'warn', fix: 'visuals' },
    { id: 'sources', label: 'Models & keys', detail: 'Stock pictures ready', status: 'pass', fix: null },
    { id: 'disk', label: 'Disk space', detail: '120.0 GB free', status: 'pass', fix: null },
    { id: 'estimate', label: 'Estimate', detail: '1 min – 2 min · $0', status: 'pass', fix: null },
  ],
  blocking: [],
  estimate: { lowUsd: 0, highUsd: 0, lowSec: 60, highSec: 120, currency: 'USD' },
  warnings: ['2 pictures will be generated during the build.'],
  ready: true,
});

const STAGES = [
  { id: 'script', marker: 'stats', shot: 'journey-1-create' },
  { id: 'storyboard', marker: 'storyboard-workbench', shot: 'journey-2-storyboard' },
  { id: 'voice', marker: 'storyteller-voice', shot: 'journey-3-voice' },
  { id: 'look', marker: 'look-preview', shot: 'journey-4-look' },
  { id: 'music', marker: 'music-mood', shot: 'journey-5-music' },
  { id: 'build', marker: 'build-preflight', shot: 'journey-6-build' },
] as const;

// The host's FFmpeg installation and GPU determine this text independently of the test preflight.
const snapshotStyle = '[data-testid="build-encoding-details"], [data-testid="render-ffmpeg-missing"] { display: none !important; }';

async function loadSample(page: Page): Promise<void> {
  await page.getByTestId('load-sample').click();
  await expect(page.getByRole('textbox', { name: 'Script' })).toHaveValue(/The Last Ferry/);
  const build = page.getByTestId('build-storyboard');
  await expect(build).toBeEnabled();
  await build.click();
  await page.getByTestId('storyboard-workbench').waitFor();
}

async function setTheme(page: Page, theme: 'dark' | 'light'): Promise<void> {
  await page.evaluate(async (next) => {
    const api = (window as { lowend?: { settings: { update(input: unknown): Promise<unknown> } } }).lowend;
    await api?.settings.update({ theme: next });
  }, theme);
  if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/);
  else await expect(page.locator('html')).not.toHaveClass(/dark/);
}

async function openStage(page: Page, stage: (typeof STAGES)[number]): Promise<void> {
  await page.getByTestId(`stage-${stage.id}`).click();
  await expect(page.getByTestId(stage.marker).first()).toBeVisible();
  if (stage.id === 'storyboard') {
    await expect(page.getByTestId('prompt-tag-linter')).toBeVisible();
  }
  await page.locator('main').evaluate((main) => { main.scrollTop = 0; });
}

test('journey: every stage renders in dark and light, and the build is reachable', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: READY_PREFLIGHT,
  });
  try {
    await loadSample(page);
    await page.addStyleTag({ content: snapshotStyle });

    for (const stage of STAGES) {
      await openStage(page, stage);
      await expect(page.locator('main')).toHaveScreenshot(`${stage.shot}-dark.png`, {
        animations: 'disabled',
        caret: 'hide',
        maxDiffPixelRatio: 0.002,
      });
    }

    await expect(page.getByTestId('build-check-disk')).toHaveAttribute('data-status', 'pass');
    await expect(page.getByTestId('build-mode-preview')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('build-mode-full')).toBeVisible();
    await expect(page.getByTestId('build-mode-changed')).toBeVisible();
    await expect(page.getByTestId('build-start')).toBeVisible();

    await setTheme(page, 'light');
    for (const stage of STAGES) {
      await openStage(page, stage);
      await expect(page.locator('main')).toHaveScreenshot(`${stage.shot}-light.png`, {
        animations: 'disabled',
        caret: 'hide',
        maxDiffPixelRatio: 0.002,
      });
    }
  } finally {
    await app.close();
  }
});

test('the main workflow keeps advanced controls available behind their labels', async ({}, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: READY_PREFLIGHT,
  });
  try {
    await loadSample(page);
    const inspector = page.getByTestId('scene-inspector');
    if (!(await inspector.isVisible())) await page.getByRole('button', { name: 'Show scene details' }).click();
    await expect(inspector.getByRole('button', { name: 'Import media', exact: true })).toBeVisible();
    const camera = inspector.getByTestId('storyboard-camera-settings');
    await expect(camera).not.toHaveAttribute('open', '');
    await camera.locator('summary').press('Enter');
    await expect(camera).toHaveAttribute('open', '');

    await page.getByTestId('stage-voice').click();
    await expect(page.getByTestId('storyteller-voice')).toBeVisible();
    const captionSetup = page.getByTestId('voice-caption-setup');
    await expect(page.getByTestId('whisper-bin')).toBeHidden();
    await captionSetup.locator('summary').click();
    await expect(page.getByTestId('whisper-bin')).toBeVisible();

    await page.getByTestId('stage-look').click();
    await expect(page.getByTestId('look-caption-style')).toBeVisible();
    await expect(page.getByTestId('look-grade-mode')).toBeHidden();
    await page.getByTestId('look-color-settings').locator('summary').click();
    await expect(page.getByTestId('look-grade-mode')).toBeVisible();
    await page.getByTestId('look-color-settings').locator('summary').click();
    await expect(page.getByTestId('look-grade-mode')).toBeHidden();

    await page.getByTestId('stage-music').click();
    await expect(page.getByTestId('music-preview30')).toBeVisible();
    await expect(page.getByTestId('music-mix-settings')).not.toHaveAttribute('open', '');
    await page.getByTestId('music-mix-settings').locator('summary').click();
    await expect(page.getByTestId('music-mix-settings')).toHaveAttribute('open', '');
  } finally {
    await app.close();
  }
});

test('keyboard: the skip link is the first stop and reaches the main landmark', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: READY_PREFLIGHT,
  });
  try {
    await page.keyboard.press('Tab');
    const skip = page.getByTestId('skip-link');
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  } finally {
    await app.close();
  }
});

test('copy: no developer wording appears on the main journey', async ({ browserName: _b }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'), {
    LOWEND_TEST_PREFLIGHT: READY_PREFLIGHT,
  });
  try {
    await loadSample(page);
    await page.getByTestId('stage-build').click();
    await page.getByTestId('build-preflight').waitFor();
    const text = (await page.locator('main').innerText()).toLowerCase();
    for (const banned of ['ipc', 'sqlite', 'worker process', 'database', 'todo', 'fixme', 'lorem ipsum']) {
      expect(text, `developer wording: ${banned}`).not.toContain(banned);
    }
  } finally {
    await app.close();
  }
});
