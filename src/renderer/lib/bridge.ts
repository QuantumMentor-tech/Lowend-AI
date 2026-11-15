import type { LowendApi } from '../../shared/types';

/**
 * Access to the preload bridge. Outside Electron (plain `vite` in a browser, or
 * a unit test that forgot to inject a mock) a small in-memory fallback keeps the
 * shell renderable. It never fakes a job run.
 */
export function hasBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.lowend);
}

export function getApi(): LowendApi {
  if (typeof window !== 'undefined' && window.lowend) return window.lowend;
  return fallbackApi;
}

const fallbackSettings = {
  version: 1 as const,
  theme: 'dark' as const,
  language: 'en' as const,
  outputDir: 'Preview mode: no output folder',
  lastPage: 'new-video',
  narration: {
    mode: 'one' as const,
    storyteller: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1 },
    fallback: null,
    characters: {},
    templateId: null,
  },
  whisper: { binPath: '', modelPath: '', language: 'en' },
};

const fallbackApi: LowendApi = {
  info: async () => fallbackState(),
  settings: {
    get: async () => fallbackState(),
    update: async () => fallbackState(),
    chooseOutputDir: async () => ({ canceled: true }),
    openOutputDir: async () => ({ ok: false }),
    onChange: () => () => undefined,
  },
  keys: {
    providers: async () => [],
    list: async () => [],
    set: async () => ({ ok: false, error: 'encryption-unavailable' }),
    clear: async () => ({ ok: false }),
    test: async () => ({
      ok: false,
      code: 'encryption-unavailable',
      message: 'Running outside Electron.',
      latencyMs: 0,
    }),
  },
  jobs: {
    start: async () => ({ jobId: 'preview' }),
    pause: async () => ({ ok: false }),
    resume: async () => ({ ok: false }),
    cancel: async () => ({ ok: false }),
    list: async () => ({ jobs: [], worker: { running: false, ready: false, restarts: 0, lastHeartbeatAt: null } }),
    get: async () => null,
    onEvent: () => () => undefined,
  },
  ai: {
    estimate: async (action) => ({
      action,
      offeringId: null,
      provider: null,
      model: null,
      estimate: { amount: 0, currency: 'USD', breakdown: [] },
      available: false,
      reason: 'Running outside Electron.',
    }),
    writeScript: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    hookDoctor: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    improveScript: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    catalog: async () => ({
      catalog: { version: 0, currency: 'USD', updatedAt: '', providers: {}, offerings: [] },
      configuredProviders: [],
      enabledProviders: [],
    }),
  },
  costs: {
    ledger: async () => ({ rows: [], totals: { calls: 0, estimated: 0, actual: 0, currency: 'USD' } }),
  },
  visuals: {
    plan: async (input) => ({
      settings: input.settings,
      plan: { groups: [], pictureCount: 0, sceneMap: {} },
      assets: [],
      estimate: {
        pictureCount: 0,
        stockPictures: 0,
        aiPictures: 0,
        amount: 0,
        currency: 'USD',
        provider: null,
        model: null,
        note: 'Running outside Electron.',
      },
      stockReady: false,
      aiReady: false,
    }),
    fill: async () => ({ ok: false, error: 'Running outside Electron.' }),
    assets: async () => [],
    regenerate: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    swap: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    upload: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    importClip: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    openAsset: async () => ({ ok: false }),
  },
  narration: {
    audition: async () => ({
      ok: false,
      provider: 'edge',
      voice: '',
      mime: 'audio/mpeg',
      dataBase64: '',
      durationSec: 0,
      error: 'Running outside Electron.',
    }),
    render: async () => ({ ok: false, error: 'Running outside Electron.' }),
    scenes: async () => [],
    exportCaptions: async () => ({ ok: false, error: 'Running outside Electron.' }),
    captions: async () => null,
  },
};

function fallbackState() {
  return {
    settings: fallbackSettings,
    capabilities: {
      safeStorage: false,
      platform: 'browser',
      userDataPath: 'preview',
      dbPath: 'preview',
      logsPath: 'preview',
      defaultOutputDir: 'preview',
      versions: { app: '0.2.0', electron: '-', node: '-', chrome: '-', sqlite: '-' },
    },
  };
}
