export type CostMode = 'local' | 'hybrid' | 'cloud';

export interface CostEstimateInput {
  durationMinutes: number;
  scenesCount: number;
  resolution: '720p' | '1080p';
  mode: CostMode;
}

export interface CostEstimateBreakdown {
  mode: CostMode;
  scriptAndPlanUsd: [number, number];
  voiceAndAudioUsd: [number, number];
  visualsAndVideoUsd: [number, number];
  totalUsd: [number, number];
  summary: string;
}

/**
 * Computes transparent low–high USD cost ranges for Local vs Hybrid vs Cloud builds.
 */
export function estimateWhatItCosts(input: CostEstimateInput): CostEstimateBreakdown {
  const mins = Math.max(0.25, Number(input.durationMinutes) || 1);
  const scenes = Math.max(1, Math.round(Number(input.scenesCount) || Math.ceil(mins * 4)));
  const resFactor = input.resolution === '1080p' ? 1.35 : 1;

  if (input.mode === 'local') {
    return {
      mode: 'local',
      scriptAndPlanUsd: [0, 0],
      voiceAndAudioUsd: [0, 0],
      visualsAndVideoUsd: [0, 0],
      totalUsd: [0, 0],
      summary: '100% local execution (CPU/Vulkan + Edge/local TTS). $0.00 API fees; uses only your PC electricity and disk.',
    };
  }

  if (input.mode === 'hybrid') {
    const script: [number, number] = [0.01 * mins, 0.04 * mins];
    const audio: [number, number] = [0, 0.05 * mins];
    const visuals: [number, number] = [0.02 * scenes * resFactor, 0.06 * scenes * resFactor];
    return {
      mode: 'hybrid',
      scriptAndPlanUsd: roundPair(script),
      voiceAndAudioUsd: roundPair(audio),
      visualsAndVideoUsd: roundPair(visuals),
      totalUsd: roundPair([script[0] + audio[0] + visuals[0], script[1] + audio[1] + visuals[1]]),
      summary: 'Hybrid uses cloud LLM + keyframe images while keeping voice/assembly local for low predictable spend.',
    };
  }

  // Full cloud (LLM + cloud TTS + cloud video generation)
  const script: [number, number] = [0.02 * mins, 0.08 * mins];
  const audio: [number, number] = [0.04 * mins, 0.15 * mins];
  const visuals: [number, number] = [0.18 * scenes * resFactor, 0.45 * scenes * resFactor];
  return {
    mode: 'cloud',
    scriptAndPlanUsd: roundPair(script),
    voiceAndAudioUsd: roundPair(audio),
    visualsAndVideoUsd: roundPair(visuals),
    totalUsd: roundPair([script[0] + audio[0] + visuals[0], script[1] + audio[1] + visuals[1]]),
    summary: 'Full cloud uses remote video models and studio cloud voices; fastest on low-end PCs, billed per second/token.',
  };
}

function roundPair(pair: [number, number]): [number, number] {
  return [Math.round(pair[0] * 100) / 100, Math.round(pair[1] * 100) / 100];
}
