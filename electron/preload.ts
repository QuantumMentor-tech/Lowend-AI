// Sandboxed preload. Exposes a narrow, typed API on window.lowend; no Node
// primitives, no secrets and no database access reach the renderer.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { BRIDGE_NAME } from '../src/shared/api-name';
import { CH } from '../src/shared/channels';
import type { ModelGroup, ModelsApi } from '../src/shared/models';
import type { InstallMode, SetupApi } from '../src/shared/setup';
import type { LicenseApi, LicenseStatus } from '../src/shared/license';
import type { DataFolderId, StorageApi } from '../src/shared/paths';
import type { StudioApi } from '../src/shared/studio';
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
  EngineStatus,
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
  ModelDetection,
  NarrationRenderInput,
  SceneAudioInfo,
  ScriptWriterInput,
  VideoCapabilityRegistry,
  WriteScriptResult,
} from '../src/shared/providers';
import type { VisualAssetInfo, VisualControls, VisualsSnapshot } from '../src/shared/visuals';
import type { RenderBuildInput, RenderProbe, RenderSummary } from '../src/shared/timeline';
import type { BuildPreflight } from '../src/shared/build';
import type { MyStyleInput } from '../src/shared/look';
import type { LookSnapshot } from '../src/shared/types';
import type {
  CharactersApi,
  CharacterStudioSnapshot,
  ContactSheetItem,
  EntityAsset,
  StudioSyncInput,
} from '../src/shared/characters';
import type { ShotsApi, ShotsSnapshot, ShotSetInput, ShotPresetApplyInput, DirectorInput } from '../src/shared/shots';
import type { SceneEditApi, SceneEditSnapshot, SceneOverride } from '../src/shared/scene-edit';
import type {
  DetectCharactersInput,
  DetectedCharacter,
  NextEpisodeInput,
  NextEpisodeResult,
  Season,
  SeasonCastMember,
  SeasonDetail,
  SeasonEpisode,
  SeasonSummary,
  SeasonsApi,
} from '../src/shared/seasons';
import type {
  DoodlePlan,
  DoodleSettings,
  ExplainerWriterInput,
  ExplainerWriterResult,
  FormatsApi,
  RhymePlan,
  RhymeLinesPerPicture,
  RhymeSettings,
  RhymeWriterInput,
  RhymeWriterResult,
  TrailerInput,
  TrailerPlan,
} from '../src/shared/formats';
import type { HookAnalysis, HookDetectInput } from '../src/shared/hooks';
import type {
  MusicApi,
  MusicImportResult,
  MusicLibraryView,
  MusicMixPreview,
  MusicPlan,
  MusicPlanInput,
  MusicPlanView,
} from '../src/shared/music';

import type { BatchApi, BatchImportResult, BatchPlan, BatchRunSettings, BatchState } from '../src/shared/batch';

