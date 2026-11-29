// Job engine domain types. Pure TypeScript: no Electron, no DOM.
import type { JobErrorKind, JobInfo, JobStatus, JobStepInfo, StepStatus } from '../../shared/types';

export type { JobErrorKind, JobInfo, JobStatus, JobStepInfo, StepStatus };

export interface JobRow {
  id: string;
  kind: string;
  title: string;
  params: string;
  status: JobStatus;
  total_steps: number;
  completed_steps: number;
  current_step: number;
  attempts: number;
  max_attempts: number;
  error: string | null;
  error_kind: JobErrorKind | null;
  pause_requested: number;
  cancel_requested: number;
  recovered_count: number;
  created_at: number;
  updated_at: number;
  started_at: number | null;
  finished_at: number | null;
  heartbeat_at: number | null;
}

export interface JobStepRow {
  job_id: string;
  step_index: number;
  step_key: string;
  title: string;
  status: StepStatus;
  attempts: number;
  result_json: string | null;
  error: string | null;
  cached: number;
  started_at: number | null;
  finished_at: number | null;
  duration_ms: number | null;
}

export interface ControlFlags {
  pause: boolean;
  cancel: boolean;
  status: JobStatus;
}

/** Runs one step. `signal` aborts on pause, cancel or engine shutdown. */
export interface StepRunContext {
  jobId: string;
  kind: string;
  index: number;
  key: string;
  params: Record<string, unknown>;
  signal: AbortSignal;
  log(message: string): void;
  /** Report fine-grained progress inside a long step (0–1) plus an ETA note. */
  progress(fraction: number, message?: string): void;
  sleep(ms: number): Promise<void>;
}

export interface JobStepDef {
  key: string;
  title: string;
  /**
   * Content that identifies this step's input. It is hashed (sha256) and used
   * as the result-cache key, so identical work is never executed twice.
   */
  cacheKey?: string | null;
  run(ctx: StepRunContext): Promise<unknown>;
}

export interface JobDefinition {
  id: string;
  title: string;
  build(params: Record<string, unknown>): JobStepDef[];
}
