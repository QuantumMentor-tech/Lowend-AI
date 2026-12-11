export type ExecutionTier = 'tier1_vulkan' | 'tier2_cpu' | 'tier3_cloud';
export type TierOverride = 'auto' | ExecutionTier;
export type QuantizationChoice = 'Q4_K_M' | 'Q5_K_M' | 'Q8_0' | 'F16';

export interface VulkanProbeInfo {
  supported: boolean;
  apiVersion: string | null;
  deviceName: string | null;
  driverVersion: string | null;
  features: string[];
  vramMb: number;
  ramMb: number;
  cpuThreads: number;
}

export interface EngineBenchmark {
  engine: 'llama.cpp' | 'stable-diffusion.cpp';
  tier: 'tier1_vulkan' | 'tier2_cpu';
  tokensPerSec?: number;
  secPerImage?: number;
  measuredAt: number;
  simulated: boolean;
}

export interface FeasibilityInput {
  kind: 'llm' | 'image' | 'video';
  modelSizeMb: number;
  quantization?: QuantizationChoice;
  totalLayers?: number;
  heavyVideo?: boolean;
}

export interface FeasibilityEstimate {
  fits: boolean;
  canRunLocally: boolean;
  recommendedTier: ExecutionTier;
  vramRequiredMb: number;
  ramRequiredMb: number;
  gpuLayersOffloaded: number;
  totalLayers: number;
  estimatedTokensPerSec?: number;
  estimatedSecPerImage?: number;
  explanation: string;
}

export interface TierRouteDecision {
  selectedTier: ExecutionTier;
  overridden: boolean;
  engine: 'llama.cpp' | 'stable-diffusion.cpp' | 'cloud';
  quantization: QuantizationChoice;
  gpuLayers: number;
  cpuOffload: boolean;
  feasibility: FeasibilityEstimate;
  explanation: string;
}

export interface TiersApi {
  probe(): Promise<VulkanProbeInfo>;
  benchmark(engine: 'llama.cpp' | 'stable-diffusion.cpp'): Promise<EngineBenchmark>;
  route(input: FeasibilityInput & { override?: TierOverride }): Promise<TierRouteDecision>;
}
