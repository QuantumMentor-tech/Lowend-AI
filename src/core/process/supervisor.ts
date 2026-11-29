import { type ChildProcess } from 'node:child_process';

export type EngineKind = 'worker' | 'ffmpeg' | 'whisper' | 'ollama' | 'python' | 'other';

export type EngineState =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'unhealthy'
  | 'restarting'
  | 'failed'
  | 'stopping';

export interface EngineStatus {
  id: string;
  kind: EngineKind;
  label: string;
  state: EngineState;
  running: boolean;
  ready: boolean;
  restarts: number;
  lastExitCode: number | null;
  lastHeartbeatAt: number | null;
  startedAt: number | null;
  pid: number | null;
}

export interface RestartPolicy {
  enabled?: boolean;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Reset the failure counter after this many ms of healthy running. */
  stableMs?: number;
}

export interface HealthPolicy {
  /** Periodically call `send` with a ping message (IPC engines only). */
  pingMs?: number;
  pingMessage?: unknown;
  /** Restart when no heartbeat arrives within this window. */
  heartbeatTimeoutMs?: number;
}

export interface StopPolicy {
  signal?: NodeJS.Signals;
  timeoutMs?: number;
  killSignal?: NodeJS.Signals;
}

export interface EngineStartOptions {
  id: string;
  kind: EngineKind;
  label?: string;
  spawn(): ChildProcess;
  onChild?(child: ChildProcess): void;
  send?(child: ChildProcess, message: unknown): void;
  gracefulMessage?: unknown;
  restart?: RestartPolicy;
  health?: HealthPolicy;
  stop?: StopPolicy;
  /** One-shot commands: never restart, remove themselves when they exit. */
  transient?: boolean;
  now?(): number;
  schedule?(fn: () => void, delayMs: number): { cancel(): void };
  onStatus?(status: EngineStatus): void;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_DELAY = 500;
const DEFAULT_MAX_DELAY = 8000;
const DEFAULT_STOP_SIGNAL: NodeJS.Signals = 'SIGTERM';
const DEFAULT_KILL_SIGNAL: NodeJS.Signals = 'SIGKILL';
const DEFAULT_STOP_TIMEOUT = 3000;

function defaultSchedule(fn: () => void, delayMs: number): { cancel(): void } {
  const timer = setTimeout(fn, delayMs);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}

interface Canceller {
  cancel(): void;
}

class ManagedEngine {
  readonly id: string;
  readonly kind: EngineKind;
  readonly label: string;
  private child: ChildProcess | null = null;
  private stopped = true;
  private state: EngineState = 'stopped';
  private ready = false;
  private restarts = 0;
  private attempts = 0;
  private lastExitCode: number | null = null;
  private lastHeartbeatAt: number | null = null;
  private startedAt: number | null = null;
  private retry: Canceller | null = null;
  private pingTimer: Canceller | null = null;
  private watchdogTimer: Canceller | null = null;
  private readonly remove: () => void;
  private readonly opts: EngineStartOptions;
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, delayMs: number) => Canceller;

  constructor(options: EngineStartOptions, remove: () => void) {
    this.id = options.id;
    this.kind = options.kind;
    this.label = options.label ?? options.id;
    this.opts = options;
    this.remove = remove;
    this.now = options.now ?? Date.now;
    this.schedule = options.schedule ?? defaultSchedule;
  }

  status(): EngineStatus {
    return {
      id: this.id,
      kind: this.kind,
      label: this.label,
      state: this.state,
      running: Boolean(this.child),
      ready: this.ready,
      restarts: this.restarts,
      lastExitCode: this.lastExitCode,
      lastHeartbeatAt: this.lastHeartbeatAt,
      startedAt: this.startedAt,
      pid: this.child?.pid ?? null,
    };
  }

  heartbeat(): void {
    this.lastHeartbeatAt = this.now();
    if (this.state === 'unhealthy') this.setState('running');
  }

  markReady(ready = true): void {
    this.ready = ready;
    this.heartbeat();
    this.emit();
  }

  send(message: unknown): boolean {
    const child = this.child;
    if (!child?.connected || !this.opts.send) return false;
    this.opts.send(child, message);
    this.heartbeat();
    return true;
  }

