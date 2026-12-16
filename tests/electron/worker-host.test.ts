import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { JobWorkerHost } from '../../electron/worker-host';
import type { Logger } from '../../electron/logger';

function fakeChild(): ChildProcess {
  const child = new EventEmitter() as ChildProcess;
  Object.assign(child, {
    pid: 4321,
    connected: true,
    kill: vi.fn(),
    send: vi.fn(),
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  });
  return child;
}

function setup() {
  const child = fakeChild();
  const events: unknown[] = [];
  const statuses: unknown[] = [];
  let readyCount = 0;
  const host = new JobWorkerHost({
    workerPath: 'worker.js',
    dbPath: 'db.sqlite',
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Logger,
    onEvent: (event) => events.push(event),
    onStatus: (status) => statuses.push(status),
    onReady: () => {
      readyCount += 1;
      host.send({ type: 'config', outDir: '/exports' });
      host.send({ type: 'keys', keys: {} });
    },
    forkChild: () => child,
  });
  return { child, host, events, statuses, ready: () => readyCount };
}

describe('JobWorkerHost', () => {
  it('buffers start messages until the worker reports ready, then flushes', () => {
    const { child, host, events, ready } = setup();
    host.start();
    host.send({ type: 'start', input: { id: 'a' } } as never);
    expect(child.send).not.toHaveBeenCalled();

    child.emit('message', { type: 'ready', recovered: [] });
    expect(child.send).toHaveBeenNthCalledWith(1, { type: 'config', outDir: '/exports' });
    expect(child.send).toHaveBeenNthCalledWith(2, { type: 'keys', keys: {} });
    expect(child.send).toHaveBeenNthCalledWith(3, { type: 'start', input: { id: 'a' } });
    expect(ready()).toBe(1);
    expect(host.status().ready).toBe(true);
    expect(events).toEqual([]);
  });

  it('forwards job events and heartbeats', () => {
    const { child, host, events } = setup();
    host.start();
    child.emit('message', { type: 'ready', recovered: [] });
    child.emit('message', { type: 'event', event: { type: 'progress', jobId: 'job-1' } });
    expect(events).toHaveLength(1);
    expect(host.status().lastHeartbeatAt).toBeTypeOf('number');
  });

  it('reports restarts when the child exits', () => {
    const { child, host } = setup();
    host.start();
    child.emit('message', { type: 'ready', recovered: [] });
    child.emit('exit', 1);
    expect(host.status().restarts).toBe(1);
    expect(host.status().state).toBe('restarting');
    expect(host.status().ready).toBe(false);
  });

  it('sends shutdown on stop and records the final state', async () => {
    const { child, host, statuses } = setup();
    host.start();
    child.emit('message', { type: 'ready', recovered: [] });
    const stopped = host.stop();
    expect(child.send).toHaveBeenCalledWith({ type: 'shutdown' });
    child.emit('exit', 0);
    await stopped;
    expect(host.status().running).toBe(false);
    expect(statuses.length).toBeGreaterThan(0);
  });
});