const api: LowendApi = {
  info: () => ipcRenderer.invoke(CH.appInfo) as Promise<SettingsState>,
  settings: {
    get: () => ipcRenderer.invoke(CH.settingsGet) as Promise<SettingsState>,
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(CH.settingsUpdate, patch) as Promise<SettingsState>,
    chooseOutputDir: () =>
      ipcRenderer.invoke(CH.settingsChooseOutputDir) as Promise<{ canceled: boolean; outputDir?: string }>,
    openOutputDir: () => ipcRenderer.invoke(CH.settingsOpenOutputDir) as Promise<{ ok: boolean }>,
    chooseWhisperFile: (kind: 'bin' | 'model') =>
      ipcRenderer.invoke(kind === 'bin' ? CH.settingsChooseWhisperBin : CH.settingsChooseWhisperModel) as Promise<{
        ok: boolean;
        path?: string;
        error?: string;
      }>,
    chooseFile: (kind: 'image-workflow' | 'video-workflow' | 'title-font') =>
      ipcRenderer.invoke(CH.settingsChooseFile, kind) as Promise<{ ok: boolean; path?: string; error?: string }>,
    exportSettings: () => ipcRenderer.invoke(CH.settingsExport) as Promise<{ ok: boolean; path?: string; error?: string }>,
    importSettings: () =>
      ipcRenderer.invoke(CH.settingsImport) as Promise<{
        ok: boolean;
        settings?: SettingsState;
        error?: string;
        canceled?: boolean;
      }>,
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
    connect: (provider: string, key: string) => ipcRenderer.invoke(CH.keysConnect, { provider, key }) as Promise<KeyTestResult>,
    test: (provider: string) => ipcRenderer.invoke(CH.keysTest, provider) as Promise<KeyTestResult>,
    detect: (provider: string) => ipcRenderer.invoke(CH.keysDetect, provider) as Promise<ModelDetection>,
    models: (provider: string) => ipcRenderer.invoke(CH.keysModels, provider) as Promise<ModelDetection | null>,
    capabilities: () => ipcRenderer.invoke(CH.keysCapabilities) as Promise<VideoCapabilityRegistry>,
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
  processes: {
    status: () => ipcRenderer.invoke(CH.processesStatus) as Promise<EngineStatus[]>,
    stop: (id: string) => ipcRenderer.invoke(CH.processesStop, id) as Promise<{ ok: boolean; error?: string }>,
    onStatus: (listener: (engines: EngineStatus[]) => void) => {
      const handler = (_event: IpcRendererEvent, payload: EngineStatus[]) => listener(payload);
      ipcRenderer.on(CH.processesStatus, handler);
      return () => ipcRenderer.removeListener(CH.processesStatus, handler);
    },
  },
  models: {
    snapshot: () => ipcRenderer.invoke(CH.modelsSnapshot) as ReturnType<ModelsApi['snapshot']>,
    checkUrl: (url: string) => ipcRenderer.invoke(CH.modelsCheckUrl, url) as ReturnType<ModelsApi['checkUrl']>,
    chooseFolder: (group) => ipcRenderer.invoke(CH.modelsChooseFolder, group) as ReturnType<ModelsApi['chooseFolder']>,
    setFolder: (group, path) => ipcRenderer.invoke(CH.modelsSetFolder, group, path) as ReturnType<ModelsApi['setFolder']>,
    setOllamaModelsPath: (folder) =>
      ipcRenderer.invoke(CH.modelsSetOllamaPath, folder) as ReturnType<ModelsApi['setOllamaModelsPath']>,
    setComfyUiPath: (folder) => ipcRenderer.invoke(CH.modelsSetComfyPath, folder) as ReturnType<ModelsApi['setComfyUiPath']>,
    repairPython: (engine: string) =>
      ipcRenderer.invoke(CH.modelsRepairPython, engine) as ReturnType<ModelsApi['repairPython']>,
    startOllama: () => ipcRenderer.invoke(CH.modelsStartOllama) as ReturnType<ModelsApi['startOllama']>,
    download: (id: string) => ipcRenderer.invoke(CH.modelsDownload, id) as ReturnType<ModelsApi['download']>,
    pause: (id: string) => ipcRenderer.invoke(CH.modelsPause, id) as ReturnType<ModelsApi['pause']>,
    resume: (id: string) => ipcRenderer.invoke(CH.modelsResume, id) as ReturnType<ModelsApi['resume']>,
    cancel: (id: string) => ipcRenderer.invoke(CH.modelsCancel, id) as ReturnType<ModelsApi['cancel']>,
    setHfToken: (token: string) => ipcRenderer.invoke(CH.modelsSetHfToken, token) as ReturnType<ModelsApi['setHfToken']>,
    clearHfToken: () => ipcRenderer.invoke(CH.modelsClearHfToken) as ReturnType<ModelsApi['clearHfToken']>,
    configureComfyPaths: () =>
      ipcRenderer.invoke(CH.modelsConfigurePaths) as ReturnType<ModelsApi['configureComfyPaths']>,
    openFolder: (id: string) => ipcRenderer.invoke(CH.modelsOpenFolder, id) as ReturnType<ModelsApi['openFolder']>,
    remove: (id: string) => ipcRenderer.invoke(CH.modelsRemove, id) as ReturnType<ModelsApi['remove']>,
    downloadRecommended: () =>
      ipcRenderer.invoke(CH.modelsDownloadRecommended) as ReturnType<ModelsApi['downloadRecommended']>,
    downloadGroup: (group: ModelGroup) =>
      ipcRenderer.invoke(CH.modelsDownloadGroup, group) as ReturnType<ModelsApi['downloadGroup']>,
    checkModels: () => ipcRenderer.invoke(CH.modelsCheckModels) as ReturnType<ModelsApi['checkModels']>,
    doctor: () => ipcRenderer.invoke(CH.modelsDoctor) as ReturnType<ModelsApi['doctor']>,
    checkComfy: () => ipcRenderer.invoke(CH.modelsCheckComfy) as ReturnType<ModelsApi['checkComfy']>,
    scanFolder: (folder) => ipcRenderer.invoke(CH.modelsScanFolder, folder),
    chooseScanFolder: () => ipcRenderer.invoke(CH.modelsChooseScanFolder),
    confirmScannedModel: (input) => ipcRenderer.invoke(CH.modelsConfirmScanned, input),
    getScannedModels: () => ipcRenderer.invoke(CH.modelsGetScanned),
    reportBrokenLink: (itemId: string, url: string) =>
      ipcRenderer.invoke(CH.modelsReportBroken, itemId, url) as ReturnType<ModelsApi['reportBrokenLink']>,
    onCatalogChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: Parameters<Parameters<ModelsApi['onCatalogChanged']>[0]>[0]) =>
        listener(payload);
      ipcRenderer.on(CH.modelsCatalogChanged, handler);
      return () => ipcRenderer.removeListener(CH.modelsCatalogChanged, handler);
    },
    onProgress: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: Parameters<Parameters<ModelsApi['onProgress']>[0]>[0]) =>
        listener(payload);
      ipcRenderer.on(CH.modelsProgress, handler);
      return () => ipcRenderer.removeListener(CH.modelsProgress, handler);
    },
  },
  storage: {
    snapshot: () => ipcRenderer.invoke(CH.storageSnapshot) as ReturnType<StorageApi['snapshot']>,
    chooseRoot: () => ipcRenderer.invoke(CH.storageChooseRoot) as ReturnType<StorageApi['chooseRoot']>,
    moveRoot: (target: string) => ipcRenderer.invoke(CH.storageMoveRoot, target) as ReturnType<StorageApi['moveRoot']>,
    open: (folder: DataFolderId) => ipcRenderer.invoke(CH.storageOpen, folder) as ReturnType<StorageApi['open']>,
    cleanCache: () => ipcRenderer.invoke(CH.storageCleanCache) as ReturnType<StorageApi['cleanCache']>,
    setCacheCap: (bytes: number) =>
      ipcRenderer.invoke(CH.storageSetCacheCap, bytes) as ReturnType<StorageApi['setCacheCap']>,
    readUsage: () => ipcRenderer.invoke(CH.storageReadUsage) as ReturnType<StorageApi['readUsage']>,
    resetUsage: () => ipcRenderer.invoke(CH.storageResetUsage) as ReturnType<StorageApi['resetUsage']>,
    completeFirstRun: (root: string | null) =>
      ipcRenderer.invoke(CH.storageCompleteFirstRun, root) as ReturnType<StorageApi['completeFirstRun']>,
  },
  studio: {
    create: (input: unknown) => ipcRenderer.invoke(CH.studioCreate, input) as ReturnType<StudioApi['create']>,
    state: (projectId: string) => ipcRenderer.invoke(CH.studioState, projectId) as ReturnType<StudioApi['state']>,
    list: () => ipcRenderer.invoke(CH.studioList) as ReturnType<StudioApi['list']>,
    save: (input: unknown) => ipcRenderer.invoke(CH.studioSave, input) as ReturnType<StudioApi['save']>,
    setPosition: (projectId: string, position: unknown) =>
      ipcRenderer.invoke(CH.studioPosition, projectId, position) as ReturnType<StudioApi['setPosition']>,
    approve: (projectId: string, stage: string) =>
      ipcRenderer.invoke(CH.studioApprove, projectId, stage) as ReturnType<StudioApi['approve']>,
    rename: (projectId: string, title: string) =>
      ipcRenderer.invoke(CH.studioRename, projectId, title) as ReturnType<StudioApi['rename']>,
    regenerateDoc: (projectId: string) =>
      ipcRenderer.invoke(CH.studioDoc, projectId) as ReturnType<StudioApi['regenerateDoc']>,
    continuity: {
      saveBible: (projectId: string, text: string) =>
        ipcRenderer.invoke(CH.studioBibleSave, projectId, text) as ReturnType<StudioApi['continuity']['saveBible']>,
      approveBible: (projectId: string) =>
        ipcRenderer.invoke(CH.studioBibleApprove, projectId) as ReturnType<StudioApi['continuity']['approveBible']>,
      saveSummary: (projectId: string, input: unknown) =>
        ipcRenderer.invoke(CH.studioSummarySave, projectId, input) as ReturnType<StudioApi['continuity']['saveSummary']>,
      approveSummary: (projectId: string, summaryId: string) =>
        ipcRenderer.invoke(CH.studioSummaryApprove, projectId, summaryId) as ReturnType<
          StudioApi['continuity']['approveSummary']
        >,
      check: (projectId: string) =>
        ipcRenderer.invoke(CH.studioCheck, projectId) as ReturnType<StudioApi['continuity']['check']>,
      context: (projectId: string, budgetTokens: number, query?: string) =>
        ipcRenderer.invoke(CH.studioContext, projectId, budgetTokens, query) as ReturnType<
          StudioApi['continuity']['context']
        >,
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
    onCatalogUpdated: (listener: (view: CatalogView) => void) => {
      const handler = (_event: unknown, view: CatalogView) => listener(view);
      ipcRenderer.on(CH.aiCatalogUpdated, handler);
      return () => ipcRenderer.removeListener(CH.aiCatalogUpdated, handler);
    },
  },
  costs: {
    ledger: (limit?: number) => ipcRenderer.invoke(CH.costsLedger, limit) as Promise<LedgerSnapshot>,
  },
  characters: {
    snapshot: (input: StudioSyncInput) =>
      ipcRenderer.invoke(CH.charactersSnapshot, input) as Promise<CharacterStudioSnapshot>,
    generate: (input: { projectId: string; entityId: string; action: 'portraits' | 'sheet' | 'place-sheet' }) =>
      ipcRenderer.invoke(CH.charactersGenerate, input) as Promise<{ ok: boolean; jobId?: string; error?: string }>,
    regenerate: (assetId: string) =>
      ipcRenderer.invoke(CH.charactersRegenerate, assetId) as Promise<AiResult<EntityAsset>>,
    pick: (entityId: string, assetId: string) =>
      ipcRenderer.invoke(CH.charactersPick, { entityId, assetId }) as Promise<{ ok: boolean }>,
    promote: (input: { profileId: string; scope: 'project' | 'season' | 'library'; seasonId?: string | null }) =>
      ipcRenderer.invoke(CH.charactersPromote, input) as Promise<{ ok: boolean; error?: string }>,
    setPhoto: (profileId: string) =>
      ipcRenderer.invoke(CH.charactersSetPhoto, profileId) as Promise<AiResult<string | null>>,
    openAsset: (assetPath: string) => ipcRenderer.invoke(CH.charactersOpenAsset, assetPath) as Promise<{ ok: boolean }>,
    contactSheet: (projectId: string) =>
      ipcRenderer.invoke(CH.charactersContactSheet, projectId) as Promise<ContactSheetItem[]>,
  } satisfies CharactersApi,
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
    importClip: (input: VisualControls & { groupIndex: number; sceneIdx?: number }) =>
      ipcRenderer.invoke(CH.visualsImportClip, input) as Promise<AiResult<VisualAssetInfo>>,
    generateClip: (input: import('../src/shared/visuals').SceneClipInput) =>
      ipcRenderer.invoke(CH.visualsGenerateClip, input) as Promise<AiResult<VisualAssetInfo>>,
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
  render: {
    probe: () => ipcRenderer.invoke(CH.renderProbe) as Promise<RenderProbe>,
    start: (input: RenderBuildInput) =>
      ipcRenderer.invoke(CH.renderStart, input) as Promise<{ ok: boolean; jobId?: string; error?: string }>,
    preflight: (input: unknown) =>
      ipcRenderer.invoke(CH.renderPreflight, input) as Promise<BuildPreflight>,
    last: (projectId: string) => ipcRenderer.invoke(CH.renderLast, projectId) as Promise<RenderSummary | null>,
    history: (projectId: string) =>
      ipcRenderer.invoke(CH.renderHistory, projectId) as Promise<RenderSummary[]>,
    open: (filePath?: string) => ipcRenderer.invoke(CH.renderOpen, filePath) as Promise<{ ok: boolean }>,
  },
  look: {
    snapshot: (projectId?: string) => ipcRenderer.invoke(CH.lookSnapshot, projectId) as Promise<LookSnapshot>,
    addReferences: (styleId: string | null) =>
      ipcRenderer.invoke(CH.lookAddReferences, styleId) as Promise<{ ok: boolean; paths?: string[]; error?: string }>,
    matchFrame: (input?: { styleId?: string | null }) =>
      ipcRenderer.invoke(CH.lookMatchFrame, input) as Promise<{
        ok: boolean;
        swatch?: { r: number; g: number; b: number };
        path?: string;
        error?: string;
      }>,
    saveStyle: (input: MyStyleInput) =>
      ipcRenderer.invoke(CH.lookSaveStyle, input) as Promise<{
        ok: boolean;
        style?: import('../src/shared/look').MyStyle;
        error?: string;
      }>,
    paintStyle: (id: string) =>
      ipcRenderer.invoke(CH.lookPaintStyle, id) as Promise<{
        ok: boolean;
        previewImage?: string;
        error?: string;
      }>,
    removeStyle: (id: string) => ipcRenderer.invoke(CH.lookRemoveStyle, id) as Promise<{ ok: boolean }>,
    chooseLogo: () => ipcRenderer.invoke(CH.lookChooseLogo) as Promise<{ ok: boolean; path?: string; error?: string }>,
    preview: (input: {
      projectId: string;
      look: import('../src/shared/look').LookSettings;
      myStyleId?: string | null;
    }) =>
      ipcRenderer.invoke(CH.lookPreview, input) as Promise<{
        ok: boolean;
        imageDataUrl?: string;
        error?: string;
      }>,
  },
  shots: {
    snapshot: (projectId: string) => ipcRenderer.invoke(CH.shotsSnapshot, projectId) as Promise<ShotsSnapshot>,
    set: (input: ShotSetInput) =>
      ipcRenderer.invoke(CH.shotsSet, input) as Promise<{
        ok: boolean;
        shots?: import('../src/shared/shots').SceneShot[];
        error?: string;
      }>,
    applyPreset: (input: ShotPresetApplyInput) =>
      ipcRenderer.invoke(CH.shotsApplyPreset, input) as Promise<{
        ok: boolean;
        shots?: import('../src/shared/shots').SceneShot[];
        error?: string;
      }>,
    clear: (input: { projectId: string; sceneIdx?: number }) =>
      ipcRenderer.invoke(CH.shotsClear, input) as Promise<{
        ok: boolean;
        shots?: import('../src/shared/shots').SceneShot[];
      }>,
    direct: (input: DirectorInput) =>
      ipcRenderer.invoke(CH.shotsDirect, input) as Promise<
        | { ok: true; value: import('../src/shared/shots').DirectorResult }
        | { ok: false; error: { code: string; message: string } }
      >,
  } satisfies ShotsApi,
  sceneEdit: {
    state: (projectId: string) => ipcRenderer.invoke(CH.sceneEditState, projectId) as Promise<SceneEditSnapshot>,
    setOverride: (input: { projectId: string; sceneIdx: number; override: SceneOverride }) =>
      ipcRenderer.invoke(CH.sceneEditSet, input) as Promise<{
        ok: boolean;
        queued?: boolean;
        snapshot?: SceneEditSnapshot;
        error?: string;
      }>,
    clearOverride: (input: { projectId: string; sceneIdx: number }) =>
      ipcRenderer.invoke(CH.sceneEditClear, input) as Promise<{
        ok: boolean;
        queued?: boolean;
        snapshot?: SceneEditSnapshot;
      }>,
    queued: (projectId: string) =>
      ipcRenderer.invoke(CH.sceneEditQueued, projectId) as Promise<{
        projectId: string;
        edits: { id: string; label: string; createdAt: number }[];
      }>,
    flush: (projectId: string) =>
      ipcRenderer.invoke(CH.sceneEditFlush, projectId) as Promise<{ ok: boolean; applied: number }>,
  } satisfies SceneEditApi,
  seasons: {
    list: () => ipcRenderer.invoke(CH.seasonsList) as Promise<SeasonSummary[]>,
    create: (input: { title: string; description?: string }) =>
      ipcRenderer.invoke(CH.seasonsCreate, input) as Promise<Season>,
    update: (input: { id: string; title?: string; description?: string }) =>
      ipcRenderer.invoke(CH.seasonsUpdate, input) as Promise<Season | null>,
    remove: (id: string) => ipcRenderer.invoke(CH.seasonsRemove, id) as Promise<{ ok: boolean }>,
    get: (id: string) => ipcRenderer.invoke(CH.seasonsGet, id) as Promise<SeasonDetail | null>,
    addCast: (input: { seasonId: string; name: string; description: string }) =>
      ipcRenderer.invoke(CH.seasonsAddCast, input) as Promise<SeasonCastMember | null>,
    updateCast: (input: { id: string; name?: string; description?: string; voice?: SeasonCastMember['voice'] }) =>
      ipcRenderer.invoke(CH.seasonsUpdateCast, input) as Promise<SeasonCastMember | null>,
    removeCast: (id: string) => ipcRenderer.invoke(CH.seasonsRemoveCast, id) as Promise<{ ok: boolean }>,
    detect: (input: DetectCharactersInput) =>
      ipcRenderer.invoke(CH.seasonsDetect, input) as Promise<DetectedCharacter[]>,
    nextEpisode: (input: NextEpisodeInput) =>
      ipcRenderer.invoke(CH.seasonsNextEpisode, input) as Promise<NextEpisodeResult>,
    episode: (id: string) => ipcRenderer.invoke(CH.seasonsEpisode, id) as Promise<SeasonEpisode | null>,
    saveEpisode: (input: { id: string; title?: string; script?: string }) =>
      ipcRenderer.invoke(CH.seasonsSaveEpisode, input) as Promise<SeasonEpisode | null>,
  } satisfies SeasonsApi,
  formats: {
    planRhyme: (input: { lyrics: string; linesPerPicture: RhymeLinesPerPicture; settings?: RhymeSettings }) =>
      ipcRenderer.invoke(CH.formatsPlanRhyme, input) as Promise<RhymePlan>,
    planDoodle: (input: {
      scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
      settings: DoodleSettings;
    }) => ipcRenderer.invoke(CH.formatsPlanDoodle, input) as Promise<DoodlePlan>,
    planTrailer: (input: TrailerInput) => ipcRenderer.invoke(CH.formatsPlanTrailer, input) as Promise<TrailerPlan>,
    writeRhyme: (input: RhymeWriterInput) =>
      ipcRenderer.invoke(CH.formatsWriteRhyme, input) as Promise<AiResult<RhymeWriterResult>>,
    writeExplainer: (input: ExplainerWriterInput) =>
      ipcRenderer.invoke(CH.formatsWriteExplainer, input) as Promise<AiResult<ExplainerWriterResult>>,
  } satisfies FormatsApi,
  hooks: {
    analyze: (input: HookDetectInput) => ipcRenderer.invoke(CH.hooksAnalyze, input) as Promise<HookAnalysis>,
  },
  music: {
    plan: (input: MusicPlanInput) => ipcRenderer.invoke(CH.musicPlan, input) as Promise<MusicPlanView>,
    state: (projectId: string) => ipcRenderer.invoke(CH.musicState, projectId) as Promise<MusicPlanView | null>,
    save: (plan: MusicPlan) => ipcRenderer.invoke(CH.musicSave, plan) as Promise<{ ok: boolean; error?: string }>,
    clear: (projectId: string) => ipcRenderer.invoke(CH.musicClear, projectId) as Promise<{ ok: boolean }>,
    library: () => ipcRenderer.invoke(CH.musicLibrary) as Promise<MusicLibraryView>,
    importFile: (input: { projectId: string; kind?: 'music' | 'sfx'; licenceNote?: string }) =>
      ipcRenderer.invoke(CH.musicImport, input) as Promise<MusicImportResult>,
    previewMix: (input: Parameters<import('../src/shared/music').MusicApi['previewMix']>[0]) =>
      ipcRenderer.invoke(CH.musicPreviewMix, input) as Promise<MusicMixPreview>,
  } satisfies MusicApi,

  batch: {
    parse: (input: { format: 'txt' | 'csv' | 'json'; text: string }) =>
      ipcRenderer.invoke(CH.batchParse, input) as Promise<BatchImportResult>,
    import: (input: { format: 'txt' | 'csv' | 'json'; text: string }) =>
      ipcRenderer.invoke(CH.batchImport, input) as Promise<{ ok: boolean; state?: BatchState; error?: string }>,
    state: () => ipcRenderer.invoke(CH.batchState) as Promise<BatchState>,
    settings: (patch: Partial<BatchRunSettings>) => ipcRenderer.invoke(CH.batchSettings, patch) as Promise<BatchState>,
    plan: () => ipcRenderer.invoke(CH.batchPlan) as Promise<BatchPlan>,
    start: () =>
      ipcRenderer.invoke(CH.batchStart) as Promise<{ ok: boolean; started: number; error?: string; jobId?: string }>,
    stop: () => ipcRenderer.invoke(CH.batchStop) as Promise<{ ok: boolean }>,
    remove: (itemId: string) => ipcRenderer.invoke(CH.batchRemove, itemId) as Promise<BatchState>,
    clear: () => ipcRenderer.invoke(CH.batchClear) as Promise<BatchState>,
  } satisfies BatchApi,
  license: {
    status: () => ipcRenderer.invoke(CH.licenseStatus) as Promise<LicenseStatus>,
    activate: (key: string) => ipcRenderer.invoke(CH.licenseActivate, key) as Promise<LicenseStatus>,
    deactivate: () => ipcRenderer.invoke(CH.licenseDeactivate) as Promise<LicenseStatus>,
  } satisfies LicenseApi,
  setup: {
    snapshot: () => ipcRenderer.invoke(CH.setupSnapshot) as ReturnType<SetupApi['snapshot']>,
    detect: () => ipcRenderer.invoke(CH.setupDetect) as ReturnType<SetupApi['detect']>,
    setMode: (mode: InstallMode) => ipcRenderer.invoke(CH.setupSetMode, mode) as ReturnType<SetupApi['setMode']>,
    autoSetup: () => ipcRenderer.invoke(CH.setupAutoSetup) as ReturnType<SetupApi['autoSetup']>,
    repair: () => ipcRenderer.invoke(CH.setupRepair) as ReturnType<SetupApi['repair']>,
    createReport: () => ipcRenderer.invoke(CH.setupCreateReport) as ReturnType<SetupApi['createReport']>,
  } satisfies SetupApi,
  consistency: {
    list: (filter) => ipcRenderer.invoke(CH.consistencyList, filter),
    get: (id) => ipcRenderer.invoke(CH.consistencyGet, id),
    save: (input) => ipcRenderer.invoke(CH.consistencySave, input),
    remove: (id) => ipcRenderer.invoke(CH.consistencyDelete, id),
    copyToScope: (input) => ipcRenderer.invoke(CH.consistencyPromote, input),
    versions: (entityId) => ipcRenderer.invoke(CH.consistencyVersions, entityId),
    restore: (input) => ipcRenderer.invoke(CH.consistencyRestore, input),
    lint: (input) => ipcRenderer.invoke(CH.consistencyLint, input),
    rewriteTag: (input) => ipcRenderer.invoke(CH.consistencyRewriteTag, input),
    exportBundle: (filter) => ipcRenderer.invoke(CH.consistencyExport, filter),
    importBundle: (input) => ipcRenderer.invoke(CH.consistencyImport, input),
    pickFile: (kind) => ipcRenderer.invoke(CH.consistencyPickFile, kind),
  } satisfies import('../src/shared/libraries').ConsistencyApi,
  camera: {
    list: (filter) => ipcRenderer.invoke(CH.cameraList, filter),
    save: (input) => ipcRenderer.invoke(CH.cameraSave, input),
    remove: (id) => ipcRenderer.invoke(CH.cameraDelete, id),
    propose: (input) => ipcRenderer.invoke(CH.cameraPropose, input),
    mapToModel: (input) => ipcRenderer.invoke(CH.cameraMapModel, input),
  } satisfies import('../src/shared/libraries').CameraApi,
  novels: {
    list: (filter) => ipcRenderer.invoke(CH.novelsList, filter),
    get: (id) => ipcRenderer.invoke(CH.novelsGet, id),
    save: (input) => ipcRenderer.invoke(CH.novelsSave, input),
    remove: (id) => ipcRenderer.invoke(CH.novelsDelete, id),
    versions: (chapterId) => ipcRenderer.invoke(CH.novelsVersions, chapterId),
    restore: (input) => ipcRenderer.invoke(CH.novelsRestore, input),
    exportChapter: (input) => ipcRenderer.invoke(CH.novelsExport, input),
    narrate: (input) => ipcRenderer.invoke(CH.novelsNarrate, input),
  } satisfies import('../src/shared/libraries').NovelsApi,
  director: {
    generateBible: (input) => ipcRenderer.invoke(CH.directorGenerateBible, input),
    generateEntities: (input) => ipcRenderer.invoke(CH.directorGenerateEntities, input),
    approveEntities: (input) => ipcRenderer.invoke(CH.directorApproveEntities, input),
    noveliseEpisode: (input) => ipcRenderer.invoke(CH.directorNovelise, input),
    ttsChunked: (input) => ipcRenderer.invoke(CH.directorTtsChunked, input),
    chatEditNovel: (input) => ipcRenderer.invoke(CH.directorChatEdit, input),
    generateAssets: (input) => ipcRenderer.invoke(CH.directorGenerateAssets, input),
    approveAssets: (input) => ipcRenderer.invoke(CH.directorApproveAssets, input),
    convertScreenplay: (input) => ipcRenderer.invoke(CH.directorConvertScreenplay, input),
    chatEditScreenplay: (input) => ipcRenderer.invoke(CH.directorChatEditScreenplay, input),
    recreateEpisode: (input) => ipcRenderer.invoke(CH.directorRecreateEpisode, input),
    breakdownScenes: (input) => ipcRenderer.invoke(CH.directorBreakdownScenes, input),
    renderKeyframes: (input) => ipcRenderer.invoke(CH.directorRenderKeyframes, input),
    approveBreakdown: (input) => ipcRenderer.invoke(CH.directorApproveBreakdown, input),
  } satisfies import('../src/shared/director').DirectorApi,
  compiler: {
    preflight: (input) => ipcRenderer.invoke(CH.compilerPreflight, input),
    submit: (input) => ipcRenderer.invoke(CH.compilerSubmit, input),
  } satisfies import('../src/shared/compiler').CompilerApi,
  screening: {
    list: (projectId) => ipcRenderer.invoke(CH.screeningList, projectId),
    get: (id) => ipcRenderer.invoke(CH.screeningGet, id),
    save: (ep) => ipcRenderer.invoke(CH.screeningSave, ep),
    approveScene: (input) => ipcRenderer.invoke(CH.screeningApproveScene, input),
    regenerateScene: (input) => ipcRenderer.invoke(CH.screeningRegenerateScene, input),
    selectTake: (input) => ipcRenderer.invoke(CH.screeningSelectTake, input),
    approveEpisode: (episodeId) => ipcRenderer.invoke(CH.screeningApproveEpisode, episodeId),
    exportEpisode: (input) => ipcRenderer.invoke(CH.screeningExport, input),
    exportTimelineJson: (episodeId) => ipcRenderer.invoke(CH.screeningExportTimeline, episodeId),
    importTimelineJson: (input) => ipcRenderer.invoke(CH.screeningImportTimeline, input),
  } satisfies import('../src/shared/screening').ScreeningApi,
  tiers: {
    probe: () => ipcRenderer.invoke(CH.tiersProbe),
    benchmark: (engine) => ipcRenderer.invoke(CH.tiersBenchmark, engine),
    route: (input) => ipcRenderer.invoke(CH.tiersRoute, input),
  } satisfies import('../src/shared/tiers').TiersApi,
  eval: {
    scripts: () => ipcRenderer.invoke(CH.evalScripts),
    listRuns: () => ipcRenderer.invoke(CH.evalListRuns),
    runSuite: (input) => ipcRenderer.invoke(CH.evalRunSuite, input),
    updateReview: (input) => ipcRenderer.invoke(CH.evalUpdateReview, input),
  } satisfies import('../src/shared/eval').EvalApi,
  compliance: {
    notices: () => ipcRenderer.invoke(CH.complianceNotices),
    exportAttribution: (input) => ipcRenderer.invoke(CH.complianceExportAttribution, input),
  } satisfies import('../src/shared/compliance').ComplianceApi,
  beta: {
    submitFeedback: (input) => ipcRenderer.invoke(CH.betaSubmitFeedback, input),
    captureScreenshot: () => ipcRenderer.invoke(CH.betaCaptureScreenshot),
    usageSnapshot: () => ipcRenderer.invoke(CH.betaUsageSnapshot),
    recordUsageEvent: (input) => ipcRenderer.invoke(CH.betaRecordUsage, input),
    resetUsage: () => ipcRenderer.invoke(CH.betaResetUsage),
    releaseNotes: () => ipcRenderer.invoke(CH.betaReleaseNotes),
    reportCapabilityMismatch: (input) => ipcRenderer.invoke(CH.betaReportCapabilityMismatch, input),
    reportBrokenLinkIssue: (input) => ipcRenderer.invoke(CH.betaReportBrokenLink, input),
    exportQuickStartPdf: () => ipcRenderer.invoke(CH.betaExportQuickStartPdf),
  } satisfies import('../src/shared/beta').BetaApi,
};

contextBridge.exposeInMainWorld(BRIDGE_NAME, api);
