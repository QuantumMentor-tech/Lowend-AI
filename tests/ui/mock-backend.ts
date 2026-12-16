// Shared fake of the preload bridge, so UI tests can render the real App
// without Electron. Only what the renderer can actually see is mocked.
import { vi } from 'vitest';
import type {
  AiResult,
  AppSettings,
  JobEvent,
  JobInfo,
  JobStepInfo,
  LowendApi,
  SecretMeta,
  SettingsState,
  EngineStatus,
} from '../../src/shared/types';
import type { ModelsApi, ModelsSnapshot } from '../../src/shared/models';
import type { InstallMode, SetupSnapshot } from '../../src/shared/setup';
import type { StorageSnapshot } from '../../src/shared/paths';
import type { VisualAssetInfo, VisualControls, VisualsSnapshot } from '../../src/shared/visuals';
import type { CharacterStudioSnapshot } from '../../src/shared/characters';
import type { BuildPreflight } from '../../src/shared/build';
import type { StudioProjectState } from '../../src/shared/studio';
import { DEFAULT_STUDIO_FORMAT, STUDIO_STAGE_ORDER } from '../../src/shared/studio';
import { planVisuals } from '../../src/core/visuals/pacing';
import type {
  AiAction,
  AiEstimate,
  HookDoctorResult,
  ImproveScriptResult,
  LedgerSnapshot,
  WriteScriptResult,
} from '../../src/shared/providers';
import { PROVIDERS } from '../../src/core/settings/providers';
import { DEMO_JOB_ID } from '../../src/core/jobs/definitions';
import { DEFAULT_LOOK } from '../../src/shared/look';
import { shippedPresets } from '../../src/core/look/gate';
import type { MyStyleInputShape } from '../../src/shared/types';

export const BASE_SETTINGS: AppSettings = {
  version: 1,
  schemaVersion: 2,
  theme: 'dark',
  language: 'en',
  outputDir: 'C:/out',
  lastPage: 'new-video',
  installMode: 'cloud',
  narration: {
    mode: 'one',
    storyteller: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1 },
    fallback: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 1 },
    characters: {},
    templateId: null,
  },
  whisper: { binPath: 'C:/whisper/whisper-cli.exe', modelPath: 'C:/whisper/ggml-base.en.bin', language: 'en' },
  render: {
    aspect: '16:9',
    resolution: '1080p',
    fps: 30,
    encoder: 'auto',
    crossfadeSec: 0.6,
    motionStrength: 35,
    pauseBetweenScenesSec: 0,
    endSilenceSec: 0.5,
    chapterTitles: true,
    titleFontPath: '',
    burnCaptions: true,
    ffmpegPath: '',
  },
  look: DEFAULT_LOOK,
  storage: { cacheCapBytes: 2 * 1024 * 1024 * 1024 },
  images: { engineUrl: 'http://127.0.0.1:8188', workflow: '', width: 1024, height: 576, timeoutSec: 300 },
  videoScenes: {
    workflow: '',
    maxChainedClips: 3,
    shortClipBehavior: 'loop',
    width: 768,
    height: 432,
    frames: 0,
    negativePrompt: 'text, watermark, logo, low quality, deformed',
  },
  audio: { musicVolume: 35, voiceDevice: 'cpu', emotion: 50, pacing: 50, variation: 40, pauseBetweenSentencesSec: 0.2 },
  videoDefaults: { voice: 'en-US-AriaNeural', voiceEffect: 'clean', studioClean: true },
  backup: { notifyWhenDone: true, soundWhenDone: false, crashReports: false },
  costGuard: { autoPauseOverEstimate: false },
};

export function mockModelsSnapshot(): ModelsSnapshot {
  return {
    catalog: {
      version: 1,
      baseUrls: { hf: 'https://huggingface.co', comfyuiModelsSubfolders: ['diffusion_models', 'vae'] },
      items: [
        {
          id: 'whisper_tiny',
          name: 'Caption model: Tiny',
          group: 'captions',
          tier: 'cpu',
          installType: 'files',
          sizeApprox: '77.7 MB',
          files: [{ filename: 'ggml-tiny.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin' }],
        },
        {
          id: 'flux2_klein_4b',
          name: 'Images: FLUX.2 Klein 4B',
          group: 'images',
          tier: 'gpu4',
          installType: 'files',
          files: [{ filename: 'flux.safetensors', url: 'https://example.test/flux.safetensors' }],
        },
      ],
    },
    progress: [],
    folders: {},
    comfyUiPath: '',
    ollamaModelsPath: '',
    hfTokenConfigured: false,
    hardwareTier: 'cpu',
    issues: [],
    installed: [],
    pythonPending: [],
    python: {
      version: '3.12.10',
      installed: false,
      runtimePath: 'C:/data/engines/python/runtime/3.12.10-x64',
      wheelCachePath: 'C:/data/engines/python/wheel-cache',
      gpu: { detected: false, supported: false, backend: 'cpu' },
      environments: [],
    },
  };
}

export function mockStorageSnapshot(): StorageSnapshot {
  return {
    appRoot: 'C:/Program Files/Lowend AI Video',
    dataRoot: 'C:/data',
    defaultRoot: 'C:/Users/test/AppData/Local/Lowend AI Video',
    portable: false,
    firstRun: false,
    bootstrapPath: 'C:/Users/test/AppData/Roaming/Lowend AI Video/data-root.json',
    configPath: 'C:/data/config/config.json',
    usagePath: 'C:/data/config/usage.json',
    dbPath: 'C:/data/config/lowend.db',
    logsPath: 'C:/data/logs/app.log',
    folders: [
      { id: 'config', path: 'C:/data/config', exists: true, bytes: 4096, files: 4, cleanable: false },
      { id: 'projects', path: 'C:/data/projects', exists: true, bytes: 0, files: 0, cleanable: false },
      { id: 'seasons', path: 'C:/data/seasons', exists: false, bytes: 0, files: 0, cleanable: false },
      { id: 'library', path: 'C:/data/library', exists: true, bytes: 0, files: 0, cleanable: false },
      { id: 'assets', path: 'C:/data/assets', exists: true, bytes: 0, files: 0, cleanable: false },
      { id: 'examples', path: 'C:/data/examples', exists: true, bytes: 0, files: 0, cleanable: false },
      { id: 'models', path: 'C:/data/models', exists: true, bytes: 0, files: 0, cleanable: false },
      { id: 'engines', path: 'C:/data/engines', exists: false, bytes: 0, files: 0, cleanable: false },
      { id: 'tools', path: 'C:/data/tools', exists: false, bytes: 0, files: 0, cleanable: false },
      { id: 'workflows', path: 'C:/data/workflows', exists: false, bytes: 0, files: 0, cleanable: false },
      { id: 'downloads', path: 'C:/data/downloads', exists: true, bytes: 0, files: 0, cleanable: true },
      { id: 'cache', path: 'C:/data/cache', exists: true, bytes: 1024, files: 3, cleanable: true },
      { id: 'logs', path: 'C:/data/logs', exists: true, bytes: 512, files: 2, cleanable: true },
      { id: 'batches', path: 'C:/data/batches', exists: false, bytes: 0, files: 0, cleanable: false },
      { id: 'shorts', path: 'C:/data/shorts', exists: false, bytes: 0, files: 0, cleanable: false },
    ],
    totalBytes: 5632,
    cacheCapBytes: 2 * 1024 * 1024 * 1024,
    usage: { builds: 4, estimatedCostUsd: 1.23, downloads: 2, updatedAt: 1700000000000 },
    issues: [],
  };
}

