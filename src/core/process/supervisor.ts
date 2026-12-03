import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import type { WindowsJobObject } from './job-object';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

export type EngineKind = 'worker' | 'ffmpeg' | 'whisper' | 'ollama' | 'comfyui' | 'python' | 'other';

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
  lastError: string | null;
  lastHeartbeatAt: number | null;
  startedAt: number | null;
  pid: number | null;
  port: number | null;
  command: string | null;
  logFile: string | null;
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
  /** HTTP GET URL or function returning true when healthy. */
  check?: (() => Promise<boolean>) | string;
  /** How often to run the health check while running. */
  checkMs?: number;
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
  /** Absolute executable path. Required unless `spawn` is provided. */
  command?: string;
  /** Arguments array; never a shell string. */
  args?: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Optional spawn override (fork/custom). When set, command/args/cwd/env are ignored. */
  spawn?(): ChildProcess;
  onChild?(child: ChildProcess): void;
  send?(child: ChildProcess, message: unknown): void;
  gracefulMessage?: unknown;
  restart?: RestartPolicy;
  health?: HealthPolicy;
  stop?: StopPolicy;
  /** One-shot commands: never restart, remove themselves when they exit. */
  transient?: boolean;
  /** Desired port. 0 picks a free port; omitted means no port management. */
  port?: number;
  /** When set, check the port before spawn. If healthy, reuse the existing process. */
  reuseExisting?: boolean;
  /** Per-engine log directory; stdout/stderr are captured to rotating files there. */
  logDir?: string;
  /** Stable log file name, so repeated one-shot engines append to the same file. */
  logName?: string;
  logMaxBytes?: number;
  logMaxFiles?: number;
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
const DEFAULT_LOG_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_LOG_MAX_FILES = 3;

function defaultSchedule(fn: () => void, delayMs: number): { cancel(): void } {
  const timer = setTimeout(fn, delayMs);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}

interface Canceller {
  cancel(): void;
}

export function isAbsoluteExecutable(file: string): boolean {
  if (!file) return false;
  if (path.isAbsolute(file)) return true;
  // Windows UNC paths are absolute
  if (file.startsWith('\\\\')) return true;
  return false;
}

export function readableExitError(code: number | null, signal: NodeJS.Signals | null, command: string | null): string {
  const name = command ? path.basename(command) : 'process';
  if (signal) return `${name} was stopped by signal ${signal}.`;
  if (code === null) return `${name} exited unexpectedly.`;
  if (code === 0) return `${name} exited cleanly.`;
  const known: Record<number, string> = {
    1: `${name} reported an error (exit code 1).`,
    2: `${name} could not start because of invalid arguments or missing files (exit code 2).`,
    127: `${name} was not found (exit code 127).`,
    126: `${name} could not be executed (exit code 126).`,
    3221225786: `${name} crashed because a required DLL was missing (0xC0000135). Check that its dependencies are installed next to the executable.`,
    3221226505: `${name} was terminated by the system (0xC0000409).`,
    3221225477: `${name} crashed with an access violation (0xC0000005).`,
  };
  return known[code] ?? `${name} exited with code ${code}.`;
}

export async function findFreePort(preferred?: number, host = '127.0.0.1'): Promise<number> {
  const tryPort = (port: number): Promise<number | null> =>
    new Promise((resolve) => {
      const server = net.createServer();
      server.unref();
      server.once('error', () => resolve(null));
      server.listen(port, host, () => {
        const addr = server.address();
        const actual = typeof addr === 'object' && addr ? addr.port : port;
        server.close(() => resolve(actual));
      });
    });
  if (preferred && preferred > 0) {
    const got = await tryPort(preferred);
    if (got !== null) return got;
  }
  const got = await tryPort(0);
  if (got !== null) return got;
  throw new Error('No free port available.');
}

