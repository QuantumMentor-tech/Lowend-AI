// Electron main process: window lifecycle, IPC, settings, secret storage and
// the supervisor for the job worker process. The renderer never touches the
// database, the filesystem or an API key directly.
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { migrate } from '../src/core/db/migrate';
import { MIGRATIONS } from '../src/core/db/migrations';
import { openDatabase, sqliteVersion, type Db } from '../src/core/db/sqlite';
import { getDefinition } from '../src/core/jobs/definitions';
import { JobStore } from '../src/core/jobs/store';
import { SceneAudioStore } from '../src/core/narration/store';
import { VisualStore } from '../src/core/visuals/store';
import { planVisuals } from '../src/core/visuals/pacing';
import { estimateVisuals, fillGroup, saveUploadedAsset, type VisualDeps } from '../src/core/visuals/service';
import { PROVIDERS } from '../src/core/settings/providers';
import { CH } from '../src/shared/channels';
import type { AppSettings, JobEvent, JobStartInput, JobsSnapshot, SettingsState } from '../src/shared/types';
import { Logger } from './logger';
import { resolvePaths, type AppPaths } from './paths';
import { SecretStore } from './secret-store';
import { SettingsStore } from './settings-store';
import { JobWorkerHost, type WorkerStatus } from './worker-host';
import { AiService } from './ai-service';
import { ProviderAggregateError, ProviderError } from '../src/core/providers/errors';
import type {
  AiAction,
  HookDoctorInput,
  ImproveScriptInput,
  NarrationRenderInput,
  ScriptWriterInput,
} from '../src/shared/providers';
import type { VisualControls as VisualControlsShape } from '../src/shared/visuals';
import type { AiResult } from '../src/shared/types';

// Tests point this at a throwaway folder so they never touch real user data.
const userDataOverride = process.env.LOWEND_USER_DATA_DIR;
if (userDataOverride) app.setPath('userData', path.resolve(userDataOverride));

let paths: AppPaths;
let logger: Logger;
let settings: SettingsStore;
let secrets: SecretStore;
let readDb: Db | null = null;
let jobStore: JobStore;
let sceneAudioStore: SceneAudioStore;
let visualStore: VisualStore;
let visualDeps: VisualDeps;
let workerHost: JobWorkerHost | null = null;
let mainWindow: BrowserWindow | null = null;
let ai: AiService;

/** Paid calls crossing IPC return errors as data, never as thrown stacks. */
async function paid<T>(label: string, fn: () => Promise<T>): Promise<AiResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    const code =
      err instanceof ProviderError
        ? err.code
        : err instanceof ProviderAggregateError
          ? (err.last?.code ?? 'unknown')
          : 'unknown';
    const message = err instanceof Error ? err.message : String(err);
    logger?.warn(`${label} failed`, { code });
    return { ok: false, error: { code, message } };
  }
}

function scriptWriterInput(raw: unknown): ScriptWriterInput {
  const value = (raw ?? {}) as Record<string, unknown>;
  const minutes = Number(value.minutes);
  return {
    projectId: typeof value.projectId === 'string' && value.projectId ? value.projectId : 'default',
    topic: typeof value.topic === 'string' ? value.topic.slice(0, 2000) : '',
    minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(60, minutes) : 5,
    tone: typeof value.tone === 'string' ? value.tone.slice(0, 60) : 'warm',
    facts: value.facts === 'fiction' ? 'fiction' : 'facts',
    presetId: typeof value.presetId === 'string' ? value.presetId : undefined,
    mode: typeof value.mode === 'string' ? value.mode : undefined,
  };
}

function buildSettingsState(): SettingsState {
  return {
    settings: settings.get(),
    capabilities: {
      safeStorage: safeStorageAvailable(),
      platform: process.platform,
      userDataPath: paths.userData,
      dbPath: paths.dbPath,
      logsPath: paths.logsPath,
      defaultOutputDir: paths.defaultOutputDir,
      versions: {
        app: app.getVersion(),
        electron: process.versions.electron ?? 'unknown',
        node: process.versions.node ?? 'unknown',
        chrome: process.versions.chrome ?? 'unknown',
        sqlite: readDb ? sqliteVersion(readDb) : 'unknown',
      },
    },
  };
}

