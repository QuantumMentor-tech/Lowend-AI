// Sandboxed preload. Exposes a narrow, typed API on window.lowend; no Node
// primitives, no secrets and no database access reach the renderer.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { BRIDGE_NAME } from '../src/shared/api-name';
import { CH } from '../src/shared/channels';
import type {
  AiResult,
  AppSettings,
  JobEvent,
  JobInfo,
  JobStartInput,
  JobStartResult,
  JobsSnapshot,
  KeyTestResult,
  LowendApi,
  ProviderInfo,
  SecretMeta,
  SettingsState,
} from '../src/shared/types';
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
  SceneAudioInfo,
  ScriptWriterInput,
  WriteScriptResult,
} from '../src/shared/providers';
import type { VisualAssetInfo, VisualControls, VisualsSnapshot } from '../src/shared/visuals';

const api: LowendApi = {
  info: () => ipcRenderer.invoke(CH.appInfo) as Promise<SettingsState>,
  settings: {
    get: () => ipcRenderer.invoke(CH.settingsGet) as Promise<SettingsState>,
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(CH.settingsUpdate, patch) as Promise<SettingsState>,
    chooseOutputDir: () =>
      ipcRenderer.invoke(CH.settingsChooseOutputDir) as Promise<{ canceled: boolean; outputDir?: string }>,
    openOutputDir: () => ipcRenderer.invoke(CH.settingsOpenOutputDir) as Promise<{ ok: boolean }>,
    onChange: (listener: (state: SettingsState) => void) => {
      const handler = (_event: IpcRendererEvent, state: SettingsState) => listener(state);
      ipcRenderer.on(CH.settingsChanged, handler);
      return () => ipcRenderer.removeListener(CH.settingsChanged, handler);
    },
  },
  keys: {
    providers: () => ipcRenderer.invoke(CH.keysProviders) as Promise<ProviderInfo[]>,
    list: () => ipcRenderer.invoke(CH.keysList) as Promise<SecretMeta[]>,
    set: (provider: string, key: string) =>
      ipcRenderer.invoke(CH.keysSet, { provider, key }) as Promise<{
        ok: boolean;
        error?: 'encryption-unavailable' | 'invalid-key';
      }>,
    clear: (provider: string) => ipcRenderer.invoke(CH.keysClear, provider) as Promise<{ ok: boolean }>,
    test: (provider: string) => ipcRenderer.invoke(CH.keysTest, provider) as Promise<KeyTestResult>,
  },
  jobs: {
    start: (input: JobStartInput) => ipcRenderer.invoke(CH.jobsStart, input) as Promise<JobStartResult>,
    pause: (jobId: string) => ipcRenderer.invoke(CH.jobsPause, jobId) as Promise<{ ok: boolean }>,
    resume: (jobId: string) => ipcRenderer.invoke(CH.jobsResume, jobId) as Promise<{ ok: boolean }>,
    cancel: (jobId: string) => ipcRenderer.invoke(CH.jobsCancel, jobId) as Promise<{ ok: boolean }>,
    list: () => ipcRenderer.invoke(CH.jobsList) as Promise<JobsSnapshot>,
    get: (jobId: string) => ipcRenderer.invoke(CH.jobsGet, jobId) as Promise<JobInfo | null>,
    onEvent: (listener: (event: JobEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: JobEvent) => listener(payload);
      ipcRenderer.on(CH.jobsEvent, handler);
      return () => ipcRenderer.removeListener(CH.jobsEvent, handler);
    },
  },
  ai: {
    estimate: (action: AiAction, input: unknown) =>
      ipcRenderer.invoke(CH.aiEstimate, { action, input }) as Promise<AiEstimate>,
    writeScript: (input: ScriptWriterInput) =>
      ipcRenderer.invoke(CH.aiWriteScript, input) as Promise<AiResult<WriteScriptResult>>,
    hookDoctor: (input: HookDoctorInput) =>
      ipcRenderer.invoke(CH.aiHookDoctor, input) as Promise<AiResult<HookDoctorResult>>,
    improveScript: (input: ImproveScriptInput) =>
      ipcRenderer.invoke(CH.aiImproveScript, input) as Promise<AiResult<ImproveScriptResult>>,
    catalog: () => ipcRenderer.invoke(CH.aiCatalog) as Promise<CatalogView>,
  },
  costs: {
    ledger: (limit?: number) => ipcRenderer.invoke(CH.costsLedger, limit) as Promise<LedgerSnapshot>,
  },
  visuals: {
    plan: (input: VisualControls) => ipcRenderer.invoke(CH.visualsPlan, input) as Promise<VisualsSnapshot>,
    fill: (input: VisualControls) =>
      ipcRenderer.invoke(CH.visualsFill, input) as Promise<{ ok: boolean; jobId?: string; error?: string }>,
    assets: (projectId: string) => ipcRenderer.invoke(CH.visualsAssets, projectId) as Promise<VisualAssetInfo[]>,
    regenerate: (input: VisualControls & { groupIndex: number }) =>
      ipcRenderer.invoke(CH.visualsRegenerate, input) as Promise<AiResult<VisualAssetInfo>>,
    swap: (input: VisualControls & { groupIndex: number; source: 'stock' | 'ai' }) =>
      ipcRenderer.invoke(CH.visualsSwap, input) as Promise<AiResult<VisualAssetInfo>>,
    upload: (input: VisualControls & { groupIndex: number }) =>
      ipcRenderer.invoke(CH.visualsUpload, input) as Promise<AiResult<VisualAssetInfo>>,
    importClip: (input: VisualControls & { groupIndex: number }) =>
      ipcRenderer.invoke(CH.visualsImportClip, input) as Promise<AiResult<VisualAssetInfo>>,
    openAsset: (assetPath: string) => ipcRenderer.invoke(CH.visualsOpenAsset, assetPath) as Promise<{ ok: boolean }>,
  },
  narration: {
    audition: (input: { provider: string; voice: string; speed: number; text?: string }) =>
      ipcRenderer.invoke(CH.narrationAudition, input) as Promise<AuditionResult>,
    render: (input: NarrationRenderInput) =>
      ipcRenderer.invoke(CH.narrationRender, input) as Promise<{ ok: boolean; jobId?: string; error?: string }>,
    scenes: (projectId: string) => ipcRenderer.invoke(CH.narrationScenes, projectId) as Promise<SceneAudioInfo[]>,
    exportCaptions: (input: { projectId: string; scenes: SceneAudioInfo[] }) =>
      ipcRenderer.invoke(CH.narrationExportCaptions, input) as Promise<{
        ok: boolean;
        jobId?: string;
        error?: string;
      }>,
    captions: (projectId: string) => ipcRenderer.invoke(CH.narrationCaptions, projectId) as Promise<CaptionInfo | null>,
  },
};

contextBridge.exposeInMainWorld(BRIDGE_NAME, api);
