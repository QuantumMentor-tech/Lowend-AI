// Build stage contracts: pre-flight checks, the build modes, live progress and
// the durable build history. Pure types shared by main, worker and renderer.
import type { JobInfo } from './types';

/** How much of the storyboard a build covers. */
export type BuildMode = 'preview' | 'full' | 'changed';

export const BUILD_MODES: readonly BuildMode[] = ['preview', 'full', 'changed'];

/** Pre-flight result for one checklist row. */
export type PreflightStatus = 'pass' | 'warn' | 'fail';

/** Where a Fix button sends the user. */
export type BuildFix = 'script' | 'voice' | 'visuals' | 'models' | 'storage' | 'settings';

export interface BuildCheck {
  id:
    | 'script'
    | 'voice'
    | 'pictures'
    | 'sources'
    | 'disk'
    | 'estimate';
  label: string;
  detail: string;
  status: PreflightStatus;
  fix: BuildFix | null;
}

/** Time and money range, including retries. */
export interface BuildEstimate {
  lowUsd: number;
  highUsd: number;
  lowSec: number;
  highSec: number;
  currency: string;
}

export interface BuildPreflight {
  checks: BuildCheck[];
  /** Ids of the checks that block the Start button. */
  blocking: BuildCheck['id'][];
  estimate: BuildEstimate;
  warnings: string[];
  ready: boolean;
}

/** The ordered stages shown while a build runs. */
export type BuildStageId = 'voice' | 'pictures' | 'captions' | 'music' | 'render' | 'export';

export const BUILD_STAGE_ORDER: readonly BuildStageId[] = [
  'voice',
  'pictures',
  'captions',
  'music',
  'render',
  'export',
];

export type BuildStageState = 'pending' | 'running' | 'done' | 'failed';

export interface BuildStageProgress {
  id: BuildStageId;
  label: string;
  state: BuildStageState;
  percent: number;
  /** Units finished / units total (scenes, pictures, or the single step). */
  done: number;
  total: number;
  /** Seconds left for this stage, when the machine has taught us a speed. */
  etaSec: number | null;
}

export type BuildSceneState = 'pending' | 'running' | 'done' | 'failed' | 'cached' | 'skipped';

export interface BuildSceneProgress {
  idx: number;
  state: BuildSceneState;
  error: string | null;
}

export interface BuildProgress {
  stages: BuildStageProgress[];
  scenes: BuildSceneProgress[];
  /** Whole-build percentage straight from the job. */
  overall: number;
  /** Learned ETA for the whole build, in seconds. */
  etaSec: number | null;
  status: JobInfo['status'];
}

/** Per-build overrides on top of Settings > Rendering. */
export interface BuildOutputOverride {
  aspect?: '16:9' | '9:16' | '1:1';
  resolution?: '720p' | '1080p' | '1440p' | '2160p';
  fps?: number;
}
