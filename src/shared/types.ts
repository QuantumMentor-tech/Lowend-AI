// Types shared by the Electron main process, the preload bridge, the job worker
// and the renderer. Type-only: nothing here imports Electron or Node.
import type {
  AiAction,
  AiEstimate,
  AuditionResult,
  CaptionInfo,
  CatalogView,
  HookDoctorInput,
  HookDoctorResult,
  ImproveScriptInput,
  ImproveScriptResult,
  LedgerSnapshot,
  NarrationRenderInput,
  NarrationSettings,
  ScriptWriterInput,
  SceneAudioInfo,
  WriteScriptResult,
} from './providers';
import type { VisualAssetInfo, VisualControls, VisualsSnapshot } from './visuals';

export type Theme = 'dark' | 'light';
export type Language = 'en';

export interface WhisperSettings {
  /** Path to whisper.cpp's main executable (or whisper-cli). */
  binPath: string;
  /** Path to a ggml/gguf model, e.g. ggml-base.en.bin. */
  modelPath: string;
  language: string;
}

export interface AppSettings {
  version: 1;
  theme: Theme;
  language: Language;
  outputDir: string;
  lastPage: string;
  narration: NarrationSettings;
  whisper: WhisperSettings;
}

export const THEMES: readonly Theme[] = ['dark', 'light'];
export const LANGUAGES: readonly { id: Language; label: string }[] = [{ id: 'en', label: 'English' }];

export interface AppVersions {
  app: string;
  electron: string;
  node: string;
  chrome: string;
  sqlite: string;
}

export interface Capabilities {
  /** OS-backed encryption (Electron safeStorage) is usable on this machine. */
  safeStorage: boolean;
  platform: string;
  userDataPath: string;
  dbPath: string;
  logsPath: string;
  defaultOutputDir: string;
  versions: AppVersions;
}

export interface SettingsState {
  settings: AppSettings;
  capabilities: Capabilities;
}

export interface SecretMeta {
  provider: string;
  configured: boolean;
  /** Masked hint such as "••••a1b2"; never the key itself. */
  hint: string | null;
  updatedAt: number | null;
}

export interface ProviderInfo {
  id: string;
  label: string;
  keyPlaceholder: string;
  /** Where to get the key ("ask for the key up front with a link"). */
  docsUrl?: string;
  /** Short note shown next to the key input. */
  hint?: string;
}

export type KeyTestCode = 'missing-key' | 'encryption-unavailable' | 'invalid-key' | 'unreachable';

export interface KeyTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  code?: KeyTestCode;
}

/* ------------------------------------------------------------------ jobs */

export type JobStatus = 'queued' | 'running' | 'paused' | 'failed' | 'done';
export type StepStatus = 'pending' | 'running' | 'done' | 'failed';

/** Why a job stopped. `cancelled` is the terminal "cancelled by the user" state. */
export type JobErrorKind = 'cancelled' | 'recovered' | 'step-failed' | 'unknown-job';

export interface JobStepInfo {
  index: number;
  key: string;
  title: string;
  status: StepStatus;
  attempts: number;
  durationMs: number | null;
  error: string | null;
  /** True when the result came from the content-hash cache. */
  cached: boolean;
}

export interface JobInfo {
  id: string;
  kind: string;
  title: string;
  status: JobStatus;
  totalSteps: number;
  completedSteps: number;
  currentStep: number;
  progress: number;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  errorKind: JobErrorKind | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  heartbeatAt: number | null;
  recoveredCount: number;
  params: Record<string, unknown>;
  steps: JobStepInfo[];
}

export type JobEventType = 'job-created' | 'job-updated' | 'step-updated' | 'heartbeat' | 'log' | 'recovered';

export interface JobEvent {
  type: JobEventType;
  job: JobInfo;
  step?: JobStepInfo;
  message?: string;
  cached?: boolean;
  at: number;
}

export interface JobStartInput {
  kind: string;
  params?: Record<string, unknown>;
  title?: string;
}

export interface JobStartResult {
  jobId: string;
}

