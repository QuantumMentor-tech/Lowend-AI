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
import type { VisualAssetInfo, VisualControls, VisualSceneInput, VisualsSnapshot } from './visuals';
import type { RenderBuildInput, RenderProbe, RenderSummary, TimelineLook } from './timeline';
import type { LookPreviewFrame, LookSettings, MyStyle, MyStyleInput } from './look';

export type MyStyleInputShape = MyStyleInput;

export type Theme = 'dark' | 'light';
export type Language = 'en';

export interface WhisperSettings {
  /** Path to whisper.cpp's main executable (or whisper-cli). */
  binPath: string;
  /** Path to a ggml/gguf model, e.g. ggml-base.en.bin. */
  modelPath: string;
  language: string;
}

export interface RenderSettings {
  /** Output shape: widescreen, vertical or square. */
  aspect: '16:9' | '9:16' | '1:1';
  resolution: '720p' | '1080p' | '1440p' | '2160p';
  fps: number;
  encoder: 'auto' | 'gpu' | 'cpu';
  /** Crossfade between pictures, in seconds. 0 disables it. */
  crossfadeSec: number;
  /** Ken Burns / camera move strength, 0-100. */
  motionStrength: number;
  /** Extra still time between scenes, in seconds. */
  pauseBetweenScenesSec: number;
  /** Silence appended to the final mix, in seconds. */
  endSilenceSec: number;
  chapterTitles: boolean;
  /** Optional .ttf/.otf used for chapter titles. */
  titleFontPath: string;
  /** Burn the word-timed captions into the picture. */
  burnCaptions: boolean;
  /** Optional FFmpeg binary; empty means "find it automatically". */
  ffmpegPath: string;
}

export interface ImageGenerationSettings {
  engineUrl: string;
  workflow: string;
  width: number;
  height: number;
  timeoutSec: number;
}

export interface VideoSceneSettings {
  workflow: string;
  maxChainedClips: number;
  shortClipBehavior: 'loop' | 'freeze' | 'trim';
  width: number;
  height: number;
  /** 0 means the workflow default. */
  frames: number;
  negativePrompt: string;
}

export interface AudioGenerationSettings {
  musicVolume: number;
  voiceDevice: 'cpu' | 'gpu';
  emotion: number;
  pacing: number;
  variation: number;
  pauseBetweenSentencesSec: number;
}

export interface NewVideoDefaults {
  voice: string;
  voiceEffect: string;
  studioClean: boolean;
}

export interface BackupSettings {
  notifyWhenDone: boolean;
  /** Play a short system sound when a build finishes. */
  soundWhenDone: boolean;
  /** Opt-in local crash dumps; never uploaded automatically. */
  crashReports: boolean;
}

export interface CostGuardSettings {
  autoPauseOverEstimate: boolean;
}

export interface StorageSettings {
  /** Cache is trimmed to this size, oldest files first. */
  cacheCapBytes: number;
}

export type ToggleStyle = 'pill' | 'square' | 'compact';

export interface AppearanceSettings {
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  toggleStyle: ToggleStyle;
}

export interface VoiceCloningConsentSettings {
  firstRunAccepted: boolean;
  acceptedAt: number | null;
}

