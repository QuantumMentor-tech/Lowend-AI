import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { ProcessSupervisor } from '../../src/core/process/supervisor';
import { runFfmpeg } from '../../electron/worker/ffmpeg-run';

function fakeChild(): ChildProcess {
  const out = Object.assign(new EventEmitter(), { setEncoding: vi.fn() });
  const err = Object.assign(new EventEmitter(), { setEncoding: vi.fn() });
  return Object.assign(new EventEmitter(), {
    stdout: out,
    stderr: err,
    kill: vi.fn(),
  }) as unknown as ChildProcess;
}

const spawnChild = (child: ChildProcess) => () => child;

describe('runFfmpeg', () => {
  it('streams output lines and resolves with the exit code', async () => {
    const supervisor = new ProcessSupervisor();
    const child = fakeChild();
    const lines: string[] = [];
    const running = runFfmpeg(
      process.execPath,
      ['-version'],
      { cwd: '', onLine: (line) => lines.push(line) },
      supervisor,
      spawnChild(child),
    );
    const engine = supervisor.status()[0];
    expect(engine.kind).toBe('ffmpeg');
    child.stdout?.emit('data', 'frame=1\nframe=2\n');
    child.emit('close', 0);
    const result = await running;
    expect(result.code).toBe(0);
    expect(lines).toEqual(['frame=1', 'frame=2']);
  });

  it('kills the child on abort and rejects with AbortError', async () => {
    const supervisor = new ProcessSupervisor();
    const child = fakeChild();
    const controller = new AbortController();
    const running = runFfmpeg(
      process.execPath,
      [],
      { cwd: '', onLine: () => undefined, signal: controller.signal },
      supervisor,
      spawnChild(child),
    );
    controller.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    expect(child.kill).toHaveBeenCalled();
  });
});