export function makeJob(overrides: Partial<JobInfo> = {}): JobInfo {
  const steps: JobStepInfo[] = Array.from({ length: 10 }, (_, i) => ({
    index: i,
    key: `step-${i + 1}`,
    title: `Demo step ${i + 1} of 10`,
    status: 'pending',
    attempts: 0,
    durationMs: null,
    error: null,
    cached: false,
  }));
  return {
    id: 'job-1',
    kind: DEMO_JOB_ID,
    title: 'Demo job (10 steps)',
    status: 'running',
    totalSteps: 10,
    completedSteps: 4,
    currentStep: 5,
    progress: 40,
    attempts: 1,
    maxAttempts: 3,
    error: null,
    errorKind: null,
    createdAt: 1000,
    updatedAt: 2000,
    startedAt: 1000,
    finishedAt: null,
    heartbeatAt: 2000,
    recoveredCount: 0,
    params: { salt: 'demo-salt' },
    steps,
    ...overrides,
  };
}

export interface Backend {
  api: LowendApi;
  settings: AppSettings;
  metas: Record<string, SecretMeta>;
  setJobs(jobs: JobInfo[]): void;
  getJobs(): JobInfo[];
  emitJob(event: JobEvent): void;
}

export interface BackendOptions {
  estimate?: (action: AiAction) => AiEstimate;
  writeScript?: () => Promise<AiResult<WriteScriptResult>>;
  hookDoctor?: () => Promise<AiResult<HookDoctorResult>>;
  improveScript?: () => Promise<AiResult<ImproveScriptResult>>;
  ledger?: LedgerSnapshot;
  snapshot?: (input: { projectId: string }) => Promise<CharacterStudioSnapshot>;
}

const CALL = {
  offeringId: 'openrouter/openai-gpt-6.1-terra',
  provider: 'openrouter',
  model: 'openai/gpt-6.1-terra',
  attempts: 1,
  durationMs: 1200,
  cost: { estimated: 0.0021, actual: 0.0019, currency: 'USD' },
};

const GENERATED_SCRIPT = [
  '[TITLE: Generated]',
  '[CAST: Mara = old keeper]',
  '[IMG: @Mara at the door]',
  'A quiet night.',
].join('\n');

const FAKE_VISUAL: VisualAssetInfo = {
  projectId: 'p1',
  groupIndex: 0,
  sceneIdx: 0,
  path: 'C:/out/visuals/p1/x.jpg',
  source: 'stock',
  provider: 'pixabay',
  model: 'photo',
  license: 'Pixabay Content License',
  sourceUrl: 'https://pixabay.com/photos/x-1/',
  prompt: 'x',
  promptHash: 'h',
  width: 1280,
  height: 720,
  camera: 'zoom-in',
  variant: 'wide',
  createdAt: 1,
};

const FAKE_ENTITY_ASSET = {
  id: 'asset-1',
  entityId: 'entity-1',
  projectId: 'p1',
  type: 'character' as const,
  scope: 'project' as const,
  kind: 'portrait',
  variant: 'candidate-1',
  path: 'C:/out/characters/p1/c1.png',
  provider: 'fal',
  model: 'fal-ai/flux/schnell',
  prompt: 'x',
  width: null,
  height: null,
  createdAt: 1,
};

