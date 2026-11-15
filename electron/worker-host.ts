// Owns the worker child process from the main process: spawn, restart on crash,
// message buffering while it boots, and graceful shutdown on quit.
import { fork, type ChildProcess } from 'node:child_process';
import type { JobEvent } from '../src/shared/types';
import type { MainToWorker, WorkerToMain } from '../src/shared/worker-protocol';
import type { Logger } from './logger';

export interface WorkerStatus {
  running: boolean;
  ready: boolean;
  restarts: number;
  lastHeartbeatAt: number | null;
}

export interface WorkerHostOptions {
  workerPath: string;
  dbPath: string;
  logger: Logger;
  env?: NodeJS.ProcessEnv;
  onEvent(event: JobEvent): void;
  onStatus(status: WorkerStatus): void;
  /** Called after every (re)connect so main can push config + keys. */
  onReady?(): void;
}

const MAX_PENDING = 50;

export class JobWorkerHost {
  private child: ChildProcess | null = null;
  private ready = false;
  private stopping = false;
  private restarts = 0;
  private lastHeartbeatAt: number | null = null;
  private readonly pending: MainToWorker[] = [];
  private restartTimer: NodeJS.Timeout | null = null;
  private readonly opts: WorkerHostOptions;

  constructor(options: WorkerHostOptions) {
    this.opts = options;
  }

  status(): WorkerStatus {
    return {
      running: Boolean(this.child),
      ready: this.ready,
      restarts: this.restarts,
      lastHeartbeatAt: this.lastHeartbeatAt,
    };
  }

  start(): void {
    if (this.child) return;
    this.stopping = false;
    const child = fork(this.opts.workerPath, [], {
      execPath: process.execPath,
      env: {
        ...process.env,
        ...this.opts.env,
        ELECTRON_RUN_AS_NODE: '1',
        LOWEND_DB_PATH: this.opts.dbPath,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    this.child = child;

    child.stdout?.on('data', (chunk: Buffer) => this.opts.logger.info(`[worker] ${chunk.toString().trim()}`));
    child.stderr?.on('data', (chunk: Buffer) => this.opts.logger.warn(`[worker] ${chunk.toString().trim()}`));

    child.on('message', (raw) => {
      this.lastHeartbeatAt = Date.now();
      this.handle(raw as WorkerToMain);
    });

    child.on('error', (err) => {
      this.opts.logger.error(`worker process error: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      const wasReady = this.ready;
      this.child = null;
      this.ready = false;
      this.opts.onStatus(this.status());
      if (this.stopping) return;
      this.opts.logger.warn(`worker exited (code=${code ?? 'null'} signal=${signal ?? 'none'}); restarting`);
      if (wasReady) this.restarts += 1;
      this.scheduleRestart();
    });
  }

  private scheduleRestart(): void {
    if (this.restartTimer) return;
    const backoff = Math.min(500 * 2 ** Math.min(this.restarts, 4), 8000);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, backoff);
    this.restartTimer.unref?.();
  }

  private handle(message: WorkerToMain): void {
    switch (message.type) {
      case 'ready': {
        this.ready = true;
        if (message.recovered.length) {
          this.opts.logger.info(`worker recovered ${message.recovered.length} interrupted job(s)`);
        }
        this.flush();
        this.opts.onStatus(this.status());
        this.opts.onReady?.();
        break;
      }
      case 'event':
        this.opts.onEvent(message.event);
        break;
      case 'error':
        this.opts.logger.error(`worker: ${message.message}`);
        break;
      case 'started':
        break;
      default:
        break;
    }
  }

  private flush(): void {
    while (this.pending.length) {
      const next = this.pending.shift();
      if (next) this.send(next);
    }
  }

  send(message: MainToWorker): void {
    if (this.ready && this.child?.connected) {
      this.child.send(message);
      return;
    }
    if (message.type === 'start') {
      this.pending.push(message);
      if (this.pending.length > MAX_PENDING) this.pending.shift();
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const child = this.child;
    if (!child) return;
    const exited = new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    });
    if (child.connected) child.send({ type: 'shutdown' } satisfies MainToWorker);
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
    await Promise.race([exited, timeout]);
    if (this.child) {
      this.child.kill();
      this.child = null;
    }
    this.ready = false;
  }
}