export async function isPortOpen(port: number, host = '127.0.0.1', timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let done = false;
    const finish = (value: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export async function httpHealthy(url: string, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const target = new URL(url);
      const lib = target.protocol === 'https:' ? https : http;
      const req = lib.get(target, { timeout: timeoutMs }, (res) => {
        res.resume();
        resolve((res.statusCode ?? 500) < 500);
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

class RotatingLog {
  private stream: fs.WriteStream | null = null;
  private size = 0;
  private readonly file: string;
  private readonly maxBytes: number;
  private readonly maxFiles: number;

  constructor(dir: string, name: string, maxBytes = DEFAULT_LOG_MAX_BYTES, maxFiles = DEFAULT_LOG_MAX_FILES) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, `${name}.log`);
    this.maxBytes = Math.max(1024, maxBytes);
    this.maxFiles = Math.max(1, maxFiles);
    this.open();
  }

  get path(): string {
    return this.file;
  }

  write(chunk: Buffer | string): void {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (this.size + buf.length > this.maxBytes) this.rotate();
    try {
      this.stream?.write(buf);
      this.size += buf.length;
    } catch {
      /* logging must never kill an engine */
    }
  }

  close(): void {
    try {
      this.stream?.end();
    } catch {
      /* ignore */
    }
    this.stream = null;
  }

  private open(): void {
    try {
      this.size = fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
    } catch {
      this.size = 0;
    }
    this.stream = fs.createWriteStream(this.file, { flags: 'a' });
  }

  private rotate(): void {
    this.close();
    for (let i = this.maxFiles - 1; i >= 1; i -= 1) {
      const from = `${this.file}.${i}`;
      const to = `${this.file}.${i + 1}`;
      try {
        if (fs.existsSync(from)) fs.renameSync(from, to);
      } catch {
        /* ignore */
      }
    }
    try {
      if (fs.existsSync(this.file)) fs.renameSync(this.file, `${this.file}.1`);
    } catch {
      /* ignore */
    }
    this.size = 0;
    this.open();
  }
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
  private lastError: string | null = null;
  private lastHeartbeatAt: number | null = null;
  private startedAt: number | null = null;
  private port: number | null = null;
  private command: string | null = null;
  private reused = false;
  private log: RotatingLog | null = null;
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
      running: Boolean(this.child) || this.reused,
      ready: this.ready,
      restarts: this.restarts,
      lastExitCode: this.lastExitCode,
      lastError: this.lastError,
      lastHeartbeatAt: this.lastHeartbeatAt,
      startedAt: this.startedAt,
      pid: this.child?.pid ?? null,
      port: this.port,
      command: this.command,
      logFile: this.log?.path ?? null,
    };
  }

  private resetFailuresIfStable(): void {
    const stableMs = this.opts.restart?.stableMs;
    if (!stableMs || this.startedAt === null) return;
    if (this.now() - this.startedAt >= stableMs) {
      this.attempts = 0;
    }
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

  start(): Promise<void> | void {
    this.cancelTimers();
    this.stopped = false;
    if (this.child) return;
    const restart = this.opts.restart ?? {};
    const enabled = restart.enabled !== false && !this.opts.transient;
    if (!enabled && this.attempts > 0) return;
    this.setState('starting');
    this.lastError = null;

    const needsAsync = typeof this.opts.port === 'number' || Boolean(this.opts.reuseExisting && this.opts.health?.check);
    if (!needsAsync) {
      this.startSync(enabled);
      return;
    }
    return this.startAsync(enabled);
  }

  private startSync(enabled: boolean): void {
    this.port = typeof this.opts.port === 'number' && this.opts.port > 0 ? this.opts.port : null;
    let child: ChildProcess;
    try {
      child = this.spawnChild();
    } catch (error) {
      this.lastExitCode = 1;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      if (enabled) this.handleFailure(this.lastError);
      else this.setState('failed');
      return;
    }
    this.attachChild(child);
  }

  private async startAsync(enabled: boolean): Promise<void> {
    try {
      this.port = await this.resolvePort();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.lastExitCode = 1;
      this.setState('failed');
      return;
    }
    if (await this.maybeReuseExisting()) return;
    let child: ChildProcess;
    try {
      child = this.spawnChild();
    } catch (error) {
      this.lastExitCode = 1;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      if (enabled) this.handleFailure(this.lastError);
      else this.setState('failed');
      return;
    }
    this.attachChild(child);
  }

  private attachChild(child: ChildProcess): void {
    this.child = child;
    this.reused = false;
    this.startedAt = this.now();
    this.lastHeartbeatAt = this.startedAt;
    this.ready = false;
    this.opts.onChild?.(child);
    this.attachLogs(child);
    child.on('error', (error) => {
      this.lastExitCode = 1;
      this.lastError = error instanceof Error ? error.message : String(error);
    });
    child.on('exit', (code, signal) => this.handleExit(child, code, signal));
    this.setState('running');
    this.startHealthTimers();
  }

  private async resolvePort(): Promise<number | null> {
    if (typeof this.opts.port !== 'number') return null;
    if (this.opts.port === 0) return findFreePort(0);
    return this.opts.port;
  }

  private async maybeReuseExisting(): Promise<boolean> {
    if (!this.opts.reuseExisting || !this.port) return false;
    const open = await isPortOpen(this.port);
    if (!open) return false;
    const healthy = await this.checkHealthOnce();
    if (!healthy) {
      this.lastError = `Port ${this.port} is already in use by an unhealthy process.`;
      return false;
    }
    this.ready = true;
    this.reused = true;
    this.lastError = null;
    this.startedAt = this.now();
    this.setState('running');
    this.emit();
    this.startHealthTimers();
    return true;
  }

  private async checkHealthOnce(): Promise<boolean> {
    const check = this.opts.health?.check;
    if (typeof check === 'function') {
      try {
        return await check();
      } catch {
        return false;
      }
    }
    if (typeof check === 'string') return httpHealthy(check);
    if (this.port) return isPortOpen(this.port);
    return false;
  }

  private spawnChild(): ChildProcess {
    const command = this.opts.command;
    if (!command) {
      if (!this.opts.spawn) throw new Error(`Engine ${this.id} has no command to start.`);
      this.command = null;
      return this.opts.spawn();
    }
    if (!isAbsoluteExecutable(command)) {
      throw new Error(`Refusing to start ${this.id}: executable path must be absolute (${command}).`);
    }
    if (!fs.existsSync(command)) {
      throw new Error(`Refusing to start ${this.id}: executable not found (${command}).`);
    }
    this.command = command;
    const args = [...(this.opts.args ?? [])];
    const env: NodeJS.ProcessEnv = { ...process.env, ...(this.opts.env ?? {}) };
    if (this.port && env.LOWEND_PORT === undefined) env.LOWEND_PORT = String(this.port);
    const options: SpawnOptions = {
      cwd: this.opts.cwd ? path.resolve(this.opts.cwd) : undefined,
      env,
      stdio: 'pipe',
      windowsHide: true,
      shell: false,
    };
    if (this.opts.spawn) return this.opts.spawn();
    return spawn(command, args, options);
  }

  private attachLogs(child: ChildProcess): void {
    if (!this.opts.logDir) return;
    try {
      this.log ??= new RotatingLog(
        this.opts.logDir,
        this.opts.logName ?? this.id,
        this.opts.logMaxBytes,
        this.opts.logMaxFiles,
      );
      const stamp = () => `[${new Date(this.now()).toISOString()}] `;
      child.stdout?.on('data', (chunk: Buffer | string) => this.log?.write(stamp() + String(chunk)));
      child.stderr?.on('data', (chunk: Buffer | string) => this.log?.write(stamp() + String(chunk)));
      child.on('error', (error) => this.log?.write(`${stamp()}spawn error: ${error.message}\n`));
    } catch {
      /* logging must never break the engine */
    }
  }

  private handleExit(child: ChildProcess, code: number | null, signal: NodeJS.Signals | null): void {
    if (this.child !== child) return;
    this.child = null;
    this.ready = false;
    this.lastExitCode = code;
    this.lastError = readableExitError(code, signal, this.command ?? this.opts.command ?? null);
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
    this.resetFailuresIfStable();
    this.handleFailure(this.lastError);
  }

  private handleFailure(reason: string): void {
    this.lastError = reason;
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
      void this.start();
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
    if (health.check && health.checkMs) {
      const check = (): void => {
        if (this.stopped) return;
        void this.checkHealthOnce().then((ok) => {
          if (this.stopped) return;
          if (ok) {
            this.heartbeat();
            this.ready = true;
            if (this.state === 'unhealthy' || this.state === 'starting') this.setState('running');
          } else if (this.child) {
            this.setState('unhealthy');
            const child = this.child;
            this.child = null;
            this.ready = false;
            this.cancelTimers();
            child.kill();
            this.handleFailure('health check failed');
            return;
          } else {
            this.ready = false;
            this.reused = false;
            this.setState('unhealthy');
            this.handleFailure('health check failed');
            return;
          }
          this.watchdogTimer = this.schedule(check, health.checkMs as number);
        });
      };
      this.watchdogTimer = this.schedule(check, Math.min(health.checkMs, 1000));
    }
    if (health.heartbeatTimeoutMs) {
      const timeoutMs = health.heartbeatTimeoutMs;
      const check = (): void => {
        if (this.stopped || !this.child) return;
        if (this.lastHeartbeatAt !== null && this.now() - this.lastHeartbeatAt > timeoutMs) {
          this.setState('unhealthy');
          const child = this.child;
          this.child = null;
          this.ready = false;
          this.cancelTimers();
          child?.kill();
          this.handleFailure('heartbeat timeout');
          return;
        }
        this.watchdogTimer = this.schedule(check, Math.min(timeoutMs, 1000));
      };
      this.watchdogTimer = this.schedule(check, Math.min(timeoutMs, 1000));
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cancelTimers();
    const child = this.child;
    if (!child) {
      this.reused = false;
      this.ready = false;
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
      await Promise.race([exited, new Promise<void>((resolve) => this.schedule(() => resolve(), 1500))]);
      if (this.child === child) this.child = null;
    }
    this.ready = false;
    this.setState('stopped');
  }

  dispose(): void {
    this.log?.close();
    this.log = null;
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
  private jobObject: WindowsJobObject | null = null;
  private readonly onStatus?: (statuses: EngineStatus[]) => void;
  private readonly logDir?: string;

  constructor(options: { onStatus?: (statuses: EngineStatus[]) => void; logDir?: string } = {}) {
    this.onStatus = options.onStatus;
    this.logDir = options.logDir;
  }

  attachJobObject(job: WindowsJobObject | null): void {
    this.jobObject = job;
  }

  start(options: EngineStartOptions): EngineHandle {
    const existing = this.engines.get(options.id);
    if (existing) {
      const status = existing.status();
      if (!status.running && status.state !== 'starting' && status.state !== 'restarting' && status.state !== 'stopping') {
        void existing.start();
      }
      return existing;
    }
    const userOnChild = options.onChild;
    const userOnStatus = options.onStatus;
    const wrapped: EngineStartOptions = {
      ...options,
      logDir: options.logDir ?? this.logDir,
      onChild: (child) => {
        this.jobObject?.assign(child);
        userOnChild?.(child);
      },
      onStatus: (status) => {
        userOnStatus?.(status);
        this.onStatus?.(this.status());
      },
    };
    const engine = new ManagedEngine(wrapped, () => {
      this.engines.delete(options.id);
      engine.dispose();
      this.onStatus?.(this.status());
    });
    this.engines.set(options.id, engine);
    void engine.start();
    this.onStatus?.(this.status());
    return engine;
  }

  get(id: string): EngineHandle | undefined {
    return this.engines.get(id);
  }

  status(): EngineStatus[] {
    return [...this.engines.values()].map((engine) => engine.status());
  }

  async stopAll(): Promise<void> {
    const engines = [...this.engines.values()];
    await Promise.allSettled(engines.map((engine) => engine.stop()));
    for (const engine of engines) engine.dispose();
  }
}

export interface EngineHandle {
  readonly id: string;
  status(): EngineStatus;
  heartbeat(): void;
  markReady(ready?: boolean): void;
  send(message: unknown): boolean;
  start(): Promise<void> | void;
  stop(): Promise<void>;
}

export type { WindowsJobObject } from './job-object';
