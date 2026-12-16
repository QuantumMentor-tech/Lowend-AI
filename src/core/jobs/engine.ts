// The job engine. It owns the run loop for one process: claim a queued job,
// execute its steps in order, persist every transition, and stream progress.
//
// Design notes
// - Every step result is cached by a content hash, so a step that already ran is
//   never executed again (neither after a retry nor after a restart).
// - Pause/cancel are cooperative: a poller aborts the in-flight step through an
//   AbortSignal. Steps must honour the signal (the demo step sleeps with it).
// - A job interrupted by a kill stays status=running in SQLite; recover() at the
//   next boot requeues it and execution continues at the first unfinished step.
import type { JobEvent, JobEventType } from '../../shared/types';
import { stepCacheKey } from './hash';
import type { JobStore } from './store';
import type { JobDefinition, JobRow, JobStepDef, StepRunContext } from './types';

export interface JobEngineOptions {
  store: JobStore;
  definitions: Record<string, JobDefinition>;
  emit?: (event: JobEvent) => void;
  now?: () => number;
  /** How often pause/cancel flags are checked while a step runs. */
  pollMs?: number;
  /** Heartbeat write interval; 0 disables heartbeats. */
  heartbeatMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** How long to wait for work before checking again. */
  idleMs?: number;
  log?: (message: string) => void;
}

type StepOutcome =
  | { type: 'ok'; result: unknown; durationMs: number }
  | { type: 'paused' }
  | { type: 'cancelled' }
  | { type: 'shutdown' }
  | { type: 'error'; message: string };

function abortReasonError(): Error {
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

/** setTimeout that rejects on abort. Never leaves a dangling timer. */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReasonError());
      return;
    }
    const timer = setTimeout(
      () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      },
      Math.max(0, ms),
    );
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortReasonError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : 'unknown error';
}

