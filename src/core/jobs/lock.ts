// The build lock. A running (or paused) build owns the project's snapshot, so a
// scene edit must not be written into it. The lock is derived from the job store
// rather than stored separately: there is exactly one truth, and a killed worker
// cannot leave a lock behind that nobody owns.
import type { ProjectLock } from '../../shared/scene-edit';
import type { JobInfo } from '../../shared/types';

/** Job kinds that own a project while they run. */
export const LOCKING_JOB_KINDS: readonly string[] = [
  'render.build',
  'visuals.fill',
  'visuals.batch',
  'narration.render',
];

const FREE: ProjectLock = { locked: false, jobId: null, kind: null, paused: false };

function projectOf(job: JobInfo): string {
  const value = job.params?.projectId;
  return typeof value === 'string' ? value : '';
}

/**
 * The lock a job list implies for one project. A running job wins over a paused
 * one; an older paused job still holds its snapshot, so it counts too.
 */
export function projectLock(jobs: readonly JobInfo[], projectId: string): ProjectLock {
  if (!projectId) return FREE;
  const mine = jobs.filter((job) => projectOf(job) === projectId && LOCKING_JOB_KINDS.includes(job.kind));
  const running = mine.find((job) => job.status === 'running');
  if (running) return { locked: true, jobId: running.id, kind: running.kind, paused: false };
  const paused = mine.find((job) => job.status === 'paused');
  if (paused) return { locked: true, jobId: paused.id, kind: paused.kind, paused: true };
  return FREE;
}

/** True when an edit may be written straight away. */
export function canEditNow(lock: ProjectLock): boolean {
  return !lock.locked;
}

/** Human sentence for the banner, empty when nothing is locked. */
export function lockMessage(lock: ProjectLock): string {
  if (!lock.locked) return '';
  const what = lock.kind === 'render.build' ? 'build' : lock.kind === 'visuals.fill' ? 'picture fill' : 'job';
  return lock.paused
    ? 'A paused ' + what + ' still holds this project. Resume or cancel it to apply edits.'
    : 'A ' + what + ' is running. Your edits are queued and applied when it finishes.';
}
