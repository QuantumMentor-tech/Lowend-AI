import type { LowendApi } from '../../shared/types';
import { DEFAULT_LOOK } from '../../shared/look';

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
  render: { aspect: '16:9' as const, fps: 30, crossfadeSec: 0.6, burnCaptions: true, ffmpegPath: '' },
  look: DEFAULT_LOOK,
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
  processes: {
    status: async () => [],
    stop: async () => ({ ok: false, error: 'Running outside Electron.' }),
    onStatus: () => () => undefined,
  },
  models: {
    snapshot: async () => ({
      catalog: { version: 1, baseUrls: { hf: 'https://huggingface.co', comfyuiModelsSubfolders: [] }, items: [] },
      progress: [],
      folders: {},
      comfyUiPath: '',
      ollamaModelsPath: '',
      hfTokenConfigured: false,
      hardwareTier: 'cpu' as const,
      issues: ['Running outside Electron.'],
    }),
    checkUrl: async () => ({ ok: false, failure: 'offline' as const, message: 'Running outside Electron.' }),
    chooseFolder: async () => ({ canceled: true }),
    setOllamaModelsPath: async () => ({ ok: false, error: 'Running outside Electron.' }),
    setComfyUiPath: async () => ({ ok: false, error: 'Running outside Electron.' }),
    startOllama: async () => ({ ok: false, error: 'Running outside Electron.' }),
    download: async () => ({ ok: false, error: 'Running outside Electron.' }),
    pause: async () => ({ ok: false }),
    resume: async () => ({ ok: false }),
    cancel: async () => ({ ok: false }),
    setHfToken: async () => ({ ok: false, error: 'Running outside Electron.' }),
    clearHfToken: async () => ({ ok: true }),
    configureComfyPaths: async () => ({ ok: false, error: 'Running outside Electron.' }),
    reportBrokenLink: async () => ({ ok: false }),
    onProgress: () => () => undefined,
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
  characters: {
    snapshot: async (input) => ({
      projectId: input.projectId,
      characters: [],
      places: [],
      imageReady: false,
      referenceReady: false,
      contactSheet: [],
    }),
    generate: async () => ({ ok: false, error: 'Running outside Electron.' }),
    regenerate: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    pick: async () => ({ ok: false }),
    promote: async () => ({ ok: false, error: 'Running outside Electron.' }),
    setPhoto: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
    openAsset: async () => ({ ok: false }),
    contactSheet: async () => [],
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
  render: {
    probe: async () => ({
      available: false,
      ffmpegPath: null,
      version: null,
      encoder: null,
      hardware: false,
      error: 'Running outside Electron: FFmpeg cannot be checked.',
    }),
    start: async () => ({ ok: false, error: 'Running outside Electron.' }),
    last: async () => null,
    open: async () => ({ ok: false }),
  },
  look: {
    snapshot: async () => ({
      presets: [],
      styles: [],
      current: DEFAULT_LOOK,
      frame: null,
      gradeReason: 'Running outside Electron.',
      warnings: ['Running outside Electron: the look cannot be previewed.'],
    }),
    addReferences: async () => ({ ok: false, error: 'Running outside Electron.' }),
    matchFrame: async () => ({ ok: false, error: 'Running outside Electron.' }),
    saveStyle: async () => ({ ok: false, error: 'Running outside Electron.' }),
    removeStyle: async () => ({ ok: false }),
    chooseLogo: async () => ({ ok: false, error: 'Running outside Electron.' }),
    preview: async () => ({ ok: false, error: 'Running outside Electron.' }),
  },
  shots: {
    snapshot: async (projectId) => ({ projectId, shots: [], manualCount: 0, autoCount: 0, aiReady: false }),
    set: async () => ({ ok: false, error: 'Running outside Electron.' }),
    applyPreset: async () => ({ ok: false, error: 'Running outside Electron.' }),
    clear: async () => ({ ok: false, shots: [] }),
    direct: async () => ({ ok: false, error: { code: 'config', message: 'Running outside Electron.' } }),
  },
  sceneEdit: {
    state: async (projectId) => ({
      projectId,
      overrides: {},
      lock: { locked: false, jobId: null, kind: null, paused: false },
    }),
    setOverride: async () => ({ ok: false, error: 'Running outside Electron.' }),
    clearOverride: async () => ({ ok: false }),
    queued: async (projectId) => ({ projectId, edits: [] }),
    flush: async () => ({ ok: false, applied: 0 }),
  },
  seasons: {
    list: async () => [],
    create: async (input) => ({
      id: 'preview-season',
      title: input.title,
      description: input.description ?? '',
      createdAt: 0,
      updatedAt: 0,
    }),
    update: async () => null,
    remove: async () => ({ ok: false }),
    get: async () => null,
    addCast: async () => null,
    updateCast: async () => null,
    removeCast: async () => ({ ok: false }),
    detect: async () => [],
    nextEpisode: async () => {
      throw new Error('Running outside Electron.');
    },
    episode: async () => null,
    saveEpisode: async () => null,
  },
  formats: {
    planRhyme: async () => ({
      lines: [],
      beats: [],
      pictureCount: 0,
      estimatedSec: 0,
      settings: {
        musicStyle: 'kids',
        customStyle: '',
        singer: null,
        karaoke: true,
        lyricsSource: 'paste',
      },
      warnings: ['Running outside Electron.'],
    }),
    planDoodle: async () => ({
      beats: [],
      pictureCount: 0,
      durationSec: 0,
      transitionSec: 0,
      warnings: ['Running outside Electron.'],
    }),
    planTrailer: async () => ({ hook: '', cuts: [], warnings: ['Running outside Electron.'] }),
    writeRhyme: async () => ({
      ok: false,
      error: { code: 'config', message: 'Running outside Electron.' },
    }),
    writeExplainer: async () => ({
      ok: false,
      error: { code: 'config', message: 'Running outside Electron.' },
    }),
  },
  hooks: {
    analyze: async (input) => ({
      score: 0,
      verdict: 'weak',
      opening: '',
      openingSec: 0,
      signals: [],
      advice: [input.script ? 'Running outside Electron.' : 'Write a script first.'],
    }),
  },
  music: {
    plan: async (input) => ({
      plan: {
        version: 1,
        projectId: input.projectId,
        settings: input.settings,
        chapters: [],
        sfx: [],
        warnings: ['Running outside Electron.'],
      },
      estimate: {
        musicSeconds: 0,
        sfxCount: 0,
        amount: 0,
        currency: 'USD',
        provider: null,
        model: null,
        available: false,
        note: 'Running outside Electron.',
      },
      library: { tracks: [], roots: [] },
      chapters: [],
      cloudReady: false,
    }),
    state: async () => null,
    save: async () => ({ ok: false, error: 'Running outside Electron.' }),
    clear: async () => ({ ok: false }),
    library: async () => ({ tracks: [], roots: [] }),
  },
  batch: {
    parse: async () => ({ items: [], issues: [{ row: 0, message: 'Running outside Electron.' }], truncated: false }),
    import: async () => ({ ok: false, error: 'Running outside Electron.' }),
    state: async () => ({
      items: [],
      settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
      spentUsd: 0,
      running: false,
      updatedAt: 0,
    }),
    settings: async () => ({
      items: [],
      settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
      spentUsd: 0,
      running: false,
      updatedAt: 0,
    }),
    plan: async () => ({
      entries: [],
      runCount: 0,
      skipCount: 0,
      projectedUsd: 0,
      capUsd: 0,
      capReached: false,
      warnings: ['Running outside Electron.'],
    }),
    start: async () => ({ ok: false, started: 0, error: 'Running outside Electron.' }),
    stop: async () => ({ ok: false }),
    remove: async () => ({
      items: [],
      settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
      spentUsd: 0,
      running: false,
      updatedAt: 0,
    }),
    clear: async () => ({
      items: [],
      settings: { costCapUsd: 5, startAt: '', stopAt: '', maxConsecutiveFailures: 3 },
      spentUsd: 0,
      running: false,
      updatedAt: 0,
    }),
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
      paths: {
        dataDir: 'preview',
        dbPath: 'preview',
        settingsPath: 'preview',
        secretsPath: 'preview',
        logsPath: 'preview',
        cacheDir: 'preview',
        modelsDir: 'preview',
        toolsDir: 'preview',
        enginesDir: 'preview',
        projectsDir: 'preview',
        runtimeDir: 'preview',
      },
      versions: { app: '0.2.0', electron: '-', node: '-', chrome: '-', sqlite: '-' },
    },
  };
}
