import { describe, expect, it } from 'vitest';
import { classifyHardware, type HardwareInput } from '../../src/core/system/profiler';
import type { GpuInfo } from '../../src/shared/setup';

function gpu(overrides: Partial<GpuInfo>): GpuInfo {
  return {
    vendor: 'none',
    name: null,
    vramGb: null,
    driver: null,
    cudaAvailable: false,
    computeCapability: null,
    usable: false,
    ...overrides,
  };
}

function input(overrides: Partial<HardwareInput>): HardwareInput {
  return {
    gpu: gpu({}),
    ramGb: 32,
    physicalCores: 8,
    logicalThreads: 16,
    ...overrides,
  };
}

describe('hardware classification', () => {
  it('classifies a supported NVIDIA GPU into the VRAM tier', () => {
    const result = classifyHardware(
      input({
        gpu: gpu({
          vendor: 'nvidia',
          name: 'RTX 4070',
          vramGb: 12,
          driver: '555.1',
          cudaAvailable: true,
          computeCapability: 8.9,
          usable: true,
        }),
      }),
    );
    expect(result.class).toBe('gpu8');
    expect(result.limited).toBe(false);
    expect(result.message).toContain('CUDA is available');
  });

  it('puts an AMD or Intel GPU into CPU tier when the CPU is strong', () => {
    const result = classifyHardware(
      input({ gpu: gpu({ vendor: 'amd', name: 'Radeon RX 7800' }) }),
    );
    expect(result.class).toBe('cpu');
    expect(result.limited).toBe(true);
    expect(result.message).toContain('require an NVIDIA CUDA GPU');
  });

  it('explains that a weak NVIDIA GPU is below the minimum', () => {
    const result = classifyHardware(
      input({ gpu: gpu({ vendor: 'nvidia', name: 'GT 1030', vramGb: 2, driver: '555.1' }) }),
    );
    expect(result.class).toBe('cpu');
    expect(result.message).toContain('below the 4 GB local minimum');
  });

  it('falls back to cloud-only when there is no GPU and the CPU is weak', () => {
    const result = classifyHardware(input({ ramGb: 8, logicalThreads: 4 }));
    expect(result.class).toBe('cloud');
    expect(result.recommendation).toContain('Cloud');
    expect(result.limitedWorks.join(' ')).toContain('Cloud image');
  });

  it('reports no GPU precisely while keeping CPU tier', () => {
    const result = classifyHardware(input({}));
    expect(result.class).toBe('cpu');
    expect(result.message).toContain('No GPU detected');
    expect(result.recommendation).toContain('CPU tier');
  });
});
