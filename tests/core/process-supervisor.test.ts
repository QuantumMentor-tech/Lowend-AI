import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  ProcessSupervisor,
  findFreePort,
  isAbsoluteExecutable,
  readableExitError,
  type EngineStartOptions,
} from '../../src/core/process/supervisor';
import { createWindowsJobObject } from '../../src/core/process/job-object';

function fakeChild(): ChildProcess {
  const child = new EventEmitter() as ChildProcess;
  Object.assign(child, { pid: 1234, connected: true, kill: vi.fn(), send: vi.fn() });
  return child;
}

class FakeClock {
  now = 0;
  private tasks: Array<{ fn: () => void; at: number; cancelled: boolean }> = [];

  tick(ms: number): void {
    this.now += ms;
    for (const task of [...this.tasks]) {
      if (!task.cancelled && task.at <= this.now) {
        task.cancelled = true;
        task.fn();
      }
    }
  }

  schedule = (fn: () => void, delayMs: number): { cancel(): void } => {
    const task = { fn, at: this.now + delayMs, cancelled: false };
    this.tasks.push(task);
    return { cancel: () => { task.cancelled = true; } };
  };
}

function options(overrides: Partial<EngineStartOptions> = {}): EngineStartOptions {
  return {
    id: 'test-engine',
    kind: 'other',
    spawn: () => fakeChild(),
    ...overrides,
  };
}

