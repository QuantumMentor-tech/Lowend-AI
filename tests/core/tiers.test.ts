import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  probeVulkanHardware,
  runEngineBenchmark,
} from '../../src/core/system/vulkan-probe';
import { routeExecutionTier } from '../../src/core/providers/tier-router';
import { parseModelCatalog } from '../../src/core/models/catalog';
import type { VulkanProbeInfo } from '../../src/shared/tiers';

const MODERN_GPU: VulkanProbeInfo = {
  supported: true,
  apiVersion: '1.3.280',
  deviceName: 'Radeon RX 7600',
  driverVersion: '24.8.1',
  features: ['fp16', 'storageBuffer16BitAccess'],
  vramMb: 8192,
  ramMb: 32768,
  cpuThreads: 12,
};

const SMALL_OLD_GPU: VulkanProbeInfo = {
  supported: false, // Old Vulkan 1.1 driver (< 1.2)
  apiVersion: '1.1.120',
  deviceName: 'GeForce GT 1030',
  driverVersion: '472.12',
  features: [],
  vramMb: 2048,
  ramMb: 16384,
  cpuThreads: 4,
};

const SMALL_VULKAN12_GPU: VulkanProbeInfo = {
  supported: true,
  apiVersion: '1.2.198',
  deviceName: 'GTX 1650 (2GB mobile)',
  driverVersion: '512.15',
  features: ['fp16'],
  vramMb: 2048,
  ramMb: 16384,
  cpuThreads: 8,
};

const CPU_ONLY_MACHINE: VulkanProbeInfo = {
  supported: false,
  apiVersion: null,
  deviceName: null,
  driverVersion: null,
  features: [],
  vramMb: 0,
  ramMb: 16384,
  cpuThreads: 8,
};

const TINY_RAM_CPU_ONLY: VulkanProbeInfo = {
  supported: false,
  apiVersion: null,
  deviceName: null,
  driverVersion: null,
  features: [],
  vramMb: 0,
  ramMb: 2048,
  cpuThreads: 2,
};

