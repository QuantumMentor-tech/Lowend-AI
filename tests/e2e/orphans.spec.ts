import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launchApp } from './helpers';

async function forceKillMain(pid: number): Promise<void> {
  if (process.platform !== 'win32') {
    process.kill(pid, 'SIGKILL');
    return;
  }
  const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  await new Promise<void>((resolve) => {
    execFile(taskkill, ['/PID', String(pid), '/F'], () => resolve());
  });
}

test('killing the app leaves no supervised engine running', async ({ browserName: _browserName }, testInfo) => {
  const userDataDir = testInfo.outputPath('userData');
  const first = await launchApp(userDataDir);

  const workerPid = await first.page.evaluate(async () => {
    const api = (
      window as unknown as {
        lowend: { processes: { status(): Promise<{ kind: string; pid: number | null; running: boolean }[]> } };
      }
    ).lowend;
    const engines = await api.processes.status();
    return engines.find((engine) => engine.kind === 'worker')?.pid ?? null;
  });
  expect(typeof workerPid).toBe('number');

  const logPath = path.join(userDataDir, 'logs', 'app.log');
  let mainPid: number | null = null;
  for (let i = 0; i < 100 && mainPid === null; i += 1) {
    try {
      for (const line of fs.readFileSync(logPath, 'utf8').split(/\r?\n/)) {
        if (!line.includes('"message":"app starting"')) continue;
        const parsed = JSON.parse(line) as { meta?: { pid?: number } };
        if (typeof parsed.meta?.pid === 'number') mainPid = parsed.meta.pid;
      }
    } catch {
      /* the log is not written yet */
    }
    if (mainPid === null) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(typeof mainPid).toBe('number');

  await forceKillMain(mainPid as number);

  let alive = true;
  for (let i = 0; i < 100; i += 1) {
    try {
      process.kill(workerPid as number, 0);
    } catch {
      alive = false;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(alive).toBe(false);
});
