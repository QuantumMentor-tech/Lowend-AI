// Electron main process: window lifecycle, IPC, settings, secret storage and
// the supervisor for the job worker process. The renderer never touches the
// database, the filesystem or an API key directly.
import {
  app,
  BrowserWindow,
  clipboard,
  crashReporter,
  dialog,
  nativeImage,
  net,
  Notification,
  protocol,
  safeStorage,
  session,
  shell,
} from 'electron';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { existsSync, promises as fsp } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { migrate } from '../src/core/db/migrate';
import { MIGRATIONS } from '../src/core/db/migrations';
import { openDatabase, sqliteVersion, type Db } from '../src/core/db/sqlite';
import { getDefinition } from '../src/core/jobs/definitions';
import { JobStore } from '../src/core/jobs/store';
import { SceneAudioStore } from '../src/core/narration/store';
import { VisualStore } from '../src/core/visuals/store';
import { EntityStore } from '../src/core/characters/store';
import { CharacterService } from '../src/core/characters/service';
import { planVisuals } from '../src/core/visuals/pacing';
import { RenderStore } from '../src/core/render/store';
import { RenderStatsStore } from '../src/core/render/stats';
import { renderOutputDir } from '../src/core/render/build';
import { placeMusic } from '../src/core/render/build';
import { buildTimeline } from '../src/core/render/timeline';
import { compileAudioPreview } from '../src/core/render/compiler';
import { createFfmpegToolchain } from '../src/core/render/ffmpeg';
import { buildPreflight } from '../src/core/build/preflight';
import { estimateBuild } from '../src/core/build/estimate';
import { parseScript } from '../src/core/script';
import { StudioService } from '../src/core/studio/service';
import { StudioStore } from '../src/core/studio/store';
import { isStudioStage } from '../src/core/studio/stages';
import { detectProviderModels } from '../src/core/providers/models';
import { ProviderModelStore } from '../src/core/providers/model-store';
import { loadCapabilities, fetchCapabilities } from '../src/core/providers/capabilities';
import { STUDIO_PROJECT_TYPES, type StudioProjectType, type StudioSnapshot } from '../src/shared/studio';
import { probeFfmpeg } from './worker/ffmpeg-run';
import { estimateVisuals, fillGroup, saveUploadedAsset, type VisualDeps } from '../src/core/visuals/service';
import { PROVIDERS } from '../src/core/settings/providers';
import { CH } from '../src/shared/channels';
import type { AppSettings, JobEvent, JobStartInput, JobsSnapshot, SettingsState } from '../src/shared/types';
import type { BuildOutputOverride } from '../src/shared/build';
import { MEDIA_SCHEME } from '../src/shared/media';
import type { RenderProbe } from '../src/shared/timeline';
import { Logger } from './logger';
import {
  checkDataRoot,
  hasSavedDataRoot,
  localDefaultRoot,
  portableFlagFor,
  rememberDataRoot,
  resolveAppPaths,
  type AppPaths,
} from './paths';
import { StorageService } from './storage-service';
import { migrateLegacyLayout } from '../src/core/paths/layout';
import type { DataFolderId } from '../src/shared/paths';
import { ProcessSupervisor } from '../src/core/process/supervisor';
import { createWindowsJobObject, type WindowsJobObject } from '../src/core/process/job-object';
import { PythonInstaller } from '../src/core/python/installer';
import { HardwareProfiler } from '../src/core/system/profiler';
import { cleanupVersionedCache } from '../src/core/paths/versioning';
import { LicenseService } from '../src/core/license/service';
import { ComfyUiManager } from '../src/core/comfy/manager';
import { setComfyManager } from '../src/core/providers/comfy/runtime';
import type { HardwareReport, InstallMode, SetupSnapshot } from '../src/shared/setup';
import { PathPolicy } from '../src/core/security/path-policy';
import { configureIpcGuard, handleIpc } from './ipc-guard';
import { ModelManager } from '../src/core/models/manager';
import { ModelSettingsStore } from '../src/core/models/settings';
import type { HardwareTier, ModelGroup } from '../src/shared/models';
import { SecretStore } from './secret-store';
import { SettingsStore } from './settings-store';
import { mergeSettings, normalizeSettings } from '../src/core/settings/schema';
import { validateSettings } from '../src/core/settings/validate';
import { settingsExportPayload } from '../src/core/settings/export';
import { JobWorkerHost, type WorkerStatus } from './worker-host';
import { AiService } from './ai-service';
import { ProviderAggregateError, ProviderError } from '../src/core/providers/errors';
import { redactSecrets } from '../src/core/logging/redact';
import type {
  AiAction,
  HookDoctorInput,
  ImproveScriptInput,
  NarrationRenderInput,
  ScriptWriterInput,
} from '../src/shared/providers';
import type { VisualControls as VisualControlsShape, VisualSettings } from '../src/shared/visuals';
import type { AiResult } from '../src/shared/types';
import type { LookSettings, MyStyleInput } from '../src/shared/look';
import { MAX_REFERENCE_IMAGES } from '../src/shared/look';
import { MyStyleStore } from '../src/core/look/store';
import { shippedPresets } from '../src/core/look/gate';
import { getStylePreset, stylePrompt } from '../src/core/look/presets';
import { SceneShotStore } from '../src/core/shots/store';
import { runDirector, directHeuristically } from '../src/core/shots/director';
import { isShotPresetId, shotPreset } from '../src/core/shots/presets';
import { SceneOverrideStore } from '../src/core/scene-edit/overrides';
import { EditQueueStore, type QueuedEditRow } from '../src/core/scene-edit/queue';
import { projectLock } from '../src/core/jobs/lock';
import { SeasonStore } from '../src/core/seasons/store';
import { SeasonService } from '../src/core/seasons/service';
import { FormatPlanStore, doodleScenes, rhymeScenes, trailerScenes } from '../src/core/formats/service';
import { planDoodle, planRhyme, planTrailer } from '../src/core/formats/plan';
import { writeExplainer, writeRhyme } from '../src/core/formats/writer';
import { analyzeHook } from '../src/core/hooks/analyze';
import { MusicPlanStore } from '../src/core/music/store';
import { chapterView, estimateMusic, planFromLibrary, planToBedCues } from '../src/core/music/service';
import { planImport } from '../src/core/music/import';

import { BatchStore } from '../src/core/batch/store';
import { parseBatchImport } from '../src/core/batch/import';
import { planBatch } from '../src/core/batch/plan';
import { estimateBatchItem } from '../src/core/batch/estimate';
import { BATCH_JOB_ID } from '../src/core/batch/runner';
import { loadLibrary } from '../src/core/music/library';
import { musicLibraryDeps, musicRoots } from './music-library';
import { referenceDir, resolveLookFor } from './look-resolve';
import { sampleFrameColor, thumbnailDataUrl } from './look-frames';

const ALLOWED_EXTERNAL_HOSTS = [
  'kilo.ai',
  'github.com',
  'huggingface.co',
  'python.org',
  'pypi.org',
  'download.pytorch.org',
  'openai.com',
  'replicate.com',
  'elevenlabs.io',
  'deepseek.com',
  'pexels.com',
  'pixabay.com',
  'openrouter.ai',
  'aistudio.google.com',
  'console.higgsfield.ai',
  'fal.ai',
] as const;

function isAllowedExternalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return ALLOWED_EXTERNAL_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

function renderDimensions(
  aspect: '16:9' | '9:16' | '1:1',
  resolution: '720p' | '1080p' | '1440p' | '2160p',
): { width: number; height: number } {
  const short =
    resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : resolution === '1440p' ? 1440 : 2160;
  if (aspect === '9:16') {
    return {
      width: short,
      height: short === 720 ? 1280 : short === 1080 ? 1920 : short === 1440 ? 2560 : 3840,
    };
  }
  if (aspect === '1:1') return { width: short, height: short };
  return {
    width: short === 720 ? 1280 : short === 1080 ? 1920 : short === 1440 ? 2560 : 3840,
    height: short,
  };
}

function csp(dev: boolean): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob: " + MEDIA_SCHEME + ":",
    "font-src 'self' data:",
    dev
      ? "connect-src 'self' http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*"
      : "connect-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

// Tests point this at a throwaway folder so they never touch real user data.
const userDataOverride = process.env.LOWEND_USER_DATA_DIR;
if (userDataOverride) app.setPath('userData', path.resolve(userDataOverride));

// The built-in player streams the finished MP4 through this scheme; the
// renderer never gets a file:// URL. Registered before app ready on purpose.
protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

let paths: AppPaths;
let logger: Logger;
let settings: SettingsStore;
let secrets: SecretStore;
let pathPolicy: PathPolicy;
let hardwareProfiler: HardwareProfiler;
let hardwareReport: HardwareReport;
let comfyManager: ComfyUiManager | null = null;
let licenseService: LicenseService;
let stylePreviews: Record<string, string> = {};
let readDb: Db | null = null;
let jobStore: JobStore;
let sceneAudioStore: SceneAudioStore;
let visualStore: VisualStore;
let visualDeps: VisualDeps;
let entityStore: EntityStore;
let characterService: CharacterService;
let renderStore: RenderStore;
let renderStats: RenderStatsStore;
let studioService: StudioService;
let styleStore: MyStyleStore;
let shotStore: SceneShotStore;
let overrideStore: SceneOverrideStore;
let editQueue: EditQueueStore;
let seasonStore: SeasonStore;
let seasonService: SeasonService;
let formatStore: FormatPlanStore;
let musicStore: MusicPlanStore;
let batchStore: BatchStore;
let workerHost: JobWorkerHost | null = null;
let processSupervisor: ProcessSupervisor;
let jobObject: WindowsJobObject | null = null;
let modelManager: ModelManager;
let storageService: StorageService;
const countedBuilds = new Set<string>();
const countedDownloads = new Set<string>();
let mainWindow: BrowserWindow | null = null;
let ai: AiService;
let modelStore: ProviderModelStore;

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
      dataRootPath: paths.dataRoot,
      appRootPath: paths.appRoot,
      portable: paths.portable,
      defaultDataRoot: paths.defaultRoot,
      dbPath: paths.dbPath,
      logsPath: paths.logsPath,
      defaultOutputDir: paths.defaultOutputDir,
      paths: {
        appRoot: paths.appRoot,
        dataRoot: paths.dataRoot,
        configDir: paths.configDir,
        configPath: paths.configPath,
        usagePath: paths.usagePath,
        dbPath: paths.dbPath,
        secretsPath: paths.secretsPath,
        projectsDir: paths.projectsDir,
        seasonsDir: paths.seasonsDir,
        libraryDir: paths.libraryDir,
        assetsDir: paths.assetsDir,
        examplesDir: paths.examplesDir,
        modelsDir: paths.modelsDir,
        enginesDir: paths.enginesDir,
        toolsDir: paths.toolsDir,
        workflowsDir: paths.workflowsDir,
        downloadsDir: paths.downloadsDir,
        cacheDir: paths.cacheDir,
        logsDir: paths.logsDir,
        logsPath: paths.logsPath,
        batchesDir: paths.batchesDir,
        shortsDir: paths.shortsDir,
      },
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

let sessionSecurityInstalled = false;

function installSessionSecurity(): void {
  if (sessionSecurityInstalled) return;
  sessionSecurityInstalled = true;
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp(!app.isPackaged)],
      },
    });
  });
}

function createWindow(): void {
  installSessionSecurity();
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
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      safeDialogs: true,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  const appUrl = process.env.VITE_DEV_SERVER_URL;
  const rendererFile = pathToFileURL(path.join(__dirname, '..', 'dist', 'renderer', 'index.html')).href;
  const allowedNavigation = (url: string): boolean => {
    try {
      if (appUrl) return new URL(url).origin === new URL(appUrl).origin;
      return url === rendererFile || url.startsWith(`${rendererFile}#`);
    } catch {
      return false;
    }
  };
  const blockExternal = (url: string): void => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
  };
  win.webContents.on('will-navigate', (event, url) => {
    if (allowedNavigation(url)) return;
    event.preventDefault();
    blockExternal(url);
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (allowedNavigation(url)) return;
    event.preventDefault();
    blockExternal(url);
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    blockExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  }
}

function setupSnapshot(): SetupSnapshot {
  const models = modelManager.snapshot();
  const total = models.catalog.items.filter(
    (item) => item.installType === 'ollama_pull' || item.files.length > 0,
  ).length;
  const plan =
    hardwareReport.class === 'cloud'
      ? { items: [], totalBytes: 0, minutes: 0 }
      : modelManager.planForTier(hardwareReport.tier, hardwareReport.ramGb);
  return {
    hardware: hardwareReport,
    installMode: settings.get().installMode,
    components: { installed: models.installed.length, total },
    plan,
  };
}

