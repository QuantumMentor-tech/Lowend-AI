import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('voice studio: templates autosave, mode switches and narration is gated on a storyboard', async ({
  browserName: _browserName,
}, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  try {
    await page.getByTestId('nav-voice').click();
    await expect(page.getByRole('heading', { name: 'Voice Studio' })).toBeVisible();

    // Autosave: applying a template changes the speed with no Save step.
    await page.getByTestId('template-bedtime').click();
    const speed = page.getByTestId('storyteller-speed');
    await expect(speed).toHaveValue('0.85');

    // The choice survives a trip to another page and back.
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('nav-voice').click();
    await expect(speed).toHaveValue('0.85');

    // Per-character mode persists too.
    await page.getByTestId('mode-per-character').click();
    await expect(page.getByTestId('mode-per-character')).toHaveAttribute('aria-pressed', 'true');

    // Without a storyboard the render button explains itself instead of failing.
    await page.getByTestId('render-narration').click();
    await expect(page.getByTestId('voice-message')).toContainText('Build a storyboard');

    // Captions need audio first.
    await expect(page.getByTestId('export-captions')).toBeDisabled();
  } finally {
    await app.close();
  }
});