function parseParams(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class JobEngine {
  private readonly store: JobStore;
  private readonly definitions: Record<string, JobDefinition>;
  private readonly emit: (event: JobEvent) => void;
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly heartbeatMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly idleMs: number;
  private readonly log: (message: string) => void;

  private running = false;
  private stopRequested = false;
  private loopPromise: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private activeController: AbortController | null = null;
  private activeJobId: string | null = null;

  constructor(options: JobEngineOptions) {
    this.store = options.store;
    this.definitions = options.definitions;
    this.emit = options.emit ?? (() => undefined);
    this.now = options.now ?? Date.now;
    this.pollMs = options.pollMs ?? 150;
    this.heartbeatMs = options.heartbeatMs ?? 1000;
    this.backoffBaseMs = options.backoffBaseMs ?? 500;
    this.backoffMaxMs = options.backoffMaxMs ?? 30_000;
    this.idleMs = options.idleMs ?? 1000;
    this.log = options.log ?? (() => undefined);
  }

  /** Requeue jobs orphaned by a previous process. Call once before start(). */
  recover(): string[] {
    const recovered = this.store.recoverInterrupted(this.now());
    for (const id of recovered) {
      this.emitFor(id, 'recovered', { message: 'Recovered after restart' });
    }
    if (recovered.length) this.log(`recovered ${recovered.length} interrupted job(s)`);
    return recovered;
  }

  /** Create and enqueue a job. Returns the new job id. */
  enqueue(
    definitionId: string,
    params: Record<string, unknown>,
    options: { title?: string; id?: string } = {},
  ): string {
    const def = this.definitions[definitionId];
    if (!def) throw new Error(`unknown job kind: ${definitionId}`);
    const steps = def.build(params);
    const job = this.store.create(
      {
        id: options.id ?? globalThis.crypto.randomUUID(),
        kind: def.id,
        title: options.title?.trim() || def.title,
        params,
        steps: steps.map((s) => ({ key: s.key, title: s.title })),
      },
      this.now(),
    );
    this.emitFor(job.id, 'job-created', {});
    this.wakeUp();
    return job.id;
  }

  /** Wake the loop after an external change (new job, resumed job, ...). */
  wakeUp(): void {
    const fn = this.wake;
    this.wake = null;
    fn?.();
  }

  get isRunning(): boolean {
    return this.running;
  }

  get activeJob(): string | null {
    return this.activeJobId;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopRequested = false;
    this.loopPromise = this.loop();
    await this.loopPromise;
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.stopRequested = true;
    this.activeController?.abort();
    this.wakeUp();
    await this.loopPromise;
    this.loopPromise = null;
  }

  /** Claim and run exactly one queued job. Used by tests and by the loop. */
  async runOnce(): Promise<boolean> {
    let job: JobRow | null = null;
    try {
      job = this.store.claimNext(this.now());
    } catch (err) {
      this.log(`claim failed: ${errorMessage(err)}`);
      return false;
    }
    if (!job) return false;
    await this.execute(job);
    return true;
  }

  private async loop(): Promise<void> {
    while (!this.stopRequested) {
      const ran = await this.runOnce();
      if (!ran) await this.idle();
    }
  }

  private idle(): Promise<void> {
    if (this.stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, this.idleMs);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private async execute(job: JobRow): Promise<void> {
    const def = this.definitions[job.kind];
    const jobId = job.id;
    const params = parseParams(job.params);

    if (!def) {
      this.finishFailed(jobId, `Unknown job kind: ${job.kind}`, 'unknown-job');
      return;
    }

    let steps: JobStepDef[];
    try {
      steps = def.build(params);
    } catch (err) {
      this.finishFailed(jobId, `Could not build job: ${errorMessage(err)}`, 'step-failed');
      return;
    }

    if (steps.length !== job.total_steps) {
      this.finishFailed(
        jobId,
        `Job definition changed: expected ${job.total_steps} steps, got ${steps.length}`,
        'step-failed',
      );
      return;
    }

    this.emitFor(jobId, 'job-updated', {});
    const heartbeat = this.startHeartbeat(jobId);

    try {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const info = this.store.get(jobId);
        if (!info) return;
        const stepInfo = info.steps[i];
        if (stepInfo?.status === 'done') continue;

        const flags = this.store.controlFlags(jobId);
        if (!flags) return;
        if (flags.cancel) {
          this.finishCancelled(jobId);
          return;
        }
        if (flags.pause) {
          this.finishPaused(jobId);
          return;
        }

        const cacheContent = step.cacheKey ?? null;
        const cacheKey = cacheContent == null ? null : stepCacheKey(job.kind, step.key, cacheContent);
        if (cacheKey) {
          const hit = this.store.getCache(cacheKey);
          if (hit && !cachedIncompleteResult(hit.resultJson)) {
            const now = this.now();
            this.store.finishStep(jobId, i, { now, resultJson: hit.resultJson, durationMs: 0, cached: true });
            this.log(`cache hit ${job.kind}/${step.key}`);
            this.emitFor(jobId, 'step-updated', { cached: true });
            continue;
          }
        }

        const outcome = await this.runStepWithRetries(job, step, i, params, cacheKey);
        if (outcome === 'paused') {
          this.finishPaused(jobId);
          return;
        }
        if (outcome === 'cancelled') {
          this.finishCancelled(jobId);
          return;
        }
        if (outcome === 'shutdown') {
          // Leave the job marked running: the next boot recovers and resumes it.
          return;
        }
        if (outcome === 'failed') return;
      }

      const now = this.now();
      this.store.setStatus(jobId, 'done', { now, finished: true });
      this.store.addEvent(jobId, 'done', null, now);
      this.emitFor(jobId, 'job-updated', {});
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async runStepWithRetries(
    job: JobRow,
    step: JobStepDef,
    index: number,
    params: Record<string, unknown>,
    cacheKey: string | null,
  ): Promise<'ok' | 'paused' | 'cancelled' | 'shutdown' | 'failed'> {
    const maxAttempts = Math.max(1, job.max_attempts);
    let attempt = 0;

    for (;;) {
      const flags = this.store.controlFlags(job.id);
      if (!flags) return 'shutdown';
      if (flags.cancel) return 'cancelled';
      if (flags.pause) return 'paused';

      attempt = this.store.startStep(job.id, index, this.now());
      this.emitFor(job.id, 'step-updated', {});

      const outcome = await this.runStepOnce(job, step, index, params);

      if (outcome.type === 'ok') {
        const now = this.now();
        const resultJson = serializeResult(outcome.result);
        this.store.finishStep(job.id, index, {
          now,
          resultJson,
          durationMs: outcome.durationMs,
          cached: false,
        });
        // A render may continue with a placeholder, but that scene still needs repair on the next build.
        if (cacheKey && !incompleteResult(outcome.result)) {
          this.store.putCache(
            cacheKey,
            {
              jobKind: job.kind,
              stepKey: step.key,
              contentHash: cacheKey,
              resultJson,
            },
            now,
          );
        }
        this.emitFor(job.id, 'step-updated', { message: `Step ${index + 1} finished` });
        return 'ok';
      }

      if (outcome.type === 'paused') {
        this.store.resetStep(job.id, index);
        return 'paused';
      }
      if (outcome.type === 'cancelled') {
        this.store.resetStep(job.id, index);
        return 'cancelled';
      }
      if (outcome.type === 'shutdown') {
        this.store.resetStep(job.id, index);
        return 'shutdown';
      }

      this.store.failStep(job.id, index, {
        now: this.now(),
        error: outcome.message,
        durationMs: 0,
      });
      this.emitFor(job.id, 'step-updated', { message: `Step ${index + 1} failed: ${outcome.message}` });

      if (attempt >= maxAttempts) {
        this.finishFailed(job.id, `Step ${index + 1} failed: ${outcome.message}`, 'step-failed');
        return 'failed';
      }

      const wait = Math.min(this.backoffBaseMs * 2 ** (attempt - 1), this.backoffMaxMs);
      this.log(`step ${step.key} attempt ${attempt} failed, retrying in ${wait}ms`);
      const paused = await this.backoff(wait, job.id);
      if (paused === 'paused') return 'paused';
      if (paused === 'cancelled') return 'cancelled';
      if (paused === 'shutdown') return 'shutdown';
    }
  }

  /** Sleep between retries, but stop early if the user pauses or cancels. */
  private async backoff(ms: number, jobId: string): Promise<'ok' | 'paused' | 'cancelled' | 'shutdown'> {
    const deadline = this.now() + ms;
    for (;;) {
      const flags = this.store.controlFlags(jobId);
      if (!flags) return 'shutdown';
      if (flags.cancel) return 'cancelled';
      if (flags.pause) return 'paused';
      if (this.stopRequested) return 'shutdown';
      const remaining = deadline - this.now();
      if (remaining <= 0) return 'ok';
      await delay(Math.min(50, remaining));
    }
  }

  private async runStepOnce(
    job: JobRow,
    step: JobStepDef,
    index: number,
    params: Record<string, unknown>,
  ): Promise<StepOutcome> {
    const controller = new AbortController();
    this.activeController = controller;
    this.activeJobId = job.id;
    type AbortReason = 'none' | 'pause' | 'cancel' | 'shutdown';
    const state: { reason: AbortReason } = { reason: 'none' };

    const poller = setInterval(() => {
      if (controller.signal.aborted) return;
      const flags = this.store.controlFlags(job.id);
      if (this.stopRequested || !flags) {
        state.reason = 'shutdown';
        controller.abort();
        return;
      }
      if (flags.cancel) {
        state.reason = 'cancel';
        controller.abort();
      } else if (flags.pause) {
        state.reason = 'pause';
        controller.abort();
      }
    }, this.pollMs);

    const startedAt = this.now();
    const ctx: StepRunContext = {
      jobId: job.id,
      kind: job.kind,
      index,
      key: step.key,
      params,
      signal: controller.signal,
      log: (message: string) => this.emitFor(job.id, 'log', { message }),
      progress: (fraction: number, message?: string) =>
        this.emitFor(job.id, 'log', {
          message: message ?? 'Working…',
          progress: Math.max(0, Math.min(1, fraction)),
        }),
      sleep: (ms: number) => delay(ms, controller.signal),
    };

    try {
      const result = await step.run(ctx);
      return { type: 'ok', result, durationMs: Math.max(0, this.now() - startedAt) };
    } catch (err) {
      if (state.reason === 'pause') return { type: 'paused' };
      if (state.reason === 'cancel') return { type: 'cancelled' };
      if (state.reason === 'shutdown' || this.stopRequested) return { type: 'shutdown' };
      return { type: 'error', message: errorMessage(err) };
    } finally {
      clearInterval(poller);
      this.activeController = null;
      this.activeJobId = null;
    }
  }

  private startHeartbeat(jobId: string): NodeJS.Timeout | undefined {
    if (this.heartbeatMs <= 0) return undefined;
    const timer = setInterval(() => {
      if (this.stopRequested) return;
      try {
        this.store.touchHeartbeat(jobId, this.now());
        this.emitFor(jobId, 'heartbeat', {});
      } catch (err) {
        this.log(`heartbeat failed: ${errorMessage(err)}`);
      }
    }, this.heartbeatMs);
    timer.unref?.();
    return timer;
  }

  private finishPaused(jobId: string): void {
    this.store.clearControl(jobId, 'pause');
    this.store.setStatus(jobId, 'paused', { now: this.now(), finished: false });
    this.store.addEvent(jobId, 'paused', null, this.now());
    this.emitFor(jobId, 'job-updated', { message: 'Paused' });
  }

  private finishCancelled(jobId: string): void {
    this.store.clearControl(jobId, 'cancel');
    this.store.setStatus(jobId, 'failed', {
      now: this.now(),
      error: 'Cancelled by user',
      errorKind: 'cancelled',
      finished: true,
    });
    this.store.addEvent(jobId, 'cancelled', null, this.now());
    this.emitFor(jobId, 'job-updated', { message: 'Cancelled' });
  }

  private finishFailed(jobId: string, message: string, kind: 'step-failed' | 'unknown-job'): void {
    this.store.setStatus(jobId, 'failed', { now: this.now(), error: message, errorKind: kind, finished: true });
    this.store.addEvent(jobId, 'failed', message, this.now());
    this.emitFor(jobId, 'job-updated', { message });
  }

  private emitFor(
    jobId: string,
    type: JobEventType,
    extra: { message?: string; cached?: boolean; progress?: number },
  ): void {
    try {
      const job = this.store.get(jobId);
      if (!job) return;
      this.emit({ type, job, at: this.now(), ...extra });
    } catch (err) {
      this.log(`emit failed: ${errorMessage(err)}`);
    }
  }
}

function incompleteResult(result: unknown): boolean {
  return typeof result === 'object' && result !== null && 'failed' in result && result.failed === true;
}

function cachedIncompleteResult(json: string | null): boolean {
  if (!json) return false;
  try {
    return incompleteResult(JSON.parse(json));
  } catch {
    return true;
  }
}

function serializeResult(result: unknown): string | null {
  if (result === undefined) return null;
  try {
    return JSON.stringify(result);
  } catch {
    return null;
  }
}
