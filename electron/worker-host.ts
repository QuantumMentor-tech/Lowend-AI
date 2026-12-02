import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import type { JobEvent } from '../src/shared/types';
import type { EngineStatus as SharedEngineStatus } from '../src/shared/types';
import type { MainToWorker, WorkerToMain } from '../src/shared/worker-protocol';
import type { Logger } from './logger';
import { ProcessSupervisor, type EngineHandle, type EngineStartOptions } from '../src/core/process/supervisor';

export interface WorkerStatus {
  running: boolean;
  ready: boolean;
  restarts: number;
  lastHeartbeatAt: number | null;
  state?: SharedEngineStatus['state'];
  lastExitCode?: number | null;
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
  /** Injectable for tests. */
  supervisor?: ProcessSupervisor;
    forkChild?(modulePath: string, args: string[], options: Record<string, unknown>): ChildProcess;
}

const MAX_PENDING = 50;

type UtilityProcessModule = typeof import('electron').utilityProcess;
let utilityProcessModule: UtilityProcessModule | null = null;

function loadUtilityProcess(): UtilityProcessModule {
  if (utilityProcessModule) return utilityProcessModule;
  const requireFromApp = createRequire(process.execPath);
  utilityProcessModule = (requireFromApp('electron') as typeof import('electron')).utilityProcess;
  return utilityProcessModule;
}

export class JobWorkerHost {
  private engine: EngineHandle | null = null;
  private ready = false;
  private lastHeartbeatAt: number | null = null;
  private readonly pending: MainToWorker[] = [];
  private readonly opts: WorkerHostOptions;
  private readonly supervisor: ProcessSupervisor;

  constructor(options: WorkerHostOptions) {
    this.opts = options;
    this.supervisor = options.supervisor ?? new ProcessSupervisor();
  }

  status(): WorkerStatus {
    const engine = this.engine?.status();
    return {
      running: Boolean(engine?.running),
      ready: this.ready,
      restarts: engine?.restarts ?? 0,
      lastHeartbeatAt: this.lastHeartbeatAt,
      state: engine?.state,
      lastExitCode: engine?.lastExitCode,
    };
  }

  start(): void {
    if (this.engine) return;
    const options: EngineStartOptions = {
      id: 'job-worker',
      kind: 'worker',
      label: 'Job worker',
      spawn: () => {
        if (this.opts.forkChild) {
          return this.opts.forkChild(this.opts.workerPath, [], {
            execPath: process.execPath,
            env: {
              ...process.env,
              ...this.opts.env,
              LOWEND_DB_PATH: this.opts.dbPath,
            } as Record<string, unknown>,
            stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
          });
        }
        const proc = loadUtilityProcess().fork(this.opts.workerPath, [], {
          env: {
            ...process.env,
            ...this.opts.env,
            LOWEND_DB_PATH: this.opts.dbPath,
          } as NodeJS.ProcessEnv,
          stdio: 'pipe',
          serviceName: 'Lowend AI job worker',
        });
        const child = proc as unknown as ChildProcess;
        Object.defineProperty(child, 'connected', { configurable: true, get: () => true });
        (child as unknown as { send(message: unknown): boolean }).send = (message: unknown) => {
          proc.postMessage(message);
          return true;
        };
        return child;
      },
      send: (child, message) => {
        if (child.connected) child.send(message as MainToWorker);
      },
      gracefulMessage: { type: 'shutdown' } satisfies MainToWorker,
      onChild: (child) => {
        child.stdout?.on('data', (chunk: Buffer) => this.opts.logger.info(`[worker] ${chunk.toString().trim()}`));
        child.stderr?.on('data', (chunk: Buffer) => this.opts.logger.warn(`[worker] ${chunk.toString().trim()}`));
        child.on('message', (raw) => {
          this.heartbeat();
          this.handle(raw as WorkerToMain);
        });
      },
      health: {
        pingMs: 15000,
        pingMessage: { type: 'ping' } satisfies MainToWorker,
        heartbeatTimeoutMs: 60000,
      },
      onStatus: () => {
        if (this.ready && !this.engine?.status().running) this.ready = false;
        this.opts.onStatus(this.status());
      },
    };
    this.engine = this.supervisor.start(options);
  }

  private heartbeat(): void {
    this.lastHeartbeatAt = Date.now();
    this.engine?.heartbeat();
  }

  private handle(message: WorkerToMain): void {
    switch (message.type) {
      case 'ready': {
        this.heartbeat();
        this.ready = true;
        this.engine?.markReady(true);
        if (message.recovered.length) {
          this.opts.logger.info(`worker recovered ${message.recovered.length} interrupted job(s)`);
        }
        this.flush();
        this.opts.onReady?.();
        break;
      }
      case 'event':
        this.opts.onEvent(message.event);
        break;
      case 'error':
        this.opts.logger.error(`worker: ${message.message}`);
        break;
      case 'pong':
        this.heartbeat();
        break;
      case 'started':
        break;
      case 'stopped':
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
    if (this.ready && this.engine?.send(message)) return;
    if (message.type === 'start') {
      this.pending.push(message);
      if (this.pending.length > MAX_PENDING) this.pending.shift();
    }
  }

  async stop(): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    this.ready = false;
    await engine?.stop();
    this.opts.onStatus(this.status());
  }
}