export function createBackend(options: BackendOptions = {}): Backend {
  const settings: AppSettings = { ...BASE_SETTINGS };
  const settingListeners = new Set<(state: SettingsState) => void>();
  const jobListeners = new Set<(event: JobEvent) => void>();
  const processListeners = new Set<(engines: EngineStatus[]) => void>();
  const metas: Record<string, SecretMeta> = {};
  let jobs: JobInfo[] = [];
  const worker = { running: true, ready: true, restarts: 0, lastHeartbeatAt: 1234 };
  const workerEngine: EngineStatus = {
    id: 'job-worker',
    kind: 'worker',
    label: 'Job worker',
    state: 'running',
    running: true,
    ready: true,
    restarts: 0,
    lastExitCode: null,
    lastHeartbeatAt: 1234,
    startedAt: 1234,
    pid: 4242,
  };

  const capabilities = {
    safeStorage: true,
    platform: 'win32',
    dataRootPath: 'C:/data',
    appRootPath: 'C:/Program Files/Lowend AI Video',
    portable: false,
    defaultDataRoot: 'C:/Users/test/AppData/Local/Lowend AI Video',
    dbPath: 'C:/data/config/lowend.db',
    logsPath: 'C:/data/logs/app.log',
    defaultOutputDir: 'C:/videos',
    paths: {
      appRoot: 'C:/Program Files/Lowend AI Video',
      dataRoot: 'C:/data',
      configDir: 'C:/data/config',
      configPath: 'C:/data/config/config.json',
      usagePath: 'C:/data/config/usage.json',
      dbPath: 'C:/data/config/lowend.db',
      secretsPath: 'C:/data/config/secrets.json',
      projectsDir: 'C:/data/projects',
      seasonsDir: 'C:/data/seasons',
      libraryDir: 'C:/data/library',
      assetsDir: 'C:/data/assets',
      examplesDir: 'C:/data/examples',
      modelsDir: 'C:/data/models',
      enginesDir: 'C:/data/engines',
      toolsDir: 'C:/data/tools',
      workflowsDir: 'C:/data/workflows',
      downloadsDir: 'C:/data/downloads',
      cacheDir: 'C:/data/cache',
      logsDir: 'C:/data/logs',
      logsPath: 'C:/data/logs/app.log',
      batchesDir: 'C:/data/batches',
      shortsDir: 'C:/data/shorts',
    },
    versions: { app: '0.2.0', electron: '45.0.0', node: '24.0.0', chrome: '156', sqlite: '3.53.0' },
  };

  const state = (): SettingsState => ({ settings: { ...settings }, capabilities });
  const emitSettings = () => settingListeners.forEach((listener) => listener(state()));

  const studioState = (overrides: Partial<StudioProjectState> = {}): StudioProjectState => ({
    projectId: 'studio-1',
    title: 'Test title',
    type: 'series',
    format: DEFAULT_STUDIO_FORMAT.series,
    snapshot: { form: { title: 'Test title' }, project: { scenes: [] } },
    progress: {
      completedSeasons: 0,
      completedEpisodes: 0,
      completedParts: 0,
      currentSeason: 1,
      currentEpisode: 1,
      currentPart: 1,
      stage: 'script',
      updatedAt: 1,
    },
    stage: 'script',
    stages: STUDIO_STAGE_ORDER.map((stage) => ({
      stage,
      status: 'pending' as const,
      approvedAt: null,
      approvedBy: null,
      versionHash: null,
    })),
    approvals: [],
    folder: null,
    bible: { text: '', approved: false, versionHash: '', updatedAt: 0 },
    summaries: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  });

  const api: LowendApi = {
    info: async () => state(),
    settings: {
      get: async () => state(),
      update: async (patch) => {
        Object.assign(settings, patch);
        emitSettings();
        return state();
      },
      chooseOutputDir: async () => {
        settings.outputDir = 'D:/chosen';
        emitSettings();
        return { canceled: false, outputDir: 'D:/chosen' };
      },
      openOutputDir: async () => ({ ok: true }),
      chooseWhisperFile: async (kind: 'bin' | 'model') => {
        const path = kind === 'bin' ? 'C:/whisper/whisper-cli.exe' : 'C:/whisper/ggml-base.en.bin';
        settings.whisper = { ...settings.whisper, [kind === 'bin' ? 'binPath' : 'modelPath']: path };
        emitSettings();
        return { ok: true, path };
      },
      chooseFile: async (kind: 'image-workflow' | 'video-workflow' | 'title-font') => ({
        ok: true,
        path:
          kind === 'title-font'
            ? 'C:/fonts/title.ttf'
            : kind === 'video-workflow'
              ? 'C:/workflows/video.json'
              : 'C:/workflows/image.json',
      }),
      exportSettings: async () => ({ ok: true, path: 'C:/settings.json' }),
      importSettings: async () => ({ ok: true, settings: state() }),
      onChange: (listener) => {
        settingListeners.add(listener);
        return () => {
          settingListeners.delete(listener);
        };
      },
    },
    keys: {
      providers: async () => [...PROVIDERS],
      list: async () =>
        PROVIDERS.map((p) => metas[p.id] ?? { provider: p.id, configured: false, hint: null, updatedAt: null }),
      connect: vi.fn(async (provider: string, key: string) => {
        metas[provider] = { provider, configured: true, hint: `••••${key.slice(-4)}`, updatedAt: Date.now() };
        return { ok: true, message: 'Connection verified.', latencyMs: 42 };
      }),
      set: async (provider, key) => {
        if (key.trim().length < 8) return { ok: false, error: 'invalid-key' };
        metas[provider] = {
          provider,
          configured: true,
          hint: `\u2022\u2022\u2022\u2022${key.trim().slice(-4)}`,
          updatedAt: Date.now(),
        };
        return { ok: true };
      },
      clear: async (provider) => {
        delete metas[provider];
        return { ok: true };
      },
      test: vi.fn(async () => ({ ok: true, message: 'stub', latencyMs: 42 })),
      detect: vi.fn(async (provider: string) => ({
        ok: true,
        provider,
        source: 'endpoint' as const,
        models: ['model-a', 'model-b'],
        blocked: [],
        fetchedAt: 1,
        message: 'Found 2 models.',
      })),
      models: vi.fn(async () => null),
      capabilities: vi.fn(async () => ({ version: 1, updatedAt: '2026-12-11', models: [] })),
    },
    jobs: {
      start: vi.fn(async () => ({ jobId: 'job-1' })),
      pause: vi.fn(async () => ({ ok: true })),
      resume: vi.fn(async () => ({ ok: true })),
      cancel: vi.fn(async () => ({ ok: true })),
      list: async () => ({ jobs, worker }),
      get: async (id) => jobs.find((job) => job.id === id) ?? null,
      onEvent: (listener) => {
        jobListeners.add(listener);
        return () => {
          jobListeners.delete(listener);
        };
      },
    },
    processes: {
      status: async () => [workerEngine],
      stop: vi.fn(async () => ({ ok: true })),
      onStatus: (listener) => {
        processListeners.add(listener);
        return () => {
          processListeners.delete(listener);
        };
      },
    },
    models: {
      snapshot: async () => mockModelsSnapshot(),
      checkUrl: async () => ({ ok: true, status: 200, contentLength: 1024, finalUrl: 'https://example.test/model' }),
      chooseFolder: async () => ({ canceled: false, path: 'D:/models' }),
      setFolder: vi.fn(async () => ({ ok: true })),
      setOllamaModelsPath: async () => ({ ok: true }),
      setComfyUiPath: async () => ({ ok: true }),
      startOllama: async () => ({ ok: true }),
      download: vi.fn(async () => ({ ok: true })),
      pause: vi.fn(async () => ({ ok: true })),
      resume: vi.fn(async () => ({ ok: true })),
      cancel: vi.fn(async () => ({ ok: true })),
      setHfToken: async () => ({ ok: true }),
      clearHfToken: async () => ({ ok: true }),
      configureComfyPaths: async () => ({ ok: true, warning: 'Restart ComfyUI.' }),
      openFolder: async () => ({ ok: true }),
      remove: async () => ({ ok: true }),
      downloadRecommended: async () => ({ ok: true, queued: [] }),
      downloadGroup: vi.fn(async () => ({ ok: true, queued: [] })),
      checkModels: async () => ({ ok: true, checked: 0, missing: [] }),
      doctor: async () => ({ ok: true, checked: 0, issues: [] }),
      checkComfy: async () => ({ ok: true, missing: [] }),
      scanFolder: vi.fn(async () => null),
      chooseScanFolder: vi.fn(async () => ({ canceled: true })),
      confirmScannedModel: vi.fn(async () => null),
      getScannedModels: vi.fn(async () => null),
      reportBrokenLink: async () => ({ ok: true }),
      repairPython: vi.fn(async () => ({ ok: true })),
      onProgress: () => () => undefined,
      onCatalogChanged: () => () => undefined,
    } satisfies ModelsApi,
    ai: {
      estimate: vi.fn(
        async (action: AiAction): Promise<AiEstimate> =>
          options.estimate?.(action) ?? {
            action,
            offeringId: CALL.offeringId,
            provider: CALL.provider,
            model: CALL.model,
            estimate: { amount: 0.0021, currency: 'USD', breakdown: [{ label: 'input ~900 tokens', amount: 0.0009 }] },
            available: true,
          },
      ),
      writeScript: vi.fn(
        async (): Promise<AiResult<WriteScriptResult>> =>
          options.writeScript?.() ?? {
            ok: true,
            value: {
              script: GENERATED_SCRIPT,
              diagnostics: [],
              repaired: false,
              repairNote: null,
              call: CALL,
            },
          },
      ),
      hookDoctor: vi.fn(
        async (): Promise<AiResult<HookDoctorResult>> =>
          options.hookDoctor?.() ?? {
            ok: true,
            value: {
              report: {
                score: 72,
                verdict: 'The opening is clear but not urgent.',
                issues: ['No concrete image in the first line'],
                hooks: [{ text: 'The lamp went out at midnight.', why: 'Raises a question immediately.' }],
              },
              call: CALL,
            },
          },
      ),
      improveScript: vi.fn(
        async (): Promise<AiResult<ImproveScriptResult>> =>
          options.improveScript?.() ?? {
            ok: true,
            value: {
              script: 'Improved script',
              diff: [
                { type: 'del', text: 'Old line' },
                { type: 'add', text: 'New line' },
              ],
              diagnostics: [],
              call: CALL,
            },
          },
      ),
      catalog: async () => ({
        catalog: {
          version: 1,
          currency: 'USD',
          updatedAt: '2026-11-15',
          providers: {
            edge: {
              label: 'Edge',
              baseUrl: 'https://edge.test',
              api: 'edge-tts',
              auth: 'bearer',
              enabled: true,
              requiresKey: false,
              voices: [
                { id: 'en-US-AriaNeural', label: 'Aria', gender: 'female', tags: ['warm', 'calm'] },
                { id: 'en-US-GuyNeural', label: 'Guy', gender: 'male', tags: ['deep', 'mature'] },
                { id: 'en-US-AnaNeural', label: 'Ana', gender: 'female', tags: ['young', 'child'] },
              ],
            },
          },
          offerings: [],
        },
        configuredProviders: [],
        enabledProviders: ['edge'],
      }),
    },
    characters: {
      snapshot: vi.fn(
        async (input: { projectId: string }) =>
          options.snapshot?.(input) ?? {
            projectId: input.projectId,
            characters: [],
            places: [],
            imageReady: true,
            referenceReady: true,
            contactSheet: [],
          },
      ),
      generate: vi.fn(async () => ({ ok: true, jobId: 'job-characters-1' })),
      regenerate: vi.fn(async () => ({ ok: true as const, value: FAKE_ENTITY_ASSET })),
      pick: vi.fn(async () => ({ ok: true })),
      promote: vi.fn(async () => ({ ok: true })),
      setPhoto: vi.fn(async () => ({ ok: true as const, value: null })),
      openAsset: vi.fn(async () => ({ ok: true })),
      contactSheet: vi.fn(async () => []),
    },
    visuals: {
      plan: vi.fn(async (input: VisualControls): Promise<VisualsSnapshot> => {
        const plan = planVisuals(input.scenes, input.settings);
        const ai = input.settings.source === 'ai' ? plan.pictureCount : 0;
        return {
          settings: input.settings,
          plan,
          assets: [],
          estimate: {
            pictureCount: plan.pictureCount,
            stockPictures: plan.pictureCount - ai,
            aiPictures: ai,
            amount: Math.round(ai * 0.003 * 1e6) / 1e6,
            currency: 'USD',
            provider: ai > 0 ? 'fal' : null,
            model: ai > 0 ? 'flux' : null,
            note: ai > 0 ? ai + ' AI still(s)' : 'free stock',
          },
          stockReady: true,
          aiReady: true,
        };
      }),
      fill: vi.fn(async () => ({ ok: true, jobId: 'job-visuals-1' })),
      assets: vi.fn(async (): Promise<VisualAssetInfo[]> => []),
      regenerate: vi.fn(async (): Promise<AiResult<VisualAssetInfo>> => ({ ok: true, value: FAKE_VISUAL })),
      swap: vi.fn(async (): Promise<AiResult<VisualAssetInfo>> => ({ ok: true, value: FAKE_VISUAL })),
      upload: vi.fn(async (): Promise<AiResult<VisualAssetInfo>> => ({ ok: true, value: FAKE_VISUAL })),
      importClip: vi.fn(async (): Promise<AiResult<VisualAssetInfo>> => ({ ok: true, value: FAKE_VISUAL })),
      generateClip: vi.fn(async (): Promise<AiResult<VisualAssetInfo>> => ({ ok: true, value: FAKE_VISUAL })),
      openAsset: vi.fn(async () => ({ ok: true })),
    },
    narration: {
      audition: vi.fn(async () => ({
        ok: true,
        provider: 'edge',
        voice: 'en-US-AriaNeural',
        mime: 'audio/mpeg',
        dataBase64: '',
        durationSec: 2.4,
      })),
      render: vi.fn(async () => ({ ok: true, jobId: 'job-narr-1' })),
      scenes: vi.fn(async () => []),
      exportCaptions: vi.fn(async () => ({ ok: true, jobId: 'job-caps-1' })),
      captions: vi.fn(async () => null),
    },
    render: {
      probe: vi.fn(async () => ({
        available: true,
        ffmpegPath: 'C:/ffmpeg/ffmpeg.exe',
        version: '7.1',
        encoder: 'libx264',
        hardware: false,
        error: null,
      })),
      start: vi.fn(async () => ({ ok: true, jobId: 'job-render-1' })),
      preflight: vi.fn(async (): Promise<BuildPreflight> => ({
        checks: [
          { id: 'script', label: 'Script', detail: '3 scenes ready', status: 'pass', fix: null },
          { id: 'voice', label: 'Voice engine', detail: 'edge voice', status: 'pass', fix: null },
          { id: 'pictures', label: 'Pictures', detail: 'All 3 scenes have a picture', status: 'pass', fix: null },
          { id: 'sources', label: 'Models & keys', detail: 'Picture source ready', status: 'pass', fix: null },
          { id: 'disk', label: 'Disk space', detail: '10.0 GB free', status: 'pass', fix: null },
          { id: 'estimate', label: 'Estimate', detail: '30 s – 1 min · $0 – $0', status: 'pass', fix: null },
        ],
        blocking: [],
        estimate: { lowUsd: 0, highUsd: 0, lowSec: 20, highSec: 40, currency: 'USD' },
        warnings: [],
        ready: true,
      })),
      last: vi.fn(async () => null),
      history: vi.fn(async () => []),
      open: vi.fn(async () => ({ ok: true })),
    },
    look: {
      snapshot: vi.fn(async () => ({
        presets: shippedPresets().map((preset) => ({
          id: preset.id,
          name: preset.name,
          group: preset.group,
          labelKey: 'look.presets.' + preset.id + '.label',
          ledeKey: 'look.presets.' + preset.id + '.lede',
          promptSuffix: preset.promptSuffix,
          negativePrompt: preset.negativePrompt,
          colourGradeHint: preset.colourGradeHint,
          samples: preset.samplePrompts.length,
          previewImage: preset.previewImage,
        })),
        styles: [],
        current: settings.look,
        frame: null,
        gradeReason: 'Automatic grade for "story" videos.',
        warnings: [],
      })),
      addReferences: vi.fn(async () => ({ ok: true, paths: ['C:/out/look/ref-1.png'] })),
      matchFrame: vi.fn(async () => ({ ok: true, swatch: { r: 128, g: 96, b: 80 }, path: 'C:/out/look/ref-1.png' })),
      saveStyle: vi.fn(async (input: MyStyleInputShape) => ({
        ok: true,
        style: {
          ...input,
          id: input.id ?? 'style-1',
          description: input.description ?? '',
          promptSuffix: input.promptSuffix ?? '',
          referenceImages: input.referenceImages ?? [],
          createdAt: 1,
        },
      })),
      paintStyle: vi.fn(async () => ({ ok: true, previewImage: 'data:image/png;base64,AA==' })),
      removeStyle: vi.fn(async () => ({ ok: true })),
      chooseLogo: vi.fn(async () => ({ ok: true, path: 'C:/out/look/logo.png' })),
      preview: vi.fn(async () => ({
        ok: true,
        frame: { imageDataUrl: 'data:image/png;base64,AAAA', width: 1280, height: 720 },
        look: undefined,
        gradeReason: 'Automatic grade for "story" videos.',
        warnings: [],
      })),
    },
    costs: {
      ledger: async () =>
        options.ledger ?? {
          rows: [
            {
              id: 'led-1',
              projectId: 'p1',
              action: 'script-writer',
              kind: 'llm',
              provider: 'openrouter',
              model: 'openai/gpt-6.1-terra',
              estimated: 0.0021,
              actual: 0.0019,
              currency: 'USD',
              units: 420,
              unit: 'tokens',
              status: 'ok',
              errorCode: null,
              createdAt: 1700000000000,
            },
          ],
          totals: { calls: 1, estimated: 0.0021, actual: 0.0019, currency: 'USD' },
        },
    },
    shots: {
      snapshot: vi.fn(async (projectId: string) => ({
        projectId,
        shots: [],
        manualCount: 0,
        autoCount: 0,
        aiReady: true,
      })),
      set: vi.fn(async () => ({ ok: true, shots: [] })),
      applyPreset: vi.fn(async () => ({ ok: true, shots: [] })),
      clear: vi.fn(async () => ({ ok: true, shots: [] })),
      direct: vi.fn(async () => ({
        ok: true as const,
        value: {
          shots: [],
          skipped: [],
          call: {
            offeringId: 'llm-1',
            provider: 'openrouter',
            model: 'openai/gpt-6.1-terra',
            attempts: 1,
            durationMs: 1200,
            cost: { estimated: 0.001, actual: 0.001, currency: 'USD' },
          },
        },
      })),
    },
    sceneEdit: {
      state: vi.fn(async (projectId: string) => ({
        projectId,
        overrides: {},
        lock: { locked: false, jobId: null, kind: null, paused: false },
      })),
      setOverride: vi.fn(async (input: { projectId: string; sceneIdx: number }) => ({
        ok: true,
        queued: false,
        snapshot: {
          projectId: input.projectId,
          overrides: {},
          lock: { locked: false, jobId: null, kind: null, paused: false },
        },
      })),
      clearOverride: vi.fn(async (input: { projectId: string }) => ({
        ok: true,
        queued: false,
        snapshot: {
          projectId: input.projectId,
          overrides: {},
          lock: { locked: false, jobId: null, kind: null, paused: false },
        },
      })),
      queued: vi.fn(async (projectId: string) => ({ projectId, edits: [] })),
      flush: vi.fn(async () => ({ ok: true, applied: 0 })),
    },
    seasons: {
      list: vi.fn(async () => []),
      create: vi.fn(async (input: { title: string; description?: string }) => ({
        id: 'season-1',
        title: input.title,
        description: input.description ?? '',
        createdAt: 1,
        updatedAt: 1,
      })),
      update: vi.fn(async () => null),
      remove: vi.fn(async () => ({ ok: true })),
      get: vi.fn(async () => null),
      addCast: vi.fn(async () => null),
      updateCast: vi.fn(async () => null),
      removeCast: vi.fn(async () => ({ ok: true })),
      detect: vi.fn(async () => []),
      nextEpisode: vi.fn(async () => {
        throw new Error('not configured');
      }),
      episode: vi.fn(async () => null),
      saveEpisode: vi.fn(async () => null),
    },
    formats: {
      planRhyme: vi.fn(async () => ({
        lines: [],
        beats: [],
        pictureCount: 0,
        estimatedSec: 0,
        settings: {
          musicStyle: 'kids' as const,
          customStyle: '',
          singer: null,
          karaoke: true,
          lyricsSource: 'paste' as const,
        },
        warnings: [],
      })),
      planDoodle: vi.fn(async () => ({
        beats: [],
        pictureCount: 0,
        durationSec: 0,
        transitionSec: 0,
        warnings: [],
      })),
      planTrailer: vi.fn(async () => ({ hook: '', cuts: [], warnings: [] })),
      writeRhyme: vi.fn(async () => ({
        ok: false as const,
        error: { code: 'config', message: 'not configured' },
      })),
      writeExplainer: vi.fn(async () => ({
        ok: false as const,
        error: { code: 'config', message: 'not configured' },
      })),
    },
    hooks: {
      analyze: vi.fn(async () => ({
        score: 62,
        verdict: 'ok' as const,
        opening: 'The lantern went out.',
        openingSec: 1.6,
        signals: [],
        advice: [],
      })),
    },
    music: {
      plan: vi.fn(async (input: { projectId: string; settings: unknown }) => ({
        plan: {
          version: 1 as const,
          projectId: input.projectId,
          settings: input.settings as never,
          chapters: [],
          sfx: [],
          warnings: [],
        },
        estimate: {
          musicSeconds: 0,
          sfxCount: 0,
          amount: 0,
          currency: 'USD',
          provider: null,
          model: null,
          available: true,
          note: 'Royalty-free library only ÃÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â no cost.',
        },
        library: { tracks: [], roots: [] },
        chapters: [],
        cloudReady: false,
      })),
      state: vi.fn(async () => null),
      save: vi.fn(async () => ({ ok: true })),
      clear: vi.fn(async () => ({ ok: true })),
      library: vi.fn(async () => ({ tracks: [], roots: [] })),
      importFile: vi.fn(async () => ({ ok: true, trackId: 'local/imported', title: 'Imported' })),
      previewMix: vi.fn(async () => ({ ok: true, audioDataUrl: 'data:audio/mpeg;base64,', durationSec: 30 })),
    },

    batch: {
      parse: vi.fn(async () => ({ items: [], issues: [], truncated: false })),
      import: vi.fn(async () => ({ ok: false, error: 'not configured' })),
      state: vi.fn(async () => ({
        items: [],
        settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
        spentUsd: 0,
        running: false,
        updatedAt: 0,
      })),
      settings: vi.fn(async () => ({
        items: [],
        settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
        spentUsd: 0,
        running: false,
        updatedAt: 0,
      })),
      plan: vi.fn(async () => ({
        entries: [],
        runCount: 0,
        skipCount: 0,
        projectedUsd: 0,
        capUsd: 5,
        capReached: false,
        warnings: [],
      })),
      start: vi.fn(async () => ({ ok: false, started: 0, error: 'not configured' })),
      stop: vi.fn(async () => ({ ok: true })),
      remove: vi.fn(async () => ({
        items: [],
        settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
        spentUsd: 0,
        running: false,
        updatedAt: 0,
      })),
      clear: vi.fn(async () => ({
        items: [],
        settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
        spentUsd: 0,
        running: false,
        updatedAt: 0,
      })),
    },
    storage: {
      snapshot: vi.fn(async () => mockStorageSnapshot()),
      chooseRoot: vi.fn(async () => ({ canceled: false, path: 'D:/Lowend data' })),
      moveRoot: vi.fn(async () => ({ ok: true, restartRequired: true, copiedFiles: 12, copiedBytes: 2048, verified: true })),
      open: vi.fn(async () => ({ ok: true })),
      cleanCache: vi.fn(async () => ({ ok: true, freedBytes: 1024, removedFiles: 3 })),
      setCacheCap: vi.fn(async () => mockStorageSnapshot()),
      readUsage: vi.fn(async () => ({ builds: 4, estimatedCostUsd: 1.23, downloads: 2, updatedAt: 1700000000000 })),
      resetUsage: vi.fn(async () => ({ builds: 0, estimatedCostUsd: 0, downloads: 0, updatedAt: 0 })),
      completeFirstRun: vi.fn(async () => ({ ok: true, dataRoot: 'C:/data' })),
    },
    consistency: {
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      save: vi.fn(async (input) => ({
        ok: true,
        entity: {
          id: input.id ?? 'con-1',
          type: input.type,
          scope: input.scope,
          projectId: input.projectId ?? null,
          sourceGlobalId: null,
          sourceVersion: null,
          name: input.name,
          tag: input.tag.startsWith('@') ? input.tag : `@${input.tag}`,
          aliases: input.aliases ?? [],
          prompt: input.prompt,
          images: input.images ?? [],
          sheetPath: input.sheetPath ?? null,
          voiceId: input.voiceId ?? null,
          voicePrompt: input.voicePrompt ?? '',
          voiceAudioPath: input.voiceAudioPath ?? null,
          version: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      })),
      remove: vi.fn(async () => ({ ok: true })),
      copyToScope: vi.fn(async () => ({ ok: false, error: 'Not found' })),
      versions: vi.fn(async () => []),
      restore: vi.fn(async () => ({ ok: false, error: 'Not found' })),
      lint: vi.fn(async () => ({ matches: [], unknownTags: [], aliasTags: [], ambiguousTags: [], ok: true })),
      rewriteTag: vi.fn(async ({ prompt }) => prompt),
      exportBundle: vi.fn(async () => ({ format: 'lowend-consistency-v1' as const, exportedAt: 1, entities: [] })),
      importBundle: vi.fn(async () => ({ imported: [], skipped: 0 })),
      pickFile: vi.fn(async () => ({ ok: false, canceled: true })),
    },
    camera: {
      list: vi.fn(async () => []),
      save: vi.fn(async (input) => ({
        ok: true,
        preset: {
          id: input.id ?? 'cam-1',
          name: input.name,
          style: input.style,
          shotSize: input.shotSize,
          lensAngle: input.lensAngle,
          movementPath: input.movementPath,
          pacing: input.pacing,
          description: input.description ?? '',
          promptSnippet: input.promptSnippet ?? '',
          source: input.source ?? 'user',
          approved: true,
          createdAt: 1,
          updatedAt: 1,
        },
      })),
      remove: vi.fn(async () => ({ ok: true })),
      propose: vi.fn(async ({ style, intent }) => ({
        preset: {
          name: `${style} Proposal`,
          style,
          shotSize: 'medium' as const,
          lensAngle: '35mm · eye-level',
          movementPath: 'push-in' as const,
          pacing: 'dynamic' as const,
          description: intent,
          promptSnippet: intent,
          source: 'ai' as const,
          approved: false,
        },
        rationale: 'Mock rationale',
        provider: 'local-planner',
        model: 'deterministic-schema-v1',
        costUsd: 0,
      })),
      mapToModel: vi.fn(async () => null),
    },
    novels: {
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      save: vi.fn(async (input) => ({
        ok: true,
        chapter: {
          id: input.id ?? 'nov-1',
          projectId: input.projectId,
          projectTitle: input.projectTitle ?? input.projectId,
          seasonNumber: input.seasonNumber,
          chapterNumber: input.chapterNumber,
          title: input.title,
          text: input.text,
          audioPath: input.audioPath ?? null,
          audioVoice: input.audioVoice ?? null,
          audioDurationSec: input.audioDurationSec ?? null,
          version: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      })),
      remove: vi.fn(async () => ({ ok: true })),
      versions: vi.fn(async () => []),
      restore: vi.fn(async () => ({ ok: false, error: 'Not found' })),
      exportChapter: vi.fn(async ({ format }) => ({
        ok: true,
        result: { path: `C:/data/exports/ch.${format}`, format, bytes: 128 },
      })),
      narrate: vi.fn(async () => ({ ok: false, error: 'No voice' })),
    },
    director: {
      generateBible: vi.fn(async (input) => ({
        ok: true,
        projectId: 'studio-dir-1',
        bible: {
          title: input.title,
          logline: `${input.title} logline`,
          premise: 'A compelling premise.',
          themes: ['Courage'],
          setting: 'Lantern city',
          tone: 'Dramatic',
          visualDirection: `${input.visualStyle} (${input.sceneFrameMode}-frame)`,
          culturalNotes: input.culturalVersion,
          actOutline: ['Act I', 'Act II', 'Act III'],
          rawText: `# ${input.title} — Story Bible`,
          provider: input.directorProvider,
          model: input.directorModel,
        },
      })),
      generateEntities: vi.fn(async () => ({
        ok: true,
        generated: {
          characters: [
            {
              name: 'Lin Mei',
              tag: '@lin_mei',
              role: 'Protagonist',
              bio: 'Lead hero',
              relationships: [],
              face: 'Sharp eyes',
              body: 'Agile',
              attire: 'Indigo coat',
              voicePrompt: 'Warm alto',
              voiceStyle: 'Measured',
              suggestedVoice: 'en-US-AriaNeural',
            },
          ],
          places: [],
          buildings: [],
          objects: [],
          tools: [],
          provider: 'local',
          model: 'v1',
        },
      })),
      approveEntities: vi.fn(async ({ projectId }) => ({
        ok: true,
        result: {
          projectId,
          folderPath: 'C:/data/projects/Test',
          docxPath: 'C:/data/projects/Test/Basic_Data/Test.docx',
          registeredCount: 2,
          entities: [],
        },
      })),
      noveliseEpisode: vi.fn(async (input) => ({
        ok: true,
        chapter: {
          id: 'nov-dir-1',
          projectId: input.projectId,
          projectTitle: input.projectTitle,
          seasonNumber: input.seasonNumber,
          chapterNumber: input.episodeNumber,
          title: input.title,
          text: 'Chapter prose.',
          audioPath: null,
          audioVoice: null,
          audioDurationSec: null,
          version: 1,
          createdAt: 1,
          updatedAt: 1,
        },
        novelFilePath: 'C:/data/projects/Test/Novel/S1E1.txt',
        chunksGenerated: 3,
      })),
      ttsChunked: vi.fn(async ({ chapterId }) => ({
        ok: true,
        progress: {
          chapterId,
          totalChunks: 2,
          completedChunks: 2,
          status: 'done' as const,
          chunkPaths: ['c1.wav', 'c2.wav'],
          outputPath: 'C:/data/projects/Test/Audio/S1E1.wav',
        },
      })),
      chatEditNovel: vi.fn(async ({ chapterId, currentText }) => ({
        ok: true,
        result: {
          chapterId,
          proposedText: `${currentText}\nEdited line.`,
          rationale: 'Applied',
          diff: [
            { type: 'same' as const, text: currentText },
            { type: 'add' as const, text: 'Edited line.' },
          ],
          stats: { added: 1, removed: 0, unchanged: 1 },
          provider: 'local',
          model: 'v1',
        },
      })),
      generateAssets: vi.fn(async ({ projectId }) => ({
        ok: true,
        state: {
          projectId,
          imageModel: 'flux2-klein',
          ttsProvider: 'edge',
          ttsVoice: 'en-US-AriaNeural',
          items: [
            {
              entityId: 'con-1',
              type: 'character' as const,
              name: 'Lin Mei',
              tag: '@lin_mei',
              imagePath: 'C:/data/projects/Test/Images_and_Consistency/Characters/Lin_Mei_sheet.png',
              voiceAudioPath: 'C:/data/projects/Test/Voices/Lin_Mei_voice_sample.wav',
            },
          ],
          approved: false,
          approvedAt: null,
        },
      })),
      approveAssets: vi.fn(async ({ state }) => ({
        ok: true,
        state: { ...state, approved: true, approvedAt: 1 },
        syncedCount: 1,
      })),
      convertScreenplay: vi.fn(async ({ projectId, chapterId }) => ({
        ok: true,
        screenplay: {
          projectId,
          chapterId,
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Episode 1',
          screenplayText: '## Scene 1: Opening\n[ACTION]\nLin Mei enters.',
          scriptFilePath: 'C:/data/projects/Test/Script/S1E1_screenplay.txt',
          approved: false,
          provider: 'local',
          model: 'v1',
        },
      })),
      chatEditScreenplay: vi.fn(async ({ projectId, currentText }) => ({
        ok: true,
        result: {
          chapterId: projectId,
          proposedText: `${currentText}\n[EDIT]`,
          rationale: 'Edited',
          diff: [{ type: 'add' as const, text: '[EDIT]' }],
          stats: { added: 1, removed: 0, unchanged: 0 },
          provider: 'local',
          model: 'v1',
        },
      })),
      recreateEpisode: vi.fn(async (input) => ({
        ok: true,
        chapter: {
          id: 'nov-dir-1',
          projectId: input.projectId,
          projectTitle: input.projectTitle,
          seasonNumber: input.seasonNumber,
          chapterNumber: input.episodeNumber,
          title: input.title,
          text: 'Recreated prose.',
          audioPath: null,
          audioVoice: null,
          audioDurationSec: null,
          version: 2,
          createdAt: 1,
          updatedAt: 2,
        },
        screenplay: {
          projectId: input.projectId,
          chapterId: 'nov-dir-1',
          seasonNumber: input.seasonNumber,
          episodeNumber: input.episodeNumber,
          title: input.title,
          screenplayText: '## Scene 1: Recreated\n[ACTION]\nRecreated prose.',
          scriptFilePath: 'C:/data/projects/Test/Script/S1E1_screenplay.txt',
          approved: false,
          provider: 'local',
          model: 'v1',
        },
      })),
      breakdownScenes: vi.fn(async ({ projectId, sceneFrameMode }) => ({
        ok: true,
        breakdown: {
          projectId,
          sceneFrameMode,
          scenes: [
            {
              sceneIndex: 1,
              title: 'Scene 1',
              dialogue: [{ character: 'NARRATOR', line: 'Hello', emotionalTone: 'calm' }],
              cameraPresetId: 'cam-1',
              cameraAngle: 'Anamorphic Hero Push',
              cameraMovement: 'push-in',
              characterBehavior: 'Enters slowly',
              place: '@lantern_courtyard',
              lightingAndShadows: 'Warm lanterns',
              weather: 'Clear mist',
              backgroundActivity: 'Drifting sparks',
              keyframePrompts:
                sceneFrameMode === 3
                  ? [
                      { slot: 'start' as const, prompt: 'Start', imagePath: null },
                      { slot: 'middle' as const, prompt: 'Mid', imagePath: null },
                      { slot: 'end' as const, prompt: 'End', imagePath: null },
                    ]
                  : [
                      { slot: 'start' as const, prompt: 'Start', imagePath: null },
                      { slot: 'end' as const, prompt: 'End', imagePath: null },
                    ],
            },
          ],
          approved: false,
          provider: 'local',
          model: 'v1',
        },
      })),
      renderKeyframes: vi.fn(async ({ breakdown }) => ({
        ok: true,
        breakdown,
        renderedCount: breakdown.scenes.length * breakdown.sceneFrameMode,
      })),
      approveBreakdown: vi.fn(async ({ breakdown }) => ({
        ok: true,
        breakdown: { ...breakdown, approved: true },
        canStartPart7: true,
      })),
    },
    compiler: {
      preflight: vi.fn(async ({ breakdown, modelId }) => ({
        ok: true,
        preflights: breakdown.scenes.map((s: { sceneIndex: number; title: string }) => ({
          sceneIndex: s.sceneIndex,
          title: s.title,
          modelId,
          provider: 'gemini',
          tagSyntax: 'bracket_image' as const,
          compiledPrompt: 'Compiled prompt',
          attachedAssets: [],
          droppedAssets: [],
          frameMode: 'start_end_frames' as const,
          stitchSubClips: false,
          subClips: [],
          audioStrategy: 'native_without_reference' as const,
          durationSec: 5,
          resolution: '1080p',
          aspect: '16:9',
          warnings: [],
          estimatedCostUsd: 0.08,
          exactRequestPayload: { model: modelId, prompt: 'Compiled prompt' },
        })),
      })),
      submit: vi.fn(async ({ projectId, modelId }) => ({
        ok: true,
        result: {
          jobId: 'vjob-mock-1',
          projectId,
          modelId,
          provider: 'gemini',
          sceneResults: [],
          finalStitchedPath: 'C:/data/projects/Test/Video/final.mp4',
          createdAt: 1,
        },
      })),
    },
    screening: {
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      save: vi.fn(async (ep) => ({
        ok: true,
        episode: {
          id: ep.id ?? 'scr-1',
          projectId: ep.projectId,
          seasonNumber: ep.seasonNumber ?? 1,
          episodeNumber: ep.episodeNumber ?? 1,
          title: ep.title,
          approved: false,
          approvedAt: null,
          modelId: ep.modelId ?? 'gemini-omni-1.2-flash',
          stitchedVideoPath: ep.stitchedVideoPath ?? null,
          scenes: ep.scenes ?? [],
          timeline: ep.timeline ?? null,
          createdAt: 1,
          updatedAt: 1,
        },
      })),
      approveScene: vi.fn(async () => ({ ok: true })),
      regenerateScene: vi.fn(async () => ({ ok: true })),
      selectTake: vi.fn(async () => ({ ok: true })),
      approveEpisode: vi.fn(async () => ({ ok: true })),
      exportEpisode: vi.fn(async ({ format }) => ({
        ok: true,
        result: { path: `C:/data/exports/ep.${format}`, format, bytes: 128 },
      })),
      exportTimelineJson: vi.fn(async () => ({
        ok: true,
        json: '{"format":"lowend-timeline-v1","exportedAt":1,"timeline":{"projectId":"p1","aspect":"16:9","durationSec":5,"clips":[],"captions":[]}}',
      })),
      importTimelineJson: vi.fn(async () => ({ ok: true })),
    },
    tiers: {
      probe: vi.fn(async () => ({
        supported: true,
        apiVersion: '1.3.280',
        deviceName: 'NVIDIA GeForce RTX 4060',
        driverVersion: '555.99',
        features: ['fp16', 'storageBuffer16BitAccess'],
        vramMb: 8192,
        ramMb: 32768,
        cpuThreads: 12,
      })),
      benchmark: vi.fn(async (engine) => ({
        engine,
        tier: 'tier1_vulkan' as const,
        tokensPerSec: engine === 'llama.cpp' ? 32 : undefined,
        secPerImage: engine === 'stable-diffusion.cpp' ? 5.2 : undefined,
        measuredAt: 1,
        simulated: true,
      })),
      route: vi.fn(async (input) => ({
        selectedTier: 'tier1_vulkan' as const,
        overridden: false,
        engine: input.kind === 'llm' ? ('llama.cpp' as const) : ('stable-diffusion.cpp' as const),
        quantization: input.quantization ?? ('Q4_K_M' as const),
        gpuLayers: 32,
        cpuOffload: false,
        feasibility: {
          fits: true,
          canRunLocally: true,
          recommendedTier: 'tier1_vulkan' as const,
          vramRequiredMb: 2800,
          ramRequiredMb: 3300,
          gpuLayersOffloaded: 32,
          totalLayers: 32,
          explanation: 'Tier 1 Vulkan fits.',
        },
        explanation: 'Tier 1 Vulkan fits.',
      })),
    },
    eval: {
      scripts: vi.fn(async () => []),
      listRuns: vi.fn(async () => []),
      runSuite: vi.fn(async (input) => ({
        id: 'eval-1',
        appVersion: input?.appVersion ?? '0.2.0',
        createdAt: 1,
        autoPassed: 10,
        autoTotal: 10,
        manualPassed: 0,
        manualFailed: 0,
        scriptResults: [],
        contactSheet: [],
        regressions: [],
      })),
      updateReview: vi.fn(async () => null),
    },
    compliance: {
      notices: vi.fn(async () => ({
        entries: [
          { category: 'library' as const, name: 'Electron', version: '34.0.0', license: 'MIT', source: 'npm:electron' },
          { category: 'library' as const, name: 'react', version: '19.0.0', license: 'MIT', source: 'npm:react' },
          { category: 'model' as const, name: 'Qwen 2.5 3B Instruct', license: 'Apache-2.0', source: 'https://huggingface.co' },
          { category: 'bundled_asset' as const, name: '7-Zip Console (7za.exe)', license: 'LGPL-2.1+', source: 'resources/tools/7zip/LICENSE-7ZIP.txt' },
        ],
        text: 'THIRD-PARTY NOTICES\nElectron (MIT)\nreact (MIT)\n',
      })),
      exportAttribution: vi.fn(async (input) => ({
        path: input.outPath ?? 'D:/mock/ATTRIBUTION.txt',
        bytes: 128,
        text: '=== Credits & Attribution ===\n',
      })),
    },
    beta: {
      submitFeedback: vi.fn(async () => ({
        ok: true,
        bundlePath: 'D:/mock/feedback/1',
        diagnosticsZipPath: 'D:/mock/feedback/1/lowend-report.zip',
      })),
      captureScreenshot: vi.fn(async () => ({
        ok: true,
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      })),
      usageSnapshot: vi.fn(async () => ({
        optIn: false,
        buildsStarted: 0,
        buildsFinished: 0,
        failuresByCategory: {},
        lastUpdatedAt: null,
      })),
      recordUsageEvent: vi.fn(async () => ({
        optIn: true,
        buildsStarted: 1,
        buildsFinished: 0,
        failuresByCategory: {},
        lastUpdatedAt: 1,
      })),
      resetUsage: vi.fn(async () => ({
        optIn: false,
        buildsStarted: 0,
        buildsFinished: 0,
        failuresByCategory: {},
        lastUpdatedAt: null,
      })),
      releaseNotes: vi.fn(async () => ({
        currentVersion: '0.2.0',
        notes: [
          {
            version: '0.2.0',
            date: '2026-12-11',
            highlights: ['Beta feedback, telemetry, and release notes added.'],
          },
        ],
        roadmapUrl: 'https://github.com/lowend-ai/lowend-ai-video/milestones',
      })),
      reportCapabilityMismatch: vi.fn(async (input) => ({
        ok: true,
        issueText: `### Capability Mismatch Report\n- Model ID: ${input.modelId}`,
      })),
      reportBrokenLinkIssue: vi.fn(async (input) => ({
        ok: true,
        issueText: `### Broken Model / Asset Link Report\n- URL: ${input.url}`,
      })),
      exportQuickStartPdf: vi.fn(async () => ({
        ok: true,
        path: 'D:/mock/Lowend-AI-Quick-Start.pdf',
        bytes: 1024,
      })),
    },
    studio: {
      create: vi.fn(async () => studioState()),
      state: vi.fn(async () => studioState()),
      list: vi.fn(async () => []),
      save: vi.fn(async () => studioState()),
      setPosition: vi.fn(async () => studioState()),
      approve: vi.fn(async () => studioState()),
      rename: vi.fn(async () => studioState()),
      regenerateDoc: vi.fn(async () => ({ ok: true, path: 'C:/data/projects/Test/Basic_Data/Test.docx' })),
      continuity: {
        saveBible: vi.fn(async () => studioState()),
        approveBible: vi.fn(async () => studioState()),
        saveSummary: vi.fn(async () => studioState()),
        approveSummary: vi.fn(async () => studioState()),
        check: vi.fn(async () => []),
        context: vi.fn(async () => ({ text: '', tokens: 0, summaryIds: [], bibleIncluded: false, truncated: false })),
      },
    },
    license: {
      status: vi.fn(async () => ({
        state: 'free' as const, tier: null, email: null, issued: null, expires: null,
        machineBound: false, fingerprint: null, message: 'Free features are available.', checkedAt: null,
      })),
      activate: vi.fn(async (key: string) => ({
        state: key.includes('expired') ? 'expired' as const : 'active' as const,
        tier: 'pro' as const, email: 'user@example.com', issued: '2026-01-01', expires: null,
        machineBound: false, fingerprint: 'abc', message: 'Licence active.', checkedAt: Date.now(),
      })),
      deactivate: vi.fn(async () => ({
        state: 'free' as const, tier: null, email: null, issued: null, expires: null,
        machineBound: false, fingerprint: null, message: 'Removed.', checkedAt: null,
      })),
    },
    setup: {
      snapshot: vi.fn(async () => mockSetupState(settings.installMode)),
      detect: vi.fn(async () => mockSetupState(settings.installMode)),
      setMode: vi.fn(async (mode) => {
        settings.installMode = mode;
        emitSettings();
        return mockSetupState(mode);
      }),
      autoSetup: vi.fn(async () => ({ ok: true, queued: [] })),
      repair: vi.fn(async () => ({ ok: true, checked: 1, missing: 0, quarantined: 0, restarted: true })),
      createReport: vi.fn(async () => ({ ok: true, path: 'C:/data/logs/report.zip' })),
    },
  };

  return {
    api,
    settings,
    metas,
    setJobs(next: JobInfo[]) {
      jobs = next;
    },
    getJobs: () => jobs,
    emitJob(event: JobEvent) {
      jobListeners.forEach((listener) => listener(event));
    },
  };
}

export function mockSetupState(mode: InstallMode): SetupSnapshot {
  return {
    hardware: {
      class: 'gpu8',
      tier: 'gpu8',
      message: 'NVIDIA RTX 4060 detected with 8 GB VRAM and driver 555.99. CUDA is available (compute 8.9).',
      recommendation: 'Use Local mode with the 8 GB model set.',
      limited: false,
      limitedWorks: [],
      gpu: {
        vendor: 'nvidia',
        name: 'NVIDIA GeForce RTX 4060',
        vramGb: 8,
        driver: '555.99',
        cudaAvailable: true,
        computeCapability: 8.9,
        usable: true,
      },
      cpu: { model: 'AMD Ryzen 5 5600', physicalCores: 6, logicalThreads: 12 },
      ramGb: 32,
      freeDiskGb: 512,
      os: 'Windows 11 (win32 10.0.22631)',
      detectedAt: 1700000000000,
    },
    installMode: mode,
    components: { installed: 1, total: 4 },
    plan: {
      items: [
        {
          id: 'whisper_tiny',
          name: 'Caption model: Tiny',
          group: 'captions',
          tier: 'cpu',
          sizeApprox: '75 MB',
          bytes: 78_643_200,
        },
      ],
      totalBytes: 78_643_200,
      minutes: 1,
    },
  };
}

export function installBackend(options: BackendOptions = {}): Backend {
  const backend = createBackend(options);
  Object.defineProperty(window, 'lowend', { value: backend.api, configurable: true, writable: true });
  return backend;
}

/** jsdom has no clipboard by default. */
export function mockClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}
