// Honest time and money range for a build. Pure: the caller supplies the
// per-unit prices and the learned render speed, so the same function runs in
// main (real catalog prices) and in tests (fixtures).
import { DEFAULT_RETRY_POLICY } from '../providers/errors';
import type { BuildEstimate } from '../../shared/build';

export interface BuildEstimateInput {
  /** Scenes the build actually covers (preview mode trims this). */
  sceneCount: number;
  /** Pictures the visual plan will request. */
  pictureCount: number;
  /** Average voice spend for one scene, single attempt. */
  voicePerSceneUsd: number;
  /** Spend for one generated picture, single attempt. */
  pictureUsd: number;
  /** Total runtime of the finished video. */
  videoDurationSec: number;
  /** Output seconds per wall second learned on this machine, or null. */
  renderThroughput: number | null;
  voiceSecPerScene?: number;
  pictureSec?: number;
  exportSec?: number;
  /** Attempts included in the high end (retries are not free). */
  retryAttempts?: number;
}

const DEFAULT_VOICE_SEC = 2.4;
const DEFAULT_PICTURE_SEC = 5;
const DEFAULT_EXPORT_SEC = 2;
const DEFAULT_THROUGHPUT = 1.2;

function roundMoney(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function roundSeconds(value: number): number {
  return Math.max(1, Math.round(value));
}

export function estimateBuild(input: BuildEstimateInput): BuildEstimate {
  const attempts = Math.max(1, input.retryAttempts ?? DEFAULT_RETRY_POLICY.maxAttempts);
  const singleUsd = Math.max(0, input.voicePerSceneUsd) * input.sceneCount + Math.max(0, input.pictureUsd) * input.pictureCount;

  const voiceSec = input.sceneCount * (input.voiceSecPerScene ?? DEFAULT_VOICE_SEC);
  const pictureSec = input.pictureCount * (input.pictureSec ?? DEFAULT_PICTURE_SEC);
  const throughput =
    input.renderThroughput && input.renderThroughput > 0 ? input.renderThroughput : DEFAULT_THROUGHPUT;
  const renderSec = input.videoDurationSec / throughput;
  const baseSec = voiceSec + pictureSec + renderSec + (input.exportSec ?? DEFAULT_EXPORT_SEC);

  // The low end assumes everything lands first time; the high end assumes every
  // scene retries once and the machine is 60% slower than the learned average.
  return {
    lowUsd: roundMoney(singleUsd),
    highUsd: roundMoney(singleUsd * attempts),
    lowSec: roundSeconds(baseSec * 0.85),
    highSec: roundSeconds(baseSec * 1.6 + input.sceneCount * 1.5),
    currency: 'USD',
  };
}

/** "$0.42 – $1.26" for the pre-flight row. */
export function formatUsdRange(estimate: BuildEstimate): string {
  const money = (value: number): string => {
    const safe = Number.isFinite(value) && value > 0 ? value : 0;
    if (safe === 0) return '$0';
    return `$${safe.toFixed(safe < 0.1 ? 3 : 2)}`;
  };
  const low = money(estimate.lowUsd);
  const high = money(estimate.highUsd);
  return low === high ? low : `${low} – ${high}`;
}

/** "about 2–4 min" for the pre-flight row. */
export function formatTimeRange(estimate: BuildEstimate): string {
  const fmt = (sec: number): string => {
    if (sec < 90) return `${Math.round(sec)} s`;
    const min = Math.round(sec / 60);
    return min < 90 ? `${min} min` : `${(min / 60).toFixed(1)} h`;
  };
  const low = fmt(estimate.lowSec);
  const high = fmt(estimate.highSec);
  return low === high ? low : `${low} – ${high}`;
}
