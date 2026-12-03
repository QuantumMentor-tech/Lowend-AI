import type { HardwareTier } from './models';

export type SetupClass = 'cloud' | 'cpu' | 'gpu4' | 'gpu8' | 'gpu16';
export type InstallMode = 'local' | 'cloud';

export interface GpuInfo {
  vendor: 'nvidia' | 'amd' | 'intel' | 'none' | 'other';
  name: string | null;
  vramGb: number | null;
  driver: string | null;
  cudaAvailable: boolean;
  computeCapability: number | null;
  usable: boolean;
}

export interface CpuInfo {
  model: string;
  physicalCores: number;
  logicalThreads: number;
}

export interface HardwareReport {
  class: SetupClass;
  /** Model catalog tier used for filtering; cloud maps to cpu. */
  tier: HardwareTier;
  message: string;
  recommendation: string;
  limited: boolean;
  limitedWorks: string[];
  gpu: GpuInfo;
  cpu: CpuInfo;
  ramGb: number;
  freeDiskGb: number | null;
  os: string;
  detectedAt: number;
}

export interface SetupPlanItem {
  id: string;
  name: string;
  group: string;
  tier: HardwareTier;
  sizeApprox: string | null;
  bytes: number;
}

export interface SetupPlan {
  items: SetupPlanItem[];
  totalBytes: number;
  minutes: number;
}

export interface SetupSnapshot {
  hardware: HardwareReport;
  installMode: InstallMode;
  components: {
    installed: number;
    total: number;
  };
  plan: SetupPlan;
}

export interface SetupRepairResult {
  ok: boolean;
  checked: number;
  missing: number;
  quarantined: number;
  restarted: boolean;
  error?: string;
}

export interface SetupReportResult {
  ok: boolean;
  path?: string;
  error?: string;
}

export interface SetupApi {
  snapshot(): Promise<SetupSnapshot>;
  detect(): Promise<SetupSnapshot>;
  setMode(mode: InstallMode): Promise<SetupSnapshot>;
  autoSetup(): Promise<{ ok: boolean; queued: string[]; error?: string }>;
  repair(): Promise<SetupRepairResult>;
  createReport(): Promise<SetupReportResult>;
}
