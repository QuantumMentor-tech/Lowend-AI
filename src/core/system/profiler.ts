import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { HardwareReport, GpuInfo, SetupClass } from '../../shared/setup';
import type { HardwareTier } from '../../shared/models';
import type { ProcessSupervisor } from '../process/supervisor';

export interface HardwareInput {
  gpu: GpuInfo;
  ramGb: number;
  physicalCores: number;
  logicalThreads: number;
}

export interface Classification {
  class: SetupClass;
  tier: HardwareTier;
  message: string;
  recommendation: string;
  limited: boolean;
  limitedWorks: string[];
}

const CPU_WORKS = [
  'Script writing, storyboards and editing',
  'FFmpeg rendering and exports',
  'Cloud image, video and voice providers with API keys',
  'CPU captions when whisper.cpp is configured',
];

const CLOUD_WORKS = [
  'Script writing, storyboards and editing',
  'FFmpeg rendering and exports',
  'Cloud image, video and voice providers with API keys',
];

export function classifyHardware(input: HardwareInput): Classification {
  const { gpu, ramGb, logicalThreads } = input;
  const cpuStrong = ramGb >= 16 && logicalThreads >= 4;
  const cpuRecommendation = cpuStrong
    ? 'Use CPU tier or Cloud mode; local GPU engines stay off.'
    : 'Use Cloud mode; this PC is below the CPU-tier memory/thread minimum.';

  if (gpu.vendor === 'nvidia' && gpu.usable && gpu.vramGb !== null) {
    const cls: SetupClass = gpu.vramGb >= 16 ? 'gpu16' : gpu.vramGb >= 8 ? 'gpu8' : 'gpu4';
    return {
      class: cls,
      tier: cls,
      message: `NVIDIA ${gpu.name ?? 'GPU'} detected with ${gpu.vramGb} GB VRAM and driver ${gpu.driver ?? 'unknown'}. CUDA is available${gpu.computeCapability !== null ? ` (compute ${gpu.computeCapability})` : ''}.`,
      recommendation: `Use Local mode with the ${cls === 'gpu4' ? '4 GB' : cls === 'gpu8' ? '8 GB' : '16 GB+'} model set.`,
      limited: false,
      limitedWorks: [],
    };
  }

  if (gpu.vendor === 'nvidia') {
    const vram = gpu.vramGb ?? 0;
    const weak =
      vram < 4
        ? `${vram} GB VRAM is below the 4 GB local minimum`
        : `CUDA compute capability ${gpu.computeCapability ?? 'unknown'} is below the local minimum (5.0)`;
    return {
      class: cpuStrong ? 'cpu' : 'cloud',
      tier: 'cpu',
      message: `NVIDIA ${gpu.name ?? 'GPU'} was found, but ${weak}. ${gpu.cudaAvailable ? 'CUDA is present but the GPU is too weak for the local engines.' : 'CUDA is not available.'}`,
      recommendation: cpuRecommendation,
      limited: true,
      limitedWorks: cpuStrong ? CPU_WORKS : CLOUD_WORKS,
    };
  }

  if (gpu.vendor === 'amd' || gpu.vendor === 'intel') {
    return {
      class: cpuStrong ? 'cpu' : 'cloud',
      tier: 'cpu',
      message: `${gpu.vendor === 'amd' ? 'AMD' : 'Intel'} GPU ${gpu.name ?? ''} detected. Local ComfyUI/Ollama engines require an NVIDIA CUDA GPU; this GPU is not usable for them.`,
      recommendation: cpuRecommendation,
      limited: true,
      limitedWorks: cpuStrong ? CPU_WORKS : CLOUD_WORKS,
    };
  }

  if (gpu.vendor === 'other') {
    return {
      class: cpuStrong ? 'cpu' : 'cloud',
      tier: 'cpu',
      message: `${gpu.name ?? 'A GPU'} was detected, but no supported NVIDIA CUDA GPU is available.`,
      recommendation: cpuRecommendation,
      limited: true,
      limitedWorks: cpuStrong ? CPU_WORKS : CLOUD_WORKS,
    };
  }

  if (cpuStrong) {
    return {
      class: 'cpu',
      tier: 'cpu',
      message: `No GPU detected. This PC has ${ramGb} GB RAM and ${logicalThreads} threads, so the CPU tier is available.`,
      recommendation: 'Use CPU tier or Cloud mode. Local GPU image/video engines are disabled.',
      limited: true,
      limitedWorks: CPU_WORKS,
    };
  }

  return {
    class: 'cloud',
    tier: 'cpu',
    message: `No usable GPU detected. With ${ramGb} GB RAM and ${logicalThreads} threads this PC is below the CPU-tier minimum.`,
    recommendation: 'Use Cloud mode with API keys.',
    limited: true,
    limitedWorks: CLOUD_WORKS,
  };
}