function runTool(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; logName: string } = { logName: 'setup' },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    };
    try {
      const handle = processSupervisor.start({
        id: `${options.logName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'other',
        label: options.logName,
        transient: true,
        command,
        args,
        cwd: options.cwd,
        env: options.env,
        logName: options.logName,
        logDir: path.join(paths.logsDir, 'engines'),
        restart: { enabled: false },
        onChild: (child) => {
          child.stdout?.setEncoding('utf8');
          child.stderr?.setEncoding('utf8');
          child.stdout?.on('data', (chunk: string) => {
            stdout = (stdout + chunk).slice(-256 * 1024);
          });
          child.stderr?.on('data', (chunk: string) => {
            stderr = (stderr + chunk).slice(-128 * 1024);
          });
          child.once('error', () => finish(1));
          child.once('close', (code) => finish(code ?? 1));
        },
      });
      if (!handle.status().running) finish(1);
    } catch {
      finish(1);
    }
  });
}

async function createErrorReport(): Promise<{ ok: boolean; path?: string; error?: string }> {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportRoot = path.join(paths.cacheDir, 'reports', stamp);
    await fsp.mkdir(reportRoot, { recursive: true });
    const models = modelManager.snapshot();
    const engines = processSupervisor.status();
    const info = {
      createdAt: new Date().toISOString(),
      app: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      versions: process.versions,
      hardware: hardwareReport,
      installMode: settings.get().installMode,
      paths: { dataRoot: paths.dataRoot, appRoot: paths.appRoot, logsDir: paths.logsDir },
      components: { installed: models.installed, progress: models.progress.map((entry) => ({ id: entry.id, status: entry.status, error: entry.error })) },
      engines,
    };
    await fsp.writeFile(path.join(reportRoot, 'system-info.json'), redactSecrets(JSON.stringify(info, null, 2)), 'utf8');
    if (existsSync(paths.logsDir)) {
      await fsp.cp(paths.logsDir, path.join(reportRoot, 'logs'), { recursive: true, force: true });
      const redactDir = async (dir: string): Promise<void> => {
        for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await redactDir(full);
            continue;
          }
          if (!/\.(log|txt|json|jsonl|yaml|yml)$/i.test(entry.name)) continue;
          const stat = await fsp.stat(full);
          if (stat.size > 2 * 1024 * 1024) {
            const handle = await fsp.open(full, 'r');
            try {
              const buffer = Buffer.alloc(2 * 1024 * 1024);
              const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
              await fsp.writeFile(
                full,
                `${redactSecrets(buffer.subarray(0, bytesRead).toString('utf8'))}\n[truncated]`,
                'utf8',
              );
            } finally {
              await handle.close();
            }
            continue;
          }
          const content = await fsp.readFile(full, 'utf8');
          await fsp.writeFile(full, redactSecrets(content), 'utf8');
        }
      };
      await redactDir(path.join(reportRoot, 'logs'));
    }
    const zipPath = path.join(paths.cacheDir, 'reports', `lowend-report-${stamp}.zip`);
    const sevenZip = bundledResourcePath('tools', '7zip', '7za.exe');
    let zipped = false;
    if (process.platform === 'win32' && existsSync(sevenZip)) {
      const result = await runTool(sevenZip, ['a', '-tzip', zipPath, reportRoot], { logName: 'report' });
      zipped = result.code === 0;
    }
    if (!zipped) {
      const powershell = path.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      );
      const result = await runTool(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Compress-Archive -Path $env:LOWEND_REPORT_DIR -DestinationPath $env:LOWEND_REPORT_ZIP -Force',
        ],
        {
          logName: 'report',
          env: { ...process.env, LOWEND_REPORT_DIR: reportRoot, LOWEND_REPORT_ZIP: zipPath },
        },
      );
      zipped = result.code === 0;
    }
    if (!zipped) return { ok: false, error: 'Could not create the report archive.' };
    await fsp.rm(reportRoot, { recursive: true, force: true }).catch(() => undefined);
    shell.showItemInFolder(zipPath);
    return { ok: true, path: zipPath };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function registerIpc(): void {
  handleIpc(CH.appInfo, () => buildSettingsState());
  handleIpc(CH.settingsGet, () => buildSettingsState());

  handleIpc(CH.settingsUpdate, (_event, patch: Partial<AppSettings>) => {
    const merged = mergeSettings(settings.get(), patch);
    const errors = validateSettings(merged);
    if (errors.length) throw new Error(errors.join(' '));
    const next = settings.update(merged);
    logger.info('settings updated', { theme: next.theme, language: next.language });
    const state = buildSettingsState();
    broadcast(CH.settingsChanged, state);
    pushWorkerConfig();
    return state;
  });

  handleIpc(CH.settingsChooseOutputDir, async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose output folder',
      defaultPath: settings.get().outputDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const outputDir = result.filePaths[0];
    pathPolicy.addRoot(outputDir);
    settings.update({ outputDir });
    broadcast(CH.settingsChanged, buildSettingsState());
    return { canceled: false, outputDir };
  });

  handleIpc(CH.settingsOpenOutputDir, async () => {
    const dir = pathPolicy.assertAllowed(settings.get().outputDir, { label: 'output folder', kind: 'dir' });
    const error = await shell.openPath(dir);
    if (error) {
      logger.warn(`could not open output dir: ${error}`);
      return { ok: false };
    }
    return { ok: true };
  });

  handleIpc(CH.settingsChooseFile, async (_event, kind: 'image-workflow' | 'video-workflow' | 'title-font') => {
    if (!mainWindow) return { ok: false, error: 'No window.' };
    const filters =
      kind === 'title-font'
        ? [{ name: 'Font', extensions: ['ttf', 'otf'] }]
        : [{ name: 'Workflow JSON', extensions: ['json'] }];
    const result = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'title-font' ? 'Choose title font' : 'Choose workflow file',
      properties: ['openFile'],
      filters,
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, error: 'Canceled.' };
    const file = pathPolicy.assertAllowed(result.filePaths[0], { label: 'Settings file', kind: 'file' });
    pathPolicy.addFile(file);
    return { ok: true, path: file };
  });

  handleIpc(CH.settingsExport, async () => {
    if (!mainWindow) return { ok: false, error: 'No window.' };
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export settings',
      defaultPath: path.join(app.getPath('documents'), 'lowend-settings.json'),
      filters: [{ name: 'Settings JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, error: 'Canceled.' };
    // API keys live only in safeStorage; the exporter also strips secret-like fields.
    const payload = settingsExportPayload(settings.get());
    await fsp.writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, path: result.filePath };
  });

  handleIpc(CH.settingsImport, async () => {
    if (!mainWindow) return { ok: false, error: 'No window.' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import settings',
      properties: ['openFile'],
      filters: [{ name: 'Settings JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
    try {
      const parsed = JSON.parse(await fsp.readFile(result.filePaths[0], 'utf8')) as {
        settings?: unknown;
      };
      const next = normalizeSettings(parsed.settings ?? parsed, settings.get().outputDir);
      const errors = validateSettings(next);
      if (errors.length) return { ok: false, error: errors.join(' ') };
      for (const value of [
        next.images.workflow,
        next.videoScenes.workflow,
        next.render.titleFontPath,
        next.render.ffmpegPath,
        next.whisper.binPath,
        next.whisper.modelPath,
      ]) {
        if (value && existsSync(value)) pathPolicy.addFile(value);
      }
      pathPolicy.addRoot(next.outputDir);
      settings.update(next);
      const state = buildSettingsState();
      broadcast(CH.settingsChanged, state);
      pushWorkerConfig();
      return { ok: true, settings: state };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  for (const [channel, kind] of [
    [CH.settingsChooseWhisperBin, 'bin'],
    [CH.settingsChooseWhisperModel, 'model'],
  ] as const) {
    handleIpc(channel, async () => {
      if (!mainWindow) return { ok: false, error: 'No window.' };
      const result = await dialog.showOpenDialog(mainWindow, {
        title: kind === 'bin' ? 'Choose whisper.cpp executable' : 'Choose whisper.cpp model',
        properties: ['openFile'],
        filters:
          kind === 'bin'
            ? [{ name: 'Executable', extensions: ['exe'] }]
            : [{ name: 'Whisper model', extensions: ['bin', 'gguf'] }],
      });
      if (result.canceled || !result.filePaths[0]) return { ok: false, error: 'Canceled.' };
      const file = pathPolicy.assertAllowed(result.filePaths[0], { label: 'Whisper file', kind: 'file' });
      pathPolicy.addFile(file);
      const whisper = settings.get().whisper;
      settings.update(
        kind === 'bin'
          ? { whisper: { ...whisper, binPath: file } }
          : { whisper: { ...whisper, modelPath: file } },
      );
      broadcast(CH.settingsChanged, buildSettingsState());
      pushWorkerConfig();
      return { ok: true, path: file };
    });
  }

  handleIpc(CH.keysProviders, () => PROVIDERS);
  handleIpc(CH.keysList, () => secrets.list(PROVIDERS));

  handleIpc(CH.keysSet, (_event, payload: { provider?: string; key?: string }) => {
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

  handleIpc(CH.keysClear, (_event, provider: string) => {
    secrets.remove(String(provider));
    logger.info(`api key cleared for ${String(provider)}`);
    pushWorkerKeys();
    return { ok: true };
  });

  handleIpc(CH.keysTest, (_event, provider: string) => secrets.test(String(provider)));
  handleIpc(CH.keysDetect, async (_event, provider: string) => {
    const id = String(provider);
    const config = ai.catalog.providers[id];
    const apiKey = secrets.getKey(id);
    if (!config || !apiKey) {
      return {
        ok: false,
        provider: id,
        source: 'unsupported' as const,
        models: [],
        blocked: [],
        fetchedAt: Date.now(),
        code: 'unsupported' as const,
        message: 'Save a key for this provider first.',
      };
    }
    const result = await detectProviderModels({
      providerId: id,
      provider: config,
      apiKey,
      fetch: (url, init) => fetch(url, init),
      signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
      now: Date.now,
    });
    modelStore.save(result);
    return result;
  });
  handleIpc(CH.keysModels, (_event, provider: string) => modelStore.get(String(provider)));
  handleIpc(CH.keysCapabilities, async () => {
    const bundled = loadCapabilities(bundledResourcePath('video_model_capabilities.json'));
    const remote = process.env.LOWEND_CAPABILITIES_URL;
    if (!remote) return bundled;
    const fresh = await fetchCapabilities(remote, (url, init) => fetch(url, init), AbortSignal.timeout(8_000));
    return fresh ?? bundled;
  });

  handleIpc(CH.jobsStart, (_event, input: JobStartInput) => {
    const kind = String(input?.kind ?? '');
    if (!getDefinition(kind)) throw new Error(`unknown job kind: ${kind}`);
    const params = input?.params && typeof input.params === 'object' ? input.params : {};
    const jobId = randomUUID();
    workerHost?.send({ type: 'start', jobId, kind, params, title: input?.title });
    logger.info(`job queued ${kind}`, { jobId });
    return { jobId };
  });

  handleIpc(CH.jobsPause, (_event, jobId: string) => {
    workerHost?.send({ type: 'pause', jobId: String(jobId) });
    return { ok: true };
  });

  handleIpc(CH.jobsResume, (_event, jobId: string) => {
    workerHost?.send({ type: 'resume', jobId: String(jobId) });
    return { ok: true };
  });

  handleIpc(CH.jobsCancel, (_event, jobId: string) => {
    workerHost?.send({ type: 'cancel', jobId: String(jobId) });
    return { ok: true };
  });

  handleIpc(CH.jobsList, (): JobsSnapshot => {
    const status = workerHost?.status() ?? { running: false, ready: false, restarts: 0, lastHeartbeatAt: null };
    return { jobs: jobStore.list(100), worker: status, engines: processSupervisor.status() };
  });

  handleIpc(CH.processesStatus, () => processSupervisor.status());

  handleIpc(CH.processesStop, async (_event, id: string) => {
    const engine = processSupervisor.get(String(id));
    if (!engine) return { ok: false, error: 'unknown-engine' as const };
    await engine.stop();
    broadcast(CH.processesStatus, processSupervisor.status());
    return { ok: true };
  });

  handleIpc(CH.modelsSnapshot, async () => {
    const snapshot = modelManager.snapshot();
    try {
      const stat = await fsp.statfs(paths.modelsDir);
      return { ...snapshot, freeSpaceBytes: Number(stat.bavail) * Number(stat.bsize), defaultModelsFolder: paths.modelsDir };
    } catch {
      return { ...snapshot, freeSpaceBytes: null, defaultModelsFolder: paths.modelsDir };
    }
  });
  handleIpc(CH.modelsCheckUrl, async (_event, url: string) => modelManager.check(String(url)));
  handleIpc(CH.modelsChooseFolder, async (_event, group: ModelGroup | 'all') => {
    if (!mainWindow) return { canceled: true };
    const settings = modelManager.snapshot();
    const result = await dialog.showOpenDialog(mainWindow, {
      title: `Choose folder for ${group}`,
      defaultPath: settings.folders[group] ?? settings.folders.all ?? paths.modelsDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    pathPolicy.addRoot(result.filePaths[0]);
    modelManager.setFolder(group, result.filePaths[0]);
    return { canceled: false, path: result.filePaths[0] };
  });
  handleIpc(CH.modelsSetFolder, (_event, group: ModelGroup | 'all', folder: string) => {
    const safe = pathPolicy.assertAllowed(folder, { label: 'model folder', kind: 'dir', allowMissing: true });
    pathPolicy.addRoot(safe);
    modelManager.setFolder(group, safe);
    return { ok: true };
  });
  handleIpc(CH.modelsSetOllamaPath, (_event, folder: string) => {
    const safe = pathPolicy.assertAllowed(folder, { label: 'Ollama folder', kind: 'dir' });
    modelManager.setOllamaModelsPath(safe);
    return { ok: true };
  });
  handleIpc(CH.modelsSetComfyPath, (_event, folder: string) => {
    const safe = pathPolicy.assertAllowed(folder, { label: 'ComfyUI folder', kind: 'dir' });
    modelManager.setComfyUiPath(safe);
    return { ok: true };
  });
  handleIpc(CH.modelsStartOllama, () => modelManager.startOllamaServer());
  handleIpc(CH.modelsDownload, async (_event, id: string) => {
    const item = modelManager.item(String(id));
    if (!item) return { ok: false, error: 'Unknown model.' };
    const settings = modelManager.snapshot();
    const chosen = settings.folders[item.group] ?? settings.folders.all;
    if (!chosen) {
      if (!mainWindow) return { ok: false, error: 'No window.' };
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: `Choose a folder for ${item.name}`,
        defaultPath: settings.folders.all ?? paths.modelsDir,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, error: 'Canceled.' };
      const folder = pathPolicy.assertAllowed(picked.filePaths[0], { label: 'model folder', kind: 'dir' });
      pathPolicy.addRoot(folder);
      modelManager.setFolder(item.group, folder);
    }
    return modelManager.download(item.id);
  });
  handleIpc(CH.modelsPause, (_event, id: string) => modelManager.pause(String(id)));
  handleIpc(CH.modelsResume, (_event, id: string) => modelManager.resume(String(id)));
  handleIpc(CH.modelsCancel, (_event, id: string) => modelManager.cancel(String(id)));
  handleIpc(CH.modelsOpenFolder, async (_event, id: string) => {
    const folder = modelManager.folderFor(String(id));
    if (!folder) return { ok: false, error: 'Unknown model folder.' };
    const safe = pathPolicy.assertAllowed(folder, { label: 'model folder', kind: 'dir', allowMissing: true });
    const error = await shell.openPath(safe);
    return { ok: !error, error: error || undefined };
  });
  handleIpc(CH.modelsRemove, (_event, id: string) => modelManager.remove(String(id)));
  handleIpc(CH.modelsDownloadRecommended, () => modelManager.downloadRecommended());
  handleIpc(CH.modelsDownloadGroup, (_event, group: ModelGroup) => modelManager.downloadGroup(group));
  handleIpc(CH.modelsCheckModels, () => modelManager.checkModels());
  handleIpc(CH.modelsDoctor, () => modelManager.doctorAll());
  handleIpc(CH.modelsCheckComfy, () =>
    comfyManager?.checkModels() ?? {
      ok: false,
      missing: [],
      hint: 'Pick the ComfyUI folder in Setup Center first.',
    },
  );
  handleIpc(CH.modelsSetHfToken, (_event, token: string) => {
    const value = String(token).trim();
    if (value.length < 8) return { ok: false, error: 'invalid-token' };
    const result = secrets.save('huggingface', value);
    if (result.ok) {
      logger.addSecret(value);
      modelManager.setHfTokenConfigured(true);
    }
    return result;
  });
  handleIpc(CH.modelsClearHfToken, () => {
    secrets.remove('huggingface');
    modelManager.setHfTokenConfigured(false);
    return { ok: true };
  });
  handleIpc(CH.modelsConfigurePaths, () => modelManager.configurePaths());
  handleIpc(CH.modelsRepairPython, (_event, engine: string) => modelManager.repairPython(String(engine)));
  handleIpc(CH.modelsReportBroken, async (_event, itemId: string, url: string) => {
    await modelManager.reportBrokenLink(String(itemId), String(url));
    clipboard.writeText(`${itemId}\n${url}`);
    return { ok: true };
  });

  // ----- storage (data root, cache, usage) -----
  handleIpc(CH.storageSnapshot, () => storageService.snapshot());

  handleIpc(CH.storageChooseRoot, async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose the data folder',
      defaultPath: paths.dataRoot,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Use this folder',
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const check = checkDataRoot(result.filePaths[0]);
    if (!check.ok || !check.path) return { canceled: false, error: check.error };
    pathPolicy.addRoot(check.path);
    return { canceled: false, path: check.path };
  });

  handleIpc(CH.storageMoveRoot, async (_event, target: string) => {
    const safe = pathPolicy.assertAllowed(target, { label: 'data folder', allowMissing: true });
    const result = await storageService.moveRoot(safe);
    if (result.ok) pathPolicy.addRoot(safe);
    return result;
  });

  handleIpc(CH.storageOpen, async (_event, folder: DataFolderId) => {
    const dir = storageService.open(folder);
    if (!dir) return { ok: false };
    const error = await shell.openPath(dir);
    if (error) {
      logger.warn(`could not open ${folder}: ${error}`);
      return { ok: false };
    }
    return { ok: true };
  });

  handleIpc(CH.storageCleanCache, () => {
    const result = storageService.cleanCache();
    return { ok: true, ...result };
  });

  handleIpc(CH.storageSetCacheCap, (_event, bytes: number) => storageService.setCacheCap(Number(bytes)));

  handleIpc(CH.storageReadUsage, () => storageService.readUsage());

  handleIpc(CH.storageResetUsage, () => storageService.resetUsage());

  handleIpc(CH.storageCompleteFirstRun, async (_event, root: string | null) => {
    const safe = root === null ? null : pathPolicy.assertAllowed(root, { label: 'data folder', allowMissing: true });
    const result = await storageService.completeFirstRun(safe);
    if (result.ok && safe) pathPolicy.addRoot(safe);
    return result;
  });

  handleIpc(CH.studioCreate, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const type = STUDIO_PROJECT_TYPES.includes(input.type as StudioProjectType)
      ? (input.type as StudioProjectType)
      : 'standalone';
    return studioService.create({
      title: String(input.title ?? ''),
      type,
      format: (input.format ?? undefined) as never,
      snapshot: (input.snapshot ?? undefined) as StudioSnapshot | undefined,
    });
  });
  handleIpc(CH.studioState, (_event, projectId: string) => studioService.state(String(projectId)));
  handleIpc(CH.studioList, () => studioService.list());
  handleIpc(CH.studioSave, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    if (!isStudioStage(input.stage)) throw new Error('Unknown Studio stage.');
    if (!input.snapshot || typeof input.snapshot !== 'object') throw new Error('A snapshot is required.');
    return studioService.save({
      projectId: String(input.projectId ?? ''),
      snapshot: input.snapshot as StudioSnapshot,
      stage: input.stage,
      progress: (input.progress ?? undefined) as never,
    });
  });
  handleIpc(CH.studioPosition, (_event, projectId: string, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const position: Record<string, unknown> = {};
    for (const key of [
      'currentSeason',
      'currentEpisode',
      'currentPart',
      'completedSeasons',
      'completedEpisodes',
      'completedParts',
    ] as const) {
      if (typeof input[key] === 'number') position[key] = input[key];
    }
    if (isStudioStage(input.stage)) position.stage = input.stage;
    return studioService.setPosition(String(projectId), position);
  });
  handleIpc(CH.studioApprove, (_event, projectId: string, stage: string) => {
    if (!isStudioStage(stage)) throw new Error('Unknown Studio stage.');
    return studioService.approve(String(projectId), stage);
  });
  handleIpc(CH.studioRename, (_event, projectId: string, title: string) =>
    studioService.rename(String(projectId), String(title)),
  );
  handleIpc(CH.studioDoc, (_event, projectId: string) => studioService.regenerateDoc(String(projectId)));
  handleIpc(CH.studioBibleSave, (_event, projectId: string, text: string) =>
    studioService.continuitySaveBible(String(projectId), String(text)),
  );
  handleIpc(CH.studioBibleApprove, (_event, projectId: string) =>
    studioService.continuityApproveBible(String(projectId)),
  );
  handleIpc(CH.studioSummarySave, (_event, projectId: string, raw: unknown) =>
    studioService.continuitySaveSummary(String(projectId), raw as never),
  );
  handleIpc(CH.studioSummaryApprove, (_event, projectId: string, summaryId: string) =>
    studioService.continuityApproveSummary(String(projectId), String(summaryId)),
  );
  handleIpc(CH.studioCheck, (_event, projectId: string) => studioService.continuityCheck(String(projectId)));
  handleIpc(CH.studioContext, (_event, projectId: string, budget: number, query?: string) =>
    studioService.continuityContext(String(projectId), Number(budget), query ? String(query) : undefined),
  );

  handleIpc(CH.licenseStatus, () => licenseService.status());
  handleIpc(CH.licenseActivate, (_event, key: string) => licenseService.activate(String(key)));
  handleIpc(CH.licenseDeactivate, () => licenseService.deactivate());

  handleIpc(CH.setupSnapshot, () => setupSnapshot());
  handleIpc(CH.setupDetect, async () => {
    hardwareReport = await hardwareProfiler.detect(paths.dataRoot);
    modelManager.setHardwareTier(hardwareReport.tier, hardwareReport.ramGb);
    return setupSnapshot();
  });
  handleIpc(CH.setupSetMode, (_event, mode: InstallMode) => {
    settings.update({ installMode: mode === 'local' ? 'local' : 'cloud' });
    broadcast(CH.settingsChanged, buildSettingsState());
    return setupSnapshot();
  });
  handleIpc(CH.setupAutoSetup, async () => {
    if (hardwareReport.class === 'cloud') {
      return { ok: false, queued: [], error: 'This PC is Cloud-only; local model downloads are not available.' };
    }
    const plan = modelManager.planForTier(hardwareReport.tier, hardwareReport.ramGb);
    const queued: string[] = [];
    for (const item of plan.items) {
      const result = await modelManager.download(item.id);
      if (result.ok) queued.push(item.id);
    }
    return { ok: true, queued };
  });
  handleIpc(CH.setupRepair, async () => {
    const doctor = await modelManager.doctorAll();
    const ollamaWasRunning = Boolean(processSupervisor.get('ollama')?.status().running);
    await workerHost?.stop();
    await processSupervisor.stopAll();
    workerHost?.start();
    if (ollamaWasRunning) modelManager.startOllamaServer();
    return {
      ok: doctor.ok,
      checked: doctor.checked,
      missing: doctor.issues.length,
      quarantined: doctor.issues.reduce((sum, issue) => sum + issue.files.length, 0),
      restarted: true,
    };
  });
  handleIpc(CH.setupCreateReport, () => createErrorReport());

  handleIpc(CH.jobsGet, (_event, jobId: string) => jobStore.get(String(jobId)));

  handleIpc(CH.aiCatalog, () => ai.catalogView());
  handleIpc(CH.aiEstimate, (_event, payload: { action?: AiAction; input?: unknown }) =>
    ai.estimate(payload?.action ?? 'script-writer', payload?.input),
  );
  handleIpc(CH.costsLedger, (_event, limit?: number) => ai.ledgerSnapshot(Number(limit) || 50));

  handleIpc(CH.narrationAudition, async (_event, raw: unknown) => {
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

  /** Small PNG preview for the studio grids (Electron does the downscale). */
  const thumb = async (file: string): Promise<string | null> => {
    try {
      const image = await nativeImage.createThumbnailFromPath(file, { width: 320, height: 180 });
      return image.isEmpty() ? null : image.toDataURL();
    } catch {
      return null;
    }
  };

  /** A frame of the first saved picture, for the Look tab preview (data URL). */
  const lookFrame = (projectId: string): { imageDataUrl: string | null; width: number; height: number } | null => {
    const asset = visualStore.list(projectId).find((entry) => entry.path && existsSync(entry.path));
    if (!asset?.path) return null;
    const url = thumbnailDataUrl(asset.path, 640);
    if (!url) return null;
    const image = nativeImage.createFromPath(asset.path);
    const size = image.isEmpty() ? { width: 0, height: 0 } : image.getSize();
    return { imageDataUrl: url, width: size.width, height: size.height };
  };

  handleIpc(CH.charactersSnapshot, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      projectId?: string;
      cast?: { name: string; description: string }[];
      places?: { name: string; description: string }[];
    };
    const projectId = String(input.projectId ?? '');
    if (!projectId) throw new Error('no project');
    characterService.syncFromScript(projectId, input.cast ?? [], input.places ?? []);

    const decorate = async (bundles: ReturnType<CharacterService['listBundles']>) =>
      Promise.all(
        bundles.map(async (bundle) => ({
          profile: bundle.profile,
          assets: await Promise.all(
            bundle.assets.map(async (asset) => ({ ...asset, thumbDataUrl: await thumb(asset.path) })),
          ),
        })),
      );

    const contactSheet = await Promise.all(
      visualStore.list(projectId).map(async (asset) => ({
        sceneIdx: asset.sceneIdx,
        path: asset.path,
        source: asset.source,
        provider: asset.provider,
        model: asset.model,
        thumbDataUrl: await thumb(asset.path),
      })),
    );

    return {
      projectId,
      characters: await decorate(characterService.listBundles(projectId, 'character')),
      places: await decorate(characterService.listBundles(projectId, 'place')),
      imageReady: ai.usableOfferings('image').length > 0,
      referenceReady: characterService.referenceSupport(),
      contactSheet,
    };
  });

  handleIpc(CH.charactersGenerate, (_event, raw: unknown) => {
    const input = (raw ?? {}) as { projectId?: string; entityId?: string; action?: string };
    const entity = input.entityId ? entityStore.getProfile(input.entityId) : null;
    if (!entity) return { ok: false, error: 'That character or place no longer exists.' };
    if (ai.usableOfferings('image').length === 0) {
      return { ok: false, error: 'No image provider is configured. Add an image key in Settings → API keys.' };
    }
    const action = input.action === 'sheet' ? 'sheet' : input.action === 'place-sheet' ? 'place-sheet' : 'portraits';
    const jobId = randomUUID();
    workerHost?.send({
      type: 'start',
      jobId,
      kind: 'characters.generate',
      params: { projectId: entity.projectId, entityId: entity.id, action, nonce: jobId },
      title: 'Character Studio',
    });
    logger.info('character generation queued', { jobId, action, entity: entity.name });
    return { ok: true, jobId };
  });

  handleIpc(CH.charactersRegenerate, (_event, assetId: string) =>
    paid('regenerate sheet picture', () => characterService.regenerate(String(assetId))),
  );

  handleIpc(CH.charactersPick, (_event, raw: unknown) => {
    const input = (raw ?? {}) as { entityId?: string; assetId?: string };
    if (!input.entityId || !input.assetId) return { ok: false };
    entityStore.pickPortrait(String(input.entityId), String(input.assetId));
    return { ok: true };
  });

  handleIpc(CH.charactersPromote, (_event, raw: unknown) => {
    const input = (raw ?? {}) as { profileId?: string; scope?: string; seasonId?: string | null };
    if (!input.profileId) return { ok: false, error: 'missing profile' };
    const scope = input.scope === 'season' ? 'season' : input.scope === 'library' ? 'library' : 'project';
    try {
      characterService.promote(String(input.profileId), scope, input.seasonId ?? null);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  handleIpc(CH.charactersSetPhoto, (_event, profileId: string) =>
    paid('set character photo', async () => {
      const win = mainWindow;
      const result = win
        ? await dialog.showOpenDialog(win, {
            properties: ['openFile'],
            filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
          })
        : await dialog.showOpenDialog({ properties: ['openFile'] });
      if (result.canceled || !result.filePaths[0]) return null;
      const profile = entityStore.getProfile(String(profileId));
      if (!profile) throw new Error('That character no longer exists.');
      const bytes = await fsp.readFile(result.filePaths[0]);
      const dir = path.join(
        settings.get().outputDir,
        'characters',
        profile.projectId.replace(/[^a-zA-Z0-9._-]+/g, '-'),
      );
      await fsp.mkdir(dir, { recursive: true });
      const target = path.join(
        dir,
        'photo-' + profile.id.slice(0, 8) + path.extname(result.filePaths[0]).toLowerCase(),
      );
      await fsp.writeFile(target, bytes);
      entityStore.setPhoto(profile.id, target, Date.now());
      return target;
    }),
  );

  handleIpc(CH.charactersOpenAsset, async (_event, rawPath: string) => {
    const safe = pathPolicy.assertAllowed(rawPath, { label: 'asset', kind: 'file' });
    const error = await shell.openPath(safe);
    return { ok: !error };
  });

  handleIpc(CH.charactersContactSheet, async (_event, projectId: string) =>
    Promise.all(
      visualStore.list(String(projectId)).map(async (asset) => ({
        sceneIdx: asset.sceneIdx,
        path: asset.path,
        source: asset.source,
        provider: asset.provider,
        model: asset.model,
        thumbDataUrl: await thumb(asset.path),
      })),
    ),
  );

  handleIpc(CH.visualsPlan, (_event, raw: unknown) => {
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

  handleIpc(CH.visualsAssets, (_event, projectId: string) => visualStore.list(String(projectId)));

  handleIpc(CH.visualsFill, (_event, raw: unknown) => {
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

  /** Character/place sheets for the scene that anchors this picture. */
  const referencesForGroup = (input: VisualControlsShape, group: ReturnType<typeof groupFor>) => {
    const anchor = input.scenes?.find((scene) => scene.idx === group?.scenes[0]?.idx);
    if (!anchor) return [];
    return characterService.referencesForScene(input.projectId, anchor.characterNames ?? [], anchor.placeName ?? null);
  };

  handleIpc(CH.visualsRegenerate, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape & { groupIndex: number };
    const group = groupFor(input, input.groupIndex);
    if (!group) return { ok: false, error: 'That picture no longer exists.' };
    return paid('regenerate picture', () =>
      fillGroup(visualDeps, {
        projectId: input.projectId,
        group,
        settings: input.settings,
        force: true,
        references: referencesForGroup(input, group),
      }),
    );
  });

  handleIpc(CH.visualsSwap, (_event, raw: unknown) => {
    const input = raw as VisualControlsShape & { groupIndex: number; source: 'stock' | 'ai' };
    const group = groupFor(input, input.groupIndex);
    if (!group) return { ok: false, error: 'That picture no longer exists.' };
    const settings = { ...input.settings, source: input.source };
    return paid('swap picture source', () =>
      fillGroup(visualDeps, {
        projectId: input.projectId,
        group,
        settings,
        force: true,
        references: referencesForGroup(input, group),
      }),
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

  handleIpc(CH.visualsUpload, (_event, raw: unknown) =>
    paid('upload picture', async () => {
      const result = await importFile(raw as VisualControlsShape & { groupIndex: number }, 'image');
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    }),
  );

  handleIpc(CH.visualsImportClip, (_event, raw: unknown) =>
    paid('import clip', async () => {
      const result = await importFile(raw as VisualControlsShape & { groupIndex: number }, 'clip');
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    }),
  );

  handleIpc(CH.visualsOpenAsset, async (_event, rawPath: string) => {
    const safe = pathPolicy.assertAllowed(rawPath, { label: 'asset', kind: 'file' });
    const error = await shell.openPath(safe);
    return { ok: !error };
  });

  handleIpc(CH.narrationScenes, (_event, projectId: string) => sceneAudioStore.list(String(projectId)));
  handleIpc(CH.narrationCaptions, (_event, projectId: string) => sceneAudioStore.getCaptions(String(projectId)));

  // ----- render -----
  handleIpc(CH.renderProbe, () => probeRenderFfmpeg());

  handleIpc(CH.renderPreflight, async (_event, raw: unknown) => {
    // Test-only seam: Playwright injects a pre-flight result to exercise blocked
    // and failure states without live providers. Never set outside NODE_ENV=test.
    if (process.env.NODE_ENV === 'test' && process.env.LOWEND_TEST_PREFLIGHT) {
      try {
        return JSON.parse(process.env.LOWEND_TEST_PREFLIGHT);
      } catch {
        logger.warn('LOWEND_TEST_PREFLIGHT was not valid JSON; using the real pre-flight');
      }
    }
    const input = (raw ?? {}) as {
      projectId?: string;
      scenes?: number;
      picturesReady?: number;
      pictureSource?: 'auto' | 'stock' | 'ai';
      previewScenes?: number;
      videoDurationSec?: number;
      script?: string;
    };
    const current = settings.get();
    const script = typeof input.script === 'string' ? input.script : '';
    const parsed = parseScript(script);
    const sceneCount = Math.max(0, Number(input.scenes) || parsed.scenes.length);
    const coverCount =
      Number(input.previewScenes) > 0 ? Math.min(sceneCount, Number(input.previewScenes)) : sceneCount;

    const coveredParsed = parsed.scenes.slice(0, Math.max(1, coverCount));
    const planScenes =
      parsed.scenes.length > 0
        ? coveredParsed.map((scene) => ({
            idx: scene.idx,
            chapter: scene.chapter,
            narration: scene.narration,
            imgPrompt: scene.imgPrompt,
          }))
        : Array.from({ length: Math.max(1, coverCount) }, (_, idx) => ({
            idx,
            chapter: '',
            narration: 'scene',
            imgPrompt: '',
          }));
    const visual: VisualSettings = {
      pacing: 'normal',
      source: input.pictureSource ?? 'auto',
      aspect: current.render.aspect,
      mood: '',
    };
    const plan = planVisuals(planScenes, visual);
    const dimensions = renderDimensions(current.render.aspect, current.render.resolution);

    const narration = current.narration;
    const voiceProvider = narration.storyteller.provider;
    const localVoice = voiceProvider === 'edge' || voiceProvider === 'kokoro';
    const voiceReady = localVoice || secrets.has(voiceProvider) || ai.usableOfferings('tts').length > 0;
    const voiceDetail = localVoice
      ? `${voiceProvider} voice · ${narration.storyteller.voice}`
      : voiceReady
        ? `${voiceProvider} key saved`
        : `${voiceProvider} has no key`;

    const chars = coveredParsed.reduce(
      (sum, scene) => sum + scene.narration.length + scene.dialogue.reduce((n, line) => n + line.text.length, 0),
      0,
    );
    const voiceCost = ai.router.estimate({ kind: 'tts', text: 'x'.repeat(Math.max(40, Math.min(80_000, chars))) }, {
      action: 'build-voice',
    });
    const pictureCost = ai.router.estimate(
      {
        kind: 'image',
        prompt: 'x'.repeat(400),
        count: 1,
        aspect: current.render.aspect,
      },
      { action: 'build-picture' },
    );

    const fullBuild = coverCount >= sceneCount && sceneCount > 0;
    const durationSec =
      Number(input.videoDurationSec) > 0 && fullBuild
        ? Number(input.videoDurationSec)
        : Math.max(5, coverCount * 3 + plan.pictureCount * 0.2);
    const estimate = estimateBuild({
      sceneCount: Math.max(1, coverCount),
      pictureCount: plan.pictureCount,
      voicePerSceneUsd: (voiceCost.estimate?.amount ?? 0) / Math.max(1, coverCount),
      pictureUsd: pictureCost.estimate?.amount ?? 0,
      videoDurationSec: durationSec,
      renderThroughput: renderStats.throughput(os.hostname() || 'this-machine', dimensions.width, dimensions.height),
    });

    const outDir = (() => {
      try {
        return pathPolicy.assertAllowed(current.outputDir, { label: 'output folder', kind: 'dir', allowMissing: true });
      } catch {
        return current.outputDir;
      }
    })();
    let freeDiskBytes: number | null = null;
    try {
      const stat = await fsp.statfs(outDir);
      freeDiskBytes = Number(stat.bavail) * Number(stat.bsize);
    } catch {
      freeDiskBytes = null;
    }
    const requiredDiskBytes = Math.round(durationSec * 1.6 * 1024 * 1024 * 1.15 + plan.pictureCount * 1.5 * 1024 * 1024);

    return buildPreflight({
      script,
      sceneCount,
      picturesReady: Math.max(0, Math.min(sceneCount, Number(input.picturesReady) || 0)),
      autoFill: true,
      voice: { ready: voiceReady, detail: voiceDetail },
      pictureSource: input.pictureSource ?? 'auto',
      stockReady: ai.usableOfferings('stock').length > 0,
      aiImagesReady: ai.usableOfferings('image').length > 0,
      freeDiskBytes,
      requiredDiskBytes,
      estimate,
      weakForLocalVideo: ai.usableOfferings('video').length === 0,
      wantsLocalVideo: current.installMode === 'local',
    });
  });

  handleIpc(CH.renderStart, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = typeof input.projectId === 'string' ? input.projectId : '';
    const scenes = Array.isArray(input.scenes) ? input.scenes : [];
    if (!projectId) return { ok: false, error: 'No project.' };
    if (scenes.length === 0) return { ok: false, error: 'Build a storyboard with at least one scene first.' };

    const current = settings.get();
    const jobId = randomUUID();
    const mode =
      input.mode === 'preview' || input.mode === 'changed' || input.mode === 'full'
        ? input.mode
        : input.preview
          ? 'preview'
          : 'full';
    const preview = mode === 'preview';
    const override = (input.output ?? {}) as BuildOutputOverride;
    const aspect = override.aspect ?? current.render.aspect;
    const dimensions = renderDimensions(aspect, override.resolution ?? current.render.resolution);
    const fps = Number(override.fps) > 0 ? Number(override.fps) : current.render.fps;
    const startedAt = Date.now();

    // The look is resolved here, once, so the worker never has to guess: the
    // timeline it builds is exactly what the panel previewed.
    const myStyleId = typeof input.myStyleId === 'string' && input.myStyleId ? input.myStyleId : null;
    const style = myStyleId ? styleStore.get(myStyleId) : null;
    const lookSettings = (input.look as LookSettings | undefined) ?? current.look;
    const resolvedLook = await resolveLookFor(lookSettings, { myStyle: style, exists: existsSync });

    const params: Record<string, unknown> = {
      ...input,
      projectId,
      scenes,
      narration: current.narration,
      mode,
      preview,
      width: Number(input.width) > 0 ? Number(input.width) : dimensions.width,
      height: Number(input.height) > 0 ? Number(input.height) : dimensions.height,
      encoderPreference: current.render.encoder,
      motionStrength: current.render.motionStrength,
      pauseBetweenScenesSec: current.render.pauseBetweenScenesSec,
      endSilenceSec: current.render.endSilenceSec,
      chapterTitles: current.render.chapterTitles,
      titleFontPath: current.render.titleFontPath,
      fps,
      crossfadeSec: typeof input.crossfadeSec === 'number' ? input.crossfadeSec : current.render.crossfadeSec,
      burnCaptions: typeof input.burnCaptions === 'boolean' ? input.burnCaptions : current.render.burnCaptions,
      look: resolvedLook.look,
      // Rendering again must not return a stale cached MP4; a resume still caches.
      // A "changed" build omits the nonce so an unchanged storyboard reuses the
      // previous MP4 instead of re-encoding it.
      nonce: jobId,
      startedAt,
      spendingCapUsd:
        typeof input.spendingCapUsd === 'number' && input.spendingCapUsd > 0 ? input.spendingCapUsd : null,
      forceScenes: Array.isArray(input.forceScenes) ? input.forceScenes : [],
      placeholders: Array.isArray(input.placeholders) ? input.placeholders : [],
      estimate: input.estimate,
    };
    delete params.ffmpegPath;
    delete params.whisper;
    delete params.outDir;
    params.outputDir = pathPolicy.assertAllowed(renderOutputDir(settings.get().outputDir, projectId, preview), {
      label: 'render output',
      allowMissing: true,
    });
    for (const warning of resolvedLook.warnings) logger.warn('look: ' + warning);
    if (!params.visual) {
      params.visual = {
        pacing: 'normal',
        source: 'auto',
        aspect,
        mood: '',
      };
    } else {
      params.visual = { ...(params.visual as Record<string, unknown>), aspect };
    }
    workerHost?.send({
      type: 'start',
      jobId,
      kind: 'render.build',
      params,
      title: mode === 'preview' ? 'Preview build' : mode === 'changed' ? 'Rebuild changed scenes' : 'Build everything',
    });
    logger.info('render job queued', { jobId, scenes: scenes.length, preview: Boolean(input.preview) });
    return { ok: true, jobId };
  });

  handleIpc(CH.renderLast, (_event, projectId: string) => renderStore.latest(String(projectId)));
  handleIpc(CH.renderHistory, (_event, projectId: string) => renderStore.list(String(projectId)));

  // ----- look -----
  handleIpc(CH.lookSnapshot, async (_event, projectId?: string) => {
    const current = settings.get().look;
    const resolved = await resolveLookFor(current, { exists: existsSync });
    const styles = styleStore.list();
    return {
      presets: shippedPresets().map((preset) => ({
        id: preset.id,
        name: preset.name,
        group: preset.group,
        labelKey: preset.labelKey,
        ledeKey: preset.ledeKey,
        promptSuffix: preset.promptSuffix,
        negativePrompt: preset.negativePrompt,
        colourGradeHint: preset.colourGradeHint,
        samples: preset.samplePrompts.length,
        previewImage: stylePreviews[preset.id]
          ? thumbnailDataUrl(stylePreviews[preset.id], 480)
          : null,
      })),
      styles,
      current,
      frame: projectId ? lookFrame(String(projectId)) : null,
      gradeReason: resolved.gradeReason,
      warnings: resolved.warnings,
    };
  });

  handleIpc(CH.lookAddReferences, async (_event, styleId: string | null) => {
    const win = mainWindow;
    const options = {
      title: 'Choose reference images',
      properties: ['openFile' as const, 'multiSelections' as const],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return { ok: false, error: 'No images chosen.' };
    if (result.filePaths.length > MAX_REFERENCE_IMAGES) {
      return { ok: false, error: 'A style can use at most ' + MAX_REFERENCE_IMAGES + ' reference images.' };
    }

    const target = referenceDir(settings.get().outputDir, styleId || 'shared');
    await fsp.mkdir(target, { recursive: true });
    const paths: string[] = [];
    for (const [index, source] of result.filePaths.entries()) {
      const name = 'ref-' + Date.now().toString(36) + '-' + (index + 1) + (path.extname(source) || '.png');
      const copy = path.join(target, name);
      await fsp.copyFile(source, copy);
      paths.push(copy);
    }
    return { ok: true, paths };
  });

  handleIpc(CH.lookMatchFrame, async () => {
    const win = mainWindow;
    const options = {
      title: 'Choose a reference frame',
      properties: ['openFile' as const],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return { ok: false, error: 'No frame chosen.' };
    const sampled = sampleFrameColor(result.filePaths[0]);
    if (!sampled) return { ok: false, error: 'That image could not be read.' };
    return { ok: true, swatch: sampled.swatch, path: result.filePaths[0] };
  });

  handleIpc(CH.lookSaveStyle, (_event, raw: unknown) => {
    const input = raw as MyStyleInput;
    if (!input?.name?.trim()) return { ok: false, error: 'Give the style a name.' };
    const style = styleStore.save(input);
    logger.info('style saved', { id: style.id });
    return { ok: true, style };
  });

  handleIpc(CH.lookPaintStyle, async (_event, id: string) => {
    const preset = getStylePreset(String(id));
    if (!preset) return { ok: false, error: 'Unknown style.' };
    try {
      const prompt = stylePrompt('a calm landscape with a single tree', preset, { aspect: '16:9' });
      const image = await ai.stylePreview(prompt, preset.negativePrompt);
      const dir = path.join(settings.get().outputDir, 'style-previews');
      await fsp.mkdir(dir, { recursive: true });
      const ext = image.mime === 'image/jpeg' ? '.jpg' : image.mime === 'image/webp' ? '.webp' : '.png';
      const file = path.join(dir, `${preset.id}${ext}`);
      await fsp.writeFile(file, image.bytes);
      stylePreviews[preset.id] = file;
      await fsp.writeFile(
        path.join(paths.configDir, 'style-previews.json'),
        JSON.stringify(stylePreviews, null, 2),
        'utf8',
      );
      const preview = thumbnailDataUrl(file, 480);
      return preview ? { ok: true, previewImage: preview } : { ok: false, error: 'Preview could not be read.' };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.lookRemoveStyle, (_event, id: string) => {
    styleStore.remove(String(id));
    return { ok: true };
  });

  handleIpc(CH.lookChooseLogo, async () => {
    const win = mainWindow;
    const options = {
      title: 'Choose a logo',
      properties: ['openFile' as const],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return { ok: false, error: 'No logo chosen.' };
    pathPolicy.addFile(result.filePaths[0]);
    return { ok: true, path: result.filePaths[0] };
  });

  // The panel previews the real frame with the same resolver the worker uses, so
  // what the user sees is what the render will do.
  handleIpc(CH.lookPreview, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as { projectId?: string; look?: LookSettings; myStyleId?: string | null };
    const projectId = String(input.projectId ?? '');
    if (!projectId) return { ok: false, error: 'No project.' };
    const frame = lookFrame(projectId);
    if (!frame) return { ok: false, error: 'Build a storyboard with pictures first.' };
    const look = input.look ?? settings.get().look;
    const style = input.myStyleId ? styleStore.get(String(input.myStyleId)) : null;
    const resolved = await resolveLookFor(look, { myStyle: style, exists: existsSync });
    return {
      ok: true,
      frame,
      look: resolved.look,
      gradeReason: resolved.gradeReason,
      warnings: resolved.warnings,
    };
  });

  handleIpc(CH.renderOpen, async (_event, filePath?: string) => {
    const requested = typeof filePath === 'string' && filePath.trim() ? filePath : settings.get().outputDir;
    const target = pathPolicy.assertAllowed(requested, { label: 'render output', allowMissing: true });
    if (/\.[a-z0-9]{2,5}$/i.test(target)) {
      // A file: reveal it in its folder instead of trying to "open" the folder.
      shell.showItemInFolder(target);
      return { ok: true };
    }
    const error = await shell.openPath(target);
    return { ok: !error };
  });

  handleIpc(CH.narrationRender, (_event, raw: unknown) => {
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

  handleIpc(CH.narrationExportCaptions, (_event, raw: unknown) => {
    const value = (raw ?? {}) as Record<string, unknown>;
    const projectId = typeof value.projectId === 'string' ? value.projectId : '';
    if (!projectId) return { ok: false, error: 'No project.' };

    const whisper = settings.get().whisper;
    if (!whisper.binPath.trim() || !whisper.modelPath.trim()) {
      return {
        ok: false,
        error: 'Choose the whisper.cpp binary and model files with the Browse buttons in the Voice Studio.',
      };
    }
    let safeWhisper: typeof whisper;
    try {
      safeWhisper = {
        ...whisper,
        binPath: pathPolicy.assertAllowed(whisper.binPath, { label: 'Whisper executable', kind: 'file' }),
        modelPath: pathPolicy.assertAllowed(whisper.modelPath, { label: 'Whisper model', kind: 'file' }),
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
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
      params: { projectId, scenes, whisper: safeWhisper, outDir: settings.get().outputDir },
      title: 'Export captions',
    });
    logger.info('captions job queued', { jobId, scenes: scenes.length });
    return { ok: true, jobId };
  });

  handleIpc(CH.aiWriteScript, (_event, raw: unknown) => {
    const input = scriptWriterInput(raw);
    if (!input.topic.trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Add a topic before generating a script.' } };
    }
    return paid('script writer', () => ai.writeScript(input));
  });

  handleIpc(CH.aiHookDoctor, (_event, raw: unknown) => {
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

  handleIpc(CH.aiImproveScript, (_event, raw: unknown) => {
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

  // ----- shots (Auto Director + Shot Builder) -----
  handleIpc(CH.shotsSnapshot, (_event, projectId: string) => {
    const id = String(projectId ?? '');
    const shots = id ? shotStore.list(id) : [];
    return {
      projectId: id,
      shots,
      manualCount: shots.filter((shot) => shot.source === 'manual' || shot.source === 'preset').length,
      autoCount: shots.filter((shot) => shot.source === 'auto' || shot.source === 'model').length,
      aiReady: ai.usableOfferings('llm').length > 0,
    };
  });

  handleIpc(CH.shotsSet, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const sceneIdx = Number(input.sceneIdx);
    if (!projectId || !Number.isInteger(sceneIdx) || sceneIdx < 0) return { ok: false, error: 'No scene.' };
    const values = input.values as Record<string, unknown> | undefined;
    if (!values) return { ok: false, error: 'No shot values.' };

    // A hand-set shot is a lock, so an existing one is only replaced when forced.
    const existing = shotStore.get(projectId, sceneIdx);
    if (existing && existing.source !== 'manual' && input.force !== true && existing.source === 'preset') {
      return { ok: false, error: 'That shot came from a preset. Change it explicitly to replace it.' };
    }
    const shot = shotStore.put(
      projectId,
      sceneIdx,
      {
        size: values.size as never,
        angle: values.angle as never,
        lens: values.lens as never,
        light: values.light as never,
        motion: values.motion as never,
      },
      'manual',
      typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : 'Set by hand.',
      Date.now(),
    );
    return { ok: true, shots: shotStore.list(projectId), shot };
  });

  handleIpc(CH.shotsApplyPreset, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const sceneIdx = Number(input.sceneIdx);
    if (!projectId || !Number.isInteger(sceneIdx) || sceneIdx < 0) return { ok: false, error: 'No scene.' };
    if (!isShotPresetId(input.presetId)) return { ok: false, error: 'Unknown shot preset.' };
    const preset = shotPreset(input.presetId);
    if (!preset) return { ok: false, error: 'Unknown shot preset.' };

    const existing = shotStore.get(projectId, sceneIdx);
    if (existing?.source === 'manual' && input.force !== true) {
      return { ok: false, error: 'That shot was set by hand. Replace it explicitly.' };
    }
    shotStore.put(projectId, sceneIdx, preset.values, 'preset', 'Preset: ' + preset.id, Date.now());
    return { ok: true, shots: shotStore.list(projectId) };
  });

  handleIpc(CH.shotsClear, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    if (!projectId) return { ok: false, shots: [] };
    const sceneIdx = Number(input.sceneIdx);
    if (Number.isInteger(sceneIdx) && sceneIdx >= 0) shotStore.remove(projectId, sceneIdx);
    else shotStore.remove(projectId);
    return { ok: true, shots: shotStore.list(projectId) };
  });

  handleIpc(CH.shotsDirect, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const scenes = Array.isArray(input.scenes) ? input.scenes : [];
    if (!projectId) {
      return { ok: false, error: { code: 'bad_request', message: 'No project.' } };
    }
    if (scenes.length === 0) {
      return {
        ok: false,
        error: { code: 'bad_request', message: 'Build a storyboard with at least one scene first.' },
      };
    }
    const directorInput = {
      projectId,
      scenes: scenes as Parameters<typeof runDirector>[1]['scenes'],
      style: typeof input.style === 'string' ? input.style : undefined,
    };
    // No usable model: the deterministic pass still gives every scene a shot.
    if (ai.usableOfferings('llm').length === 0) {
      const local = directHeuristically({ store: shotStore }, directorInput);
      return {
        ok: true,
        value: {
          shots: local.shots,
          skipped: local.skipped,
          call: {
            offeringId: '',
            provider: 'built-in',
            model: 'shot-rules',
            attempts: 0,
            durationMs: 0,
            cost: { estimated: 0, actual: 0, currency: 'USD' },
          },
        },
      };
    }
    return paid('auto director', () =>
      runDirector({ router: ai.router, store: shotStore, log: (message) => logger.info(message) }, directorInput),
    );
  });

  // ----- scene edits (overrides + the build lock) -----
  const lockFor = (projectId: string) => projectLock(jobStore.list(200), projectId);

  handleIpc(CH.sceneEditState, (_event, projectId: string) => {
    const id = String(projectId ?? '');
    return { projectId: id, overrides: id ? overrideStore.list(id) : {}, lock: lockFor(id) };
  });

  const applyOverride = (projectId: string, sceneIdx: number, override: unknown) => {
    overrideStore.put(projectId, sceneIdx, (override ?? {}) as never, Date.now());
  };

  handleIpc(CH.sceneEditSet, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const sceneIdx = Number(input.sceneIdx);
    if (!projectId || !Number.isInteger(sceneIdx) || sceneIdx < 0) return { ok: false, error: 'No scene.' };
    const lock = lockFor(projectId);

    if (lock.locked) {
      // The running build already took its snapshot: queue the edit instead.
      const label = 'Scene ' + (sceneIdx + 1) + ' override';
      editQueue.enqueue({
        projectId,
        kind: 'override.set',
        sceneIdx,
        override: (input.override ?? null) as never,
        label,
      });
      return {
        ok: true,
        queued: true,
        snapshot: { projectId, overrides: overrideStore.list(projectId), lock },
      };
    }

    applyOverride(projectId, sceneIdx, input.override);
    return { ok: true, queued: false, snapshot: { projectId, overrides: overrideStore.list(projectId), lock } };
  });

  handleIpc(CH.sceneEditClear, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const sceneIdx = Number(input.sceneIdx);
    if (!projectId || !Number.isInteger(sceneIdx) || sceneIdx < 0) return { ok: false };
    const lock = lockFor(projectId);
    if (lock.locked) {
      editQueue.enqueue({
        projectId,
        kind: 'override.clear',
        sceneIdx,
        override: null,
        label: 'Clear scene ' + (sceneIdx + 1) + ' override',
      });
      return { ok: true, queued: true, snapshot: { projectId, overrides: overrideStore.list(projectId), lock } };
    }
    overrideStore.remove(projectId, sceneIdx);
    return { ok: true, queued: false, snapshot: { projectId, overrides: overrideStore.list(projectId), lock } };
  });

  handleIpc(CH.sceneEditQueued, (_event, projectId: string) => {
    const id = String(projectId ?? '');
    return {
      projectId: id,
      edits: id
        ? editQueue.list(id).map((edit) => ({ id: edit.id, label: edit.label, createdAt: edit.createdAt }))
        : [],
    };
  });

  const applyQueued = (edit: QueuedEditRow) => {
    if (typeof edit.sceneIdx !== 'number') return;
    if (edit.kind === 'override.clear') overrideStore.remove(edit.projectId, edit.sceneIdx);
    else applyOverride(edit.projectId, edit.sceneIdx, edit.override);
  };

  handleIpc(CH.sceneEditFlush, (_event, projectId: string) => {
    const id = String(projectId ?? '');
    if (!id) return { ok: false, applied: 0 };
    if (lockFor(id).locked) return { ok: false, applied: 0 };
    const result = editQueue.flush(id, applyQueued);
    return { ok: true, applied: result.applied };
  });

  // ----- seasons -----
  handleIpc(CH.seasonsList, () => seasonStore.list());
  handleIpc(CH.seasonsCreate, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return seasonStore.create({ title: String(input.title ?? ''), description: String(input.description ?? '') });
  });
  handleIpc(CH.seasonsUpdate, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return seasonStore.update({
      id: String(input.id ?? ''),
      title: typeof input.title === 'string' ? input.title : undefined,
      description: typeof input.description === 'string' ? input.description : undefined,
    });
  });
  handleIpc(CH.seasonsRemove, (_event, id: string) => {
    seasonStore.remove(String(id));
    return { ok: true };
  });
  handleIpc(CH.seasonsGet, (_event, id: string) => seasonStore.get(String(id)));
  handleIpc(CH.seasonsAddCast, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return seasonStore.addCast({
      seasonId: String(input.seasonId ?? ''),
      name: String(input.name ?? ''),
      description: String(input.description ?? ''),
    });
  });
  handleIpc(CH.seasonsUpdateCast, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return seasonStore.updateCast({
      id: String(input.id ?? ''),
      name: typeof input.name === 'string' ? input.name : undefined,
      description: typeof input.description === 'string' ? input.description : undefined,
      voice: input.voice as never,
    });
  });
  handleIpc(CH.seasonsRemoveCast, (_event, id: string) => {
    seasonStore.removeCast(String(id));
    return { ok: true };
  });
  handleIpc(CH.seasonsDetect, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const seasonId = typeof input.seasonId === 'string' && input.seasonId ? input.seasonId : null;
    return seasonService.detect(seasonId, String(input.script ?? ''));
  });
  handleIpc(CH.seasonsNextEpisode, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const seasonId = String(input.seasonId ?? '');
    if (!seasonId) throw new Error('Choose a season first.');
    return seasonService.nextEpisode({
      seasonId,
      title: String(input.title ?? ''),
      script: String(input.script ?? ''),
      newCharacters: Array.isArray(input.newCharacters) ? (input.newCharacters as never) : undefined,
    });
  });
  handleIpc(CH.seasonsEpisode, (_event, id: string) => seasonStore.getEpisode(String(id)));
  handleIpc(CH.seasonsSaveEpisode, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return seasonStore.saveEpisode({
      id: String(input.id ?? ''),
      title: typeof input.title === 'string' ? input.title : undefined,
      script: typeof input.script === 'string' ? input.script : undefined,
    });
  });

  // ----- formats (rhyme, doodle, trailer) -----
  handleIpc(CH.formatsPlanRhyme, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const plan = planRhyme({
      lyrics: String(input.lyrics ?? ''),
      linesPerPicture: input.linesPerPicture as never,
      settings: input.settings as never,
    });
    if (typeof input.projectId === 'string' && input.projectId) formatStore.save(input.projectId, 'rhyme', plan);
    return plan;
  });

  handleIpc(CH.formatsPlanDoodle, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const plan = planDoodle({
      scenes: (Array.isArray(input.scenes) ? input.scenes : []) as never,
      settings: (input.settings ?? {}) as never,
    });
    if (typeof input.projectId === 'string' && input.projectId) formatStore.save(input.projectId, 'doodle', plan);
    return plan;
  });

  handleIpc(CH.formatsPlanTrailer, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const plan = planTrailer({
      title: String(input.title ?? ''),
      thumbnail: String(input.thumbnail ?? ''),
      scenes: (Array.isArray(input.scenes) ? input.scenes : []) as never,
      settings: (input.settings ?? {}) as never,
    });
    if (typeof input.projectId === 'string' && input.projectId) formatStore.save(input.projectId, 'trailer', plan);
    return plan;
  });

  handleIpc(CH.formatsWriteRhyme, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? 'default');
    if (!String(input.topic ?? '').trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Add a topic before writing lyrics.' } };
    }
    return paid('rhyme writer', () =>
      writeRhyme(ai.router, {
        projectId,
        topic: String(input.topic ?? ''),
        minutes: Number(input.minutes) || 2,
        tone: String(input.tone ?? 'warm'),
        linesPerPicture: input.linesPerPicture as never,
        settings: input.settings as never,
      }),
    );
  });

  handleIpc(CH.formatsWriteExplainer, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? 'default');
    if (!String(input.topic ?? '').trim()) {
      return { ok: false, error: { code: 'bad_request', message: 'Add a topic before writing an explainer.' } };
    }
    return paid('explainer writer', () =>
      writeExplainer(ai.router, {
        projectId,
        topic: String(input.topic ?? ''),
        minutes: Number(input.minutes) || 3,
        tone: String(input.tone ?? 'warm'),
        settings: (input.settings ?? {}) as never,
        scenes: (Array.isArray(input.scenes) ? input.scenes : []) as never,
      }),
    );
  });

  // The plan-to-scenes conversion is exported for the build panel; keeping it
  // next to the planners means the UI never has to reimplement the mapping.
  void rhymeScenes;
  void doodleScenes;
  void trailerScenes;

  handleIpc(CH.hooksAnalyze, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return analyzeHook({
      script: String(input.script ?? ''),
      title: typeof input.title === 'string' ? input.title : undefined,
    });
  });

  // ----- music -----
  const musicDeps = () => {
    const roots = musicRoots({ resources: app.getAppPath(), userData: paths.libraryDir });
    return { roots, deps: musicLibraryDeps(roots) };
  };

  handleIpc(CH.musicLibrary, async () => {
    const { deps } = musicDeps();
    return loadLibrary(deps);
  });

  handleIpc(CH.musicPlan, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const { deps } = musicDeps();
    const scenes = (Array.isArray(input.scenes) ? input.scenes : []) as never;
    const { plan, library } = await planFromLibrary(
      {
        projectId: String(input.projectId ?? 'default'),
        settings: (input.settings ?? {}) as never,
        scenes,
        overrides: input.overrides as never,
      },
      deps,
    );
    const totalSec = (scenes as { durationSec: number }[]).reduce(
      (sum, scene) => sum + Math.max(0, scene.durationSec),
      0,
    );
    const estimate = estimateMusic({
      plan,
      videoSec: totalSec,
      estimateMusic: () => null,
      estimateSfx: () => null,
    });
    return {
      plan,
      estimate,
      library,
      chapters: chapterView(plan, scenes),
      cloudReady: ai.usableOfferings('music').length > 0,
    };
  });

  handleIpc(CH.musicState, async (_event, projectId: string) => {
    const plan = musicStore.get(String(projectId));
    if (!plan) return null;
    const { deps } = musicDeps();
    const library = await loadLibrary(deps);
    return {
      plan,
      estimate: estimateMusic({ plan, videoSec: 0, estimateMusic: () => null, estimateSfx: () => null }),
      library,
      chapters: chapterView(plan, []),
      cloudReady: ai.usableOfferings('music').length > 0,
    };
  });

  handleIpc(CH.musicSave, (_event, raw: unknown) => {
    const plan = raw as { projectId?: string; version?: number } | null;
    if (!plan?.projectId || plan.version !== 1) return { ok: false, error: 'That music plan could not be saved.' };
    musicStore.save(plan as never);
    return { ok: true };
  });

  handleIpc(CH.musicClear, (_event, projectId: string) => {
    musicStore.remove(String(projectId));
    return { ok: true };
  });

  handleIpc(CH.musicImport, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    if (!mainWindow) return { ok: false, error: 'No window.' };
    const kind = input.kind === 'sfx' ? 'sfx' : 'music';
    const result = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'sfx' ? 'Choose a sound effect' : 'Choose a music file',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'] }],
    });
    const source = result.canceled ? undefined : result.filePaths[0];
    if (!source) return { ok: false, error: 'No file chosen.' };

    const stat = await fsp.stat(source).catch(() => null);
    const planned = planImport({ path: source, kind, sizeBytes: stat?.size });
    if (!planned.ok) return { ok: false, error: planned.error };

    const root = path.join(paths.libraryDir, 'audio');
    const target = path.join(root, planned.plan.relative);
    try {
      await fsp.mkdir(path.dirname(target), { recursive: true });
      if (path.resolve(target) !== path.resolve(source)) await fsp.copyFile(source, target);
      const note = typeof input.licenceNote === 'string' ? input.licenceNote.trim() : '';
      if (note) {
        await fsp.writeFile(
          target + '.license.json',
          JSON.stringify({ name: 'My own file', url: '', attribution: note }, null, 2),
          'utf8',
        );
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    pathPolicy.addFile(target);
    logger.info('music imported', { kind, file: planned.plan.relative });
    return { ok: true, trackId: planned.plan.id, title: planned.plan.title };
  });

  handleIpc(CH.musicPreviewMix, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? '');
    const seconds = Math.max(1, Math.min(120, Number(input.seconds) || 30));
    const plan = projectId ? musicStore.get(projectId) : null;
    if (!plan) return { ok: false, audioDataUrl: null, durationSec: 0, error: 'Save a music plan first.' };

    const { deps } = musicDeps();
    const library = await loadLibrary(deps);
    const cues = planToBedCues(plan, (trackId) => {
      const track = library.tracks.find((entry) => entry.id === trackId);
      return track?.path ? { path: track.path, durationSec: track.durationSec } : null;
    });
    if (cues.beds.length === 0 && cues.sfx.length === 0) {
      return { ok: false, audioDataUrl: null, durationSec: 0, error: 'Nothing in this plan has a file on disk.' };
    }

    // Scene lengths come from the measured narration; a missing one falls back
    // to a short cue so the preview still plays in the right order.
    const measured = sceneAudioStore.list(projectId);
    const scenes =
      measured.length > 0
        ? measured.map((info) => ({ idx: info.sceneIdx, durationSec: Math.max(0.6, info.durationSec) }))
        : [{ idx: 0, durationSec: seconds }];
    const total = Math.max(seconds, scenes.reduce((sum, scene) => sum + scene.durationSec, 0));
    const placed = placeMusic(cues, scenes, total);

    let ffmpeg: string;
    try {
      ffmpeg = (await ffmpegToolchain.info()).path;
    } catch (err) {
      return {
        ok: false,
        audioDataUrl: null,
        durationSec: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    const outDir = path.join(paths.cacheDir, 'music-preview');
    await fsp.mkdir(outDir, { recursive: true }).catch(() => undefined);
    const outFile = path.join(outDir, `preview-${randomUUID()}.mp3`);
    const timeline = buildTimeline({
      projectId,
      width: 1920,
      height: 1080,
      fps: 30,
      aspect: '16:9',
      crossfadeSec: 0,
      burnCaptions: false,
      outputDir: outDir,
      scenes,
      groups: scenes.map((scene) => ({
        sceneIdx: scene.idx,
        scenes: [scene.idx],
        path: '',
        media: 'still' as const,
        camera: 'none' as const,
      })),
      voice: [],
      music: placed.music,
      sfx: placed.sfx,
      words: [],
      mix: cues.mix ?? null,
    });
    const compiled = compileAudioPreview(timeline, outFile, seconds);
    const run = await probeFfmpeg(ffmpeg, compiled.args, processSupervisor);
    if (run.code !== 0) {
      logger.warn('music preview failed', { code: run.code, stderr: run.stderr.slice(-800) });
      return { ok: false, audioDataUrl: null, durationSec: 0, error: 'The mix preview could not be rendered.' };
    }
    try {
      const bytes = await fsp.readFile(outFile);
      return {
        ok: true,
        audioDataUrl: 'data:audio/mpeg;base64,' + bytes.toString('base64'),
        durationSec: compiled.durationSec,
      };
    } catch {
      return { ok: false, audioDataUrl: null, durationSec: 0, error: 'The preview file could not be read.' };
    } finally {
      await fsp.rm(outFile, { force: true }).catch(() => undefined);
    }
  });


  // ----- batch -----
  handleIpc(CH.batchParse, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    return parseBatchImport({
      format: input.format === 'csv' || input.format === 'json' ? input.format : 'txt',
      text: String(input.text ?? ''),
    });
  });

  handleIpc(CH.batchImport, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Record<string, unknown>;
    const parsed = parseBatchImport({
      format: input.format === 'csv' || input.format === 'json' ? input.format : 'txt',
      text: String(input.text ?? ''),
    });
    if (parsed.items.length === 0) {
      return { ok: false, error: parsed.issues[0]?.message ?? 'There is nothing to import.' };
    }
    batchStore.replace(parsed.items);
    return { ok: true, state: batchStore.state() };
  });

  handleIpc(CH.batchState, () => batchStore.state());

  handleIpc(CH.batchSettings, (_event, patch: unknown) => {
    batchStore.saveSettings((patch ?? {}) as never);
    return batchStore.state();
  });

  handleIpc(CH.batchPlan, () => {
    const settings = batchStore.settings();
    return planBatch(batchStore.list(), settings, {
      estimate: (item) =>
        estimateBatchItem(
          { router: ai.router, visual: { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' } },
          item,
        ),
    });
  });

  handleIpc(CH.batchStart, () => {
    const items = batchStore.list();
    if (items.length === 0) return { ok: false, started: 0, error: 'Import some ideas first.' };
    let batchSettings = batchStore.settings();
    const estimate = (item: Parameters<typeof estimateBatchItem>[1]) =>
      estimateBatchItem(
        { router: ai.router, visual: { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' } },
        item,
      );
    let plan = planBatch(items, batchSettings, { estimate });
    if (settings.get().costGuard.autoPauseOverEstimate && plan.projectedUsd > 0) {
      batchSettings = {
        ...batchSettings,
        costCapUsd: Math.min(batchSettings.costCapUsd, plan.projectedUsd * 1.2),
      };
      plan = planBatch(items, batchSettings, { estimate });
    }
    if (plan.runCount === 0) {
      return { ok: false, started: 0, error: plan.warnings[0] ?? 'Nothing can run under the current cap.' };
    }
    const jobId = randomUUID();
    workerHost?.send({
      type: 'start',
      jobId,
      kind: BATCH_JOB_ID,
      params: { items, settings: batchSettings },
      title: 'Batch queue (' + plan.runCount + ' item' + (plan.runCount === 1 ? '' : 's') + ')',
    });
    batchStore.setRunning(true);
    logger.info('batch queued', { jobId, items: plan.runCount });
    return { ok: true, started: plan.runCount, jobId };
  });

  handleIpc(CH.batchStop, () => {
    // The queue is one job, so stopping it is cancelling that job.
    const job = jobStore.list(50).find((entry) => entry.kind === BATCH_JOB_ID && entry.status === 'running');
    if (job) workerHost?.send({ type: 'cancel', jobId: job.id });
    batchStore.setRunning(false);
    return { ok: true };
  });

  handleIpc(CH.batchRemove, (_event, itemId: string) => {
    batchStore.remove(String(itemId));
    return batchStore.state();
  });

  handleIpc(CH.batchClear, () => {
    batchStore.clear();
    return batchStore.state();
  });
}

function onWorkerEvent(event: JobEvent): void {
  broadcast(CH.jobsEvent, event);
  if (event.type === 'job-updated' && event.job.status === 'done') {
    if (!countedBuilds.has(event.job.id)) {
      countedBuilds.add(event.job.id);
      storageService.bumpUsage({ builds: 1 });
    }
    if (event.job.kind === 'render.build') notifyBuildDone(event.job);
  }
}

/** OS notification + optional sound when a build finishes. */
function notifyBuildDone(job: { title: string }): void {
  try {
    const backup = settings.get().backup;
    if (!backup.notifyWhenDone) return;
    if (Notification.isSupported()) {
      new Notification({ title: 'Build finished', body: `${job.title} is ready to watch.` }).show();
    }
    if (backup.soundWhenDone) shell.beep();
  } catch {
    /* notifications are best effort */
  }
}

function onWorkerStatus(status: WorkerStatus): void {
  logger.info('worker status', { ...status });
  broadcast(CH.processesStatus, processSupervisor.status());
}

/** Output folder + catalog the worker needs to render narration. */
function pushWorkerConfig(): void {
  let outDir = paths.defaultOutputDir;
  let ffmpegPath = '';
  try {
    outDir = pathPolicy.assertAllowed(settings.get().outputDir, { label: 'output folder', kind: 'dir' });
    if (settings.get().render?.ffmpegPath) {
      ffmpegPath = pathPolicy.assertAllowed(settings.get().render.ffmpegPath, {
        label: 'FFmpeg executable',
        kind: 'file',
      });
    }
  } catch (error) {
    logger.warn(`worker config path rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
  workerHost?.send({
    type: 'config',
    outDir,
    catalog: ai.catalog,
    ffmpegPath,
  });
}

/** Decrypted keys live in worker memory only; they never touch the database. */
function pushWorkerKeys(): void {
  workerHost?.send({ type: 'keys', keys: ai.allKeys(PROVIDERS.map((p) => p.id)) });
}

/**
 * Where FFmpeg might be, cheapest first. Probing spawns the binary twice, so
 * the result is cached until the configured path changes.
 */
const ffmpegToolchain = createFfmpegToolchain({
  explicitPath: () => settings?.get().render?.ffmpegPath || process.env.LOWEND_FFMPEG || null,
  resourcesPath: process.resourcesPath ?? null,
  repoRoot: app.getAppPath(),
  exists: (file) =>
    fsp.access(file).then(
      () => true,
      () => false,
    ),
  run: (file, args) => probeFfmpeg(file, args, processSupervisor),
});

async function probeRenderFfmpeg(): Promise<RenderProbe> {
  try {
    const info = await ffmpegToolchain.info();
    return {
      available: true,
      ffmpegPath: info.path,
      version: info.version,
      encoder: info.encoder.name,
      hardware: info.encoder.hardware,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      ffmpegPath: null,
      version: null,
      encoder: null,
      hardware: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Path to a file bundled under resources, unpacked out of ASAR when needed. */
function bundledResourcePath(...parts: string[]): string {
  const appPath = app.getAppPath();
  const root = appPath.endsWith('app.asar') ? `${appPath}.unpacked` : appPath;
  return path.join(root, 'resources', ...parts);
}

/** Resolve Ollama without ever executing a bare PATH lookup. */
function resolveOllamaExecutable(): string | null {
  const win = process.platform === 'win32';
  const exe = win ? 'ollama.exe' : 'ollama';
  const candidates = [
    process.env.LOWEND_OLLAMA,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', exe) : null,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Ollama', exe) : null,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Ollama', 'ollama.exe') : null,
    path.join(paths.enginesDir, 'ollama', exe),
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && existsSync(candidate)) return candidate;
  }
  return null;
}

async function bootstrap(): Promise<void> {
  const userData = app.getPath('userData');
  const appRoot = app.getAppPath();
  const videosDir = (() => {
    try {
      return app.getPath('videos');
    } catch {
      return app.getPath('documents');
    }
  })();
  paths = resolveAppPaths({
    appRoot,
    defaultRoot: localDefaultRoot(),
    bootstrapDir: userData,
    portableFlagPath: portableFlagFor(appRoot),
    envRoot: process.env.LOWEND_DATA_DIR,
    defaultOutputDir: path.join(videosDir, 'Lowend AI'),
  });
  logger = new Logger(paths.logsPath);
  logger.info('app starting', {
    version: app.getVersion(),
    electron: process.versions.electron,
    dataRoot: paths.dataRoot,
    portable: paths.portable,
    pid: process.pid,
  });
  if (paths.issues.length) logger.warn('data folder issues', { issues: paths.issues });
  const legacy = migrateLegacyLayout({ userDataDir: userData, paths, bootstrapPath: paths.bootstrapPath });
  if (legacy.migrated) {
    logger.info('legacy data migrated', { from: userData, to: paths.dataRoot, files: legacy.moved.length });
  }
  for (const issue of legacy.issues) logger.warn(`legacy data: ${issue}`);

  settings = new SettingsStore(paths.configPath, path.join(videosDir, 'Lowend AI'));
  settings.load();

  // Finished videos stream through our own scheme; only the configured output
  // folder is served, and traversal is rejected.
  protocol.handle(MEDIA_SCHEME, async (request) => {
    try {
      const target = new URL(request.url).searchParams.get('path') ?? '';
      const root = path.resolve(settings.get().outputDir);
      const resolved = path.resolve(target);
      const relative = path.relative(root, resolved);
      if (!target || relative.startsWith('..') || path.isAbsolute(relative)) {
        return new Response('Forbidden', { status: 403 });
      }
      return await net.fetch(pathToFileURL(resolved).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  if (settings.get().backup.crashReports) {
    crashReporter.start({
      productName: 'Lowend AI Video',
      companyName: 'Lowend AI',
      submitURL: '',
      uploadToServer: false,
      compress: true,
    });
  }
  const loadReport = settings.loadReport();
  if (loadReport.migratedFrom !== null) {
    logger.info('config migrated', { from: loadReport.migratedFrom, to: settings.get().schemaVersion });
  }
  for (const issue of loadReport.issues) logger.warn(`config: ${issue}`);

  storageService = new StorageService({
    paths,
    settings,
    logger,
    rememberRoot: (root) => rememberDataRoot(paths.bootstrapPath, root),
    hasSavedRoot: () => hasSavedDataRoot(paths.bootstrapPath),
  });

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

  secrets = new SecretStore(paths.secretsPath, safeStorage);
  licenseService = new LicenseService({
    secrets,
    checkUrl: process.env.LOWEND_LICENSE_CHECK_URL || null,
  });

  comfyManager = new ComfyUiManager({
    folder: () => modelManager.snapshot().comfyUiPath,
    baseUrl: () => settings.get().images?.engineUrl || 'http://127.0.0.1:8188',
    workflowsDir: path.join(app.getAppPath(), 'workflows'),
    supervisor: processSupervisor,
    logDir: path.join(paths.logsDir, 'engines'),
    fetch: (url, init) => fetch(url, init),
    log: (message) => logger.info(message),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  setComfyManager(comfyManager);
  modelStore = new ProviderModelStore(readDb);

  ai = new AiService({
    db: readDb,
    bundledCatalogPath: path.join(app.getAppPath(), 'resources', 'catalog.json'),
    userCatalogPath: path.join(paths.configDir, 'catalog.json'),
    hasKey: (provider) => secrets.has(provider),
    apiKeyFor: (provider) => secrets.getKey(provider),
    providerEnabled: (provider) => {
      if (provider === 'comfyui-local') {
        const folder = modelManager.snapshot().comfyUiPath;
        return Boolean(folder && existsSync(folder));
      }
      if (provider === 'ollama-local') return Boolean(resolveOllamaExecutable());
      return true;
    },
    onCostRecorded: (actualUsd) => storageService.bumpUsage({ estimatedCostUsd: actualUsd }),
    log: (message) => logger.info(message),
  });
  entityStore = new EntityStore(readDb);
  renderStore = new RenderStore(readDb);
  renderStats = new RenderStatsStore(readDb);
  studioService = new StudioService({
    store: new StudioStore(readDb),
    projectsRoot: paths.projectsDir,
    user: os.userInfo().username || 'this-user',
    log: (message) => logger.info(message),
  });
  styleStore = new MyStyleStore(readDb);
  shotStore = new SceneShotStore(readDb);
  overrideStore = new SceneOverrideStore(readDb);
  editQueue = new EditQueueStore(readDb);
  seasonStore = new SeasonStore(readDb);
  seasonService = new SeasonService({ store: seasonStore });
  formatStore = new FormatPlanStore(readDb);
  musicStore = new MusicPlanStore(readDb);
  batchStore = new BatchStore(readDb);
  characterService = new CharacterService({
    store: entityStore,
    router: ai.router,
    outDir: (projectId) =>
      path.join(settings.get().outputDir, 'characters', projectId.replace(/[^a-zA-Z0-9._-]+/g, '-')),
    saveFile: (file, bytes) => fsp.writeFile(file, bytes),
    mkdirp: async (dir) => {
      await fsp.mkdir(dir, { recursive: true });
    },
    readFile: (file) => fsp.readFile(file).then((buffer) => new Uint8Array(buffer)),
    isImageReady: () => ai.usableOfferings('image').length > 0,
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

  processSupervisor = new ProcessSupervisor({
    logDir: path.join(paths.logsDir, 'engines'),
    onStatus: (statuses) => broadcast(CH.processesStatus, statuses),
  });
  jobObject = await createWindowsJobObject({
    cacheDir: paths.cacheDir,
    log: (message) => logger.info(message),
  });
  if (jobObject) processSupervisor.attachJobObject(jobObject);
  const removedCache = cleanupVersionedCache(paths.cacheDir, app.getVersion());
  if (removedCache.length) logger.info(`removed old cache versions: ${removedCache.join(', ')}`);

  hardwareProfiler = new HardwareProfiler({
    supervisor: processSupervisor,
    logDir: path.join(paths.logsDir, 'engines'),
    freeDiskGb: async (dir) => {
      try {
        const stat = await fsp.statfs(dir);
        return Math.round((Number(stat.bavail) * Number(stat.bsize)) / 1024 ** 3);
      } catch {
        return null;
      }
    },
  });
  hardwareReport = await hardwareProfiler.detect(paths.dataRoot);
  const envTier = String(process.env.LOWEND_GPU_TIER ?? '');
  try {
    const previewFile = path.join(paths.configDir, 'style-previews.json');
    stylePreviews = existsSync(previewFile)
      ? (JSON.parse(await fsp.readFile(previewFile, 'utf8')) as Record<string, string>)
      : {};
  } catch {
    stylePreviews = {};
  }
  const hardwareTier = (['cpu', 'gpu4', 'gpu8', 'gpu16'].includes(envTier)
    ? envTier
    : hardwareReport.tier) as HardwareTier;
  logger.info(`hardware: ${hardwareReport.class} — ${hardwareReport.message}`);
  const pythonInstaller = new PythonInstaller({
    rootDir: path.join(paths.enginesDir, 'python'),
    resourcesDir: path.join(app.getAppPath(), 'resources', 'python'),
    supervisor: processSupervisor,
    logDir: path.join(paths.logsDir, 'engines'),
    fetch: (url, init) => fetch(url, init),
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    diskFree: async (dir) => {
      try {
        const stat = await fsp.statfs(dir);
        return Number(stat.bavail) * Number(stat.bsize);
      } catch {
        return Number.MAX_SAFE_INTEGER;
      }
    },
  });
  modelManager = new ModelManager({
    db: readDb as NonNullable<typeof readDb>,
    catalogPath: path.join(app.getAppPath(), 'resources', 'model_catalog_v2.json'),
    catalogCachePath: path.join(paths.configDir, 'model_catalog.remote.json'),
    catalogUrl: process.env.LOWEND_MODEL_CATALOG_URL ?? null,
    sevenZipPath: process.platform === 'win32' ? bundledResourcePath('tools', '7zip', '7za.exe') : undefined,
    settings: new ModelSettingsStore(path.join(paths.configDir, 'models.json')),
    modelsDir: paths.modelsDir,
    hfToken: () => secrets.getKey('huggingface') ?? undefined,
    reportPath: path.join(paths.configDir, 'broken-links.jsonl'),
    fetch: (url, init) => fetch(url, init),
    supervisor: processSupervisor,
    spawnProcess: (file, args, opts) => spawn(file, [...args], opts as import('node:child_process').SpawnOptions),
    ollamaExecutable: resolveOllamaExecutable,
    pythonInstaller,
    logDir: path.join(paths.logsDir, 'engines'),
    hardwareTier,
    ramGb: hardwareReport.ramGb,
    hooks: {
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      diskFree: async (dir) => {
        try {
          const stat = await fsp.statfs(dir);
          return Number(stat.bavail) * Number(stat.bsize);
        } catch {
          return Number.MAX_SAFE_INTEGER;
        }
      },
      onProgress: () => undefined,
    },
  });
  modelManager.onCatalogChanged((snapshot) => broadcast(CH.modelsCatalogChanged, snapshot));
  modelManager.onProgress((entries) => {
    broadcast(CH.modelsProgress, entries);
    for (const entry of entries) {
      if (entry.status === 'installed' && !countedDownloads.has(entry.id)) {
        countedDownloads.add(entry.id);
        storageService.bumpUsage({ downloads: 1 });
      }
    }
  });
  modelManager.start();
  void modelManager.refreshRemoteCatalog().then((result) => {
    if (result.error) logger.warn(`remote model catalog: ${result.error}`);
    else if (result.updated) logger.info('remote model catalog updated');
  });
  pathPolicy = new PathPolicy([
    app.getPath('userData'),
    paths.appRoot,
    paths.dataRoot,
    paths.defaultOutputDir,
    paths.modelsDir,
    paths.enginesDir,
    paths.toolsDir,
    settings.get().outputDir,
  ]);
  const currentSettings = settings.get();
  for (const value of [
    currentSettings.whisper.binPath,
    currentSettings.whisper.modelPath,
    currentSettings.render.ffmpegPath,
    currentSettings.render.titleFontPath,
    currentSettings.images.workflow,
    currentSettings.videoScenes.workflow,
    currentSettings.look.grade.referencePath,
    currentSettings.look.watermark.logoPath,
  ]) {
    if (value) pathPolicy.addFile(value);
  }
  const configuredModels = modelManager.snapshot();
  for (const folder of Object.values(configuredModels.folders)) {
    if (folder) pathPolicy.addRoot(folder);
  }
  if (configuredModels.comfyUiPath) pathPolicy.addRoot(configuredModels.comfyUiPath);
  if (configuredModels.ollamaModelsPath) pathPolicy.addRoot(configuredModels.ollamaModelsPath);

  configureIpcGuard({
    paths: pathPolicy,
    isTrustedSender: (event) => {
      if (!mainWindow || event.sender !== mainWindow.webContents) return false;
      const frame = event.senderFrame;
      if (!frame || frame !== event.sender.mainFrame) return false;
      const url = frame.url || event.sender.getURL();
      const devUrl = process.env.VITE_DEV_SERVER_URL;
      return devUrl ? url.startsWith(devUrl) : url.startsWith('file://');
    },
  });

  workerHost = new JobWorkerHost({
    workerPath: path.join(__dirname, 'worker.cjs'),
    dbPath: paths.dbPath,
    logger,
    env: { LOWEND_ENGINE_LOG_DIR: path.join(paths.logsDir, 'engines', 'worker') },
    supervisor: processSupervisor,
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
      await processSupervisor?.stopAll();
      jobObject?.close();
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

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    logger?.info(`received ${signal}, shutting down`);
    app.quit();
  });
}

process.on('exit', () => {
  try {
    jobObject?.close();
  } catch {
    /* best effort; the helper also watches this process */
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app
  .whenReady()
  .then(bootstrap)
  .catch((err: unknown) => {
    const message = redactSecrets(err instanceof Error ? (err.stack ?? err.message) : String(err));
    console.error(message);
    dialog.showErrorBox('Lowend AI Video could not start', message);
    app.quit();
  });