export interface AppSettings {
  modelRouting?: import('./providers').ModelRouting;
  /** Legacy field kept so old config files still read cleanly. */
  version: 1;
  /** Migration counter for config/config.json. Bumped by the settings schema. */
  schemaVersion: number;
  theme: Theme;
  language: Language;
  outputDir: string;
  lastPage: string;
  installMode: 'local' | 'cloud';
  appearance?: AppearanceSettings;
  voiceCloningConsent?: VoiceCloningConsentSettings;
  usageTelemetryOptIn?: boolean;
  lastSeenVersion?: string | null;
  narration: NarrationSettings;
  whisper: WhisperSettings;
  render: RenderSettings;
  look: LookSettings;
  storage: StorageSettings;
  images: ImageGenerationSettings;
  videoScenes: VideoSceneSettings;
  audio: AudioGenerationSettings;
  videoDefaults: NewVideoDefaults;
  backup: BackupSettings;
  costGuard: CostGuardSettings;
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

export interface DataPaths {
  /** Read-only program folder. */
  appRoot: string;
  /** Writable data root (portable, chosen or default). */
  dataRoot: string;
  configDir: string;
  configPath: string;
  usagePath: string;
  dbPath: string;
  secretsPath: string;
  projectsDir: string;
  seasonsDir: string;
  libraryDir: string;
  assetsDir: string;
  examplesDir: string;
  modelsDir: string;
  enginesDir: string;
  toolsDir: string;
  workflowsDir: string;
  downloadsDir: string;
  cacheDir: string;
  logsDir: string;
  logsPath: string;
  batchesDir: string;
  shortsDir: string;
}

export interface Capabilities {
  /** OS-backed encryption (Electron safeStorage) is usable on this machine. */
  safeStorage: boolean;
  platform: string;
  /** Writable data root in use. */
  dataRootPath: string;
  /** Read-only program folder. */
  appRootPath: string;
  portable: boolean;
  defaultDataRoot: string;
  dbPath: string;
  logsPath: string;
  defaultOutputDir: string;
  paths: DataPaths;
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
  /** Vault group. */
  category?: 'llm' | 'image' | 'video' | 'audio' | 'stock' | 'local';
}

export type KeyTestCode = 'missing-key' | 'encryption-unavailable' | 'invalid-key' | 'unreachable' | 'permission-denied' | 'rate-limited' | 'storage-error';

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
  /** 0-1 progress inside the current step (long renders report here). */
  progress?: number;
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
    state?: string;
    lastExitCode?: number | null;
  };
  engines?: EngineStatus[];
}