export class HardwareProfiler {
  constructor(
    private readonly deps: {
      supervisor: ProcessSupervisor;
      logDir?: string;
      freeDiskGb(dataRoot: string): Promise<number | null>;
    },
  ) {}

  async detect(dataRoot: string): Promise<HardwareReport> {
    const [nvidia, powershell, cpu, freeDisk] = await Promise.all([
      this.nvidiaSmi(),
      this.powershellGpu(),
      this.powershellCpu(),
      this.deps.freeDiskGb(dataRoot).catch(() => null),
    ]);
    const cpuInfo = cpu ?? {
      physicalCores: os.cpus().length,
      logicalThreads: os.cpus().length,
      model: os.cpus()[0]?.model?.trim() || 'Unknown CPU',
    };
    const gpu = nvidia ?? powershell ?? this.emptyGpu();
    const ramGb = Math.round(os.totalmem() / 1024 ** 3);
    const classification = classifyHardware({
      gpu,
      ramGb,
      physicalCores: cpuInfo.physicalCores,
      logicalThreads: cpuInfo.logicalThreads,
    });
    return {
      ...classification,
      gpu,
      cpu: { model: cpuInfo.model, physicalCores: cpuInfo.physicalCores, logicalThreads: cpuInfo.logicalThreads },
      ramGb,
      freeDiskGb: freeDisk,
      os: `${os.version()} (${os.platform()} ${os.release()})`,
      detectedAt: Date.now(),
    };
  }

  private emptyGpu(): GpuInfo {
    return {
      vendor: 'none',
      name: null,
      vramGb: null,
      driver: null,
      cudaAvailable: false,
      computeCapability: null,
      usable: false,
    };
  }

  private async nvidiaSmi(): Promise<GpuInfo | null> {
    if (process.platform !== 'win32') return null;
    const candidates = [
      process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'nvidia-smi.exe') : null,
      process.env.ProgramFiles
        ? path.join(process.env.ProgramFiles, 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')
        : null,
    ].filter((value): value is string => Boolean(value) && fs.existsSync(value as string));
    for (const command of candidates) {
      const result = await this.run(
        command,
        ['--query-gpu=name,memory.total,driver_version,compute_cap', '--format=csv,noheader'],
      );
      if (result.code !== 0 || !result.stdout.trim()) continue;
      let best: GpuInfo | null = null;
      for (const line of result.stdout.trim().split(/\r?\n/)) {
        const [name, memory, driver, compute] = line.split(',').map((part) => part.trim());
        const vramGb = Math.max(0, Math.round((Number.parseInt(memory ?? '', 10) || 0) / 1024));
        const computeCapability = Number.parseFloat(compute ?? '') || null;
        const gpu: GpuInfo = {
          vendor: 'nvidia',
          name,
          vramGb,
          driver,
          cudaAvailable: Boolean(driver),
          computeCapability,
          usable: vramGb >= 4 && (computeCapability === null || computeCapability >= 5),
        };
        if (!best || (gpu.vramGb ?? 0) > (best.vramGb ?? 0)) best = gpu;
      }
      if (best) return best;
    }
    return null;
  }

