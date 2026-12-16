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
import { existsSync, promises as fsp, readdirSync, watch, type FSWatcher } from 'node:fs';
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
import {
  collectNoticeEntries,
  exportAttributionFile,
  formatThirdPartyNotices,
  type AttributionItem,
} from '../src/core/compliance';
import {
  loadCatalogWithRemoteUpdate,
  markBootHealthy,
  recordBootFailure,
} from '../src/core/release';
import {
  formatBrokenLinkIssue,
  formatCapabilityMismatchIssue,
  PUBLIC_ROADMAP_URL,
  RELEASE_NOTES,
  UsageCounterStore,
  writeFeedbackBundle,
} from '../src/core/beta';
import { buildQuickStartPdfBuffer } from '../src/core/onboarding/quickstart-pdf';
import { isStudioStage } from '../src/core/studio/stages';
import { detectProviderModels } from '../src/core/providers/models';
import { ProviderModelStore } from '../src/core/providers/model-store';
import { loadCapabilities, fetchCapabilities } from '../src/core/providers/capabilities';
import { STUDIO_PROJECT_TYPES, type StudioProjectType, type StudioSnapshot } from '../src/shared/studio';
import { ConsistencyStore, lintPromptTags, rewriteTagInPrompt } from '../src/core/consistency';
import { available as directorMediaAvailable, inspectImage as inspectDirectorImage, readMedia as readDirectorMedia } from '../src/core/director/media';
import { CameraPresetStore, mapPresetToVideoModel, proposeCameraPreset } from '../src/core/camera';
import { exportNovelChapter, NovelStore } from '../src/core/novels';
import {
  compileBreakdownPreflights,
  submitCompiledVideoJob,
} from '../src/core/compiler';
import { exportScreeningEpisode, ScreeningStore } from '../src/core/screening';
import { loadArchitectureAllowlist, scanModelFolder } from '../src/core/models/scanner';
import { probeVulkanHardware, runEngineBenchmark } from '../src/core/system/vulkan-probe';
import { routeExecutionTier } from '../src/core/providers/tier-router';
import { EVAL_SCRIPTS, EvalStore } from '../src/core/eval';
import type { FeasibilityInput, TierOverride, VulkanProbeInfo } from '../src/shared/tiers';
import type { FolderScanResult } from '../src/shared/model-scanner';
import { buildTimelineFromEpisode, exportTimelineJson, importTimelineJson } from '../src/core/editor/contract';
import type { ScreeningEpisode, ScreeningExportFormat } from '../src/shared/screening';
import {
  approveAssetsAndSync,
  approveCastAndWorld,
  buildSceneBreakdown,
  canStartPart7,
  convertNovelToScreenplay,
  generateCastAndWorld,
  generateConsistencyAssets,
  generateStoryBibleDraft,
  noveliseEpisodeChunked,
  proposeNovelEdit,
  proposeScreenplayEdit,
  recreateEpisodeFromPart3,
  renderSceneKeyframes,
  runChunkedTts,
} from '../src/core/director';
import type {
  ChunkedTtsProgress,
  GeneratedCastAndWorld,
  NovelEditChatInput,
  NoveliseEpisodeInput,
  Part4AssetsState,
  ProjectSetupInput,
  SceneBreakdown,
  StoryBibleDraft,
} from '../src/shared/director';
import type {
  CameraPresetInput,
  CameraStyle,
  ConsistencyExportBundle,
  ConsistencySaveInput,
  ConsistencyScope,
  NovelExportFormat,
  NovelSaveInput,
} from '../src/shared/libraries';
import { probeFfmpeg } from './worker/ffmpeg-run';
import { estimateVisuals, fillGroup, saveUploadedAsset, uploadedPictureForGroup, type VisualDeps } from '../src/core/visuals/service';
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
import { modelTargetDir } from '../src/core/models/comfy-paths';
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
import type { VisualControls as VisualControlsShape, VisualSceneInput, VisualSettings } from '../src/shared/visuals';
import { sceneClipSlot, type SceneClipInput } from '../src/shared/visuals';
import type { ImageReference, VideoRequest } from '../src/core/providers/types';
import type { VideoExecutionRequest } from '../src/core/compiler/runner';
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
    "img-src 'self' data: blob: " + MEDIA_SCHEME + ":",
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
let consistencyStore: ConsistencyStore;
let cameraStore: CameraPresetStore;
let novelStore: NovelStore;
let screeningStore: ScreeningStore;
let evalStore: EvalStore;
let externalScanFolder: string | null = null;
let lastScanResult: FolderScanResult | null = null;
const confirmedScanIds = new Set<string>();
let scanWatcher: FSWatcher | null = null;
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
    storyConstraint: typeof value.storyConstraint === 'string' ? value.storyConstraint.trim().slice(0, 1000) : undefined,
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