export interface EngineStatus {
  id: string;
  kind: string;
  label: string;
  state: string;
  running: boolean;
  ready: boolean;
  restarts: number;
  lastExitCode: number | null;
  lastError?: string | null;
  lastHeartbeatAt: number | null;
  startedAt: number | null;
  pid: number | null;
  port?: number | null;
  command?: string | null;
  logFile?: string | null;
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
  onCatalogUpdated?(listener: (view: CatalogView) => void): () => void;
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
  importClip(input: VisualControls & { groupIndex: number; sceneIdx?: number }): Promise<AiResult<VisualAssetInfo>>;
  generateClip(input: import('./visuals').SceneClipInput): Promise<AiResult<VisualAssetInfo>>;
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

export interface RenderApi {
  /** Is FFmpeg usable, and with which encoder? Nothing is spent. */
  probe(): Promise<RenderProbe>;
  /** Queue "Build everything" (voice, pictures, timeline, MP4). */
  start(input: RenderBuildInput): Promise<{ ok: boolean; jobId?: string; error?: string }>;
  /** Everything the pre-flight panel needs, assembled in main. */
  preflight(input: BuildPreflightInputShape): Promise<import('./build').BuildPreflight>;
  /** The last finished render for a project, if any. */
  last(projectId: string): Promise<RenderSummary | null>;
  /** Finished builds, newest first, with actual spend vs estimate. */
  history(projectId: string): Promise<RenderSummary[]>;
  /** Reveal a render's folder (or the output folder when no path is given). */
  open(filePath?: string): Promise<{ ok: boolean }>;
}

/** The renderer passes what it already knows; main fills the rest. */
export interface BuildPreflightInputShape {
  projectId: string;
  scenes: number;
  sceneInputs: VisualSceneInput[];
  pictureSource?: 'auto' | 'stock' | 'ai';
  /** Scenes trimmed by a preview build (so the estimate is honest). */
  previewScenes?: number;
  /** Total runtime the build is expected to produce. */
  videoDurationSec?: number;
  /** Storyboard text, so main can price voice for the right length. */
  script?: string;
}

export interface LookSnapshot {
  /** Only the presets that passed the ten-sample gate. */
  presets: {
    id: string;
    name: string;
    group: string;
    labelKey?: string;
    ledeKey?: string;
    promptSuffix: string;
    negativePrompt: string;
    colourGradeHint: string;
    samples: number;
    previewImage?: string | null;
  }[];
  styles: MyStyle[];
  /** The look currently in settings, resolved for display. */
  current: LookSettings;
  /** Scene frame the panel previews with (base64), or null when no picture yet. */
  frame: { imageDataUrl: string | null; width: number; height: number } | null;
  /** Human explanation of the grade, e.g. "Automatic grade for horror videos." */
  gradeReason: string;
  warnings: string[];
}

export interface LookApi {
  /** Presets, saved styles and the current look. */
  snapshot(projectId?: string): Promise<LookSnapshot>;
  /** Save 1-6 reference images for a style (files copied into the output folder). */
  addReferences(styleId: string | null): Promise<{ ok: boolean; paths?: string[]; error?: string }>;
  /** Choose a reference frame for "match this frame" grading. */
  matchFrame(input?: { styleId?: string | null }): Promise<{
    ok: boolean;
    swatch?: { r: number; g: number; b: number };
    path?: string;
    error?: string;
  }>;
  /** Save or update a named style. */
  saveStyle(input: MyStyleInputShape): Promise<{ ok: boolean; style?: MyStyle; error?: string }>;
  paintStyle(id: string): Promise<{ ok: boolean; previewImage?: string; error?: string }>;
  removeStyle(id: string): Promise<{ ok: boolean }>;
  /** Choose a logo file for the watermark. */
  chooseLogo(): Promise<{ ok: boolean; path?: string; error?: string }>;
  /**
   * Preview data for the panel: the current scene frame plus the resolved look
   * (grade knobs, effects, watermark layout) so the preview matches the render.
   */
  preview(input: { projectId: string; look: LookSettings; myStyleId?: string | null }): Promise<{
    ok: boolean;
    frame?: LookPreviewFrame | null;
    look?: TimelineLook;
    gradeReason?: string;
    warnings?: string[];
    error?: string;
  }>;
}

export interface LowendApi {
  info(): Promise<SettingsState>;
  settings: {
    get(): Promise<SettingsState>;
    update(patch: Partial<AppSettings>): Promise<SettingsState>;
    chooseOutputDir(): Promise<{ canceled: boolean; outputDir?: string }>;
    openOutputDir(): Promise<{ ok: boolean }>;
    chooseWhisperFile(kind: 'bin' | 'model'): Promise<{ ok: boolean; path?: string; error?: string }>;
    chooseFile(kind: 'image-workflow' | 'video-workflow' | 'title-font'): Promise<{
      ok: boolean;
      path?: string;
      error?: string;
    }>;
    exportSettings(): Promise<{ ok: boolean; path?: string; error?: string }>;
    importSettings(): Promise<{ ok: boolean; settings?: SettingsState; error?: string; canceled?: boolean }>;
    onChange(listener: (state: SettingsState) => void): () => void;
  };
  keys: {
    providers(): Promise<ProviderInfo[]>;
    list(): Promise<SecretMeta[]>;
    set(provider: string, key: string): Promise<{ ok: boolean; error?: 'encryption-unavailable' | 'invalid-key' }>;
    connect(provider: string, key: string): Promise<KeyTestResult>;
    clear(provider: string): Promise<{ ok: boolean }>;
    test(provider: string): Promise<KeyTestResult>;
    /** List models from the provider after a key is saved. */
    detect(provider: string): Promise<import('./providers').ModelDetection>;
    /** Last cached detection result, or null. */
    models(provider: string): Promise<import('./providers').ModelDetection | null>;
    /** Verified video capability registry (bundled + optional remote). */
    capabilities(): Promise<import('./providers').VideoCapabilityRegistry>;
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
  processes: {
    status(): Promise<EngineStatus[]>;
    stop(id: string): Promise<{ ok: boolean; error?: string }>;
    onStatus(listener: (engines: EngineStatus[]) => void): () => void;
  };
  models: import('./models').ModelsApi;
  setup: import('./setup').SetupApi;
  license: import('./license').LicenseApi;
  ai: AiApi;
  costs: CostsApi;
  narration: NarrationApi;
  visuals: VisualsApi;
  characters: import('./characters').CharactersApi;
  render: RenderApi;
  look: LookApi;
  shots: import('./shots').ShotsApi;
  sceneEdit: import('./scene-edit').SceneEditApi;
  seasons: import('./seasons').SeasonsApi;
  formats: import('./formats').FormatsApi;
  hooks: import('./hooks').HookDetectApi;
  music: import('./music').MusicApi;
  batch: import('./batch').BatchApi;
  storage: import('./paths').StorageApi;
  studio: import('./studio').StudioApi;
  consistency: import('./libraries').ConsistencyApi;
  camera: import('./libraries').CameraApi;
  novels: import('./libraries').NovelsApi;
  director: import('./director').DirectorApi;
  compiler: import('./compiler').CompilerApi;
  screening: import('./screening').ScreeningApi;
  tiers: import('./tiers').TiersApi;
  eval: import('./eval').EvalApi;
  compliance: import('./compliance').ComplianceApi;
  beta: import('./beta').BetaApi;
}
