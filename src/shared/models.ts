// Types for the in-app model manager. No Electron or Node imports here.
export type HardwareTier = 'cpu' | 'gpu4' | 'gpu8' | 'gpu16';

export type ModelGroup =
  | 'core'
  | 'captions'
  | 'voice'
  | 'ai_text'
  | 'image_video_engine'
  | 'images'
  | 'video'
  | 'music';

export type InstallType =
  | 'files'
  | 'archive_zip'
  | 'archive_7z'
  | 'exe_installer'
  | 'ollama_pull'
  | 'files_plus_python_package';

export type ShaTrust = 'huggingface_lfs_page' | 'third_party';

export interface CatalogFile {
  filename: string;
  url: string;
  destSub?: string;
  extractTo?: string;
  sha256?: string;
  sha256Trust?: ShaTrust;
  sizeApprox?: string;
  shared?: boolean;
  verify?: string;
}

export interface ModelItem {
  id: string;
  name: string;
  group: ModelGroup;
  tier: HardwareTier;
  installType: InstallType;
  license?: string;
  sizeApprox?: string;
  files: CatalogFile[];
  alternates?: string[];
  notes?: string;
  source?: string;
  requires?: string[];
  ollamaTag?: string;
  hfTokenMayBeNeeded?: string;
  verify?: string;
}

export interface ModelCatalog {
  version: number;
  baseUrls: {
    hf: string;
    comfyuiModelsSubfolders: string[];
  };
  items: ModelItem[];
}

export interface CatalogParseResult {
  catalog: ModelCatalog;
  issues: string[];
}

export type DownloadStatus =
  | 'idle'
  | 'checking'
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'installed'
  | 'failed'
  | 'canceled';

export interface FileProgress {
  filename: string;
  status: DownloadStatus;
  bytes: number;
  total: number;
  percent: number;
  speedBps: number | null;
  etaSec: number | null;
  error?: string;
  warning?: string;
}

export interface ModelProgress {
  id: string;
  status: DownloadStatus;
  files: FileProgress[];
  bytes: number;
  total: number;
  percent: number;
  speedBps: number | null;
  etaSec: number | null;
  error?: string;
  warning?: string;
}

export type HeadFailureCode = 'moved' | 'token' | 'offline' | 'http' | 'missing';

export interface HeadResult {
  ok: boolean;
  status?: number;
  contentLength?: number;
  finalUrl?: string;
  failure?: HeadFailureCode;
  message?: string;
}

export interface ModelFolderChoice {
  group: ModelGroup | 'all';
  path: string;
}

export interface ModelSettings {
  /** Per-group model roots. Empty entries fall back to paths.modelsDir/<group>. */
  folders: Partial<Record<ModelGroup | 'all', string>>;
  /** Remembered ComfyUI installation folder; empty means the bundled engine folder. */
  comfyUiPath: string;
  /** Remembered Ollama models folder; empty means Ollama's default. */
  ollamaModelsPath: string;
  /** True after the user accepted the HF token storage prompt. */
  hfTokenConfigured: boolean;
}

export interface ModelsSnapshot {
  catalog: ModelCatalog;
  progress: ModelProgress[];
  folders: ModelSettings['folders'];
  comfyUiPath: string;
  ollamaModelsPath: string;
  hfTokenConfigured: boolean;
  hardwareTier: HardwareTier;
  issues: string[];
}

export interface OllamaPullLine {
  status: string;
  completed?: number;
  total?: number;
  digest?: string;
  error?: string;
}

export interface ModelsApi {
  snapshot(): Promise<ModelsSnapshot>;
  checkUrl(url: string): Promise<HeadResult>;
  chooseFolder(group: ModelGroup | 'all'): Promise<{ canceled: boolean; path?: string }>;
  setOllamaModelsPath(path: string): Promise<{ ok: boolean; error?: string }>;
  startOllama(): Promise<{ ok: boolean; error?: string }>;
  download(id: string): Promise<{ ok: boolean; error?: string }>;
  pause(id: string): Promise<{ ok: boolean }>;
  resume(id: string): Promise<{ ok: boolean }>;
  cancel(id: string): Promise<{ ok: boolean }>;
  setHfToken(token: string): Promise<{ ok: boolean; error?: string }>;
  clearHfToken(): Promise<{ ok: boolean }>;
  configureComfyPaths(): Promise<{ ok: boolean; error?: string; warning?: string }>;
  reportBrokenLink(url: string): Promise<{ ok: boolean }>;
  setComfyUiPath(path: string): Promise<{ ok: boolean }>;
  onProgress(listener: (progress: ModelProgress[]) => void): () => void;
}