function safeStorageAvailable(): boolean {
  try {
    return Boolean(safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b1220',
    title: 'Lowend AI Video',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: true,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  }
}

function registerIpc(): void {
  ipcMain.handle(CH.appInfo, () => buildSettingsState());
  ipcMain.handle(CH.settingsGet, () => buildSettingsState());

  ipcMain.handle(CH.settingsUpdate, (_event, patch: Partial<AppSettings>) => {
    const next = settings.update(patch);
    logger.info('settings updated', { theme: next.theme, language: next.language });
    const state = buildSettingsState();
    broadcast(CH.settingsChanged, state);
    pushWorkerConfig();
    return state;
  });

  ipcMain.handle(CH.settingsChooseOutputDir, async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose output folder',
      defaultPath: settings.get().outputDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const outputDir = result.filePaths[0];
    settings.update({ outputDir });
    broadcast(CH.settingsChanged, buildSettingsState());
    return { canceled: false, outputDir };
  });

  ipcMain.handle(CH.settingsOpenOutputDir, async () => {
    const dir = settings.get().outputDir;
    const error = await shell.openPath(dir);
    if (error) {
      logger.warn(`could not open output dir: ${error}`);
      return { ok: false };
    }
    return { ok: true };
  });

  ipcMain.handle(CH.keysProviders, () => PROVIDERS);
  ipcMain.handle(CH.keysList, () => secrets.list(PROVIDERS));

  ipcMain.handle(CH.keysSet, (_event, payload: { provider?: string; key?: string }) => {
    const provider = String(payload?.provider ?? '');
    const key = String(payload?.key ?? '');
    if (!PROVIDERS.some((p) => p.id === provider)) return { ok: false, error: 'invalid-key' as const };
    const result = secrets.save(provider, key);
    // Register the literal secret so it can never leak into a log line.
    logger.addSecret(key.trim());
    logger.info(`api key saved for ${provider}`, { ok: result.ok });
    if (result.ok) pushWorkerKeys();
    return result;
  });

  ipcMain.handle(CH.keysClear, (_event, provider: string) => {
    secrets.remove(String(provider));
    logger.info(`api key cleared for ${String(provider)}`);
    pushWorkerKeys();
    return { ok: true };
  });

  ipcMain.handle(CH.keysTest, (_event, provider: string) => secrets.test(String(provider)));

  ipcMain.handle(CH.jobsStart, (_event, input: JobStartInput) => {
    const kind = String(input?.kind ?? '');
    if (!getDefinition(kind)) throw new Error(`unknown job kind: ${kind}`);
    const params = input?.params && typeof input.params === 'object' ? input.params : {};
    const jobId = randomUUID();
    workerHost?.send({ type: 'start', jobId, kind, params, title: input?.title });
    logger.info(`job queued ${kind}`, { jobId });
    return { jobId };
  });

  ipcMain.handle(CH.jobsPause, (_event, jobId: string) => {
    workerHost?.send({ type: 'pause', jobId: String(jobId) });
    return { ok: true };
  });

  ipcMain.handle(CH.jobsResume, (_event, jobId: string) => {
    workerHost?.send({ type: 'resume', jobId: String(jobId) });
    return { ok: true };
  });

  ipcMain.handle(CH.jobsCancel, (_event, jobId: string) => {
    workerHost?.send({ type: 'cancel', jobId: String(jobId) });
    return { ok: true };
  });

  ipcMain.handle(CH.jobsList, (): JobsSnapshot => {
    const status = workerHost?.status() ?? { running: false, ready: false, restarts: 0, lastHeartbeatAt: null };
    return { jobs: jobStore.list(100), worker: status };
  });

  ipcMain.handle(CH.jobsGet, (_event, jobId: string) => jobStore.get(String(jobId)));

  ipcMain.handle(CH.aiCatalog, () => ai.catalogView());
  ipcMain.handle(CH.aiEstimate, (_event, payload: { action?: AiAction; input?: unknown }) =>
    ai.estimate(payload?.action ?? 'script-writer', payload?.input),
  );
  ipcMain.handle(CH.costsLedger, (_event, limit?: number) => ai.ledgerSnapshot(Number(limit) || 50));

  ipcMain.handle(CH.narrationAudition, async (_event, raw: unknown) => {
    const value = (raw ?? {}) as Record<string, unknown>;
    const voice = typeof value.voice === 'string' ? value.voice : '';
    if (!voice) {
      return {
        ok: false,
        provider: String(value.provider ?? ''),
        voice: '',
        mime: 'audio/wav',
        dataBase64: '',
        durationSec: 0,
        error: 'Choose a voice first.',
      };
    }
    const speed = Math.min(2, Math.max(0.5, Number(value.speed) || 1));
    return paid('audition', () =>
      ai.audition({
        provider: typeof value.provider === 'string' ? value.provider : 'edge',
        voice,
        speed,
        text: typeof value.text === 'string' ? value.text : undefined,
      }),
    );
  });

  ipcMain.handle(CH.visualsPlan, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape;
    const plan = planVisuals(input.scenes ?? [], input.settings);
    const available = { stock: visualDeps.available.stock, ai: visualDeps.available.ai };
    return {
      settings: input.settings,
      plan,
      assets: input.projectId ? visualStore.list(input.projectId) : [],
      estimate: estimateVisuals(ai.router, plan, input.settings, available),
      stockReady: available.stock,
      aiReady: available.ai,
    };
  });

  ipcMain.handle(CH.visualsAssets, (_event, projectId: string) => visualStore.list(String(projectId)));

  ipcMain.handle(CH.visualsFill, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape;
    if (!input?.projectId || !Array.isArray(input.scenes) || input.scenes.length === 0) {
      return { ok: false, error: 'Build a storyboard with at least one scene first.' };
    }
    if (!visualDeps.available.stock && !visualDeps.available.ai) {
      return { ok: false, error: 'No picture source is ready: add a Pixabay/Pexels key, or an AI image key.' };
    }
    const jobId = randomUUID();
    workerHost?.send({
      type: 'start',
      jobId,
      kind: 'visuals.fill',
      params: { projectId: input.projectId, scenes: input.scenes, settings: input.settings },
      title: 'Fill scenes with pictures',
    });
    logger.info('visuals job queued', { jobId, scenes: input.scenes.length });
    return { ok: true, jobId };
  });

  const groupFor = (input: VisualControlsShape, groupIndex: number) => {
    const plan = planVisuals(input.scenes ?? [], input.settings);
    return plan.groups[groupIndex];
  };

  ipcMain.handle(CH.visualsRegenerate, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape & { groupIndex: number };
    const group = groupFor(input, input.groupIndex);
    if (!group) return { ok: false, error: 'That picture no longer exists.' };
    return paid('regenerate picture', () =>
      fillGroup(visualDeps, { projectId: input.projectId, group, settings: input.settings, force: true }),
    );
  });

  ipcMain.handle(CH.visualsSwap, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape & { groupIndex: number; source: 'stock' | 'ai' };
    const group = groupFor(input, input.groupIndex);
    if (!group) return { ok: false, error: 'That picture no longer exists.' };
    const settings = { ...input.settings, source: input.source };
    return paid('swap picture source', () =>
      fillGroup(visualDeps, { projectId: input.projectId, group, settings, force: true }),
    );
  });

  const importFile = async (input: VisualControlsShape & { groupIndex: number }, kind: 'image' | 'clip') => {
    const group = groupFor(input, input.groupIndex);
    if (!group)
      return { ok: false as const, error: { code: 'bad_request', message: 'That picture no longer exists.' } };
    const filters =
      kind === 'image'
        ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
        : [{ name: 'Clips', extensions: ['mp4', 'mov', 'webm', 'mkv'] }];
    const win = mainWindow;
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openFile'], filters })
      : await dialog.showOpenDialog({ properties: ['openFile'], filters });
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false as const, error: { code: 'canceled', message: 'No file chosen.' } };
    }
    const file = result.filePaths[0];
    const bytes = await fsp.readFile(file);
    const mime =
      kind === 'clip'
        ? 'video/mp4'
        : file.toLowerCase().endsWith('.png')
          ? 'image/png'
          : file.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
    const asset = await saveUploadedAsset(visualDeps, {
      projectId: input.projectId,
      group,
      bytes: new Uint8Array(bytes),
      mime,
      fileName: path.basename(file),
    });
    return { ok: true as const, value: asset };
  };

  ipcMain.handle(CH.visualsUpload, (_event, raw: unknown) =>
    paid('upload picture', async () => {
      const result = await importFile(raw as VisualControlsShape & { groupIndex: number }, 'image');
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    }),
  );

  ipcMain.handle(CH.visualsImportClip, (_event, raw: unknown) =>
    paid('import clip', async () => {
      const result = await importFile(raw as VisualControlsShape & { groupIndex: number }, 'clip');
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    }),
  );

  ipcMain.handle(CH.visualsOpenAsset, async (_event, rawPath: string) => {
    const error = await shell.openPath(String(rawPath));
    return { ok: !error };
  });

  ipcMain.handle(CH.narrationScenes, (_event, projectId: string) => sceneAudioStore.list(String(projectId)));
  ipcMain.handle(CH.narrationCaptions, (_event, projectId: string) => sceneAudioStore.getCaptions(String(projectId)));

  ipcMain.handle(CH.narrationRender, (_event, raw: unknown) => {
    const input = raw as NarrationRenderInput;
    if (!input?.projectId || !Array.isArray(input.scenes) || input.scenes.length === 0) {
      return { ok: false, error: 'Build a storyboard with at least one scene first.' };
    }
    const jobId = randomUUID();
    workerHost?.send({
      type: 'start',
      jobId,
      kind: 'narration.render',
      params: input as unknown as Record<string, unknown>,
      title: 'Render narration',
    });
    logger.info('narration job queued', { jobId, scenes: input.scenes.length });
    return { ok: true, jobId };
  });

  ipcMain.handle(CH.narrationExportCaptions, (_event, raw: unknown) => {
    const value = (raw ?? {}) as Record<string, unknown>;
    const projectId = typeof value.projectId === 'string' ? value.projectId : '';
    if (!projectId) return { ok: false, error: 'No project.' };

    const whisper = settings.get().whisper;
    if (!whisper.binPath.trim() || !whisper.modelPath.trim()) {
      return {
        ok: false,
        error: 'Set the whisper.cpp binary and model paths in the Voice Studio first.',
      };
    }
    const scenes = sceneAudioStore.list(projectId);
    if (!scenes.some((scene) => scene.scenePath)) {
      return { ok: false, error: 'Render the narration before exporting captions.' };
    }
    const jobId = randomUUID();
    workerHost?.send({
      type: 'start',
      jobId,
      kind: 'captions.export',
      params: { projectId, scenes, whisper, outDir: settings.get().outputDir },
      title: 'Export captions',
    });
    logger.info('captions job queued', { jobId, scenes: scenes.length });
    return { ok: true, jobId };
  });

  ipcMain.handle(CH.aiWriteScript, (_event, raw: unknown) => {
    const input = scriptWriterInput(raw);
    if (!input.topic.trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Add a topic before generating a script.' } };
    }
    return paid('script writer', () => ai.writeScript(input));
  });

  ipcMain.handle(CH.aiHookDoctor, (_event, raw: unknown) => {
    const value = (raw ?? {}) as Record<string, unknown>;
    const script = typeof value.script === 'string' ? value.script : '';
    if (!script.trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Write or paste a script first.' } };
    }
    const input: HookDoctorInput = {
      projectId: typeof value.projectId === 'string' && value.projectId ? value.projectId : 'default',
      script,
    };
    return paid('hook doctor', () => ai.hookDoctor(input));
  });

  ipcMain.handle(CH.aiImproveScript, (_event, raw: unknown) => {
    const value = (raw ?? {}) as Record<string, unknown>;
    const script = typeof value.script === 'string' ? value.script : '';
    if (!script.trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Write or paste a script first.' } };
    }
    const input: ImproveScriptInput = {
      projectId: typeof value.projectId === 'string' && value.projectId ? value.projectId : 'default',
      script,
      instructions: typeof value.instructions === 'string' ? value.instructions.slice(0, 1000) : '',
    };
    return paid('improve script', () => ai.improveScript(input));
  });
}

