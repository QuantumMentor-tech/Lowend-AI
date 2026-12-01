// Streams FFmpeg: every stdout/stderr line is handed to the caller (progress is
// on stdout via -progress pipe:1), and an AbortSignal kills the process so a
// Stop button really stops the render.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { FfmpegRun } from '../../src/core/render/ffmpeg';
import type { RunOptions } from '../../src/core/render/service';
import { ProcessSupervisor, isAbsoluteExecutable } from '../../src/core/process/supervisor';

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

const MAX_CAPTURE = 256 * 1024;

function append(current: string, chunk: string): string {
  const next = current + chunk;
  return next.length > MAX_CAPTURE ? next.slice(next.length - MAX_CAPTURE) : next;
}

/** Run FFmpeg once, streaming each line, and resolve with the exit code. */
export function runFfmpeg(
  file: string,
  args: string[],
  options: RunOptions,
  supervisor?: ProcessSupervisor,
  spawnChild: (file: string, args: string[], opts: Record<string, unknown>) => ChildProcess = spawn,
): Promise<RunResult> {
  if (!isAbsoluteExecutable(file)) {
    return Promise.reject(new Error(`Refusing to run FFmpeg: executable path must be absolute (${file}).`));
  }
  if (!fs.existsSync(file)) {
    return Promise.reject(new Error(`FFmpeg was not found at ${file}.`));
  }
  return new Promise((resolve, reject) => {
    const attach = (child: ChildProcess) => {
    let stdout = '';
    let stderr = '';
    let pending = '';
    let settled = false;

    const emitLines = (chunk: string, isError: boolean) => {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        if (isError) stderr = append(stderr, line + '\n');
        else stdout = append(stdout, line + '\n');
        options.onLine(line);
      }
    };

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => emitLines(chunk, false));
    child.stderr?.on('data', (chunk: string) => emitLines(chunk, true));

    const abort = () => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      const error = new Error('FFmpeg was stopped');
      error.name = 'AbortError';
      reject(error);
    };
    if (options.signal) {
      if (options.signal.aborted) {
        abort();
        return;
      }
      options.signal.addEventListener('abort', abort, { once: true });
    }

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', abort);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', abort);
      if (pending.trim()) {
        stdout += pending + '\n';
        options.onLine(pending);
        pending = '';
      }
      resolve({ code: code ?? 0, stdout, stderr });
    });
    };

    if (supervisor) {
      const id = `ffmpeg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      supervisor.start({
        id,
        kind: 'ffmpeg',
        label: 'FFmpeg',
        transient: true,
        logName: 'ffmpeg',
        command: file,
        args,
        cwd: options.cwd || undefined,
        spawn: () => spawnChild(file, args, { cwd: options.cwd, windowsHide: true }),
        onChild: attach,
      });
    } else {
      attach(spawnChild(file, args, { cwd: options.cwd, windowsHide: true }));
    }
  });
}

/** Non-streaming probe used for -version and -encoders. */
export function probeFfmpeg(file: string, args: string[], supervisor?: ProcessSupervisor): Promise<RunResult> {
  if (supervisor) {
    return runFfmpeg(file, args, { cwd: path.dirname(file), onLine: () => undefined }, supervisor);
  }
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout = append(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
  });
}

export const ffmpegRunner: FfmpegRun = (file, args) => probeFfmpeg(file, args);
