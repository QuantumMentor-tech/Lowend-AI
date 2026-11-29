import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { ProcessSupervisor, type EngineStartOptions } from '../../src/core/process/supervisor';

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
});
