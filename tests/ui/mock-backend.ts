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
} from '../../src/shared/types';
import type { VisualAssetInfo, VisualControls, VisualsSnapshot } from '../../src/shared/visuals';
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

export const BASE_SETTINGS: AppSettings = {
  version: 1,
  theme: 'dark',
  language: 'en',
  outputDir: 'C:/out',
  lastPage: 'new-video',
  narration: {
    mode: 'one',
    storyteller: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1 },
    fallback: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 1 },
    characters: {},
    templateId: null,
  },
  whisper: { binPath: 'C:/whisper/whisper-cli.exe', modelPath: 'C:/whisper/ggml-base.en.bin', language: 'en' },
};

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

export function createBackend(options: BackendOptions = {}): Backend {
  const settings: AppSettings = { ...BASE_SETTINGS };
  const settingListeners = new Set<(state: SettingsState) => void>();
  const jobListeners = new Set<(event: JobEvent) => void>();
  const metas: Record<string, SecretMeta> = {};
  let jobs: JobInfo[] = [];
  const worker = { running: true, ready: true, restarts: 0, lastHeartbeatAt: 1234 };

  const capabilities = {
    safeStorage: true,
    platform: 'win32',
    userDataPath: 'C:/data',
    dbPath: 'C:/data/lowend.db',
    logsPath: 'C:/data/app.log',
    defaultOutputDir: 'C:/videos',
    versions: { app: '0.2.0', electron: '45.0.0', node: '24.0.0', chrome: '156', sqlite: '3.53.0' },
  };

  const state = (): SettingsState => ({ settings: { ...settings }, capabilities });
  const emitSettings = () => settingListeners.forEach((listener) => listener(state()));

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
      set: async (provider, key) => {
        if (key.trim().length < 8) return { ok: false, error: 'invalid-key' };
        metas[provider] = {
          provider,
          configured: true,
          hint: `••••${key.trim().slice(-4)}`,
          updatedAt: Date.now(),
        };
        return { ok: true };
      },
      clear: async (provider) => {
        delete metas[provider];
        return { ok: true };
      },
      test: async () => ({ ok: true, message: 'stub', latencyMs: 42 }),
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

export function installBackend(options: BackendOptions = {}): Backend {
  const backend = createBackend(options);
  Object.defineProperty(window, 'lowend', { value: backend.api, configurable: true, writable: true });
  return backend;
}

/** jsdom has no clipboard by default. */
export function mockClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}