describe('ProcessSupervisor', () => {
  it('restarts a crashed long-lived child with exponential backoff', () => {
    const clock = new FakeClock();
    const children: ChildProcess[] = [];
    const supervisor = new ProcessSupervisor();
    const handle = supervisor.start(options({
      spawn: () => {
        const child = fakeChild();
        children.push(child);
        return child;
      },
      restart: { maxAttempts: 2, baseDelayMs: 100, maxDelayMs: 500 },
      now: () => clock.now,
      schedule: clock.schedule,
    }));

    children[0].emit('exit', 1);
    expect(handle.status().state).toBe('restarting');
    clock.tick(100);
    expect(children).toHaveLength(2);
    expect(handle.status().restarts).toBe(1);

    children[1].emit('exit', 1);
    clock.tick(200);
    expect(children).toHaveLength(3);
    expect(handle.status().restarts).toBe(2);

    children[2].emit('exit', 1);
    expect(handle.status().state).toBe('failed');
    clock.tick(1000);
    expect(children).toHaveLength(3);
  });

  it('removes transient children when they exit without restarting', () => {
    const supervisor = new ProcessSupervisor();
    const child = fakeChild();
    const handle = supervisor.start(options({ spawn: () => child, transient: true }));
    child.emit('exit', 0);
    expect(handle.status().state).toBe('stopped');
    expect(supervisor.status()).toEqual([]);
  });

  it('marks an unresponsive child unhealthy and restarts it', () => {
    const clock = new FakeClock();
    const children: ChildProcess[] = [];
    const supervisor = new ProcessSupervisor();
    supervisor.start(options({
      spawn: () => {
        const child = fakeChild();
        children.push(child);
        return child;
      },
      health: { pingMs: 500, pingMessage: { type: 'ping' }, heartbeatTimeoutMs: 1000 },
      now: () => clock.now,
      schedule: clock.schedule,
    }));

    clock.tick(1501);
    expect(children[0].kill).toHaveBeenCalled();
    clock.tick(500);
    expect(children).toHaveLength(2);
  });

  it('sends the graceful stop message before escalating to a kill', async () => {
    const supervisor = new ProcessSupervisor();
    const child = fakeChild();
    const handle = supervisor.start(options({
      spawn: () => child,
      send: (child, message) => child.send?.(message as Parameters<NonNullable<ChildProcess['send']>>[0]),
      gracefulMessage: { type: 'shutdown' },
      stop: { timeoutMs: 100 },
      schedule: (fn, ms) => {
        const timer = setTimeout(fn, ms);
        return { cancel: () => clearTimeout(timer) };
      },
    }));
    const stopped = handle.stop();
    expect(child.send).toHaveBeenCalledWith({ type: 'shutdown' });
    child.emit('exit', 0);
    await stopped;
    expect(handle.status().state).toBe('stopped');
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('stops every engine on shutdown', async () => {
    const supervisor = new ProcessSupervisor();
    const children: ChildProcess[] = [];
    const spawn = (): ChildProcess => {
      const child = fakeChild();
      children.push(child);
      return child;
    };
    const first = supervisor.start(options({ id: 'one', spawn })).status();
    const second = supervisor.start(options({ id: 'two', spawn })).status();
    expect(first.running && second.running).toBe(true);
    const stopping = supervisor.stopAll();
    children.forEach((child) => child.emit('exit', 0));
    await stopping;
    expect(supervisor.status().every((status) => !status.running)).toBe(true);
  });

  it('refuses a relative executable instead of using PATH', () => {
    const supervisor = new ProcessSupervisor();
    const spawn = vi.fn(() => fakeChild());
    const handle = supervisor.start(
      options({
        command: 'ffmpeg',
        spawn,
        restart: { enabled: false },
      }),
    );
    expect(spawn).not.toHaveBeenCalled();
    expect(handle.status().state).toBe('failed');
    expect(handle.status().lastError).toContain('absolute');
  });

  it('maps a Windows DLL exit code to a readable error', () => {
    expect(readableExitError(3221225786, null, 'C:\\tools\\engine.exe')).toContain('required DLL');
  });

  it('picks a free port instead of an occupied one', async () => {
    const occupied = await findFreePort(0);
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(occupied, '127.0.0.1', () => resolve()));
    try {
      const supervisor = new ProcessSupervisor();
      const handle = supervisor.start(
        options({
          command: undefined,
          port: 0,
          spawn: () => fakeChild(),
          restart: { enabled: false },
        }),
      );
      for (let i = 0; i < 50 && handle.status().port === null; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(handle.status().port).toBeTypeOf('number');
      expect(handle.status().port).not.toBe(occupied);
      expect(isAbsoluteExecutable(process.execPath)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reuses an already-running engine only when its health check passes', async () => {
    const port = await findFreePort(0);
    const server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200);
        res.end('ok');
      } else {
        res.writeHead(500);
        res.end('no');
      }
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', () => resolve()));
    try {
      const supervisor = new ProcessSupervisor();
      const spawn = vi.fn(() => fakeChild());
      const handle = supervisor.start(
        options({
          id: 'reuse',
          spawn,
          port,
          reuseExisting: true,
          health: { check: `http://127.0.0.1:${port}/health`, checkMs: 60_000 },
          restart: { enabled: false },
        }),
      );
      for (let i = 0; i < 100 && !handle.status().ready; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(spawn).not.toHaveBeenCalled();
      expect(handle.status().running).toBe(true);
      expect(handle.status().ready).toBe(true);
      expect(handle.status().port).toBe(port);
      await handle.stop();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('does not reuse a busy port when the health check fails', async () => {
    const port = await findFreePort(0);
    const server = http.createServer((_req, res) => {
      res.writeHead(500);
      res.end('unhealthy');
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', () => resolve()));
    try {
      const supervisor = new ProcessSupervisor();
      const spawn = vi.fn(() => fakeChild());
      const handle = supervisor.start(
        options({
          id: 'busy',
          spawn,
          port,
          reuseExisting: true,
          health: { check: `http://127.0.0.1:${port}/health`, checkMs: 60_000 },
          restart: { enabled: false },
          stop: { timeoutMs: 20 },
        }),
      );
      for (let i = 0; i < 100 && spawn.mock.calls.length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(spawn).toHaveBeenCalled();
      expect(handle.status().lastError ?? '').not.toContain('Reusing');
      await handle.stop();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.skipIf(process.platform !== 'win32')(
    'starts an executable whose path contains spaces',
    async () => {
      const dir = path.join(os.tmpdir(), `lowend path with spaces ${Date.now()}`);
      const logDir = path.join(dir, 'logs');
      fs.mkdirSync(dir, { recursive: true });
      const source = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
      const exe = path.join(dir, 'safe copy.exe');
      fs.copyFileSync(source, exe);

      const supervisor = new ProcessSupervisor({ logDir });
      const handle = supervisor.start({
        id: 'spaces',
        kind: 'other',
        label: 'Spaces',
        command: exe,
        args: ['/c', 'echo hello-from-spaces'],
        restart: { enabled: false },
      });
      for (let i = 0; i < 100 && handle.status().running; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
      const logFile = handle.status().logFile;
      expect(logFile).toBeTruthy();
      expect(fs.readFileSync(logFile as string, 'utf8')).toContain('hello-from-spaces');
      await supervisor.stopAll();
      fs.rmSync(dir, { recursive: true, force: true });
    },
    20_000,
  );

  it.skipIf(process.platform !== 'win32')(
    'kills a running engine when the job object closes (app crash/force quit)',
    async () => {
      const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-job-'));
      const job = await createWindowsJobObject({ cacheDir });
      expect(job).not.toBeNull();
      if (!job) return;
      const supervisor = new ProcessSupervisor();
      supervisor.attachJobObject(job);
      const handle = supervisor.start({
        id: 'orphan-test',
        kind: 'other',
        label: 'Orphan test',
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        restart: { enabled: false },
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      });
      for (let i = 0; i < 100 && handle.status().pid === null; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const pid = handle.status().pid;
      expect(pid).toBeTypeOf('number');
      expect(() => process.kill(pid as number, 0)).not.toThrow();

      job.close();
      let alive = true;
      for (let i = 0; i < 100; i += 1) {
        try {
          process.kill(pid as number, 0);
        } catch {
          alive = false;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(alive).toBe(false);
      await supervisor.stopAll();
      fs.rmSync(cacheDir, { recursive: true, force: true });
    },
    30_000,
  );
});
