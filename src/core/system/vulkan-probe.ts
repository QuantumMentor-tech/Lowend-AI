import os from 'node:os';
import type {
  EngineBenchmark,
  FeasibilityEstimate,
  FeasibilityInput,
  QuantizationChoice,
  VulkanProbeInfo,
} from '../../shared/tiers';

export interface ProbeRunner {
  exec(cmd: string, args: string[]): Promise<{ ok: boolean; stdout: string }>;
}

const QUANT_MULTIPLIER: Record<QuantizationChoice, number> = {
  Q4_K_M: 0.55,
  Q5_K_M: 0.68,
  Q8_0: 1.0,
  F16: 1.8,
};

function parseVulkanVersionMajorMinor(version: string | null): number {
  if (!version) return 0;
  const m = /(\d+)\.(\d+)/.exec(version);
  if (!m) return 0;
  return Number(m[1]) + Number(m[2]) / 10;
}

/**
 * Probe Vulkan version, device features, driver version, VRAM, and system RAM.
 * Falls back gracefully to CPU-only info when Vulkan is unavailable.
 */
export async function probeVulkanHardware(runner?: ProbeRunner): Promise<VulkanProbeInfo> {
  const ramMb = Math.round(os.totalmem() / (1024 * 1024));
  const cpuThreads = Math.max(1, os.cpus().length);

  if (!runner) {
    return {
      supported: false,
      apiVersion: null,
      deviceName: null,
      driverVersion: null,
      features: [],
      vramMb: 0,
      ramMb,
      cpuThreads,
    };
  }

  const vk = await runner.exec('vulkaninfo', ['--summary']).catch(() => ({ ok: false, stdout: '' }));
  if (!vk.ok || !vk.stdout.trim()) {
    return {
      supported: false,
      apiVersion: null,
      deviceName: null,
      driverVersion: null,
      features: [],
      vramMb: 0,
      ramMb,
      cpuThreads,
    };
  }

  const out = vk.stdout;
  const apiMatch = /apiVersion\s*=\s*([0-9.]+)/i.exec(out);
  const devMatch = /deviceName\s*=\s*([^\r\n]+)/i.exec(out);
  const drvMatch = /driverVersion\s*=\s*([^\r\n]+)/i.exec(out);
  const vramMatch = /vramMb\s*=\s*(\d+)/i.exec(out) ?? /heapSize\s*=\s*(\d+)/i.exec(out);
  const featMatch = /features\s*=\s*([^\r\n]+)/i.exec(out);

  const apiVersion = apiMatch?.[1]?.trim() ?? '1.3.0';
  const deviceName = devMatch?.[1]?.trim() ?? 'Vulkan GPU';
  const driverVersion = drvMatch?.[1]?.trim() ?? 'unknown';
  let vramMb = vramMatch ? Number(vramMatch[1]) : 0;
  if (vramMb > 1024 * 1024) vramMb = Math.round(vramMb / (1024 * 1024)); // bytes -> MB
  const features = featMatch
    ? featMatch[1]!
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['fp16', 'storageBuffer16BitAccess'];

  return {
    supported: parseVulkanVersionMajorMinor(apiVersion) >= 1.2,
    apiVersion,
    deviceName,
    driverVersion,
    features,
    vramMb,
    ramMb,
    cpuThreads,
  };
}

/**
 * Short micro-benchmark per engine (uses live binary if provided, otherwise
 * computes a deterministic hardware-calibrated estimate).
 */
export async function runEngineBenchmark(
  engine: 'llama.cpp' | 'stable-diffusion.cpp',
  probe: VulkanProbeInfo,
  runBinary?: (engine: 'llama.cpp' | 'stable-diffusion.cpp', tier: 'tier1_vulkan' | 'tier2_cpu') => Promise<{ elapsedMs: number }>,
): Promise<EngineBenchmark> {
  const tier: 'tier1_vulkan' | 'tier2_cpu' =
    probe.supported && probe.vramMb >= 2048 ? 'tier1_vulkan' : 'tier2_cpu';

  if (runBinary) {
    try {
      const start = Date.now();
      const res = await runBinary(engine, tier);
      const sec = Math.max(0.05, (res.elapsedMs || Date.now() - start) / 1000);
      return engine === 'llama.cpp'
        ? {
            engine,
            tier,
            tokensPerSec: Number((64 / sec).toFixed(1)),
            measuredAt: Date.now(),
            simulated: false,
          }
        : {
            engine,
            tier,
            secPerImage: Number(sec.toFixed(1)),
            measuredAt: Date.now(),
            simulated: false,
          };
    } catch {
      // Fall back to hardware-calibrated estimate
    }
  }

  if (engine === 'llama.cpp') {
    const tps =
      tier === 'tier1_vulkan'
        ? Math.min(80, Math.max(12, Math.round(probe.vramMb / 256)))
        : Math.min(18, Math.max(3, Math.round(probe.cpuThreads * 1.1)));
    return { engine, tier, tokensPerSec: tps, measuredAt: Date.now(), simulated: true };
  }

  const spi =
    tier === 'tier1_vulkan'
      ? Number(Math.max(3, 24000 / Math.max(2048, probe.vramMb)).toFixed(1))
      : Number(Math.max(18, 180 / Math.max(2, probe.cpuThreads)).toFixed(1));
  return { engine, tier, secPerImage: spi, measuredAt: Date.now(), simulated: true };
}

