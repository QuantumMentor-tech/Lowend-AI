import type { ModelGroup } from './models';

export type ModelCapabilityCategory = 'Video' | 'Image' | 'Audio' | 'Chat' | 'Code' | 'Unsupported';

export type ModelHeaderFormat =
  | 'safetensors'
  | 'gguf'
  | 'diffusers'
  | 'onnx'
  | 'comfy_ckpt'
  | 'unknown';

export type ModelIntegrityStatus =
  | 'valid'
  | 'truncated'
  | 'corrupt'
  | 'wrong_extension'
  | 'hash_mismatch';

export type ModelConfidence = 'high' | 'medium' | 'low';

export interface AllowlistEntry {
  id: string;
  label: string;
  architectures: string[];
  keyHints: string[];
  capability: Exclude<ModelCapabilityCategory, 'Unsupported'>;
  backend: string;
  modelGroup: ModelGroup;
}

export interface ArchitectureAllowlist {
  version: number;
  entries: AllowlistEntry[];
}

export interface ScannedModelEntry {
  id: string;
  path: string;
  fileName: string;
  sizeBytes: number;
  detectedFormat: ModelHeaderFormat;
  extension: string;
  architecture: string | null;
  capability: ModelCapabilityCategory;
  backend: string | null;
  modelGroup: ModelGroup | null;
  confidence: ModelConfidence;
  integrity: ModelIntegrityStatus;
  diagnostic: string;
  headerMetadata: Record<string, unknown>;
  catalogMatchId: string | null;
  hashVerified: boolean | null;
  confirmed: boolean;
  runnable: boolean;
}

export interface FolderScanResult {
  folder: string;
  scannedAt: number;
  entries: ScannedModelEntry[];
  catalogMatchedIds: string[];
  unsupportedCount: number;
  corruptCount: number;
}
