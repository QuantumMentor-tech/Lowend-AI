import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

export interface LaunchResult {
  app: ElectronApplication;
  page: Page;
}

/**
 * Launch the built Electron app against a throwaway user-data folder so tests
 * never read or write real user data.
 */
function cleanEnv(userDataDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  // Some shells (including the CI harness) export this, which makes the
  // "electron" binary behave as plain Node instead of starting the app.
  delete env.ELECTRON_RUN_AS_NODE;
  // userData only holds the bootstrap pointer now; the data root is separate.
  env.LOWEND_USER_DATA_DIR = userDataDir;
  env.LOWEND_DATA_DIR = userDataDir;
  env.NODE_ENV = 'test';
  env.ELECTRON_DISABLE_SECURITY_WARNINGS = '1';
  return env;
}

export async function launchApp(userDataDir: string, extraEnv: Record<string, string> = {}): Promise<LaunchResult> {
  const app = await electron.launch({
    args: ['.'],
    cwd: process.cwd(),
    env: { ...cleanEnv(userDataDir), ...extraEnv },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="nav-new-video"]', { timeout: 30_000 });
  return { app, page };
}

export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId('nav-setup').click();
  await page.getByTestId('demo-start').waitFor();
}

export async function progressValue(page: Page): Promise<number> {
  const raw = await page.getByTestId('job-progress').getAttribute('data-progress');
  return Number(raw ?? '0');
}

/** Hard-kill the app the way a crash would, leaving the worker to notice. */
export async function killApp(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  const exited = new Promise<void>((resolve) => {
    if (proc.exitCode !== null || proc.killed) {
      resolve();
      return;
    }
    proc.once('exit', () => resolve());
  });
  try {
    proc.kill('SIGKILL');
  } catch {
    /* already gone */
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
}
