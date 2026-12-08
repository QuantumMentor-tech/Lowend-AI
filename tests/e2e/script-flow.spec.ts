import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = old keeper]',
  '[CAST: Finn = a boy]',
  '[PLACE: Lighthouse = white tower]',
  '[PLACE: Harbor = small port]',
  '',
  '# Chapter 1',
  '[IMG: @Mara at the @Lighthouse]',
  'Mara climbed the stairs. Wind howled.',
  '@Mara: Another storm.',
  '[IMG: @Finn at the @Harbor]',
  'A boy waited.',
  '@Finn: Hello there friend.',
  '',
  '# Chapter 2',
  '[IMG: Dawn over the @Harbor]',
  'Morning came.',
].join('\n');

/** The script box is an implicit <label>; role+name is unambiguous. */
function scriptBox(page: import('@playwright/test').Page) {
  return page.getByRole('textbox', { name: 'Script' });
}

test('script workspace: doctor, storyboard, merge and send back', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  try {
    await scriptBox(page).fill(SCRIPT);
    await expect(page.getByTestId('stats')).toContainText('3 scenes');
    await expect(page.getByTestId('stats')).toContainText('16 words');
    await expect(page.getByText('No problems found.')).toBeVisible();

    await page.getByTestId('build-storyboard').click();
    await expect(page.getByTestId('scene-tile-0')).toBeVisible();
    await page.getByTestId('scene-tile-0').click();
    await expect(page.getByTestId('scene-inspector')).toContainText('Mara');
    await expect(page.getByTestId('scene-inspector')).toContainText('Lighthouse');

    await page.getByTestId('scene-inspector').getByRole('button', { name: 'Merge', exact: true }).click();
    await expect(page.getByTestId('scene-tile-2')).toHaveCount(0);

    await page.getByTestId('storyboard-workbench').getByRole('button', { name: 'Send back to script' }).click();
    await page.getByTestId('stage-script').click();
    await expect(scriptBox(page)).toHaveValue(/Mara climbed the stairs\. Wind howled\. A boy waited\./);
  } finally {
    await app.close();
  }
});

test('script workspace: one-click Doctor fix and AI prompt copy', async ({ browserName: _browserName }, testInfo) => {
  const { app, page } = await launchApp(testInfo.outputPath('userData'));
  try {
    await scriptBox(page).fill('[TITLE: Hello\n[IMG: x]\nWords here.');
    await page.getByRole('button', { name: 'Fix: Rewrite as [TITLE: Hello]' }).click();
    await expect(page.getByText('No problems found.')).toBeVisible();
    await expect(scriptBox(page)).toHaveValue(/^\[TITLE: Hello\]\n/);

    await page.getByTestId('copy-prompt-single').click();
    await expect(page.getByRole('status').or(page.getByRole('alert'))).toBeVisible({ timeout: 10_000 });
  } finally {
    await app.close();
  }
});