  start(): void {
    this.cancelTimers();
    this.stopped = false;
    if (this.child) return;
    const restart = this.opts.restart ?? {};
    const enabled = restart.enabled !== false && !this.opts.transient;
    if (!enabled && this.attempts > 0) return;
    this.setState('starting');
    let child: ChildProcess;
    try {
      child = this.opts.spawn();
    } catch (error) {
      this.lastExitCode = 1;
      this.opts.onStatus?.(this.status());
      if (enabled) this.handleFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    this.child = child;
    this.startedAt = this.now();
    this.lastHeartbeatAt = this.startedAt;
    this.ready = false;
    this.opts.onChild?.(child);
    child.on('error', () => {
      this.lastExitCode = 1;
    });
    child.on('exit', (code) => this.handleExit(child, code));
    this.setState('running');
    this.startHealthTimers();
  }

  private handleExit(child: ChildProcess, code: number | null): void {
    if (this.child !== child) return;
    this.child = null;
    this.ready = false;
    this.lastExitCode = code;
    this.cancelTimers();
    if (this.stopped) {
      this.setState('stopped');
      return;
    }
    if (this.opts.transient) {
      this.setState('stopped');
      this.remove();
      return;
    }
    const restart = this.opts.restart ?? {};
    const enabled = restart.enabled !== false;
    if (!enabled) {
      this.setState('failed');
      return;
    }
    this.handleFailure(`exited with code ${code ?? 'null'}`);
  }

  private handleFailure(_reason: string): void {
    const restart = this.opts.restart ?? {};
    const maxAttempts = restart.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    if (this.attempts >= maxAttempts) {
      this.setState('failed');
      return;
    }
    this.attempts += 1;
    this.restarts += 1;
    const base = restart.baseDelayMs ?? DEFAULT_BASE_DELAY;
    const cap = restart.maxDelayMs ?? DEFAULT_MAX_DELAY;
    const delay = Math.min(base * 2 ** Math.min(this.attempts - 1, 10), cap);
    this.setState('restarting');
    this.retry = this.schedule(() => {
      this.retry = null;
      this.start();
    }, delay);
  }

  private startHealthTimers(): void {
    const health = this.opts.health ?? {};
    if (health.pingMs && this.opts.send) {
      const ping = (): void => {
        if (this.stopped || !this.child) return;
        this.send(health.pingMessage ?? { type: 'ping' });
        this.pingTimer = this.schedule(ping, health.pingMs as number);
      };
      this.pingTimer = this.schedule(ping, health.pingMs);
    }
    if (health.heartbeatTimeoutMs) {
      const check = (): void => {
        if (this.stopped || !this.child) return;
        if (this.lastHeartbeatAt !== null && this.now() - this.lastHeartbeatAt > (health.heartbeatTimeoutMs as number)) {
          this.setState('unhealthy');
          const child = this.child;
          this.child = null;
          this.ready = false;
          this.cancelTimers();
          child?.kill();
          this.handleFailure('heartbeat timeout');
          return;
        }
        this.watchdogTimer = this.schedule(check, Math.min(health.heartbeatTimeoutMs as number, 1000));
      };
      this.watchdogTimer = this.schedule(check, Math.min(health.heartbeatTimeoutMs, 1000));
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cancelTimers();
    const child = this.child;
    if (!child) {
      this.setState('stopped');
      return;
    }
    this.setState('stopping');
    const stop = this.opts.stop ?? {};
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    if (this.opts.gracefulMessage !== undefined && this.opts.send) {
      this.opts.send(child, this.opts.gracefulMessage);
    } else {
      child.kill(stop.signal ?? DEFAULT_STOP_SIGNAL);
    }
    let cancel = (): void => undefined;
    const timedOut = new Promise<void>((resolve) => {
      cancel = this.schedule(() => resolve(), stop.timeoutMs ?? DEFAULT_STOP_TIMEOUT).cancel;
    });
    await Promise.race([exited, timedOut]);
    cancel();
    if (this.child === child) {
      child.kill(stop.killSignal ?? DEFAULT_KILL_SIGNAL);
      this.child = null;
    }
    this.ready = false;
    this.setState('stopped');
  }

  private cancelTimers(): void {
    this.retry?.cancel();
    this.retry = null;
    this.pingTimer?.cancel();
    this.pingTimer = null;
    this.watchdogTimer?.cancel();
    this.watchdogTimer = null;
  }

  private setState(next: EngineState): void {
    if (this.state === next) return;
    this.state = next;
    this.emit();
  }

  private emit(): void {
    this.opts.onStatus?.(this.status());
  }
}

export class ProcessSupervisor {
  private readonly engines = new Map<string, ManagedEngine>();

  start(options: EngineStartOptions): EngineHandle {
    const existing = this.engines.get(options.id);
    if (existing) return existing;
    const engine = new ManagedEngine(options, () => this.engines.delete(options.id));
    this.engines.set(options.id, engine);
    engine.start();
    return engine;
  }

  get(id: string): EngineHandle | undefined {
    return this.engines.get(id);
  }

  status(): EngineStatus[] {
    return [...this.engines.values()].map((engine) => engine.status());
  }

  async stopAll(): Promise<void> {
    await Promise.allSettled([...this.engines.values()].map((engine) => engine.stop()));
  }
}

export interface EngineHandle {
  readonly id: string;
  status(): EngineStatus;
  heartbeat(): void;
  markReady(ready?: boolean): void;
  send(message: unknown): boolean;
  stop(): Promise<void>;
}