describe('Execution Tiers, Hardware Probe & Feasibility Router', () => {
  it('parses vulkaninfo output via ProbeRunner', async () => {
    const probed = await probeVulkanHardware({
      exec: async () => ({
        ok: true,
        stdout: [
          'apiVersion = 1.3.280',
          'deviceName = NVIDIA GeForce RTX 4060',
          'driverVersion = 555.99',
          'vramMb = 8192',
          'features = fp16, int8',
        ].join('\n'),
      }),
    });
    expect(probed.supported).toBe(true);
    expect(probed.apiVersion).toBe('1.3.280');
    expect(probed.deviceName).toBe('NVIDIA GeForce RTX 4060');
    expect(probed.vramMb).toBe(8192);
    expect(probed.features).toEqual(['fp16', 'int8']);
  });

  it('routes Tier 1 Vulkan on modern GPU, partial offload on small Vulkan 1.2 GPU, and Tier 2 CPU on old GPU / CPU-only', () => {
    // 1) Modern 8 GB GPU -> Tier 1 Vulkan full fit
    const modernLlm = routeExecutionTier(
      { kind: 'llm', modelSizeMb: 4200, quantization: 'Q4_K_M' },
      MODERN_GPU,
    );
    expect(modernLlm.selectedTier).toBe('tier1_vulkan');
    expect(modernLlm.engine).toBe('llama.cpp');
    expect(modernLlm.gpuLayers).toBe(32);
    expect(modernLlm.explanation).toContain('Tier 1 Vulkan');

    // 2) Small 2 GB Vulkan 1.2 GPU -> partial offload on Tier 1 for 4.2 GB Q4_K_M model
    const partialLlm = routeExecutionTier(
      { kind: 'llm', modelSizeMb: 4200, quantization: 'Q4_K_M' },
      SMALL_VULKAN12_GPU,
    );
    expect(partialLlm.selectedTier).toBe('tier1_vulkan');
    expect(partialLlm.gpuLayers).toBeGreaterThan(0);
    expect(partialLlm.gpuLayers).toBeLessThan(32);
    expect(partialLlm.cpuOffload).toBe(true);
    expect(partialLlm.explanation).toContain('partial offload');

    // 3) Very small old GPU (Vulkan 1.1, 2 GB VRAM) -> Tier 2 CPU automatic fallback
    const oldGpuImage = routeExecutionTier(
      { kind: 'image', modelSizeMb: 3500, quantization: 'Q4_K_M' },
      SMALL_OLD_GPU,
    );
    expect(oldGpuImage.selectedTier).toBe('tier2_cpu');
    expect(oldGpuImage.engine).toBe('stable-diffusion.cpp');
    expect(oldGpuImage.gpuLayers).toBe(0);
    expect(oldGpuImage.explanation).toContain('Tier 2 CPU fallback');

    // 4) CPU-only machine -> Tier 2 CPU for text/image
    const cpuOnlyText = routeExecutionTier(
      { kind: 'llm', modelSizeMb: 4200, quantization: 'Q4_K_M' },
      CPU_ONLY_MACHINE,
    );
    expect(cpuOnlyText.selectedTier).toBe('tier2_cpu');
    expect(cpuOnlyText.engine).toBe('llama.cpp');

    // 5) Tiny 2 GB RAM CPU-only -> Tier 3 Cloud fallback
    const cloudFallback = routeExecutionTier(
      { kind: 'llm', modelSizeMb: 7000, quantization: 'Q5_K_M' },
      TINY_RAM_CPU_ONLY,
    );
    expect(cloudFallback.selectedTier).toBe('tier3_cloud');
    expect(cloudFallback.engine).toBe('cloud');
  });

  it('routes heavy video models to Tier 3 Cloud with clear explanation, and supports user overrides', () => {
    const heavyVideoOnSmallGpu = routeExecutionTier(
      { kind: 'video', modelSizeMb: 14000, heavyVideo: true },
      SMALL_OLD_GPU,
    );
    expect(heavyVideoOnSmallGpu.selectedTier).toBe('tier3_cloud');
    expect(heavyVideoOnSmallGpu.feasibility.canRunLocally).toBe(false);
    expect(heavyVideoOnSmallGpu.explanation).toContain('Heavy video model');

    const heavyVideoOnCpuOnly = routeExecutionTier(
      { kind: 'video', modelSizeMb: 14000, heavyVideo: true },
      CPU_ONLY_MACHINE,
    );
    expect(heavyVideoOnCpuOnly.selectedTier).toBe('tier3_cloud');

    const overridden = routeExecutionTier(
      { kind: 'llm', modelSizeMb: 4200 },
      MODERN_GPU,
      { override: 'tier2_cpu' },
    );
    expect(overridden.selectedTier).toBe('tier2_cpu');
    expect(overridden.overridden).toBe(true);
    expect(overridden.gpuLayers).toBe(0);
  });

  it('runs short benchmarks per engine and verifies official Vulkan catalog entries', async () => {
    const llamaBench = await runEngineBenchmark('llama.cpp', MODERN_GPU);
    expect(llamaBench.tier).toBe('tier1_vulkan');
    expect(llamaBench.tokensPerSec).toBeGreaterThan(0);

    const sdBench = await runEngineBenchmark('stable-diffusion.cpp', CPU_ONLY_MACHINE);
    expect(sdBench.tier).toBe('tier2_cpu');
    expect(sdBench.secPerImage).toBeGreaterThan(0);

    const rawCatalog = JSON.parse(
      fs.readFileSync(path.resolve('resources', 'model_catalog_v2.json'), 'utf8'),
    ) as unknown;
    const parsed = parseModelCatalog(rawCatalog);
    const llama = parsed.catalog.items.find((i) => i.id === 'llama_cpp_vulkan');
    const sd = parsed.catalog.items.find((i) => i.id === 'stable_diffusion_cpp_vulkan');
    expect(llama?.license).toBe('MIT');
    expect(llama?.files[0]?.filename).toBe('llama-b13171-bin-win-vulkan-x64.zip');
    expect(sd?.license).toBe('MIT');
    expect(sd?.files[0]?.filename).toBe('sd-master-9e2415c-bin-win-vulkan-x64.zip');
  });
});
