// Captures UI screenshots from the real Electron app (used for review/docs).
import { _electron as electron } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const outDir = path.join(process.cwd(), 'docs', 'screenshots');
mkdirSync(outDir, { recursive: true });
const userData = mkdtempSync(path.join(tmpdir(), 'lowend-shots-'));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.LOWEND_USER_DATA_DIR = userData;

const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env });
const page = await app.firstWindow();
await page.waitForSelector('[data-testid="nav-new-video"]');

const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name) });
  console.info('saved ' + name);
};

await page.waitForTimeout(500);
await shot('01-new-video-dark.png');

const SAMPLE = [
  '[TITLE: The Quiet Lighthouse]',
  '[THUMBNAIL: A lamp in the fog]',
  '[CAST: Mara = a woman in her sixties, grey braid, yellow raincoat]',
  '[CAST: Finn = a curious nine year old, red boots]',
  '[PLACE: Lighthouse = a white stone tower on a cliff at dusk]',
  '',
  '# Chapter 1: The Storm',
  '[IMG: Wide shot of @Lighthouse under dark clouds, @Mara climbing the stairs]',
  'Every evening Mara climbed the long stairs to light the lamp.',
  '@Mara: Another night, another storm.',
  '[IMG: Close up of @Finn at the door, rain on his coat]',
  'Far below, a small boy knocked on the heavy door.',
  '@Finn: Please, can I wait inside?',
].join('\n');

await page.getByRole('textbox', { name: 'Script' }).fill(SAMPLE);
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 240));
await shot('08-create-script.png');

await page.getByTestId('build-storyboard').click();
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
await shot('09-storyboard.png');

await page.getByTestId('pacing-normal').click();
await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
await shot('13-visuals.png');
await page.getByTestId('tab-create').click();
await page.waitForTimeout(200);

await page.getByTestId('nav-setup').click();
await page.getByTestId('demo-start').click();
await page.waitForTimeout(3200);
await shot('02-setup-demo-running.png');

await page.waitForTimeout(9000);
await shot('03-setup-demo-done.png');

await page.getByTestId('nav-settings').click();
await page.waitForTimeout(300);
await shot('04-settings-dark.png');

await page.getByTestId('key-input-openai').fill('sk-demo-1234567890abcd');
await page.getByTestId('key-save-openai').click();
await page.waitForTimeout(400);
await page.getByTestId('key-test-openai').click();
await page.waitForTimeout(900);
await shot('05-api-keys.png');

await page.getByTestId('theme-light').click();
await page.waitForTimeout(600);
await shot('06-settings-light.png');

await page.getByTestId('nav-how-to-use').click();
await page.waitForTimeout(300);
await shot('07-how-to-use-light.png');

// Seed a dummy key so the CostEstimator can price calls without any network use.
await page.getByTestId('nav-settings').click();
await page.getByTestId('key-input-openrouter').fill('sk-or-v1-demo-key-123456');
await page.getByTestId('key-save-openrouter').click();
await page.waitForTimeout(500);

await page.getByTestId('nav-new-video').click();
await page.getByTestId('tab-create').click();
await page.getByLabel('Topic', { exact: true }).fill('a lighthouse keeper and a lost boy');
await page.waitForTimeout(900);
await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 300));
await shot('10-ai-tools.png');

await page.getByTestId('nav-settings').click();
await page.waitForTimeout(400);
await page.evaluate(() => {
  const main = document.querySelector('main');
  if (main) main.scrollTo(0, main.scrollHeight);
});
await page.waitForTimeout(300);
await shot('11-cost-ledger.png');

await page.getByTestId('nav-voice').click();
await page.getByTestId('mode-per-character').click();
await page.getByTestId('template-bedtime').click();
await page.waitForTimeout(500);
await shot('12-voice-studio.png');

await app.close();
rmSync(userData, { recursive: true, force: true });
console.info('done');
