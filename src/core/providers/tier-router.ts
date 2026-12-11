import type {
  FeasibilityInput,
  QuantizationChoice,
  TierOverride,
  TierRouteDecision,
  VulkanProbeInfo,
} from '../../shared/tiers';
import { estimateFeasibility } from '../system/vulkan-probe';

export interface TierRouteOptions {
  override?: TierOverride;
  cloudAvailable?: boolean;
  quantization?: QuantizationChoice;
}

/**
 * Route an execution request across Tier 1 (Vulkan) -> Tier 2 (CPU) -> Tier 3 (Cloud),
 * explaining the decision in plain language and respecting user overrides.
 */
export function routeExecutionTier(
  input: FeasibilityInput,
  probe: VulkanProbeInfo,
  options: TierRouteOptions = {},
): TierRouteDecision {
  const quant: QuantizationChoice = options.quantization ?? input.quantization ?? 'Q4_K_M';
  const feasibility = estimateFeasibility({ ...input, quantization: quant }, probe);
  const override = options.override ?? 'auto';
  const engineBase =
    input.kind === 'llm'
      ? 'llama.cpp'
      : input.kind === 'image'
        ? 'stable-diffusion.cpp'
        : 'cloud';

  if (override !== 'auto') {
    const selectedTier = override;
    const engine =
      selectedTier === 'tier3_cloud' ? 'cloud' : engineBase;
    const gpuLayers =
      selectedTier === 'tier1_vulkan' ? Math.max(1, feasibility.gpuLayersOffloaded) : 0;
    return {
      selectedTier,
      overridden: true,
      engine,
      quantization: quant,
      gpuLayers,
      cpuOffload: selectedTier !== 'tier1_vulkan' || gpuLayers < feasibility.totalLayers,
      feasibility,
      explanation: `User override active (${selectedTier}): ${feasibility.explanation}`,
    };
  }

  let selectedTier = feasibility.recommendedTier;
  if (selectedTier === 'tier3_cloud' && options.cloudAvailable === false && feasibility.canRunLocally) {
    selectedTier = 'tier2_cpu';
  }

  const engine = selectedTier === 'tier3_cloud' ? 'cloud' : engineBase;
  const gpuLayers = selectedTier === 'tier1_vulkan' ? feasibility.gpuLayersOffloaded : 0;

  return {
    selectedTier,
    overridden: false,
    engine,
    quantization: quant,
    gpuLayers,
    cpuOffload: selectedTier !== 'tier1_vulkan' || gpuLayers < feasibility.totalLayers,
    feasibility,
    explanation: feasibility.explanation,
  };
}