async function discoverAccountModels(provider: string) {
  const config = ai.catalog.providers[provider];
  const key = secrets.getKey(provider);
  if (!config || !key) return {
    ok: false, provider, source: 'unsupported' as const, models: [], blocked: [], fetchedAt: Date.now(),
    code: 'unsupported' as const, message: 'Save a key for a supported provider first.',
  };
  const result = await detectProviderModels({
    providerId: provider, provider: config, apiKey: key, fetch: (url, init) => fetch(url, init),
    signal: AbortSignal.timeout(10_000), now: Date.now,
  });
  if (secrets.getKey(provider) === key) {
    if (result.ok || !modelStore.get(provider)?.ok) modelStore.save(result);
    if (result.ok) {
      ai.setModelDetection(provider, result);
      pushWorkerConfig();
      broadcast(CH.aiCatalogUpdated, ai.catalogView());
    }
  }
  return result;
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
    if (result.ok) {
      modelStore.clear(provider);
      ai.setModelDetection(provider, null);
      pushWorkerConfig();
      pushWorkerKeys();
      broadcast(CH.aiCatalogUpdated, ai.catalogView());
      if (ai.catalog.providers[provider]?.modelsPath) {
        void discoverAccountModels(provider).catch(() => logger.warn('Saved account model discovery failed', { provider }));
      }
    }
    return result;
  });

  handleIpc(CH.keysClear, (_event, provider: string) => {
    secrets.remove(String(provider));
    modelStore.clear(provider);
    ai.setModelDetection(provider, null);
    logger.info(`api key cleared for ${String(provider)}`);
    pushWorkerConfig();
    pushWorkerKeys();
    broadcast(CH.aiCatalogUpdated, ai.catalogView());
    return { ok: true };
  });

  handleIpc(CH.keysTest, (_event, provider: string) => secrets.test(String(provider)));
  handleIpc(CH.keysConnect, async (_event, { provider, key }: { provider: string; key: string }) => {
    if (!PROVIDERS.some((entry) => entry.id === provider)) {
      return { ok: false, code: 'invalid-key', message: 'Choose a supported provider.', latencyMs: 0 };
    }
    const result = await secrets.connect(provider, key);
    if (result.ok) {
      modelStore.clear(provider);
      ai.setModelDetection(provider, null);
      logger.addSecret(key.trim());
      pushWorkerConfig();
      pushWorkerKeys();
      try {
        const models = await discoverAccountModels(provider);
        if (ai.catalog.providers[provider]?.modelsPath && !models.ok) {
          return { ...result, message: `${result.message} ${models.message} Showing catalog models for this account.` };
        }
      } catch {
        return { ...result, message: `${result.message} Model discovery could not finish. Try refreshing models in Settings.` };
      }
    }
    return result;
  });
  handleIpc(CH.keysDetect, (_event, provider: string) => discoverAccountModels(provider));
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
      // The native folder picker is the user's authorization for this location.
      pathPolicy.addRoot(picked.filePaths[0]);
      const folder = pathPolicy.assertAllowed(picked.filePaths[0], { label: 'model folder', kind: 'dir' });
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

  // 1) Consistency Library + Tag Linter
  handleIpc(CH.consistencyList, (_event, filter?: unknown) =>
    consistencyStore.list((filter ?? {}) as never),
  );
  handleIpc(CH.consistencyGet, (_event, id: string) => consistencyStore.get(String(id)));
  handleIpc(CH.consistencySave, (_event, raw: unknown) => {
    try {
      const entity = consistencyStore.save(raw as ConsistencySaveInput);
      return { ok: true, entity };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.consistencyDelete, (_event, id: string) => ({
    ok: consistencyStore.delete(String(id)),
  }));
  handleIpc(CH.consistencyPromote, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { id: string; scope: ConsistencyScope; projectId?: string | null };
      const entity = consistencyStore.copyToScope(input.id, input.scope, input.projectId);
      return { ok: true, entity };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.consistencyVersions, (_event, entityId: string) =>
    consistencyStore.versions(String(entityId)),
  );
  handleIpc(CH.consistencyRestore, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { entityId: string; version: number };
      const entity = consistencyStore.restoreVersion(input.entityId, Number(input.version));
      return { ok: true, entity };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.consistencyLint, (_event, raw: unknown) => {
    const input = (raw ?? {}) as Parameters<import('../src/shared/libraries').ConsistencyApi['lint']>[0];
    const entities = consistencyStore.list({ projectId: input.projectId ?? undefined });
    return lintPromptTags(String(input.prompt ?? ''), entities, input.projectId,
      Array.isArray(input.declarations) ? input.declarations : []);
  });
  handleIpc(CH.consistencyRewriteTag, (_event, raw: unknown) => {
    const input = (raw ?? {}) as { prompt?: string; fromTag?: string; toTag?: string };
    return rewriteTagInPrompt(
      String(input.prompt ?? ''),
      String(input.fromTag ?? ''),
      String(input.toTag ?? ''),
    );
  });
  handleIpc(CH.consistencyExport, (_event, filter?: unknown) =>
    consistencyStore.exportBundle((filter ?? {}) as never),
  );
  handleIpc(CH.consistencyImport, (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      bundle: ConsistencyExportBundle;
      targetScope?: ConsistencyScope;
      targetProjectId?: string | null;
    };
    return consistencyStore.importBundle(input.bundle, input.targetScope, input.targetProjectId);
  });
  handleIpc(CH.consistencyPickFile, async (_event, kind: 'image' | 'audio') => {
    if (!mainWindow) return { ok: false, canceled: true };
    const filters =
      kind === 'image'
        ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
        : [{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'm4a'] }];
    const picked = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters });
    if (picked.canceled || picked.filePaths.length === 0) return { ok: false, canceled: true };
    const selected = picked.filePaths[0]!;
    pathPolicy.addRoot(path.dirname(selected));
    return { ok: true, path: selected };
  });

  // 2) Camera Angle Library
  handleIpc(CH.cameraList, (_event, filter?: unknown) =>
    cameraStore.list((filter ?? {}) as never),
  );
  handleIpc(CH.cameraSave, (_event, raw: unknown) => {
    try {
      const preset = cameraStore.save(raw as CameraPresetInput);
      return { ok: true, preset };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.cameraDelete, (_event, id: string) => ({
    ok: cameraStore.delete(String(id)),
  }));
  handleIpc(CH.cameraPropose, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as { style?: CameraStyle; intent?: string };
    const style = input.style ?? 'Cinematic';
    const intent = String(input.intent ?? '');
    const usable = ai.usableOfferings('llm');
    const generate =
      usable.length > 0
        ? async (prompt: string) => {
            const out = await ai.router.run({
              kind: 'llm',
              messages: [{ role: 'user', content: prompt }],
              maxOutputTokens: 600,
              temperature: 0.4,
              json: true,
            });
            return {
              text: out.asset.text ?? '',
              provider: out.provider,
              model: out.model,
              costUsd: out.cost.actual ?? 0,
            };
          }
        : undefined;
    return proposeCameraPreset({ style, intent }, { generate });
  });
  handleIpc(CH.cameraMapModel, (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      presetId: string;
      modelId: string;
      requestedDurationSec?: number;
      requestedAspect?: string;
    };
    const preset = cameraStore.get(String(input.presetId));
    if (!preset) return null;
    const capPath = path.join(paths.appRoot, 'resources', 'video_model_capabilities.json');
    const registry = loadCapabilities(capPath);
    return mapPresetToVideoModel(preset, String(input.modelId), registry, {
      requestedDurationSec: input.requestedDurationSec,
      requestedAspect: input.requestedAspect,
    });
  });

  // 3) Novel Library
  handleIpc(CH.novelsList, (_event, filter?: unknown) =>
    novelStore.list((filter ?? {}) as never),
  );
  handleIpc(CH.novelsGet, (_event, id: string) => novelStore.get(String(id)));
  handleIpc(CH.novelsSave, (_event, raw: unknown) => {
    try {
      const chapter = novelStore.save(raw as NovelSaveInput);
      return { ok: true, chapter };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.novelsDelete, (_event, id: string) => ({
    ok: novelStore.delete(String(id)),
  }));
  handleIpc(CH.novelsVersions, (_event, chapterId: string) =>
    novelStore.versions(String(chapterId)),
  );
  handleIpc(CH.novelsRestore, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { chapterId: string; version: number };
      const chapter = novelStore.restoreVersion(input.chapterId, Number(input.version));
      return { ok: true, chapter };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.novelsExport, async (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { chapterId: string; format: NovelExportFormat };
      const chapter = novelStore.get(String(input.chapterId));
      if (!chapter) return { ok: false, error: 'Chapter not found.' };
      const outDir = path.join(paths.projectsDir, 'novels-exports');
      const result = await exportNovelChapter(chapter, input.format, outDir);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });


  handleIpc(CH.novelsNarrate, async (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { chapterId: string; voice?: string };
      const chapter = novelStore.get(String(input.chapterId));
      if (!chapter) return { ok: false, error: 'Chapter not found.' };
      const outDir = path.join(paths.projectsDir, 'novels-audio');
      await fsp.mkdir(outDir, { recursive: true });
      const voice = input.voice || settings.get().narration.storyteller.voice || 'en-US-AriaNeural';
      const provider = settings.get().narration.storyteller.provider || 'edge';
      const synth = await ai.audition({
        provider,
        voice,
        speed: 1,
        text: chapter.text.slice(0, 6000) || chapter.title,
      });
      if (!synth.ok || !synth.dataBase64) {
        return { ok: false, error: synth.error ?? 'Narration failed.' };
      }
      const ext = synth.mime.includes('mpeg') || synth.mime.includes('mp3') ? 'mp3' : 'wav';
      const outPath = path.join(outDir, `${chapter.id}-v${chapter.version + 1}.${ext}`);
      await fsp.writeFile(outPath, Buffer.from(synth.dataBase64, 'base64'));
      const updated = novelStore.save({
        id: chapter.id,
        projectId: chapter.projectId,
        projectTitle: chapter.projectTitle,
        seasonNumber: chapter.seasonNumber,
        chapterNumber: chapter.chapterNumber,
        title: chapter.title,
        text: chapter.text,
        audioPath: outPath,
        audioVoice: voice,
        audioDurationSec: synth.durationSec,
        note: `Narrated (${voice})`,
        regenerate: true,
      });
      return { ok: true, chapter: updated };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Director Studio (Part 1, Part 2, Part 3)
  const directorLlmFor = (preferProvider?: string, preferModel?: string) => {
    const usable = ai.usableOfferings('llm');
    if (usable.length === 0) return undefined;
    return async (prompt: string) => {
      const out = await ai.router.run(
        {
          kind: 'llm',
          messages: [{ role: 'user', content: prompt }],
          maxOutputTokens: 2048,
          temperature: 0.4,
          json: true,
        },
        {
          ...(preferProvider ? { preferProvider } : {}),
          ...(preferModel ? { preferModel } : {}),
        },
      );
      return {
        text: out.asset.text ?? '',
        provider: out.provider,
        model: out.model,
      };
    };
  };

  handleIpc(CH.directorGenerateBible, async (_event, raw: unknown) => {
    try {
      const setup = raw as ProjectSetupInput;
      const bible = await generateStoryBibleDraft(setup, {
        runLlm: directorLlmFor(setup.directorProvider, setup.directorModel),
      });
      const created = studioService.create({
        title: bible.title,
        type: setup.type,
        format: {
          seasons: setup.seasons,
          episodesPerSeason: setup.episodesPerSeason,
          parts: setup.parts,
        } as never,
      });
      studioService.continuitySaveBible(created.projectId, bible.rawText);
      return { ok: true, projectId: created.projectId, bible };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorGenerateEntities, async (_event, raw: unknown) => {
    try {
      const input = raw as { projectId: string; setup: ProjectSetupInput; bible: StoryBibleDraft };
      const generated = await generateCastAndWorld(
        { setup: input.setup, bible: input.bible },
        { runLlm: directorLlmFor(input.setup.directorProvider, input.setup.directorModel) },
      );
      return { ok: true, generated };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorApproveEntities, async (_event, raw: unknown) => {
    try {
      const input = raw as { projectId: string; generated: GeneratedCastAndWorld };
      const result = await approveCastAndWorld(input.projectId, input.generated, {
        studioService,
        consistencyStore,
      });
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });



  handleIpc(CH.directorNovelise, async (_event, raw: unknown) => {
    try {
      const input = raw as NoveliseEpisodeInput;
      const res = await noveliseEpisodeChunked(input, {
        studioService,
        novelStore,
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      return { ok: true, ...res };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorTtsChunked, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        chapterId: string;
        voice?: string;
        resumeFrom?: ChunkedTtsProgress | null;
      };
      const voice = input.voice || settings.get().narration.storyteller.voice || 'en-US-AriaNeural';
      const provider = settings.get().narration.storyteller.provider || 'edge';
      const progress = await runChunkedTts(
        { chapterId: input.chapterId, voice, resumeFrom: input.resumeFrom },
        {
          novelStore,
          studioService,
          synthesizeChunk: async (text, v) => {
            const synth = await ai.audition({ provider, voice: v, speed: 1, text });
            if (!synth.ok || !synth.dataBase64) {
              throw new Error(synth.error ?? 'TTS chunk failed');
            }
            return { bytes: Buffer.from(synth.dataBase64, 'base64') };
          },
          joinAudio: async (inputs, output) => {
            const ffmpeg = await ffmpegToolchain.info().catch(() => null);
            if (!ffmpeg) throw new Error('Set up FFmpeg in Setup Center to join the narration.');
            const temporary = output + '.' + randomUUID() + '.wav';
            try {
              const filter = inputs.map((_, index) => `[${index}:a]aformat=sample_fmts=s16:sample_rates=24000:channel_layouts=mono[a${index}]`).join(';')
                + ';' + inputs.map((_, index) => `[a${index}]`).join('') + `concat=n=${inputs.length}:v=0:a=1[out]`;
              const result = await runTool(ffmpeg.path, ['-hide_banner', '-nostdin', '-v', 'error',
                ...inputs.flatMap((file) => ['-i', file]), '-filter_complex', filter, '-map', '[out]', temporary],
              { logName: 'director-narration' });
              if (result.code !== 0) throw new Error('FFmpeg could not join the narration chunks.');
              await fsp.rename(temporary, output);
            } finally {
              await fsp.rm(temporary, { force: true });
            }
          },
        },
      );
      return { ok: true, progress };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorChatEdit, async (_event, raw: unknown) => {
    try {
      const input = raw as NovelEditChatInput;
      const result = await proposeNovelEdit(input, {
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });



  const decodeDirectorImage = (bytes: Uint8Array) => nativeImage.createFromBuffer(Buffer.from(bytes)).getSize();
  const readDirectorAssets = (projectId: string) => generateConsistencyAssets({ projectId, inspectOnly: true }, {
    studioService, consistencyStore, decodeImage: decodeDirectorImage,
  });

  function directorBreakdownFile(projectId: string): string {
    const folder = studioService.state(projectId)?.folder?.folderPath;
    if (!folder) throw new Error('Open the Studio project folder first.');
    return path.join(folder, 'Images_and_Consistency', 'Scenes', 'director-keyframes.json');
  }

  async function readDirectorBreakdown(projectId: string): Promise<SceneBreakdown | undefined> {
    const file = directorBreakdownFile(projectId);
    const text = await fsp.readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    return text ? JSON.parse(text) as SceneBreakdown : undefined;
  }

  async function saveDirectorBreakdown(breakdown: SceneBreakdown): Promise<void> {
    const file = directorBreakdownFile(breakdown.projectId);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await fsp.writeFile(temporary, JSON.stringify(breakdown, null, 2), 'utf8');
      await fsp.rename(temporary, file);
    } finally {
      await fsp.rm(temporary, { force: true });
    }
  }

  function directorFramesReady(projectId: string, breakdown: SceneBreakdown): boolean {
    return breakdown.projectId === projectId && breakdown.scenes.length > 0 &&
      breakdown.scenes.every((scene) => {
        const slots = new Set(scene.keyframePrompts.map((frame) => frame.slot));
        return slots.size === breakdown.sceneFrameMode && slots.has('start') && slots.has('end') &&
          scene.keyframePrompts.length === slots.size && scene.keyframePrompts.every((frame) =>
            directorMediaAvailable(frame.imageStatus) && inspectDirectorImage(readDirectorMedia(frame.imagePath), decodeDirectorImage)?.usable);
      });
  }

  // Part 4: Asset-First Rule (Consistency Sheets + Voices/ + Sync)
  handleIpc(CH.directorGenerateAssets, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        imageModel?: string;
        ttsProvider?: string;
        ttsVoice?: string;
        inspectOnly?: boolean;
      };
      if (input.inspectOnly) {
        const state = await readDirectorAssets(input.projectId);
        const saved = await readDirectorBreakdown(input.projectId);
        const breakdown = saved && (await renderSceneKeyframes({ projectId: input.projectId,
          breakdown: saved, part4Approved: state.approved, inspectOnly: true },
        { studioService, consistencyStore, decodeImage: decodeDirectorImage })).breakdown;
        return { ok: true, state, breakdown };
      }
      const imageReady = ai.usableOfferings('image').length > 0;
      const ttsProvider = input.ttsProvider || settings.get().narration.storyteller.provider || 'edge';
      const ttsVoice = input.ttsVoice || settings.get().narration.storyteller.voice || 'en-US-AriaNeural';

      const state = await generateConsistencyAssets(
        { ...input, ttsProvider, ttsVoice },
        {
        studioService,
        consistencyStore,
        decodeImage: decodeDirectorImage,
        generateImage: imageReady
          ? async (prompt) => {
              const out = await ai.router.run(
                { kind: 'image', prompt, count: 1, aspect: '1:1' },
                input.imageModel ? { preferModel: input.imageModel } : {},
              );
              const bytes = out.binary?.bytes ?? new Uint8Array();
              const mime = out.binary?.mime ?? 'image/png';
              return { bytes, mime };
            }
          : undefined,
        synthesizeVoice: async (text, voice) => {
          const synth = await ai.audition({ provider: ttsProvider, voice, speed: 1, text });
          if (!synth.ok || !synth.dataBase64) throw new Error(synth.error ?? 'Voice sample failed');
          return { bytes: Buffer.from(synth.dataBase64, 'base64'), mime: synth.mime };
        },
      });
      return { ok: true, state };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorApproveAssets, async (_event, raw: unknown) => {
    try {
      const input = raw as { projectId: string; state: Part4AssetsState };
      const res = approveAssetsAndSync(input.projectId, await readDirectorAssets(input.projectId),
        { consistencyStore, studioService, decodeImage: decodeDirectorImage });
      return { ok: true, ...res };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Part 5: Novel -> Screenplay + Chat Edits + Recreate Episode (loops to Part 3)
  handleIpc(CH.directorConvertScreenplay, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        chapterId: string;
        directorProvider?: string;
        directorModel?: string;
      };
      const screenplay = await convertNovelToScreenplay(input, {
        novelStore,
        studioService,
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      return { ok: true, screenplay };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorChatEditScreenplay, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        instruction: string;
        currentText: string;
        directorProvider?: string;
        directorModel?: string;
      };
      const result = await proposeScreenplayEdit(input, {
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });



  handleIpc(CH.directorRecreateEpisode, async (_event, raw: unknown) => {
    try {
      const input = raw as NoveliseEpisodeInput;
      const res = await recreateEpisodeFromPart3(input, {
        studioService,
        novelStore,
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      return { ok: true, ...res };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Part 6: Strict Schema-Backed Scene Breakdown + Keyframes + Approval Gate
  handleIpc(CH.directorBreakdownScenes, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        screenplayText: string;
        sceneFrameMode: 2 | 3;
        directorProvider?: string;
        directorModel?: string;
      };
      const breakdown = await buildSceneBreakdown(input, {
        cameraStore,
        consistencyStore,
        runLlm: directorLlmFor(input.directorProvider, input.directorModel),
      });
      const prior = await readDirectorBreakdown(input.projectId);
      if (prior) {
        for (const scene of breakdown.scenes) {
          const previous = prior.scenes.find((entry) => entry.sceneIndex === scene.sceneIndex);
          scene.keyframePrompts = scene.keyframePrompts.map((frame) => {
            const old = previous?.keyframePrompts.find((entry) => entry.slot === frame.slot && entry.prompt === frame.prompt);
            return old ?? frame;
          });
        }
      }
      await saveDirectorBreakdown(breakdown);
      return { ok: true, breakdown };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorRenderKeyframes, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        breakdown: SceneBreakdown;
        part4Approved: boolean;
        imageModel?: string;
      };
      const imageReady = ai.usableOfferings('image').length > 0;
      const res = await renderSceneKeyframes({ ...input, part4Approved: (await readDirectorAssets(input.projectId)).approved }, {
        studioService,
        consistencyStore,
        decodeImage: decodeDirectorImage,
        generateImage: imageReady
          ? async (prompt, references) => {
              const out = await ai.router.run(
                { kind: 'image', prompt, count: 1, aspect: '16:9', references },
                input.imageModel ? { preferModel: input.imageModel } : {},
              );
              return { bytes: out.binary?.bytes ?? new Uint8Array() };
            }
          : undefined,
      });
      await saveDirectorBreakdown(res.breakdown);
      return { ok: true, ...res };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.directorApproveBreakdown, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        breakdown: SceneBreakdown;
        part4Approved?: boolean;
      };
      const assets = await readDirectorAssets(input.projectId);
      const saved = await readDirectorBreakdown(input.projectId);
      if (!saved || !assets.approved || !directorFramesReady(input.projectId, saved)) {
        return { ok: false, error: 'Approve usable consistency assets and render every required keyframe before approval.' };
      }
      const framesReady = true;
      const approvedBreakdown: SceneBreakdown = { ...saved, approved: true };
      await saveDirectorBreakdown(approvedBreakdown);
      return {
        ok: true,
        breakdown: approvedBreakdown,
        canStartPart7: canStartPart7(assets.approved, framesReady),
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Prompt Compiler & Model Capability Adapter (Preflight + Submit)
  handleIpc(CH.compilerPreflight, (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        breakdown: SceneBreakdown;
        modelId: string;
        requestedDurationSec?: number;
        requestedResolution?: string;
        requestedAspect?: string;
        preferTwoPassOnConflict?: boolean;
      };
      const capPath = path.join(paths.appRoot, 'resources', 'video_model_capabilities.json');
      const registry = loadCapabilities(capPath);
      const entities = consistencyStore.list({ projectId: input.projectId });
      const preflights = compileBreakdownPreflights({
        projectId: input.projectId,
        breakdown: input.breakdown,
        entities,
        registry,
        modelId: input.modelId,
        requestedDurationSec: input.requestedDurationSec,
        requestedResolution: input.requestedResolution,
        requestedAspect: input.requestedAspect,
        preferTwoPassOnConflict: input.preferTwoPassOnConflict,
      });
      return { ok: true, preflights };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleIpc(CH.compilerSubmit, async (_event, raw: unknown) => {
    try {
      const input = raw as {
        projectId: string;
        breakdown: SceneBreakdown;
        modelId: string;
        failoverModels?: string[];
        requestedDurationSec?: number;
        requestedResolution?: string;
        requestedAspect?: string;
        preferTwoPassOnConflict?: boolean;
      };
      const capPath = path.join(paths.appRoot, 'resources', 'video_model_capabilities.json');
      const registry = loadCapabilities(capPath);
      const entities = consistencyStore.list({ projectId: input.projectId });
      const state = studioService.state(input.projectId);
      const outDir = state?.folder
        ? path.join(state.folder.folderPath, 'Video')
        : path.join(paths.projectsDir, 'compiled-video', input.projectId);
      const approved = await readDirectorBreakdown(input.projectId);
      if (!approved?.approved || !directorFramesReady(input.projectId, approved) ||
          !(await readDirectorAssets(input.projectId)).approved) {
        return { ok: false, error: 'Approve usable consistency assets and every required keyframe before starting production.' };
      }
      const stitchClips = await createDirectorStitcher();

      const result = await submitCompiledVideoJob({ ...input, breakdown: approved }, {
        entities,
        registry,
        outDir,
        stitchClips,
        executeClip: (req) => executeDirectorClip(input.projectId, req),
      });
      // Save compiled episode into Screening Room
      screeningStore.save({
        projectId: input.projectId,
        title: state?.title || `Episode (${input.modelId})`,
        modelId: input.modelId,
        stitchedVideoPath: result.finalStitchedPath,
        scenes: result.sceneResults.map((sr, i) => {
          const bdScene = input.breakdown.scenes[i];
          const takeId = `take-${result.jobId}-s${sr.sceneIndex}`;
          return {
            sceneIndex: sr.sceneIndex,
            title: bdScene?.title || `Scene ${sr.sceneIndex}`,
            prompt: String(sr.compiledRequest.prompt ?? ''),
            approved: false,
            activeTakeId: takeId,
            breakdownItem: bdScene,
            takes: [
              {
                takeId,
                takeNumber: 1,
                clipPath: sr.stitchedPath,
                lastFramePath: sr.lastFramePath,
                provider: sr.providerUsed,
                modelId: input.modelId,
                durationSec: Number(sr.compiledRequest.durationSec ?? 5),
                compiledRequest: sr.compiledRequest,
                createdAt: result.createdAt,
              },
            ],
          };
        }),
      });
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Screening Room & Reserved Editor Timeline JSON Contract
  handleIpc(CH.screeningList, (_event, projectId?: string) =>
    screeningStore.list(projectId ? String(projectId) : undefined),
  );
  handleIpc(CH.screeningGet, (_event, id: string) => screeningStore.get(String(id)));
  handleIpc(CH.screeningSave, (_event, raw: unknown) => {
    try {
      const episode = screeningStore.save(raw as Partial<ScreeningEpisode> & { projectId: string; title: string });
      return { ok: true, episode };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningApproveScene, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { episodeId: string; sceneIndex: number };
      const episode = screeningStore.approveScene(input.episodeId, Number(input.sceneIndex));
      return { ok: true, episode };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningRegenerateScene, async (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { episodeId: string; sceneIndex: number; modelId?: string };
      const ep = screeningStore.get(input.episodeId);
      if (!ep) return { ok: false, error: 'Episode not found.' };
      const targetScene = ep.scenes.find((s) => s.sceneIndex === Number(input.sceneIndex));
      if (!targetScene) return { ok: false, error: 'Scene not found.' };

      const capPath = path.join(paths.appRoot, 'resources', 'video_model_capabilities.json');
      const registry = loadCapabilities(capPath);
      const entities = consistencyStore.list({ projectId: ep.projectId });
      const state = studioService.state(ep.projectId);
      const outDir = state?.folder
        ? path.join(state.folder.folderPath, 'Video', `regen_s${targetScene.sceneIndex}_${Date.now()}`)
        : path.join(paths.projectsDir, 'compiled-video', ep.projectId, `regen_${Date.now()}`);

      const modelId = input.modelId || ep.modelId || 'gemini-omni-1.2-flash';
      const singleSceneBreakdown = {
        projectId: ep.projectId,
        sceneFrameMode: (targetScene.breakdownItem?.keyframePrompts.length === 3 ? 3 : 2) as 2 | 3,
        scenes: [
          targetScene.breakdownItem ?? {
            sceneIndex: targetScene.sceneIndex,
            title: targetScene.title,
            dialogue: [],
            cameraPresetId: 'cam-1',
            cameraAngle: 'Medium',
            cameraMovement: 'push-in',
            characterBehavior: targetScene.prompt,
            place: 'Scene location',
            lightingAndShadows: 'Natural',
            weather: 'Clear',
            backgroundActivity: 'Subtle motion',
            keyframePrompts: [
              { slot: 'start' as const, prompt: targetScene.prompt, imagePath: null },
              { slot: 'end' as const, prompt: targetScene.prompt, imagePath: null },
            ],
          },
        ],
        approved: true,
        provider: 'compiler',
        model: modelId,
      };

      const stitchClips = await createDirectorStitcher();
      const res = await submitCompiledVideoJob(
        { projectId: ep.projectId, breakdown: singleSceneBreakdown, modelId },
        {
          entities,
          registry,
          outDir,
          stitchClips,
          executeClip: (req) => executeDirectorClip(ep.projectId, req),
        },
      );

      const sr = res.sceneResults[0]!;
      const updated = screeningStore.addTakeAndActivate(ep.id, targetScene.sceneIndex, {
        takeId: `take-${res.jobId}`,
        clipPath: sr.stitchedPath,
        lastFramePath: sr.lastFramePath,
        provider: sr.providerUsed,
        modelId,
        durationSec: Number(sr.compiledRequest.durationSec ?? 5),
        compiledRequest: sr.compiledRequest,
        createdAt: res.createdAt,
      });
      return { ok: true, ...updated };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningSelectTake, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { episodeId: string; sceneIndex: number; takeId: string };
      const episode = screeningStore.selectTake(input.episodeId, Number(input.sceneIndex), input.takeId);
      return { ok: true, episode };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningApproveEpisode, (_event, episodeId: string) => {
    try {
      const episode = screeningStore.approveEpisode(String(episodeId));
      return { ok: true, episode };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningExport, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { episodeId: string; format: ScreeningExportFormat };
      const ep = screeningStore.get(input.episodeId);
      if (!ep) return { ok: false, error: 'Episode not found.' };
      const outDir = path.join(paths.projectsDir, 'screening-exports');
      const result = exportScreeningEpisode(ep, input.format, outDir);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningExportTimeline, (_event, episodeId: string) => {
    try {
      const ep = screeningStore.get(String(episodeId));
      if (!ep) return { ok: false, error: 'Episode not found.' };
      const timeline = buildTimelineFromEpisode(ep);
      return { ok: true, json: exportTimelineJson(timeline, ep.id) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleIpc(CH.screeningImportTimeline, (_event, raw: unknown) => {
    try {
      const input = (raw ?? {}) as { episodeId: string; json: string };
      const ep = screeningStore.get(input.episodeId);
      if (!ep) return { ok: false, error: 'Episode not found.' };
      const timeline = importTimelineJson(input.json);
      const episode = screeningStore.save({ ...ep, timeline });
      return { ok: true, episode };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Local Model Folder Scanner & Header-Based Classifier
  const runExternalFolderScan = async (folder?: string | null): Promise<FolderScanResult | null> => {
    const target = folder || externalScanFolder || paths.modelsDir;
    if (!target) return null;
    externalScanFolder = target;
    const allowlistPath = path.join(paths.appRoot, 'resources', 'model_architecture_allowlist.json');
    const allowlist = loadArchitectureAllowlist(allowlistPath);
    const snap = modelManager.snapshot();
    const res = await scanModelFolder(target, {
      allowlist,
      catalogItems: snap.catalog.items,
      confirmedIds: confirmedScanIds,
    });
    lastScanResult = res;
    if (scanWatcher) {
      try {
        scanWatcher.close();
      } catch {
        /* ignore */
      }
      scanWatcher = null;
    }
    try {
      scanWatcher = watch(target, { recursive: false }, () => {
        void runExternalFolderScan(target);
      });
    } catch {
      /* watch optional */
    }
    return res;
  };

  handleIpc(CH.modelsScanFolder, async (_event, folder?: string) => runExternalFolderScan(folder));
  handleIpc(CH.modelsChooseScanFolder, async () => {
    if (!mainWindow) return { canceled: true };
    const picked = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    const selected = picked.filePaths[0]!;
    pathPolicy.addRoot(selected);
    const result = await runExternalFolderScan(selected);
    return { canceled: false, path: selected, result };
  });
  handleIpc(CH.modelsConfirmScanned, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as { entryId: string; confirmed: boolean };
    if (input.confirmed) confirmedScanIds.add(input.entryId);
    else confirmedScanIds.delete(input.entryId);
    return runExternalFolderScan(externalScanFolder);
  });
  handleIpc(CH.modelsGetScanned, () => lastScanResult);

  // Execution Tiers (Tier 1 Vulkan -> Tier 2 CPU -> Tier 3 Cloud) & Hardware Probe
  let cachedVulkanProbe: VulkanProbeInfo | null = null;
  const getVulkanProbe = async (): Promise<VulkanProbeInfo> => {
    if (cachedVulkanProbe) return cachedVulkanProbe;
    cachedVulkanProbe = await probeVulkanHardware({
      exec: (cmd, args) =>
        new Promise((resolve) => {
          const child = spawn(cmd, args, { windowsHide: true });
          let stdout = '';
          child.stdout?.on('data', (chunk: Buffer) => {
            stdout += chunk.toString('utf8');
          });
          child.on('error', () => resolve({ ok: false, stdout: '' }));
          child.on('close', (code) => resolve({ ok: code === 0, stdout }));
        }),
    });
    return cachedVulkanProbe;
  };

  handleIpc(CH.tiersProbe, async () => getVulkanProbe());
  handleIpc(CH.tiersBenchmark, async (_event, engine: 'llama.cpp' | 'stable-diffusion.cpp') => {
    const probe = await getVulkanProbe();
    return runEngineBenchmark(engine, probe);
  });
  handleIpc(CH.tiersRoute, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as FeasibilityInput & { override?: TierOverride };
    const probe = await getVulkanProbe();
    return routeExecutionTier(input, probe, {
      override: input.override ?? 'auto',
      cloudAvailable: ai.usableOfferings(input.kind).length > 0,
      quantization: input.quantization,
    });
  });

  // Internal Evaluation Page (10 scripts, auto checks, manual review, version regressions)
  handleIpc(CH.evalScripts, () => [...EVAL_SCRIPTS]);
  handleIpc(CH.evalListRuns, () => evalStore.listRuns());
  handleIpc(CH.evalRunSuite, (_event, raw?: unknown) => {
    const input = (raw ?? {}) as { appVersion?: string };
    return evalStore.runDefaultSuite(input.appVersion || app.getVersion());
  });
  handleIpc(CH.evalUpdateReview, (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      runId: string;
      entryId: string;
      status: 'pending' | 'pass' | 'fail';
      notes: string;
    };
    return evalStore.updateReview(input.runId, input.entryId, input.status, input.notes);
  });

  handleIpc(CH.complianceNotices, () => {
    const entries = collectNoticeEntries(paths.appRoot);
    return { entries, text: formatThirdPartyNotices(entries) };
  });

  handleIpc(CH.complianceExportAttribution, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as { items?: AttributionItem[]; outPath?: string };
    const items = Array.isArray(input.items) ? input.items : [];
    let outPath = typeof input.outPath === 'string' && input.outPath.trim() ? input.outPath.trim() : '';
    if (!outPath) {
      if (mainWindow) {
        const res = await dialog.showSaveDialog(mainWindow, {
          title: 'Export Attribution & Credits',
          defaultPath: path.join(paths.dataRoot, 'ATTRIBUTION.txt'),
          filters: [{ name: 'Text files', extensions: ['txt'] }],
        });
        if (!res.canceled && res.filePath) outPath = res.filePath;
      }
      if (!outPath) {
        outPath = path.join(paths.dataRoot, `ATTRIBUTION-${Date.now()}.txt`);
      }
    }
    return exportAttributionFile(items, outPath);
  });

  const usageCounters = new UsageCounterStore(
    path.join(paths.dataRoot, 'usage-counters.json'),
    () => Boolean(settings.get().usageTelemetryOptIn),
  );

  handleIpc(CH.betaCaptureScreenshot, async () => {
    if (!mainWindow) return { ok: false, error: 'Window not available.' };
    try {
      const image = await mainWindow.webContents.capturePage();
      return { ok: true, dataUrl: image.toDataURL() };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  handleIpc(CH.betaSubmitFeedback, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      message?: string;
      includeDiagnostics?: boolean;
      screenshotDataUrl?: string | null;
    };
    const message = String(input.message ?? '').trim();
    if (!message) return { ok: false, error: 'Feedback message cannot be empty.' };
    let diagnosticsZipPath: string | null = null;
    if (input.includeDiagnostics !== false) {
      const diag = await createErrorReport();
      if (diag.ok && diag.path) diagnosticsZipPath = diag.path;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const feedbackDir = path.join(paths.cacheDir, 'feedback', stamp);
    const saved = writeFeedbackBundle({
      feedbackDir,
      message,
      appVersion: app.getVersion(),
      screenshotDataUrl: input.screenshotDataUrl ?? null,
      diagnosticsZipPath,
    });
    return { ok: true, ...saved };
  });

  handleIpc(CH.betaUsageSnapshot, () => usageCounters.snapshot());
  handleIpc(CH.betaRecordUsage, (_event, raw: unknown) => {
    const input = (raw ?? {}) as { event?: 'build_started' | 'build_finished' | 'build_failed'; category?: string };
    if (!input.event) return usageCounters.snapshot();
    return usageCounters.record({ event: input.event, category: input.category });
  });
  handleIpc(CH.betaResetUsage, () => usageCounters.reset());

  handleIpc(CH.betaReleaseNotes, () => ({
    currentVersion: app.getVersion(),
    notes: RELEASE_NOTES,
    roadmapUrl: PUBLIC_ROADMAP_URL,
  }));

  handleIpc(CH.betaReportCapabilityMismatch, (_event, raw: unknown) => {
    const input = (raw ?? {}) as {
      modelId?: string;
      expectedCapability?: string;
      observedBehavior?: string;
      hardwareSummary?: string;
    };
    const issueText = formatCapabilityMismatchIssue({
      modelId: String(input.modelId ?? ''),
      expectedCapability: String(input.expectedCapability ?? ''),
      observedBehavior: String(input.observedBehavior ?? ''),
      hardwareSummary: input.hardwareSummary ?? `${hardwareReport.tier} / ${hardwareReport.ramGb}GB RAM`,
      appVersion: app.getVersion(),
    });
    clipboard.writeText(issueText);
    return { ok: true, issueText };
  });

  handleIpc(CH.betaReportBrokenLink, async (_event, raw: unknown) => {
    const input = (raw ?? {}) as { modelId?: string; url?: string; statusCode?: number; error?: string };
    const modelId = String(input.modelId ?? '');
    const url = String(input.url ?? '');
    if (modelId && url) {
      await modelManager.reportBrokenLink(modelId, url).catch(() => undefined);
    }
    const issueText = formatBrokenLinkIssue({
      modelId,
      url,
      statusCode: input.statusCode,
      error: input.error,
      appVersion: app.getVersion(),
    });
    clipboard.writeText(issueText);
    return { ok: true, issueText };
  });

  handleIpc(CH.betaExportQuickStartPdf, async () => {
    const buf = buildQuickStartPdfBuffer(app.getVersion());
    let outPath = path.join(paths.dataRoot, 'Lowend-AI-Quick-Start.pdf');
    if (mainWindow) {
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Save Quick-Start Guide (PDF)',
        defaultPath: outPath,
        filters: [{ name: 'PDF files', extensions: ['pdf'] }],
      });
      if (res.canceled) return { ok: false, error: 'Canceled.' };
      if (res.filePath) outPath = res.filePath;
    }
    await fsp.mkdir(path.dirname(outPath), { recursive: true });
    await fsp.writeFile(outPath, buf);
    return { ok: true, path: outPath, bytes: buf.byteLength };
  });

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

  const clipGroupFor = (input: VisualControlsShape, sceneIdx: number) => {
    if (!Number.isSafeInteger(sceneIdx) || sceneIdx < 0) return null;
    const scene = input.scenes?.find((entry) => entry.idx === sceneIdx);
    if (!scene) return null;
    const single = planVisuals([scene], input.settings).groups[0];
    return single ? { ...single, index: sceneClipSlot(sceneIdx) } : null;
  };

  const readVideoReference = async (file: string): Promise<ImageReference> => {
    const stat = await fsp.stat(file);
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) {
      throw new Error('Each reference must be an image file under 20 MB.');
    }
    let image = nativeImage.createFromPath(file);
    if (image.isEmpty()) throw new Error(`Could not read reference image ${path.basename(file)}.`);
    const { width, height } = image.getSize();
    if (Math.max(width, height) > 1600) {
      image = image.resize(width >= height ? { width: 1600 } : { height: 1600 });
    }
    return { bytes: image.toJPEG(88), mime: 'image/jpeg' };
  };

  const clipBytes = async (result: Awaited<ReturnType<typeof ai.router.run>>): Promise<Uint8Array> => {
    if (result.binary?.bytes.byteLength) return result.binary.bytes;
    if (result.provider === 'fal' && result.asset.uri) {
      const uri = new URL(result.asset.uri);
      if (uri.protocol === 'https:' && !uri.username && !uri.password && !uri.port &&
          (uri.hostname === 'fal.media' || uri.hostname.endsWith('.fal.media'))) {
        const response = await fetch(uri, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
        if (response.ok) return new Uint8Array(await response.arrayBuffer());
      }
    }
    throw new Error('The video provider did not return a downloadable clip.');
  };

  const executeDirectorClip = async (projectId: string, input: VideoExecutionRequest) => {
    const model = ai.router.usableOfferings('video').find((entry) => entry.model === input.modelId);
    if (!model) throw new Error(`Connect or configure ${input.modelId} to generate the Director shot.`);
    const useFrames = input.compiledRequest.frameMode !== 'references_only' || input.referenceImages.length === 0;
    const firstPath = useFrames ? (input.framePaths[0] || input.previousLastFramePath) : null;
    const lastPath = useFrames && firstPath && input.framePaths.length > 1 ? input.framePaths.at(-1) : null;
    const frameCount = Number(Boolean(firstPath)) + Number(Boolean(lastPath));
    if ((frameCount && !model.capabilities.videoFrameInterpolation) ||
        frameCount + input.referenceImages.length > (model.capabilities.videoReferenceImages ?? 0)) {
      throw new Error(`${model.label} cannot accept the references and keyframes selected for this shot.`);
    }
    const readAllowed = (file: string) => readVideoReference(
      pathPolicy.assertAllowed(file, { kind: 'file', label: 'shot reference' }),
    );
    const references = await Promise.all(input.referenceImages.map((reference) => readAllowed(reference.path)));
    const shiftTag = (_match: string, number: string) => `[Image ${Number(number) + frameCount}]`;
    const prompt = input.prompt.replace(/\[Image (\d+)\]/g, shiftTag);
    const result = await ai.router.run({
      kind: 'video', prompt, seconds: input.durationSec, aspect: input.aspect,
      firstFrame: firstPath ? await readAllowed(firstPath) : undefined,
      lastFrame: lastPath ? await readAllowed(lastPath) : undefined,
      references,
    }, { projectId, action: 'director-clip', onlyOfferingId: model.id, maxAttempts: 1 });
    return { clipBytes: await clipBytes(result) };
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

  const importFile = async (input: VisualControlsShape & { groupIndex: number; sceneIdx?: number }, kind: 'image' | 'clip') => {
    const group = kind === 'clip' && input.sceneIdx !== undefined
      ? clipGroupFor(input, input.sceneIdx) : groupFor(input, input.groupIndex);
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
      const result = await importFile(raw as VisualControlsShape & { groupIndex: number; sceneIdx?: number }, 'clip');
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    }),
  );

  handleIpc(CH.visualsGenerateClip, (_event, raw: unknown) =>
    paid('generate scene clip', async () => {
      const input = raw as SceneClipInput;
      const group = clipGroupFor(input, input.sceneIdx);
      if (!group) throw new Error('Select a storyboard scene first.');
      const models = ai.router.cloudOfferings('video');
      if (!models.length) {
        throw new Error('No connected video model is available. Connect a video provider in Cloud accounts or import a clip.');
      }
      const stillPlan = planVisuals(input.scenes, input.settings);
      const existing = visualStore.get(input.projectId, stillPlan.sceneMap[input.sceneIdx]?.group ?? 0);
      const firstFramePath = !input.pickReferences && existing && /\.(png|jpe?g|webp)$/i.test(existing.path)
        ? existing.path : undefined;
      let paths = referencesForGroup(input, group);
      if (input.pickReferences) {
        const options: Electron.OpenDialogOptions = {
          title: 'Choose up to six reference images to send to the video provider',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        };
        const picked = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
        if (picked.canceled) throw new ProviderError({ code: 'canceled', provider: 'video', message: 'No reference images selected.' });
        paths = picked.filePaths.map((file) => ({ path: file, label: path.parse(file).name, mime: '' }));
      }
      const imageCount = paths.length + Number(Boolean(firstFramePath));
      const compatible = models.filter((model) =>
        imageCount <= (model.capabilities.videoReferenceImages ?? 0) &&
        (!firstFramePath || model.capabilities.videoFrameInterpolation),
      );
      const preferred = ai.catalogView().modelRouting?.video.selected;
      const model = compatible.find((entry) => entry.id === preferred) ?? compatible[0];
      if (!model) {
        throw new Error(`The connected video models cannot use these ${imageCount} reference images in one shot. Choose fewer references or connect a compatible model.`);
      }
      const references = await Promise.all(paths.map((ref) => readVideoReference(ref.path)));
      const firstFrame = firstFramePath ? await readVideoReference(firstFramePath) : undefined;
      const labels = paths.map((ref, index) => `Image ${index + (firstFrame ? 2 : 1)} is ${ref.label}.`).join(' ');
      const scene = input.scenes.find((entry) => entry.idx === input.sceneIdx)!;
      const request: VideoRequest = {
        kind: 'video',
        prompt: [
          scene.imgPrompt || scene.narration || scene.chapter,
          labels,
          'Make one continuous shot with movement inside the scene. Avoid simulating action by only zooming a still.',
        ].filter(Boolean).join('\n'),
        seconds: Math.max(3, Math.min(model.capabilities.maxSeconds ?? 15, Math.round(Number(input.seconds) || 6))),
        aspect: input.settings.aspect,
        references,
        firstFrame,
      };
      const result = await ai.router.run(request, {
        projectId: input.projectId, action: 'scene-clip', onlyOfferingId: model.id, maxAttempts: 1,
      });
      return saveUploadedAsset(visualDeps, {
        projectId: input.projectId, group, bytes: await clipBytes(result), mime: 'video/mp4',
        fileName: 'scene-clip.mp4', generated: { provider: result.provider, model: result.model },
      });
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
      sceneInputs?: VisualSceneInput[];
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
    const planScenes = Array.isArray(input.sceneInputs)
      ? input.sceneInputs.slice(0, coverCount)
      : parsed.scenes.length > 0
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
    const projectId = typeof input.projectId === 'string' ? input.projectId : '';
    const sceneHasClip = (idx: number) => {
      const asset = visualStore.get(projectId, sceneClipSlot(idx));
      return Boolean(asset && existsSync(asset.path));
    };
    const suppliedGroups = plan.groups.filter((group) => {
      const asset = uploadedPictureForGroup(visualStore, projectId, group);
      return (asset !== null && existsSync(asset.path)) || group.scenes.every(({ idx }) => sceneHasClip(idx));
    });
    const picturesReady = plan.groups.reduce((count, group) =>
      count + (suppliedGroups.includes(group) ? group.scenes.length : group.scenes.filter(({ idx }) => sceneHasClip(idx)).length), 0);
    const dimensions = renderDimensions(current.render.aspect, current.render.resolution);

    const narration = current.narration;
    const voiceProvider = narration.storyteller.provider;
    const autoVoice = voiceProvider === 'edge' && narration.storyteller.voice === 'en-US-AriaNeural';
    const voiceRoute = ai.router.estimate({ kind: 'tts', text: 'Preview voice' }, autoVoice ? {} : { preferProvider: voiceProvider });
    const localVoice = voiceProvider === 'edge' || voiceProvider === 'kokoro';
    const voiceReady = localVoice || secrets.has(voiceProvider) || ai.usableOfferings('tts').length > 0;
    const voiceDetail = autoVoice && voiceRoute.offering?.provider !== 'edge' && voiceRoute.offering
      ? `${voiceRoute.offering.label} · automatic`
      : localVoice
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
      preferProvider: autoVoice ? undefined : voiceProvider,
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
      pictureCount: plan.pictureCount - suppliedGroups.length,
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
      sceneCount: coverCount,
      picturesReady,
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
      visualRevision: visualStore.list(projectId).map((asset) => [asset.groupIndex, asset.promptHash, asset.path]),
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
    const { plan, library: initialLibrary } = await planFromLibrary(
      {
        projectId: String(input.projectId ?? 'default'),
        settings: (input.settings ?? {}) as never,
        scenes,
        overrides: input.overrides as never,
      },
      deps,
    );
    let library = initialLibrary;
    const musicTargets = plan.settings.source === 'cloud' ? plan.chapters : [];
    const effectTargets = plan.settings.sfxSource === 'cloud' ? plan.sfx : [];
    if (input.generateAudio === true) {
      const generated = new Map<string, string>();
      const root = path.join(paths.libraryDir, 'audio');
      for (const row of [...musicTargets, ...effectTargets]) {
        const placeholder = row.trackId;
        if (!placeholder) continue;
        if (!generated.has(placeholder)) {
          const kind = 'mood' in row ? 'music' : 'sfx';
          if (ai.router.cloudOfferings(kind).length === 0) {
            plan.warnings.push(`Connect a provider for ${kind === 'music' ? 'music' : 'sound effects'} in Cloud accounts.`);
            break;
          }
          const result = await paid(`generate ${kind}`, async () => {
            const response = await ai.router.run(kind === 'music' && 'mood' in row
              ? { kind, prompt: `A ${row.mood} instrumental background score, no vocals.`, seconds: 30 }
              : { kind: 'sfx', prompt: row.title, count: 1 },
            { projectId: plan.projectId, action: `music-panel-${kind}` });
            const audio = response.audio ?? response.binary;
            if (!audio?.bytes.length) throw new Error('The model returned no audio.');
            const extension = audio.mime.includes('wav') ? 'wav' : 'mp3';
            const imported = planImport({ path: `${row.title} ${randomUUID()}.${extension}`, kind, sizeBytes: audio.bytes.length });
            if (!imported.ok) throw new Error(imported.error);
            const file = path.join(root, imported.plan.relative);
            await fsp.mkdir(path.dirname(file), { recursive: true });
            await fsp.writeFile(file, audio.bytes);
            return imported.plan.id;
          });
          if (!result.ok) {
            plan.warnings.push(result.error.message);
            break;
          }
          generated.set(placeholder, result.value);
        }
        row.trackId = generated.get(placeholder) ?? placeholder;
      }
      library = await loadLibrary(deps);
    }
    const totalSec = (scenes as { durationSec: number }[]).reduce(
      (sum, scene) => sum + Math.max(0, scene.durationSec),
      0,
    );
    const estimate = estimateMusic({
      plan,
      videoSec: totalSec,
      estimateMusic: () => {
        const { offering, estimate } = ai.router.estimate({ kind: 'music', prompt: '', seconds: 30 });
        return offering && estimate ? { ...estimate, amount: estimate.amount * new Set(musicTargets.map((chapter) => chapter.trackId)).size, provider: offering.provider, model: offering.model } : null;
      },
      estimateSfx: () => {
        const { offering, estimate } = ai.router.estimate({ kind: 'sfx', prompt: '', count: 1 });
        return offering && estimate ? { ...estimate, amount: estimate.amount * new Set(effectTargets.map((effect) => effect.trackId)).size, provider: offering.provider, model: offering.model } : null;
      },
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
    const input = (raw ?? {}) as Partial<Parameters<import('../src/shared/music').MusicApi['previewMix']>[0]>;
    const projectId = String(input.projectId ?? '');
    const seconds = Math.max(1, Math.min(120, Number(input.seconds) || 30));
    let plan = input.plan?.projectId === projectId && input.plan.version === 1 ? input.plan
      : projectId ? musicStore.get(projectId) : null;
    if (!plan) return { ok: false, audioDataUrl: null, durationSec: 0, error: 'Save a music plan first.' };
    const chapter = input.chapterIndex !== undefined ? plan.chapters[input.chapterIndex] : undefined;
    const chapterScenes = chapter ? new Set(chapter.scenes) : null;
    if (chapter && chapterScenes) plan = { ...plan, chapters: [chapter], sfx: plan.sfx.filter((row) => chapterScenes.has(row.sceneIdx)) };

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
    const supplied = input.scenes?.filter((scene) => !chapterScenes || chapterScenes.has(scene.idx));
    const scenes =
      supplied?.length ? supplied.map((scene) => ({
        idx: scene.idx,
        durationSec: Math.max(0.6, measured.find((audio) => audio.sceneIdx === scene.idx)?.durationSec ?? scene.durationSec),
      })) : measured.length > 0
        ? measured.map((info) => ({ idx: info.sceneIdx, durationSec: Math.max(0.6, info.durationSec) }))
        : [{ idx: 0, durationSec: seconds }];
    const total = Math.max(seconds, scenes.reduce((sum, scene) => sum + scene.durationSec, 0));
    const placed = placeMusic(cues, scenes, total);

    let ffmpeg: string;
    try {
      ffmpeg = (await ffmpegToolchain.info()).path;
    } catch {
      return {
        ok: false,
        audioDataUrl: null,
        durationSec: 0,
        error: 'FFmpeg is unavailable. Open Setup Center and set up FFmpeg to play the mix preview.',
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
    const configured = settings.get().render?.ffmpegPath;
    if (configured) {
      ffmpegPath = pathPolicy.assertAllowed(configured, {
        label: 'FFmpeg executable',
        kind: 'file',
      });
    } else if (!process.env.LOWEND_FFMPEG) {
      ffmpegPath = installedFfmpegPath() ?? '';
    }
  } catch (error) {
    logger.warn(`worker config path rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
  workerHost?.send({
    type: 'config',
    outDir,
    catalog: ai.catalog,
    modelRouting: settings.get().modelRouting,
    ffmpegPath,
  });
}

function installedFfmpegPath(): string | null {
  const root = modelManager?.folderFor('ffmpeg');
  if (!root) return null;
  const directory = modelTargetDir(root, 'tools', { extractTo: 'tools/ffmpeg' });
  const binary = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  try {
    const candidates = [path.join(directory, binary), path.join(directory, 'bin', binary)];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith('ffmpeg-')) {
        candidates.push(path.join(directory, entry.name, 'bin', binary));
      }
    }
    for (const candidate of candidates) {
      if (existsSync(candidate)) return pathPolicy.assertAllowed(candidate, { kind: 'file', allowMissing: false });
    }
  } catch {
    // FFmpeg may be uninstalled or still extracting.
  }
  return null;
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
  explicitPath: () => settings?.get().render?.ffmpegPath || process.env.LOWEND_FFMPEG || installedFfmpegPath(),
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

/** Assemble standalone MP4 files with FFmpeg so the output has one valid container. */
async function createDirectorStitcher(): Promise<(clips: string[], output: string) => Promise<void>> {
  const ffmpeg = await ffmpegToolchain.info();
  return async (clips, output) => {
    if (clips.length === 0) throw new Error('There are no video clips to assemble.');
    if (clips.length === 1) {
      await fsp.copyFile(clips[0], output);
      return;
    }
    const folder = path.dirname(output);
    const names = clips.map((clip) => {
      const name = path.basename(clip);
      if (path.dirname(clip) !== folder || !/^[a-z0-9_-]+\.mp4$/i.test(name)) {
        throw new Error('Cannot assemble clips outside the video job folder.');
      }
      return `file '${name}'`;
    });
    const listFile = `${output}.ffconcat`;
    await fsp.writeFile(listFile, ['ffconcat version 1.0', ...names, ''].join('\n'));
    try {
      const result = await runTool(ffmpeg.path, [
        '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '1',
        '-i', path.basename(listFile), '-c', 'copy', '-movflags', '+faststart', path.basename(output),
      ], { cwd: folder, logName: 'director-stitch' });
      if (result.code !== 0) throw new Error(`Could not assemble video clips: ${result.stderr.trim().slice(-1000)}`);
    } finally {
      await fsp.rm(listFile, { force: true });
    }
  };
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
    if (userDataOverride) return path.join(userData, 'Videos');
    try {
      return app.getPath('videos');
    } catch {
      return app.getPath('documents');
    }
  })();
  const defaultOutputDir = path.join(videosDir, 'Lowend AI');
  paths = resolveAppPaths({
    appRoot,
    defaultRoot: localDefaultRoot(),
    bootstrapDir: userData,
    portableFlagPath: portableFlagFor(appRoot),
    envRoot: process.env.LOWEND_DATA_DIR,
    defaultOutputDir,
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

  settings = new SettingsStore(paths.configPath, defaultOutputDir);
  settings.load();
  if (settings.get().outputDir === defaultOutputDir) {
    try {
      await fsp.mkdir(defaultOutputDir, { recursive: true });
    } catch (error) {
      logger.warn(`Could not create the default output folder: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // The media route serves output assets and video clips from saved projects.
  protocol.handle(MEDIA_SCHEME, async (request) => {
    try {
      const target = new URL(request.url).searchParams.get('path') ?? '';
      const root = path.resolve(settings.get().outputDir);
      const resolved = path.resolve(target);
      if (!target || !path.isAbsolute(target)) return new Response('Forbidden', { status: 403 });
      const roots = /\.(mp4|mov|webm|mkv|m4v)$/i.test(resolved) ? [root, paths.projectsDir] : [root];
      const mediaPath = new PathPolicy(roots).assertAllowed(target, { kind: 'file', allowMissing: false });
      if (roots.length > 1 && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(mediaPath)) {
        return new Response('Forbidden', { status: 403 });
      }
      return await net.fetch(pathToFileURL(mediaPath).toString());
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
    modelRouting: () => settings.get().modelRouting ?? {},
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
  for (const { id } of PROVIDERS) {
    if (secrets.has(id)) ai.setModelDetection(id, modelStore.get(id));
  }
  entityStore = new EntityStore(readDb);
  renderStore = new RenderStore(readDb);
  renderStats = new RenderStatsStore(readDb);
  studioService = new StudioService({
    store: new StudioStore(readDb),
    projectsRoot: paths.projectsDir,
    user: os.userInfo().username || 'this-user',
    log: (message) => logger.info(message),
  });
  consistencyStore = new ConsistencyStore(readDb);
  cameraStore = new CameraPresetStore(readDb);
  novelStore = new NovelStore(readDb);
  screeningStore = new ScreeningStore(readDb);
  evalStore = new EvalStore(readDb);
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
    exists: existsSync,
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
        if (entry.id === 'ffmpeg') {
          ffmpegToolchain.reset();
          pushWorkerConfig();
        }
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
  for (const { id } of PROVIDERS) {
    if (secrets.has(id) && ai.catalog.providers[id]?.modelsPath && (id === 'gemini' || !modelStore.get(id)?.ok)) {
      void discoverAccountModels(id).catch(() => logger.warn(`Could not refresh models for ${id}`));
    }
  }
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
  .then(async () => {
    await bootstrap();
    const rollbackFile = path.join(app.getPath('userData'), 'release-rollback.json');
    markBootHealthy(rollbackFile, app.getVersion());
    void loadCatalogWithRemoteUpdate({
      bundledModelsPath: path.join(app.getAppPath(), 'resources', 'model_catalog_v2.json'),
      cachePath: path.join(app.getPath('userData'), 'remote-catalog-cache.json'),
      remoteUrl: process.env.LOWEND_REMOTE_CATALOG_URL,
      publicKeyPem: process.env.LOWEND_RELEASE_PUBLIC_KEY ?? '',
      currentAppVersion: app.getVersion(),
    }).catch(() => undefined);
  })
  .catch((err: unknown) => {
    try {
      recordBootFailure(path.join(app.getPath('userData'), 'release-rollback.json'), app.getVersion());
    } catch {
      /* best effort */
    }
    const message = redactSecrets(err instanceof Error ? (err.stack ?? err.message) : String(err));
    console.error(message);
    dialog.showErrorBox('Lowend AI Video could not start', message);
    app.quit();
  });