function onWorkerEvent(event: JobEvent): void {
  broadcast(CH.jobsEvent, event);
}

function onWorkerStatus(status: WorkerStatus): void {
  logger.info('worker status', { ...status });
}

/** Output folder + catalog the worker needs to render narration. */
function pushWorkerConfig(): void {
  workerHost?.send({ type: 'config', outDir: settings.get().outputDir, catalog: ai.catalog });
}

/** Decrypted keys live in worker memory only; they never touch the database. */
function pushWorkerKeys(): void {
  workerHost?.send({ type: 'keys', keys: ai.allKeys(PROVIDERS.map((p) => p.id)) });
}

async function bootstrap(): Promise<void> {
  paths = resolvePaths();
  logger = new Logger(paths.logsPath);
  logger.info('app starting', { version: app.getVersion(), electron: process.versions.electron });

  // Main runs migrations before the worker exists, so both processes agree on
  // the schema and the worker can assume it is up to date.
  const writer = openDatabase(paths.dbPath);
  const result = migrate(writer, MIGRATIONS);
  if (result.applied.length) logger.info('migrations applied', { versions: result.applied });
  writer.close();

  readDb = openDatabase(paths.dbPath);
  jobStore = new JobStore(readDb);
  sceneAudioStore = new SceneAudioStore(readDb);
  visualStore = new VisualStore(readDb);

  settings = new SettingsStore(paths.settingsPath, paths.defaultOutputDir);
  settings.load();
  secrets = new SecretStore(paths.secretsPath, safeStorage);

  ai = new AiService({
    db: readDb,
    bundledCatalogPath: path.join(app.getAppPath(), 'resources', 'catalog.json'),
    userCatalogPath: path.join(paths.userData, 'catalog.json'),
    hasKey: (provider) => secrets.has(provider),
    apiKeyFor: (provider) => secrets.getKey(provider),
    log: (message) => logger.info(message),
  });
  visualDeps = {
    store: visualStore,
    router: ai.router,
    outDir: (projectId) => path.join(settings.get().outputDir, 'visuals', projectId.replace(/[^a-zA-Z0-9._-]+/g, '-')),
    saveFile: (file, bytes) => fsp.writeFile(file, bytes),
    mkdirp: async (dir) => {
      await fsp.mkdir(dir, { recursive: true });
    },
    available: {
      get stock() {
        return ai.usableOfferings('stock').length > 0;
      },
      get ai() {
        return ai.usableOfferings('image').length > 0;
      },
    },
    log: (message) => logger.info(message),
  };

  if (ai.catalogIssues.length) logger.warn('catalog issues', { count: ai.catalogIssues.length });
  logger.info('catalog loaded', { source: ai.catalogSource, offerings: ai.catalog.offerings.length });

  workerHost = new JobWorkerHost({
    workerPath: path.join(__dirname, 'worker.cjs'),
    dbPath: paths.dbPath,
    logger,
    onEvent: onWorkerEvent,
    onStatus: onWorkerStatus,
    onReady: () => {
      pushWorkerConfig();
      pushWorkerKeys();
    },
  });
  workerHost.start();

  registerIpc();
  createWindow();
}

let quitting = false;

app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  void (async () => {
    try {
      await workerHost?.stop();
    } catch (err) {
      logger?.error(`worker shutdown failed: ${String(err)}`);
    }
    try {
      readDb?.close();
    } catch {
      /* nothing to do */
    }
    app.quit();
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app
  .whenReady()
  .then(bootstrap)
  .catch((err: unknown) => {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(message);
    dialog.showErrorBox('Lowend AI Video could not start', message);
    app.quit();
  });
