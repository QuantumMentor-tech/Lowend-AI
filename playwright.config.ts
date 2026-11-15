import { defineConfig } from '@playwright/test';

/**
 * Electron smoke tests. Playwright drives the packaged renderer through the
 * real Electron binary, so no browser download is required.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: { trace: 'off' },
});