/**
 * Estimate whether a model fits in VRAM (Tier 1 Vulkan, including partial offload),
 * system RAM (Tier 2 CPU), or must fall back to Tier 3 Cloud.
 */
export function estimateFeasibility(
  input: FeasibilityInput,
  probe: VulkanProbeInfo,
): FeasibilityEstimate {
  const quant: QuantizationChoice = input.quantization ?? 'Q4_K_M';
  const totalLayers = input.totalLayers ?? 32;
  const effectiveMb = Math.round(input.modelSizeMb * QUANT_MULTIPLIER[quant]);
  const vramRequiredMb = effectiveMb + 512; // KV cache / runtime overhead
  const ramRequiredMb = effectiveMb + 1024;

  // Heavy video models that cannot run acceptably locally route to Tier 3 Cloud
  if (input.kind === 'video' && (input.heavyVideo || effectiveMb > probe.vramMb * 1.25 || !probe.supported)) {
    return {
      fits: false,
      canRunLocally: false,
      recommendedTier: 'tier3_cloud',
      vramRequiredMb,
      ramRequiredMb,
      gpuLayersOffloaded: 0,
      totalLayers,
      explanation: `Heavy video model (${vramRequiredMb} MB VRAM needed; PC has ${probe.vramMb} MB VRAM${probe.supported ? '' : ', no Vulkan 1.2+'}) cannot run acceptably locally; routing to Tier 3 Cloud.`,
    };
  }

  // Tier 1: Vulkan GPU (full or partial VRAM/system-RAM offload)
  if (probe.supported && probe.vramMb >= 1536) {
    const usableVram = Math.max(0, probe.vramMb - 512);
    const ratio = Math.min(1, usableVram / Math.max(1, effectiveMb));
    const gpuLayersOffloaded = Math.max(0, Math.floor(totalLayers * ratio));

    if (gpuLayersOffloaded >= Math.ceil(totalLayers * 0.25) && probe.ramMb >= ramRequiredMb) {
      const partialNote =
        gpuLayersOffloaded < totalLayers
          ? `partial offload (${gpuLayersOffloaded}/${totalLayers} layers on GPU, rest in system RAM)`
          : `full GPU fit (${totalLayers}/${totalLayers} layers in ${probe.vramMb} MB VRAM)`;
      return {
        fits: true,
        canRunLocally: true,
        recommendedTier: 'tier1_vulkan',
        vramRequiredMb,
        ramRequiredMb,
        gpuLayersOffloaded,
        totalLayers,
        ...(input.kind === 'llm'
          ? { estimatedTokensPerSec: Math.max(6, Math.round(28 * ratio + 4)) }
          : { estimatedSecPerImage: Number(Math.max(4, 22 - 14 * ratio).toFixed(1)) }),
        explanation: `Tier 1 Vulkan (${probe.deviceName ?? 'GPU'}, Vulkan ${probe.apiVersion}): ${quant} fits via ${partialNote}.`,
      };
    }
  }

  // Tier 2: Automatic CPU execution when VRAM or driver limits are exceeded
  if (probe.ramMb >= ramRequiredMb) {
    return {
      fits: true,
      canRunLocally: true,
      recommendedTier: 'tier2_cpu',
      vramRequiredMb,
      ramRequiredMb,
      gpuLayersOffloaded: 0,
      totalLayers,
      ...(input.kind === 'llm'
        ? { estimatedTokensPerSec: Math.max(2, Math.round(probe.cpuThreads * 0.9)) }
        : { estimatedSecPerImage: Number(Math.max(18, 160 / Math.max(2, probe.cpuThreads)).toFixed(1)) }),
      explanation: probe.supported
        ? `Tier 2 CPU fallback: ${quant} requires ${vramRequiredMb} MB VRAM (only ${probe.vramMb} MB available), running on CPU with ${probe.ramMb} MB system RAM.`
        : `Tier 2 CPU fallback: Vulkan 1.2+ unavailable on this device; running ${quant} on ${probe.cpuThreads} CPU threads.`,
    };
  }

  // Tier 3: Cloud fallback when neither VRAM nor system RAM can fit the model
  return {
    fits: false,
    canRunLocally: false,
    recommendedTier: 'tier3_cloud',
    vramRequiredMb,
    ramRequiredMb,
    gpuLayersOffloaded: 0,
    totalLayers,
    explanation: `Tier 3 Cloud fallback: ${quant} needs ${ramRequiredMb} MB RAM (PC has ${probe.ramMb} MB); routing to configured cloud provider.`,
  };
}