  private async powershellGpu(): Promise<GpuInfo | null> {
    if (process.platform !== 'win32') return null;
    const script =
      'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress';
    const result = await this.run(this.powershell(), ['-NoProfile', '-NonInteractive', '-Command', script]);
    if (result.code !== 0 || !result.stdout.trim()) return null;
    try {
      const parsed = JSON.parse(result.stdout.trim()) as
        | { Name?: string; AdapterRAM?: number; DriverVersion?: string }
        | Array<{ Name?: string; AdapterRAM?: number; DriverVersion?: string }>;
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      for (const row of rows) {
        const name = String(row.Name ?? '').trim();
        if (!name) continue;
        const lower = name.toLowerCase();
        const vendor: GpuInfo['vendor'] = lower.includes('nvidia')
          ? 'nvidia'
          : lower.includes('amd') || lower.includes('radeon')
            ? 'amd'
            : lower.includes('intel')
              ? 'intel'
              : 'other';
        const vramGb = Math.max(0, Math.round((Number(row.AdapterRAM ?? 0) || 0) / 1024 ** 3));
        return {
          vendor,
          name,
          vramGb: vramGb || null,
          driver: row.DriverVersion ?? null,
          cudaAvailable: false,
          computeCapability: null,
          usable: false,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  private async powershellCpu(): Promise<{ model: string; physicalCores: number; logicalThreads: number } | null> {
    if (process.platform !== 'win32') return null;
    const script =
      'Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors | ConvertTo-Json -Compress';
    const result = await this.run(this.powershell(), ['-NoProfile', '-NonInteractive', '-Command', script]);
    if (result.code !== 0 || !result.stdout.trim()) return null;
    try {
      const parsed = JSON.parse(result.stdout.trim()) as
        | { Name?: string; NumberOfCores?: number; NumberOfLogicalProcessors?: number }
        | Array<{ Name?: string; NumberOfCores?: number; NumberOfLogicalProcessors?: number }>;
      const row = (Array.isArray(parsed) ? parsed[0] : parsed) ?? {};
      return {
        model: String(row.Name ?? '').trim() || 'Unknown CPU',
        physicalCores: Number(row.NumberOfCores ?? 0) || os.cpus().length,
        logicalThreads: Number(row.NumberOfLogicalProcessors ?? 0) || os.cpus().length,
      };
    } catch {
      return null;
    }
  }

  private powershell(): string {
    return path.join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
  }

  private run(command: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
    if (!path.isAbsolute(command) || !fs.existsSync(command)) {
      return Promise.resolve({ code: 1, stdout: '', stderr: 'command not found' });
    }
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (code: number) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve({ code, stdout, stderr });
      };
      let timer: NodeJS.Timeout | null = null;
      try {
        const handle = this.deps.supervisor.start({
          id: `hardware-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'other',
          label: 'Hardware detection',
          transient: true,
          command,
          args,
          logName: 'hardware',
          logDir: this.deps.logDir,
          restart: { enabled: false },
          onChild: (child) => {
            child.stdout?.setEncoding('utf8');
            child.stderr?.setEncoding('utf8');
            child.stdout?.on('data', (chunk: string) => {
              stdout = (stdout + chunk).slice(-256 * 1024);
            });
            child.stderr?.on('data', (chunk: string) => {
              stderr = (stderr + chunk).slice(-64 * 1024);
            });
            child.once('error', () => finish(1));
            child.once('close', (code) => finish(code ?? 1));
          },
        });
        if (!handle.status().running) finish(1);
        timer = setTimeout(() => {
          void handle.stop();
          finish(1);
        }, 8000);
        timer.unref?.();
      } catch {
        finish(1);
      }
    });
  }
}