export interface JobsSnapshot {
  jobs: JobInfo[];
  worker: {
    running: boolean;
    ready: boolean;
    restarts: number;
    lastHeartbeatAt: number | null;
  };
}

/* ------------------------------------------------------------- preload API */

/** Errors from paid calls cross IPC as data, never as thrown stacks. */
export type AiResult<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };

export interface AiApi {
  estimate(action: AiAction, input: unknown): Promise<AiEstimate>;
  writeScript(input: ScriptWriterInput): Promise<AiResult<WriteScriptResult>>;
  hookDoctor(input: HookDoctorInput): Promise<AiResult<HookDoctorResult>>;
  improveScript(input: ImproveScriptInput): Promise<AiResult<ImproveScriptResult>>;
  catalog(): Promise<CatalogView>;
}

export interface CostsApi {
  ledger(limit?: number): Promise<LedgerSnapshot>;
}

export interface VisualsApi {
  /** Plan + cost without spending anything. */
  plan(input: VisualControls): Promise<VisualsSnapshot>;
  /** Queue a resumable per-picture fill. */
  fill(input: VisualControls): Promise<{ ok: boolean; jobId?: string; error?: string }>;
  assets(projectId: string): Promise<VisualAssetInfo[]>;
  /** Force a fresh picture for one group (ignores the cache). */
  regenerate(input: VisualControls & { groupIndex: number }): Promise<AiResult<VisualAssetInfo>>;
  /** Force the other source for one group. */
  swap(input: VisualControls & { groupIndex: number; source: 'stock' | 'ai' }): Promise<AiResult<VisualAssetInfo>>;
  upload(input: VisualControls & { groupIndex: number }): Promise<AiResult<VisualAssetInfo>>;
  importClip(input: VisualControls & { groupIndex: number }): Promise<AiResult<VisualAssetInfo>>;
  openAsset(path: string): Promise<{ ok: boolean }>;
}

export interface NarrationApi {
  /** Audition one voice; returns base64 audio for immediate playback. */
  audition(input: { provider: string; voice: string; speed: number; text?: string }): Promise<AuditionResult>;
  /** Queue a resumable per-scene render job. */
  render(input: NarrationRenderInput): Promise<{ ok: boolean; jobId?: string; error?: string }>;
  /** Audio that has already been rendered for a project. */
  scenes(projectId: string): Promise<SceneAudioInfo[]>;
  /** Queue the whisper.cpp caption export (per-scene, resumable). */
  exportCaptions(input: {
    projectId: string;
    scenes: SceneAudioInfo[];
  }): Promise<{ ok: boolean; jobId?: string; error?: string }>;
  captions(projectId: string): Promise<CaptionInfo | null>;
}

export interface LowendApi {
  info(): Promise<SettingsState>;
  settings: {
    get(): Promise<SettingsState>;
    update(patch: Partial<AppSettings>): Promise<SettingsState>;
    chooseOutputDir(): Promise<{ canceled: boolean; outputDir?: string }>;
    openOutputDir(): Promise<{ ok: boolean }>;
    onChange(listener: (state: SettingsState) => void): () => void;
  };
  keys: {
    providers(): Promise<ProviderInfo[]>;
    list(): Promise<SecretMeta[]>;
    set(provider: string, key: string): Promise<{ ok: boolean; error?: 'encryption-unavailable' | 'invalid-key' }>;
    clear(provider: string): Promise<{ ok: boolean }>;
    test(provider: string): Promise<KeyTestResult>;
  };
  jobs: {
    start(input: JobStartInput): Promise<JobStartResult>;
    pause(jobId: string): Promise<{ ok: boolean }>;
    resume(jobId: string): Promise<{ ok: boolean }>;
    cancel(jobId: string): Promise<{ ok: boolean }>;
    list(): Promise<JobsSnapshot>;
    get(jobId: string): Promise<JobInfo | null>;
    onEvent(listener: (event: JobEvent) => void): () => void;
  };
  ai: AiApi;
  costs: CostsApi;
  narration: NarrationApi;
  visuals: VisualsApi;
}
