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

export type ShaTrust = 'huggingface_lfs_page' | 'third_party' | 'official';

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

export type PythonTorchBackend = 'cpu' | 'cu124';

export interface PythonRequirementSpec {
  cpu: string;
  cu124?: string;
}

export interface ModelPythonSpec {
  /** Stable environment id; one private venv is created per engine. */
  engine: string;
  label?: string;
  requirements: PythonRequirementSpec;
  packages: string[];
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
  description?: string;
  sizeBytesApprox?: number | null;
  licenceShort?: string;
  badge?: string;
  badgeTone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'tier';
  devNotes?: string;
  requirements?: { label: string; itemId?: string | null }[];
  alternates?: string[];
  notes?: string;
  source?: string;
  requires?: string[];
  ollamaTag?: string;
  hfTokenMayBeNeeded?: string;
  verify?: string;
  python?: ModelPythonSpec;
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
  /** Human-readable installer sub-stage, e.g. "Creating private Python environment". */
  stage?: string;
  /** Recent installer log lines shown in the app. Capped by the installer. */
  log?: string[];
}

export type PythonEnvState = 'absent' | 'installing' | 'ready' | 'failed' | 'repairing' | 'canceled';

export interface PythonEnvironmentStatus {
  engine: string;
  label: string;
  state: PythonEnvState;
  path: string;
  pythonVersion: string | null;
  torchBackend: PythonTorchBackend | null;
  packages: string[];
  error?: string;
  log: string[];
}

export interface PythonGpuStatus {
  detected: boolean;
  supported: boolean;
  name?: string;
  driver?: string;
  memoryMb?: number;
  computeCapability?: number;
  backend: PythonTorchBackend;
}

export interface PythonRuntimeStatus {
  version: string;
  installed: boolean;
  runtimePath: string;
  wheelCachePath: string;
  gpu: PythonGpuStatus;
  environments: PythonEnvironmentStatus[];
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
  /** Optional HTTPS catalog override; empty means the bundled/cached catalog only. */
  catalogUrl: string;
  /** Python-backed add-ons whose files are installed but runtime is deferred. */
  pythonPending: string[];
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
  python: PythonRuntimeStatus;
  installed: string[];
  pythonPending: string[];
  freeSpaceBytes?: number | null;
  defaultModelsFolder?: string;
}

export interface MissingModelFile {
  itemId: string;
  itemName: string;
  files: string[];
}

export interface ModelCheckResult {
  ok: boolean;
  checked: number;
  missing: MissingModelFile[];
  error?: string;
}

export interface ModelDoctorIssue {
  itemId: string;
  itemName: string;
  files: string[];
}

export interface ModelDoctorResult {
  ok: boolean;
  checked: number;
  issues: ModelDoctorIssue[];
  error?: string;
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
  setFolder(group: ModelGroup | 'all', path: string): Promise<{ ok: boolean; error?: string }>;
  setOllamaModelsPath(path: string): Promise<{ ok: boolean; error?: string }>;
  startOllama(): Promise<{ ok: boolean; error?: string }>;
  download(id: string): Promise<{ ok: boolean; error?: string }>;
  pause(id: string): Promise<{ ok: boolean }>;
  resume(id: string): Promise<{ ok: boolean }>;
  cancel(id: string): Promise<{ ok: boolean }>;
  setHfToken(token: string): Promise<{ ok: boolean; error?: string }>;
  clearHfToken(): Promise<{ ok: boolean }>;
  configureComfyPaths(): Promise<{ ok: boolean; error?: string; warning?: string }>;
  reportBrokenLink(itemId: string, url: string): Promise<{ ok: boolean }>;
  setComfyUiPath(path: string): Promise<{ ok: boolean }>;
  repairPython(engine: string): Promise<{ ok: boolean; error?: string }>;
  openFolder(id: string): Promise<{ ok: boolean; error?: string }>;
  remove(id: string): Promise<{ ok: boolean; error?: string }>;
  downloadRecommended(): Promise<{ ok: boolean; queued: string[]; error?: string }>;
  downloadGroup(group: ModelGroup): Promise<{ ok: boolean; queued: string[]; error?: string }>;
  checkModels(): Promise<ModelCheckResult>;
  doctor(): Promise<ModelDoctorResult>;
  checkComfy(): Promise<{ ok: boolean; missing: string[]; hint?: string }>;
  scanFolder(folder?: string): Promise<import('./model-scanner').FolderScanResult | null>;
  chooseScanFolder(): Promise<{ canceled: boolean; path?: string; result?: import('./model-scanner').FolderScanResult | null }>;
  confirmScannedModel(input: { entryId: string; confirmed: boolean }): Promise<import('./model-scanner').FolderScanResult | null>;
  getScannedModels(): Promise<import('./model-scanner').FolderScanResult | null>;
  onProgress(listener: (progress: ModelProgress[]) => void): () => void;
  onCatalogChanged(listener: (snapshot: ModelsSnapshot) => void): () => void;
}
