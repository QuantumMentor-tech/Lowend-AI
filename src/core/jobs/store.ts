// All SQL for the persistent job queue. One writer (the worker process) exists,
// so every mutation is a small synchronous transaction.
import type { Db } from '../db/sqlite';
import { transaction } from '../db/sqlite';
import type { JobErrorKind, JobInfo, JobStatus, JobStepInfo } from '../../shared/types';
import type { ControlFlags, JobRow, JobStepRow } from './types';

export interface NewJobInput {
  id: string;
  kind: string;
  title: string;
  params: Record<string, unknown>;
  steps: { key: string; title: string }[];
  maxAttempts?: number;
}

export interface StepCacheHit {
  resultJson: string | null;
}

function parseParams(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class JobStore {
  constructor(private readonly db: Db) {}

  /* ------------------------------------------------------------- writes */

  create(input: NewJobInput, now: number): JobInfo {
    const maxAttempts = input.maxAttempts ?? 3;
    transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO jobs (id, kind, title, params, status, total_steps, max_attempts, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.kind,
          input.title,
          JSON.stringify(input.params ?? {}),
          input.steps.length,
          maxAttempts,
          now,
          now,
        );
      const stmt = this.db.prepare(
        "INSERT INTO job_steps (job_id, step_index, step_key, title, status) VALUES (?, ?, ?, ?, 'pending')",
      );
      input.steps.forEach((step, i) => stmt.run(input.id, i, step.key, step.title));
      this.db
        .prepare('INSERT INTO job_events (job_id, type, payload, created_at) VALUES (?, ?, ?, ?)')
        .run(input.id, 'job-created', null, now);
    });
    const job = this.get(input.id);
    if (!job) throw new Error('job insert failed');
    return job;
  }

  /** Atomically take the oldest queued job. Returns null when the queue is empty. */
  claimNext(now: number): JobRow | null {
    return transaction(this.db, () => {
      const row = this.db
        .prepare("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 1")
        .get() as JobRow | undefined;
      if (!row) return null;
      this.db
        .prepare(
          `UPDATE jobs
             SET status = 'running',
                 attempts = attempts + 1,
                 started_at = COALESCE(started_at, ?),
                 heartbeat_at = ?,
                 updated_at = ?
           WHERE id = ? AND status = 'queued'`,
        )
        .run(now, now, now, row.id);
      return this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(row.id) as unknown as JobRow;
    });
  }

  setStatus(
    jobId: string,
    status: JobStatus,
    opts: { now: number; error?: string | null; errorKind?: JobErrorKind | null; finished?: boolean },
  ): void {
    const finished = opts.finished ?? (status === 'done' || status === 'failed');
    this.db
      .prepare(
        `UPDATE jobs
            SET status = ?, error = ?, error_kind = ?, updated_at = ?, finished_at = ?
          WHERE id = ?`,
      )
      .run(status, opts.error ?? null, opts.errorKind ?? null, opts.now, finished ? opts.now : null, jobId);
  }

  requestPause(jobId: string, now: number): void {
    transaction(this.db, () => {
      const job = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as JobRow | undefined;
      if (!job) return;
      if (job.status === 'running') {
        this.db.prepare('UPDATE jobs SET pause_requested = 1, updated_at = ? WHERE id = ?').run(now, jobId);
        return;
      }
      if (job.status === 'queued') {
        this.db
          .prepare("UPDATE jobs SET status = 'paused', pause_requested = 0, updated_at = ? WHERE id = ?")
          .run(now, jobId);
      }
    });
  }

  requestResume(jobId: string, now: number): void {
    this.db
      .prepare(
        `UPDATE jobs
            SET status = 'queued', pause_requested = 0, cancel_requested = 0,
                error = NULL, error_kind = NULL, finished_at = NULL, updated_at = ?
          WHERE id = ? AND status = 'paused'`,
      )
      .run(now, jobId);
  }

  requestCancel(jobId: string, now: number): void {
    transaction(this.db, () => {
      const job = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as JobRow | undefined;
      if (!job) return;
      if (job.status === 'running') {
        this.db.prepare('UPDATE jobs SET cancel_requested = 1, updated_at = ? WHERE id = ?').run(now, jobId);
        return;
      }
      if (job.status === 'queued' || job.status === 'paused') {
        this.db
          .prepare(
            `UPDATE jobs
                SET status = 'failed', error_kind = 'cancelled', error = 'Cancelled by user',
                    cancel_requested = 0, pause_requested = 0, finished_at = ?, updated_at = ?
              WHERE id = ?`,
          )
          .run(now, now, jobId);
        this.db
          .prepare('INSERT INTO job_events (job_id, type, payload, created_at) VALUES (?, ?, ?, ?)')
          .run(jobId, 'cancelled', null, now);
      }
    });
  }

  controlFlags(jobId: string): ControlFlags | null {
    const row = this.db
      .prepare('SELECT pause_requested, cancel_requested, status FROM jobs WHERE id = ?')
      .get(jobId) as Pick<JobRow, 'pause_requested' | 'cancel_requested' | 'status'> | undefined;
    if (!row) return null;
    return { pause: row.pause_requested === 1, cancel: row.cancel_requested === 1, status: row.status };
  }

  clearControl(jobId: string, which: 'pause' | 'cancel'): void {
    const col = which === 'pause' ? 'pause_requested' : 'cancel_requested';
    this.db.prepare(`UPDATE jobs SET ${col} = 0 WHERE id = ?`).run(jobId);
  }

  /** Mark a step running and bump its attempt counter. Returns the new attempt count. */
  startStep(jobId: string, index: number, now: number): number {
    return transaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE job_steps SET status = 'running', attempts = attempts + 1, started_at = ?, finished_at = NULL,
             error = NULL, duration_ms = NULL
           WHERE job_id = ? AND step_index = ?`,
        )
        .run(now, jobId, index);
      const row = this.db
        .prepare('SELECT attempts FROM job_steps WHERE job_id = ? AND step_index = ?')
        .get(jobId, index) as { attempts: number } | undefined;
      this.db
        .prepare('UPDATE jobs SET current_step = ?, heartbeat_at = ?, updated_at = ? WHERE id = ?')
        .run(index + 1, now, now, jobId);
      return row?.attempts ?? 1;
    });
  }

  finishStep(
    jobId: string,
    index: number,
    opts: { now: number; resultJson: string | null; durationMs: number; cached: boolean },
  ): void {
    transaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE job_steps
              SET status = 'done', result_json = ?, finished_at = ?, duration_ms = ?, cached = ?, error = NULL
            WHERE job_id = ? AND step_index = ?`,
        )
        .run(opts.resultJson, opts.now, opts.durationMs, opts.cached ? 1 : 0, jobId, index);
      this.refreshProgress(jobId, opts.now);
    });
  }

  failStep(jobId: string, index: number, opts: { now: number; error: string; durationMs: number }): void {
    this.db
      .prepare(
        `UPDATE job_steps SET status = 'failed', error = ?, finished_at = ?, duration_ms = ?
          WHERE job_id = ? AND step_index = ?`,
      )
      .run(opts.error, opts.now, opts.durationMs, jobId, index);
  }

  /** Return a running step to pending (used when a pause aborts it mid-flight). */
  resetStep(jobId: string, index: number): void {
    this.db
      .prepare(
        "UPDATE job_steps SET status = 'pending', started_at = NULL, finished_at = NULL WHERE job_id = ? AND step_index = ? AND status = 'running'",
      )
      .run(jobId, index);
  }

  private refreshProgress(jobId: string, now: number): void {
    const row = this.db
      .prepare("SELECT COUNT(*) AS done FROM job_steps WHERE job_id = ? AND status = 'done'")
      .get(jobId) as { done: number };
    this.db.prepare('UPDATE jobs SET completed_steps = ?, updated_at = ? WHERE id = ?').run(row.done, now, jobId);
  }

  touchHeartbeat(jobId: string, now: number): void {
    this.db.prepare('UPDATE jobs SET heartbeat_at = ? WHERE id = ?').run(now, jobId);
  }

  /**
   * Called once at worker boot. Any job still marked running was orphaned by a
   * kill, so it is queued again and its half-finished step is retried. Finished
   * steps and the cache are untouched, so no work is repeated.
   */
  recoverInterrupted(now: number): string[] {
    return transaction(this.db, () => {
      const orphans = this.db.prepare("SELECT id FROM jobs WHERE status = 'running'").all() as { id: string }[];
      if (!orphans.length) return [];
      const ids = orphans.map((o) => o.id);
      const markStep = this.db.prepare(
        "UPDATE job_steps SET status = 'pending', started_at = NULL WHERE job_id = ? AND status = 'running'",
      );
      const markJob = this.db.prepare(
        `UPDATE jobs
            SET status = 'queued', pause_requested = 0, cancel_requested = 0,
                recovered_count = recovered_count + 1, updated_at = ?, heartbeat_at = ?, finished_at = NULL
          WHERE id = ? AND status = 'running'`,
      );
      for (const id of ids) {
        markStep.run(id);
        markJob.run(now, now, id);
        this.db
          .prepare('INSERT INTO job_events (job_id, type, payload, created_at) VALUES (?, ?, ?, ?)')
          .run(id, 'recovered', null, now);
      }
      return ids;
    });
  }

  putCache(
    cacheKey: string,
    entry: { jobKind: string; stepKey: string; contentHash: string; resultJson: string | null },
    now: number,
  ): void {
    this.db
      .prepare(
        `INSERT INTO step_cache (cache_key, job_kind, step_key, content_hash, result_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET result_json = excluded.result_json, created_at = excluded.created_at`,
      )
      .run(cacheKey, entry.jobKind, entry.stepKey, entry.contentHash, entry.resultJson, now);
  }

  getCache(cacheKey: string): StepCacheHit | null {
    const row = this.db.prepare('SELECT result_json FROM step_cache WHERE cache_key = ?').get(cacheKey) as
      { result_json: string | null } | undefined;
    return row ? { resultJson: row.result_json } : null;
  }

  addEvent(jobId: string, type: string, payload: string | null, now: number): void {
    this.db
      .prepare('INSERT INTO job_events (job_id, type, payload, created_at) VALUES (?, ?, ?, ?)')
      .run(jobId, type, payload, now);
  }

  /* -------------------------------------------------------------- reads */

  get(jobId: string): JobInfo | null {
    const job = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as JobRow | undefined;
    if (!job) return null;
    const steps = this.db
      .prepare('SELECT * FROM job_steps WHERE job_id = ? ORDER BY step_index ASC')
      .all(jobId) as unknown as JobStepRow[];
    return toJobInfo(job, steps);
  }

  list(limit = 50): JobInfo[] {
    const rows = this.db
      .prepare('SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit) as unknown as JobRow[];
    if (!rows.length) return [];
    const steps = this.db.prepare('SELECT * FROM job_steps ORDER BY step_index ASC').all() as unknown as JobStepRow[];
    const byJob = new Map<string, JobStepRow[]>();
    for (const s of steps) {
      const list = byJob.get(s.job_id) ?? [];
      list.push(s);
      byJob.set(s.job_id, list);
    }
    return rows.map((r) => toJobInfo(r, byJob.get(r.id) ?? []));
  }
}

function toJobInfo(job: JobRow, steps: JobStepRow[]): JobInfo {
  const total = job.total_steps;
  const progress = total > 0 ? Math.round((job.completed_steps / total) * 100) : 0;
  return {
    id: job.id,
    kind: job.kind,
    title: job.title,
    status: job.status,
    totalSteps: total,
    completedSteps: job.completed_steps,
    currentStep: job.current_step,
    progress,
    attempts: job.attempts,
    maxAttempts: job.max_attempts,
    error: job.error,
    errorKind: job.error_kind,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
    startedAt: job.started_at,
    finishedAt: job.finished_at,
    heartbeatAt: job.heartbeat_at,
    recoveredCount: job.recovered_count,
    params: parseParams(job.params),
    steps: steps.map(toStepInfo),
  };
}

function toStepInfo(step: JobStepRow): JobStepInfo {
  return {
    index: step.step_index,
    key: step.step_key,
    title: step.title,
    status: step.status,
    attempts: step.attempts,
    durationMs: step.duration_ms,
    error: step.error,
    cached: step.cached === 1,
  };
}
